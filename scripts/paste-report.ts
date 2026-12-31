// Renders the ACTS-204 paste-link results page (see verify-paste-resolver.ts --report).
export type RuleCheck = {
  id: string;
  group: string;
  input: string;
  what: string;
  actual: string;
  expected: string;
  pass: boolean;
};
/** What the paste card showed, in the words a person sees (see paste-live-runner.js). */
export type Card = {
  card: string;
  name?: string;
  kind?: string;
  type?: string;
  format?: string;
  from?: string;
  partOf?: string;
  partOfIs?: string;
  tags?: string[];
  link?: string;
  canSave?: boolean;
};
type Step =
  { paste: string } | { lookup: true } | { switch: string } | { episode: number } | { save: true };
/** One live test. `id` is permanent: never renumber or reuse one. */
export type LiveCase = {
  id: string;
  test: string;
  steps: Step[];
  /** Only the fields listed are compared. */
  expect: Card;
  /** What is missing before it can be run. */
  needs?: string;
  /** A question for JC when the result differs, instead of a plain fail. */
  decide?: string;
  note?: string;
};
type Status = "pass" | "fail" | "decide" | "untested";
type Result = { status: Status; actual: string };
export type Run = {
  run: number;
  date: string;
  code: string;
  /** The tests this run covered: all of them, or just the one that was needed. */
  live: Record<string, Result>;
  rules: Record<string, string>;
};

/** The words that name a suite (docs/test-results/suite.json). */
export type Suite = {
  name: string;
  project: string;
  story: string;
  covers: string;
  live: { title: string; about: string };
  rules: { title: string; about: string };
};

/** One line of plain words for a card (or the part of one a test expects). */
function describe(c: Card): string {
  return [
    c.name ? `${c.card} “${c.name}”` : c.card,
    c.kind ?? c.type,
    c.format,
    c.from && `From ${c.from}`,
    c.partOf && `Part of ${c.partOf}${c.partOfIs ? ` (${c.partOfIs})` : ""}`,
    c.tags?.length && `Tag ${c.tags.join(", ")}`,
    c.link && `Saves ${c.link}`,
    c.canSave === false && "Nothing to add (button off or absent)",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Compare what the card showed with what the test expects. */
export function judge(c: LiveCase, card: Card | undefined): Result {
  if (!card) return { status: "untested", actual: "Not run" };
  const same = (Object.keys(c.expect) as (keyof Card)[]).every(
    (k) => JSON.stringify(c.expect[k]) === JSON.stringify(card[k]),
  );
  return { status: same ? "pass" : c.decide ? "decide" : "fail", actual: describe(card) };
}

/** A test's own latest result, and the run it came from. */
export function latest(runs: Run[], id: string): Result & { from?: Run } {
  for (const from of [...runs].reverse()) {
    const r = from.live[id];
    if (r && r.status !== "untested") return { ...r, from };
  }
  return { status: "untested", actual: "Not run on a real page" };
}

function stepText(s: Step): string {
  if ("paste" in s) return `Paste ${link(s.paste)} and press Look up.`;
  if ("lookup" in s) return "Press Look up again.";
  if ("switch" in s) return `Switch to ${esc(s.switch)}.`;
  if ("episode" in s) return `Choose episode ${s.episode} in the Episode list.`;
  return "Save it (skip this if it says already saved).";
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (s: string) => (/^https?:\/\//.test(s) ? `<a href="${esc(s)}">${esc(s)}</a>` : esc(s));
const WORD: Record<Status, string> = {
  pass: "Pass",
  fail: "Fail",
  decide: "Your call",
  untested: "Not tested",
};
const RANK = { fail: 0, decide: 1, untested: 2, pass: 3 };
const mark = (s: keyof typeof WORD) => `<span class="s ${s}">${WORD[s]}</span>`;

/** Quiet marker beside a result: the most recent earlier run in which the test failed. */
const before = (status: string, run: number | undefined) =>
  run ? `<small>${status === "fail" ? "also failed" : "failed"} in run ${run}</small>` : "";

export function renderReport(
  suite: Suite,
  checks: RuleCheck[],
  cases: LiveCase[],
  runs: Run[],
  shots: Set<string>,
): string {
  const now = runs[runs.length - 1];
  if (!now) throw new Error("no runs recorded");
  const res = (c: LiveCase) => latest(runs, c.id);
  const ran = Object.values(now.live).filter((r) => r.status !== "untested").length;
  const n = (s: Status) => cases.filter((c) => res(c).status === s).length;
  const ok = checks.filter((c) => c.pass).length;
  const earlier = runs.slice(0, -1).reverse();
  const failedIn = (id: string) => {
    const from = latest(runs, id).from?.run ?? 0;
    return earlier.find((r) => r.run < from && r.live[id]?.status === "fail")?.run;
  };
  const ruleFailedIn = (id: string) => earlier.find((r) => r.rules[id] === "fail")?.run;
  const failedBefore = cases.filter((c) => failedIn(c.id));
  const fixed = failedBefore.filter((c) => res(c).status === "pass").length;
  const rows = [...cases]
    .sort((a, b) => RANK[res(a).status] - RANK[res(b).status])
    .map((c) => {
      const r = res(c);
      const last = c.steps.reduce((u, s) => ("paste" in s ? s.paste : u), "");
      const was = failedIn(c.id);
      const photo =
        shots.has(c.id) && r.status !== "untested"
          ? `<button class="shot" data-id="${c.id}" aria-label="Enlarge the ${c.id} card"><img src="shots/${c.id}.webp" alt="" loading="lazy"></button>`
          : "";
      const why = r.status === "decide" ? c.decide : c.needs ? `Needs ${c.needs}.` : c.note;
      return `<tr id="${c.id}" data-s="${r.status}" data-was="${was ? "fail" : ""}"><td class="id"><a href="#${c.id}">${c.id}</a></td>
<td>${mark(r.status)}${r.from ? `<small>Run ${r.from.run}, ${esc(r.from.date.replace(/, \d+$/, ""))}</small>` : ""}${before(r.status, was)}</td>
<td><b>${esc(c.test)}</b><details><summary>Steps</summary><ol><li>Open Vessels › Add.</li>${c.steps.map((s) => `<li>${stepText(s)}</li>`).join("")}<li>Compare the card with Expected.</li></ol></details></td>
<td class="u">${link(last)}</td><td class="u">${esc(describe(c.expect))}</td>
<td class="u">${esc(r.actual)}${why ? `<small>${esc(why)}</small>` : ""}${photo}</td></tr>`;
    })
    .join("\n");
  const groups = [...new Set(checks.map((c) => c.group))]
    .map((g) => {
      const list = checks.filter((c) => c.group === g);
      return `<h3>${esc(g)} <span>${list.filter((c) => c.pass).length} of ${list.length} pass</span></h3>
<table class="stack rules"><thead><tr><th>ID</th><th>Result</th><th>Link or input</th><th>Checks</th><th>Expected</th><th>Output</th></tr></thead><tbody>
${list
  .map((c) => {
    const s = c.pass ? "pass" : "fail";
    const was = ruleFailedIn(c.id);
    return `<tr id="${c.id}" data-s="${s}" data-was="${was ? "fail" : ""}"><td class="id"><a href="#${c.id}">${c.id}</a></td><td>${mark(s)}${before(s, was)}</td><td class="u">${link(c.input)}</td><td>${esc(c.what)}</td><td class="u">${esc(c.expected)}</td><td class="u">${esc(c.actual)}</td></tr>`;
  })
  .join("\n")}
</tbody></table>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(suite.name)} tests</title>
<meta name="claude:search" content="The ${esc(suite.name)} test suite for ${esc(suite.project)} (${esc(suite.story)}). A table of every test with its ID, link, steps, expected result, latest output, a screenshot that enlarges and pass or fail, plus what failed in earlier runs, with a filter by result and steps to run, revise or add a test. Also known as the paste-link test results or a functional test report.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600&family=Karla:wght@400;600&display=swap">
<style>
:root{color-scheme:light dark;--bg:light-dark(oklch(.995 .005 250),oklch(.2 .03 258));--ink:light-dark(oklch(.27 .045 264),oklch(.945 .012 250));--soft:light-dark(oklch(.47 .035 262),oklch(.76 .03 250));--line:light-dark(oklch(.87 .02 250),oklch(.38 .03 258));--blue:light-dark(oklch(.455 .135 264),oklch(.77 .08 264));--good:light-dark(oklch(.43 .1 155),oklch(.8 .11 155));--bad:light-dark(oklch(.48 .18 27),oklch(.76 .14 27));--ask:light-dark(oklch(.46 .09 75),oklch(.83 .09 84))}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 Karla,system-ui,sans-serif;overflow-x:clip}
header{background:oklch(.36 .12 264);color:oklch(.985 .008 250)}
header>div,main{max-width:1240px;margin:auto;padding:32px max(4vw,16px)}
h1,h2{font-family:"Cormorant Garamond",Georgia,serif;font-weight:600;line-height:1.05;margin:0}
h1{font-size:clamp(34px,5vw,50px)}h2{font-size:32px;margin-top:12px}
header p{max-width:66ch;margin:12px 0 0}
dl{display:flex;flex-wrap:wrap;gap:12px 36px;margin:24px 0 0}dl div{display:flex;flex-direction:column-reverse}
dd{margin:0;font:600 40px/1 "Cormorant Garamond",Georgia,serif}
main p{max-width:68ch;color:var(--soft);margin:8px 0 16px}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px}
button{font:inherit;color:var(--ink);background:none;border:1px solid var(--line);border-radius:22px;min-height:44px;padding:0 18px;cursor:pointer}
button[aria-pressed=true]{background:var(--blue);border-color:var(--blue);color:var(--bg)}
:focus-visible{outline:3px solid var(--blue);outline-offset:2px}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:15px}
th{text-align:start;color:var(--soft);font-weight:600}th,td{padding:10px 12px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}
th:nth-child(1){width:70px}th:nth-child(2){width:104px}.live th:nth-child(3){width:20%}.live th:nth-child(4){width:20%}.rules th:nth-child(3){width:32%}
.id{white-space:nowrap;font-variant-numeric:tabular-nums}tr:target{background:light-dark(oklch(.94 .03 250),oklch(.3 .05 258))}
summary{cursor:pointer;color:var(--blue);padding:4px 0}ol{margin:4px 0;padding-inline-start:20px}.how{max-width:72ch}.how li{margin:6px 0}
.u,a{overflow-wrap:anywhere}a{color:var(--blue)}
small{display:block;font-size:14px;color:var(--soft);margin-top:4px}
.shot{display:block;margin-top:8px;padding:0;border-radius:8px;width:112px;height:84px;overflow:hidden;cursor:zoom-in}.shot img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
dialog{border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--ink);padding:16px;width:min(560px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto}dialog::backdrop{background:oklch(.2 .03 258/.7)}
dialog div{display:flex;justify-content:space-between;align-items:start;gap:16px;margin-bottom:12px}dialog h2{font-size:24px;margin:8px 0 0}dialog button{flex:none}dialog img{width:100%;display:block;border-radius:8px}
.s{font-weight:600;white-space:nowrap}.pass{color:var(--good)}.fail{color:var(--bad)}.decide{color:var(--ask)}.untested{color:var(--soft)}
h3{font-size:18px;margin:28px 0 4px}h3 span{font-weight:400;color:var(--soft)}
[hidden]{display:none!important}
@media(max-width:700px){.stack thead{display:none}.stack tr{display:grid;padding-block:10px;border-bottom:1px solid var(--line)}.stack td{display:flow-root;border:0;padding:3px 0 3px 7.5em}.stack td::before{content:attr(data-l);float:inline-start;width:7em;margin-inline-start:-7.5em;color:var(--soft)}}
</style></head><body>
<header><div><h1>${esc(suite.name)} tests</h1>
<p>${esc(suite.project)} ${esc(suite.story)}. ${esc(suite.covers)} Run ${now.run}, ${esc(now.date)}, on code version ${esc(now.code)}, covered ${ran === 1 ? `one functional test (${Object.keys(now.live).find((id) => now.live[id]?.status !== "untested")})` : `${ran} functional tests`}. Each test shows the run its result came from.${failedBefore.length ? ` ${failedBefore.length} tests failed in an earlier run; ${fixed} of them pass now.` : ""}</p>
<dl><div><dt>functional tests pass</dt><dd>${n("pass")}</dd></div><div><dt>functional tests fail</dt><dd>${n("fail")}</dd></div><div><dt>needs your call</dt><dd>${n("decide")}</dd></div><div><dt>not tested yet</dt><dd>${n("untested")}</dd></div><div><dt>unit checks pass</dt><dd>${ok} of ${checks.length}</dd></div></dl></div></header>
<main>
<nav aria-label="Filter by result">${(["all", "fail", "decide", "untested", "pass", "was"] as const)
    .map(
      (s) =>
        `<button id="f-${s}" data-f="${s}" aria-pressed="${s === "all"}">${s === "all" ? "All" : s === "was" ? "Failed before" : WORD[s]}</button>`,
    )
    .join("")}</nav>
<section><h2>${esc(suite.live.title)}</h2><p>${esc(suite.live.about)}</p>
<table class="stack live"><thead><tr><th>ID</th><th>Result</th><th>Test</th><th>Link</th><th>Expected</th><th>Latest output</th></tr></thead><tbody>
${rows}
</tbody></table></section>
<section><h2 style="margin-top:48px">${esc(suite.rules.title)}</h2><p>${esc(suite.rules.about)}</p>
${groups}</section>
<section class="how"><h2 style="margin-top:48px">Run, revise or add a test</h2>
<ul><li><b>Repeat one by hand.</b> Use a private browser window so nothing is saved yet, open the test’s Steps, and compare the card with Expected.</li>
<li><b>Suggest a change.</b> Name the ID, such as PL-12, and what you expected instead. IDs never change or get reused.</li>
<li><b>Edit or add one.</b> Functional tests (PL) are in docs/test-results/paste-cases.json: steps plus the expected card. Unit checks (PR) are in scripts/verify-paste-resolver.ts. New tests take the next number.</li>
<li><b>Rerun them all.</b> Follow docs/test-results/README.md. Each run is kept, so this page can show what failed before.</li></ul></section>
</main>
<dialog id="big" aria-labelledby="big-t"><div><h2 id="big-t"></h2><button id="big-x">Close</button></div><img id="big-i" alt=""></dialog>
<script>{
for(const c of document.querySelectorAll('.stack td'))c.dataset.l=c.closest('table').rows[0].cells[c.cellIndex].textContent;
const bs=[...document.querySelectorAll('nav button')];
for(const b of bs)b.onclick=()=>{const f=b.dataset.f;for(const x of bs)x.setAttribute('aria-pressed',x===b);
for(const r of document.querySelectorAll('tbody tr'))r.hidden=f!=='all'&&(f==='was'?r.dataset.was!=='fail':r.dataset.s!==f);
for(const t of document.querySelectorAll('table')){const e=![...t.tBodies[0].rows].some(r=>!r.hidden);t.hidden=e;if(t.previousElementSibling.tagName==='H3')t.previousElementSibling.hidden=e}
for(const s of document.querySelectorAll('section:not(.how)'))s.hidden=![...s.querySelectorAll('table')].some(t=>!t.hidden)};
const big=document.getElementById('big'),pic=document.getElementById('big-i');
for(const b of document.querySelectorAll('.shot'))b.onclick=()=>{const t=b.closest('tr').querySelector('b').textContent;
document.getElementById('big-t').textContent=b.dataset.id+' · '+t;pic.src=b.firstChild.src;pic.alt='The card shown for '+t;big.showModal();big.scrollTop=0};
document.getElementById('big-x').onclick=()=>big.close();
big.onclick=e=>{if(e.target===big||e.target===pic)big.close()};
}</script>
</body></html>
`;
}
