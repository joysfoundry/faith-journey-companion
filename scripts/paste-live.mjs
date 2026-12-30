// Runs the live tests (PL-…) in a clean, hidden Chrome and photographs each card.
//   node scripts/paste-live.mjs [http://localhost:8080] [PL-23 PL-25 …]
// Writes docs/test-results/shots/PL-….webp and live-results.json (see README.md).
// Uses the Chrome already on this computer, with a temporary profile: your own
// tabs and journal are never touched. Playwright can replace this file (ACTS-92).
import { execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const app = args.find((a) => a.startsWith("http")) ?? "http://localhost:8080";
const only = args.filter((a) => /^PL-\d+$/.test(a));
const dir = fileURLToPath(new URL("../docs/test-results/", import.meta.url));
const chromePath =
  process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Open a DevTools connection; returns send(method, params). */
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = () => no(new Error("Could not connect to Chrome"));
  });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
    waiting.delete(d.id);
  };
  return (method, params = {}) =>
    new Promise((ok, no) => {
      waiting.set(++id, (d) => (d.error ? no(new Error(d.error.message)) : ok(d.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
}

/** Open the app fresh, do each test in turn, and photograph its card. */
async function runLane(send, tests, cards) {
  /** Run code in the page and return its value. */
  const page = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, what) => {
    for (let i = 0; i < 150; i++) {
      if (await page(expression).catch(() => false)) return;
      await wait(200);
    }
    throw new Error(`Timed out waiting for ${what}`);
  };

  // A tall phone-width window, so no card is ever cut off.
  await send("Emulation.setDeviceMetricsOverride", {
    width: 460,
    height: 1700,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await send("Emulation.setScrollbarsHidden", { hidden: true });
  await send("Page.navigate", { url: `${app}/formation` });
  const hasText = (t) =>
    `[...document.querySelectorAll("button")].some(b=>b.textContent.trim()===${JSON.stringify(t)})`;
  const press = (t) =>
    page(
      `(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(t)});b?.focus();b?.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,button:0}));b?.click()})()`,
    );
  // First launch: the name prompt, then the onboarding questions (skipped).
  await until(
    `Boolean(document.querySelector('input[placeholder="Your first name"]')) || ${hasText("Add")}`,
    "the app",
  );
  if (!(await page(hasText("Add")))) {
    await page(`document.querySelector('input[placeholder="Your first name"]').focus()`);
    await send("Input.insertText", { text: "Test" });
    await press("Continue");
  }
  for (let i = 0; i < 25; i++) {
    if (await page(hasText("Not now"))) await press("Not now");
    else if ((await page(hasText("Add"))) && i > 4) break;
    await wait(200);
  }
  await press("Add");
  await until(hasText("Look up"), "the Add tab");
  await page(
    `document.fonts.ready.then(()=>{const s=document.createElement("style");s.textContent="[data-sonner-toaster]{display:none!important}";document.head.append(s)})`,
  );

  for (const c of tests) {
    cards[c.id] = await page(
      `import("/scripts/paste-live-runner.js").then(m=>m.runCase(${JSON.stringify(c)}))`,
    );
    const clip = await page(
      `(()=>{const r=[...document.querySelectorAll("section")].find(s=>s.textContent.includes("Paste a link")).getBoundingClientRect();return{x:r.x+scrollX-8,y:r.y+scrollY-8,width:r.width+16,height:r.height+16,scale:1}})()`,
    );
    const shot = await send("Page.captureScreenshot", {
      format: "webp",
      quality: 82,
      clip,
      captureBeyondViewport: true,
    });
    writeFileSync(join(dir, "shots", `${c.id}.webp`), Buffer.from(shot.data, "base64"));
    process.stdout.write(`${c.id} `);
  }
}

const profile = mkdtempSync(join(tmpdir(), "vessel-tests-"));
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    // Side-by-side sessions must not be slowed down as background tabs.
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
try {
  const wsUrl = await new Promise((ok, no) => {
    let log = "";
    chrome.on("error", no);
    chrome.stderr.on("data", (d) => {
      log += d;
      const m = log.match(/ws:\/\/\S+/);
      if (m) ok(m[0]);
    });
    setTimeout(() => no(new Error("Chrome did not start")), 20000).unref();
  });
  const host = new URL(wsUrl).host;
  const browser = await connect(wsUrl);

  const cases = JSON.parse(readFileSync(join(dir, "paste-cases.json"), "utf8"));
  // Tests that save go last, so the others start with nothing saved.
  const saves = (c) => c.steps.some((s) => s.save);
  const list = cases
    .filter((c) => !c.needs && (!only.length || only.includes(c.id)))
    .sort((a, b) => saves(a) - saves(b));
  mkdirSync(join(dir, "shots"), { recursive: true });
  const cards = {};
  // Three sessions side by side, each with its own empty storage.
  const lanes = [0, 1, 2].map((n) => list.filter((_, i) => i % 3 === n)).filter((l) => l.length);
  await Promise.all(
    lanes.map(async (tests) => {
      const { browserContextId } = await browser("Target.createBrowserContext");
      const { targetId } = await browser("Target.createTarget", {
        url: "about:blank",
        browserContextId,
      });
      await runLane(await connect(`ws://${host}/devtools/page/${targetId}`), tests, cards);
    }),
  );
  const git = (cmd) => execSync(`git ${cmd}`, { cwd: dir, encoding: "utf8" }).trim();
  const code = git("log -1 --format=%h -- ../../src");
  const edited = git("status --porcelain -- ../../src") ? " + unsaved edits" : "";
  writeFileSync(join(dir, "live-results.json"), JSON.stringify({ code: code + edited, cards }));
  console.log(`\n${list.length} live tests run on ${code}${edited}`);
} finally {
  // Only the Chrome started above, and its temporary profile.
  const gone = new Promise((r) => chrome.once("exit", r));
  if (chrome.exitCode === null && chrome.kill()) await gone;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
