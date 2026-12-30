// Runs the live paste tests (PL-…) inside the open app, in the browser.
// Steps: docs/test-results/README.md. Playwright can later follow the same cases file.
// Saves two test series (Hallowed Be Thy Day, The Chosen) — use a private window.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const card = () =>
  [...document.querySelectorAll("section")].find((s) => s.textContent.includes("Paste a link"));
const button = (re) =>
  [...card().querySelectorAll("button")].find((b) => re.test(b.textContent.trim()));
const field = (label) => card().querySelector(`[aria-label="${label}"]`);
const chosen = (label) => field(label)?.selectedOptions?.[0]?.text;
const set = (el, value) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
};

async function lookUp() {
  button(/^Look up$/).click();
  await wait(150);
  for (let i = 0; i < 150 && !(button(/^Look up$/) && button(/^(Cancel|Clear)$/)); i++)
    await wait(200);
  await wait(200);
}

const actions = {
  async paste(link) {
    button(/^(Cancel|Clear)$/)?.click();
    await wait(150);
    set(card().querySelector("input"), link);
    await wait(100);
    await lookUp();
  },
  lookup: lookUp,
  async switch(to) {
    [...card().querySelectorAll("[role=radio]")].find((r) => r.textContent === to).click();
  },
  async episode(n) {
    set(field("Episode"), String(n));
  },
  /** Already saved by an earlier test → nothing to do. */
  async save() {
    const b = button(/^(Add series|Save to library)$/);
    if (!b.disabled) b.click();
    await wait(500);
  },
};

/** What the card shows, in the words a person sees. */
export function readCard() {
  const c = card();
  const text = c.innerText;
  const tier = c.querySelector('[role=radio][aria-checked="true"]')?.textContent;
  const save = button(/^(Add series|Save to library)$/);
  const canSave = Boolean(save && !save.disabled);
  if (!tier && /didn't open that page/.test(text))
    return { card: "Could not read message", canSave };
  if (!tier)
    return { card: /search results page/.test(text) ? "Search page message" : text, canSave };
  const from =
    text.match(/(?:Adding|Saving) to (.+?)(?: change| —|\n|$)/)?.[1] ??
    field("Attribute to a Vessel")?.value;
  if (tier === "Series")
    return {
      card: tier,
      name: field("Collection name").value,
      kind: chosen("Collection kind"),
      from,
      canSave,
    };
  const partOf = field("Part of a series").value;
  return {
    card: tier,
    name: field("Title").value,
    type: chosen("Type"),
    format: chosen("Format"),
    from,
    partOf,
    ...(partOf ? { partOfIs: field("New series URL") ? "new" : "already saved" } : {}),
    tags: [...c.querySelectorAll('[aria-label^="Remove tag "]')].map((b) =>
      b.getAttribute("aria-label").slice(11),
    ),
    link: text.match(/saving (https?:\S+)/i)?.[1],
    canSave,
  };
}

/** Run every case (or just the ids given); returns { "PL-01": what the card showed }. */
export async function run(ids) {
  const cases = await (await fetch("/docs/test-results/paste-cases.json")).json();
  const cards = {};
  // Tests that save go last, so the others start with nothing saved.
  const saves = (c) => c.steps.some((s) => s.save);
  for (const c of [...cases].sort((a, b) => saves(a) - saves(b))) {
    if (c.needs || (ids && !ids.includes(c.id))) continue;
    try {
      for (const step of c.steps) {
        const [name, value] = Object.entries(step)[0];
        await actions[name](value);
        await wait(250);
      }
      cards[c.id] = readCard();
    } catch (e) {
      cards[c.id] = { card: `The test stopped: ${e.message}` };
    }
  }
  button(/^(Cancel|Clear)$/)?.click();
  return cards;
}
