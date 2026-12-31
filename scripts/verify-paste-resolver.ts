// The "Add to Vessels" suite (ACTS-204). How to run, revise or add a test:
// docs/test-results/README.md
//   npx tsx scripts/verify-paste-resolver.ts   unit checks (PR-…)
//   … --report          and rebuild the results page
//   … --live --report   and first record the run paste-live.mjs just did (PL-…)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  canonicalUrl,
  collectionKindFromUrl,
  detectCategory,
  detectMedia,
  detectPlatform,
  detectSourceType,
  detectVoiceKind,
  isSearchUrl,
  orgBrandName,
  pieceLabel,
  tagsFromUrl,
} from "../src/lib/prayer/knowledge";
import {
  episodeTitle,
  episodeUrl,
  isAscensionVideoShow,
  parsePrimeVideoPage,
  streamingTitleParts,
} from "../src/lib/prayer/streaming";
import {
  judge,
  latest,
  renderReport,
  type Card,
  type LiveCase,
  type RuleCheck,
  type Run,
  type Suite,
} from "./paste-report";

const checks: RuleCheck[] = [];
/** `id` is permanent: never renumber or reuse one; new checks take the next number.
 *  `input` is the link (or page/setting) under test; `actual` is the code's real output. */
function check(
  id: string,
  group: string,
  input: string,
  what: string,
  actual: unknown,
  expected: unknown,
) {
  const show = (v: unknown) => (typeof v === "string" ? v : (JSON.stringify(v) ?? "none"));
  const a = show(actual);
  const e = show(expected);
  if (checks.some((c) => c.id === id)) throw new Error(`duplicate id ${id}`);
  checks.push({ id, group, input, what, actual: a, expected: e, pass: a === e });
}

const tier = (u: string) => (detectSourceType(u) === "collection" ? "Series" : "One item");
const label = (u: string) => pieceLabel(detectCategory(u), { url: u, media: detectMedia(u) });

/* ---- Ascension ---- */
let g = "Ascension";
const ASC = "https://app.ascensionpress.com";
check(
  "PR-01",
  g,
  "https://ascensionpress.com",
  "Saves as",
  tier("https://ascensionpress.com"),
  "Series",
);
check(
  "PR-02",
  g,
  "https://ascensionpress.com",
  "Series type",
  collectionKindFromUrl("https://ascensionpress.com"),
  "other",
);
check(
  "PR-03",
  g,
  "https://ascensionpress.com",
  "From",
  orgBrandName("https://ascensionpress.com"),
  "Ascension Press",
);
check("PR-04", g, `${ASC}/podcasts/bible`, "Saves as", tier(`${ASC}/podcasts/bible`), "Series");
check(
  "PR-05",
  g,
  `${ASC}/podcasts/bible`,
  "Series type",
  collectionKindFromUrl(`${ASC}/podcasts/bible`),
  "podcast",
);
check("PR-06", g, `${ASC}/podcasts/homily`, "Saves as", tier(`${ASC}/podcasts/homily`), "Series");
const episode = `${ASC}/podcasts/homily?episodeId=abc`;
check("PR-07", g, episode, "Saves as", tier(episode), "One item");
check(
  "PR-08",
  g,
  episode,
  "Type",
  pieceLabel(detectCategory(episode), { url: episode, collectionKind: "podcast" }),
  "Episode",
);
const plan = `${ASC}/study-plans/0dc5`;
check("PR-09", g, plan, "Saves as", tier(plan), "Series");
check("PR-10", g, plan, "Series type", collectionKindFromUrl(plan), "program");

/* ---- YouTube ---- */
g = "YouTube";
const YT = "https://www.youtube.com";
check(
  "PR-11",
  g,
  `${YT}/@AscensionPresents`,
  "Saves as",
  tier(`${YT}/@AscensionPresents`),
  "Series",
);
check(
  "PR-12",
  g,
  `${YT}/@AscensionPresents`,
  "From",
  orgBrandName(`${YT}/@AscensionPresents`),
  "Ascension Press",
);
check(
  "PR-13",
  g,
  `${YT}/@AscensionPresents`,
  "From is a",
  detectVoiceKind(`${YT}/@AscensionPresents`),
  "organization",
);
check("PR-14", g, `${YT}/@hallow`, "From", orgBrandName(`${YT}/@hallow`), "Hallow");
check(
  "PR-15",
  g,
  `${YT}/@anamunley`,
  "Series type",
  collectionKindFromUrl(`${YT}/@anamunley`),
  "youtube",
);
check("PR-16", g, `${YT}/@anamunley`, "Known organization", orgBrandName(`${YT}/@anamunley`), null);
check(
  "PR-17",
  g,
  `${YT}/@anamunley`,
  "From is a",
  detectVoiceKind(`${YT}/@anamunley`),
  "individual",
);
check(
  "PR-18",
  g,
  `${YT}/watch?v=6108EZAt-FA`,
  "Saves as",
  tier(`${YT}/watch?v=6108EZAt-FA`),
  "One item",
);
check("PR-19", g, `${YT}/watch?v=6108EZAt-FA`, "Type", label(`${YT}/watch?v=6108EZAt-FA`), "Video");
check(
  "PR-20",
  g,
  `${YT}/watch?v=Q-D3YLXg710`,
  "Saves as",
  tier(`${YT}/watch?v=Q-D3YLXg710`),
  "One item",
);
check("PR-21", g, `${YT}/watch?v=Q-D3YLXg710`, "Type", label(`${YT}/watch?v=Q-D3YLXg710`), "Video");
check("PR-22", g, `${YT}/watch?v=x`, "Tags", tagsFromUrl(`${YT}/watch?v=x`), []);
const ytSearch = `${YT}/results?search_query=rosary`;
check("PR-23", g, ytSearch, "Is a search page", isSearchUrl(ytSearch), true);

/* ---- Instagram ---- */
g = "Instagram";
const IG = "https://www.instagram.com";
check("PR-24", g, `${IG}/anamunley`, "Saves as", tier(`${IG}/anamunley`), "Series");
check(
  "PR-25",
  g,
  `${IG}/anamunley`,
  "Series type",
  collectionKindFromUrl(`${IG}/anamunley`),
  "social",
);
check(
  "PR-26",
  g,
  `${IG}/reel/DdCuExample/`,
  "Saves as",
  tier(`${IG}/reel/DdCuExample/`),
  "One item",
);
check("PR-27", g, `${IG}/reel/DdCuExample/`, "Type", label(`${IG}/reel/DdCuExample/`), "Reel");
check("PR-28", g, `${IG}/p/x/`, "Type", label(`${IG}/p/x/`), "Post");
check(
  "PR-29",
  g,
  `${IG}/tv/abc/`,
  "Saves as (/tv/ isn't a language)",
  tier(`${IG}/tv/abc/`),
  "One item",
);

/* ---- Hallow ---- */
g = "Hallow";
const HA = "https://hallow.com";
check("PR-30", g, HA, "Saves as", tier(HA), "Series");
check("PR-31", g, HA, "From", orgBrandName(HA), "Hallow");
check("PR-32", g, HA, "Format", detectMedia(HA), "text");
check("PR-33", g, HA, "Tags", tagsFromUrl(HA), []);
const prayer = `${HA}/prayers/1019175`;
check("PR-34", g, prayer, "Saves as", tier(prayer), "One item");
check("PR-35", g, prayer, "Type", label(prayer), "Episode");
check("PR-36", g, prayer, "Format", detectMedia(prayer), "audio");
check("PR-37", g, prayer, "Tags", tagsFromUrl(prayer), ["Prayer"]);
check("PR-38", g, `${HA}/collections/2230/`, "Saves as", tier(`${HA}/collections/2230/`), "Series");
check(
  "PR-39",
  g,
  `${HA}/collections/2230/`,
  "Series type",
  collectionKindFromUrl(`${HA}/collections/2230/`),
  "series",
);
const esPrayer = `${HA}/es/prayers/11128715/`;
check("PR-40", g, esPrayer, "Saves as", tier(esPrayer), "One item");
check("PR-41", g, esPrayer, "Tags", tagsFromUrl(esPrayer), ["Prayer"]);
const menu = `${HA}/pages/12/`;
check("PR-73", g, menu, "Saves as", tier(menu), "Series");
check("PR-74", g, menu, "Series type", collectionKindFromUrl(menu), "other");
check("PR-75", g, menu, "Format", detectMedia(menu), "text");
check("PR-76", g, `${HA}/es/pages/12`, "Saves as", tier(`${HA}/es/pages/12`), "Series");

/* ---- Prime Video: page samples copy the SHAPE of real pages, trimmed ---- */
g = "Prime Video";
const PV_SEARCH =
  "https://www.amazon.com/s/ref=nb_sb_noss_1?url=search-alias%3Dinstant-video&field-keywords=chosen&crid=13Y4I3UHEMF2M&sprefix=chosen%2Cinstant-video%2C261";
const PV_SEASON = "https://www.amazon.com/gp/video/detail/B0H2JLWW81?ref_=atv_dp_season_select_s1";
const PV_MOVIE =
  "https://www.amazon.com/gp/video/detail/B09PQDYN2R?jic=16%7CCgNhbGwSA2FsbA%3D%3D&ref_=atv_mv_hom_c_3N84Xx_HSdc0f56_1_1";
const ep = (asin: string, title: string, n: number) =>
  `"${asin}":{"title":"${title}","synopsis":"…","duration":2388,"episodeNumber":${n},"runtime":"40min","titleType":"episode"},`;
const seasonPage = (title: string) =>
  `<title>${title}</title><script>{"B0H2JLWW81":{"title":"The Chosen - Season 1","titleType":"season"},` +
  ep("B0F89FP2NM", "Shabbat", 2) +
  ep("B0AAAAAAA1", "I Have Called You By Name", 1) +
  ep("B0F89FP2NM", "Shabbat", 2) + // repeated in the page — listed once
  `}</script>`;
const moviePage = `<title>Watch Elf | Prime Video</title><script>{"B09PQDYN2R":{"title":"Elf","titleType":"movie"}}</script>`;
const pageOf = (html: string) => {
  const p = parsePrimeVideoPage(html);
  return p ? `${p.type}: ${p.name}${p.season ? `, season ${p.season}` : ""}` : "not a title page";
};
check("PR-42", g, PV_SEARCH, "Is a search page", isSearchUrl(PV_SEARCH), true);
check("PR-43", g, PV_SEARCH, "Platform", detectPlatform(PV_SEARCH), "primevideo");
check("PR-44", g, PV_SEASON, "Is a search page", isSearchUrl(PV_SEASON), false);
check("PR-45", g, PV_SEASON, "Platform", detectPlatform(PV_SEASON), "primevideo");
check("PR-46", g, PV_SEASON, "Series type", collectionKindFromUrl(PV_SEASON), "tv");
check("PR-47", g, PV_SEASON, "Format", detectMedia(PV_SEASON), "video");
check(
  "PR-48",
  g,
  PV_SEASON,
  "Type of an episode in it",
  pieceLabel(detectCategory(PV_SEASON), { url: PV_SEASON, collectionKind: "tv" }),
  "Episode",
);
check(
  "PR-49",
  g,
  PV_SEASON,
  "Link saved without tracking",
  canonicalUrl(PV_SEASON),
  "https://www.amazon.com/gp/video/detail/B0H2JLWW81",
);
check("PR-50", g, PV_MOVIE, "Is a search page", isSearchUrl(PV_MOVIE), false);
check("PR-51", g, PV_MOVIE, "Saves as", tier(PV_MOVIE), "One item");
check("PR-52", g, PV_MOVIE, "Type", label(PV_MOVIE), "Movie");
check(
  "PR-53",
  g,
  PV_MOVIE,
  "Link saved without tracking",
  canonicalUrl(PV_MOVIE),
  "https://www.amazon.com/gp/video/detail/B09PQDYN2R",
);
check(
  "PR-54",
  g,
  'Title "Watch The Chosen | Prime Video"',
  "Series name",
  streamingTitleParts("Watch The Chosen | Prime Video").name,
  "The Chosen",
);
check(
  "PR-55",
  g,
  "Sample page: series, no season named",
  "Reads page as",
  pageOf(seasonPage("Watch The Chosen | Prime Video")),
  "season: The Chosen",
);
const s1 = seasonPage("Watch The Chosen - Season 1 | Prime Video");
check(
  "PR-56",
  g,
  "Sample page: season 1",
  "Reads page as",
  pageOf(s1),
  "season: The Chosen, season 1",
);
check(
  "PR-57",
  g,
  "Sample page: season 1",
  "Episodes, in order, no repeats",
  parsePrimeVideoPage(s1)?.episodes.map((e) => e.number),
  [1, 2],
);
check("PR-58", g, "Sample page: movie", "Reads page as", pageOf(moviePage), "movie: Elf");
check(
  "PR-59",
  g,
  "Sample page: Amazon's blank page",
  "Reads page as",
  pageOf("<title>Amazon.com</title>"),
  "not a title page",
);
check(
  "PR-60",
  g,
  "Season 1, episode 2",
  "Saved title",
  episodeTitle(1, { number: 2, title: "Shabbat" }),
  "S1 E2: Shabbat",
);

/* ---- Everything else ---- */
g = "Other";
const book = "https://www.amazon.com/dp/0062316095";
check("PR-61", g, book, "Type", label(book), "Book");
check(
  "PR-62",
  g,
  "https://example.com/hallow",
  "Known organization",
  orgBrandName("https://example.com/hallow"),
  null,
);
check(
  "PR-63",
  g,
  "An item in a Podcast",
  "Type",
  pieceLabel("post", { collectionKind: "podcast" }),
  "Episode",
);
check(
  "PR-64",
  g,
  "An item in a Series",
  "Type",
  pieceLabel("post", { collectionKind: "series" }),
  "Episode",
);
check(
  "PR-65",
  g,
  "An item in a YouTube Channel",
  "Type",
  pieceLabel("post", { collectionKind: "youtube" }),
  "Video",
);
check(
  "PR-66",
  g,
  "An item in a Program",
  "Type",
  pieceLabel("post", { collectionKind: "program" }),
  "Lesson",
);

/* ---- Added 2026-12-30 with the fixes for PL-03 and PL-23 ---- */
g = "Prime Video";
const linkedPage = (asin: string) =>
  parsePrimeVideoPage(s1, `https://www.amazon.com/gp/video/detail/${asin}`)?.pasted?.title ??
  "none";
check(
  "PR-67",
  g,
  "Sample page: opened from episode 2's own link",
  "Episode it finds",
  linkedPage("B0F89FP2NM"),
  "Shabbat",
);
check(
  "PR-68",
  g,
  "Sample page: opened from the season's link",
  "Episode it finds",
  linkedPage("B0H2JLWW81"),
  "none",
);
check(
  "PR-69",
  g,
  "Season 1, episode 2",
  "Episode's own link",
  episodeUrl(PV_SEASON, { number: 2, title: "Shabbat", asin: "B0F89FP2NM" }),
  "https://www.amazon.com/gp/video/detail/B0F89FP2NM",
);
g = "Ascension";
const showPage = `{"id":"1","type":"bible","audioURL":"https://x/a"},{"id":"2","type":"homily","audioURL":"https://x/b","videoURL":"https://x/c"}`;
check(
  "PR-70",
  g,
  "Sample page: homilies, episodes have video",
  "Is a video series",
  isAscensionVideoShow(showPage, `${ASC}/podcasts/homily`),
  true,
);
check(
  "PR-71",
  g,
  "Sample page: Bible in a Year, audio only",
  "Is a video series",
  isAscensionVideoShow(showPage, `${ASC}/podcasts/bible`),
  false,
);
g = "Instagram";
const reel = "https://www.instagram.com/reel/De3KSoENIKI/?cnvx=abc";
check(
  "PR-72",
  g,
  reel,
  "Saves link without the share code",
  canonicalUrl(reel),
  "https://www.instagram.com/reel/De3KSoENIKI",
);

const failed = checks.filter((c) => !c.pass);
for (const c of failed)
  console.log(`✗ ${c.id} ${c.input}\n    ${c.what}: expected ${c.expected}, got ${c.actual}`);
console.log(`rule checks: ${checks.length - failed.length} of ${checks.length} pass`);

const dir = new URL("../docs/test-results/", import.meta.url);
const read = <T>(f: string | URL) => JSON.parse(readFileSync(f, "utf8")) as T;
const runsFile = new URL("paste-runs.json", dir);
const cases = read<LiveCase[]>(new URL("paste-cases.json", dir));
const runs = read<Run[]>(runsFile);
if (process.argv.includes("--live")) {
  const raw = read<{ code: string; cards: Record<string, Card> }>(
    new URL("live-results.json", dir),
  );
  runs.push({
    run: (runs.at(-1)?.run ?? 0) + 1,
    date: new Date().toLocaleDateString("en-US", { dateStyle: "long" }),
    code: raw.code,
    // Only the tests that ran: the page keeps each other test's own latest result.
    live: Object.fromEntries(
      cases.filter((c) => raw.cards[c.id]).map((c) => [c.id, judge(c, raw.cards[c.id])] as const),
    ),
    rules: {},
  });
}
const now = runs.at(-1);
if (now && process.argv.includes("--report")) {
  now.rules = Object.fromEntries(checks.map((c) => [c.id, c.pass ? "pass" : "fail"]));
  writeFileSync(runsFile, `${JSON.stringify(runs, null, 2)}\n`);
  writeFileSync(
    new URL("paste-link-tests.html", dir),
    renderReport(
      read<Suite>(new URL("suite.json", dir)),
      checks,
      cases,
      runs,
      new Set(cases.map((c) => c.id).filter((id) => existsSync(new URL(`shots/${id}.webp`, dir)))),
    ),
  );
  for (const c of cases) {
    const r = latest(runs, c.id);
    if (r.status !== "pass") console.log(`${r.status} ${c.id} ${c.test}: ${r.actual}`);
  }
  const n = (s: string) => cases.filter((c) => latest(runs, c.id).status === s).length;
  console.log(
    `run ${now.run} (${Object.keys(now.live).length} live); latest of each: ${n("pass")} pass, ${n("fail")} fail, ${n("decide")} to decide, ${n("untested")} not tested`,
  );
}
process.exit(failed.length ? 1 : 0);
