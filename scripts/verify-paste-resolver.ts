// ACTS-204: the paste-a-link test suite.
//   npx tsx scripts/verify-paste-resolver.ts            run the rule checks
//   npx tsx scripts/verify-paste-resolver.ts --report   …and rebuild the results page
// Rule checks run here, offline. Live results (real links pasted into the running
// app) are recorded by hand in docs/test-results/paste-live.json; the report shows
// both. Only rule checks set the exit code.
import { readFileSync, writeFileSync } from "node:fs";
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
  parsePrimeVideoPage,
  streamingTitleParts,
} from "../src/lib/prayer/streaming";
import { renderReport, type LiveFile, type RuleCheck } from "./paste-report";

const checks: RuleCheck[] = [];
/** `input` is the link (or page/setting) under test; `actual` is the code's real output. */
function check(group: string, input: string, what: string, actual: unknown, expected: unknown) {
  const show = (v: unknown) => (typeof v === "string" ? v : (JSON.stringify(v) ?? "none"));
  const a = show(actual);
  const e = show(expected);
  checks.push({ group, input, what, actual: a, expected: e, pass: a === e });
}

const tier = (u: string) => (detectSourceType(u) === "collection" ? "Series" : "One item");
const label = (u: string) => pieceLabel(detectCategory(u), { url: u, media: detectMedia(u) });

/* ---- Ascension ---- */
let g = "Ascension";
const ASC = "https://app.ascensionpress.com";
check(g, "https://ascensionpress.com", "Saves as", tier("https://ascensionpress.com"), "Series");
check(
  g,
  "https://ascensionpress.com",
  "Series type",
  collectionKindFromUrl("https://ascensionpress.com"),
  "other",
);
check(
  g,
  "https://ascensionpress.com",
  "From",
  orgBrandName("https://ascensionpress.com"),
  "Ascension Press",
);
check(g, `${ASC}/podcasts/bible`, "Saves as", tier(`${ASC}/podcasts/bible`), "Series");
check(
  g,
  `${ASC}/podcasts/bible`,
  "Series type",
  collectionKindFromUrl(`${ASC}/podcasts/bible`),
  "podcast",
);
check(g, `${ASC}/podcasts/homily`, "Saves as", tier(`${ASC}/podcasts/homily`), "Series");
const episode = `${ASC}/podcasts/homily?episodeId=abc`;
check(g, episode, "Saves as", tier(episode), "One item");
check(
  g,
  episode,
  "Type",
  pieceLabel(detectCategory(episode), { url: episode, collectionKind: "podcast" }),
  "Episode",
);
const plan = `${ASC}/study-plans/0dc5`;
check(g, plan, "Saves as", tier(plan), "Series");
check(g, plan, "Series type", collectionKindFromUrl(plan), "program");

/* ---- YouTube ---- */
g = "YouTube";
const YT = "https://www.youtube.com";
check(g, `${YT}/@AscensionPresents`, "Saves as", tier(`${YT}/@AscensionPresents`), "Series");
check(
  g,
  `${YT}/@AscensionPresents`,
  "From",
  orgBrandName(`${YT}/@AscensionPresents`),
  "Ascension Press",
);
check(
  g,
  `${YT}/@AscensionPresents`,
  "From is a",
  detectVoiceKind(`${YT}/@AscensionPresents`),
  "organization",
);
check(g, `${YT}/@hallow`, "From", orgBrandName(`${YT}/@hallow`), "Hallow");
check(g, `${YT}/@anamunley`, "Series type", collectionKindFromUrl(`${YT}/@anamunley`), "youtube");
check(g, `${YT}/@anamunley`, "Known organization", orgBrandName(`${YT}/@anamunley`), null);
check(g, `${YT}/@anamunley`, "From is a", detectVoiceKind(`${YT}/@anamunley`), "individual");
for (const id of ["6108EZAt-FA", "Q-D3YLXg710"]) {
  const u = `${YT}/watch?v=${id}`;
  check(g, u, "Saves as", tier(u), "One item");
  check(g, u, "Type", label(u), "Video");
}
check(g, `${YT}/watch?v=x`, "Tags", tagsFromUrl(`${YT}/watch?v=x`), []);
const ytSearch = `${YT}/results?search_query=rosary`;
check(g, ytSearch, "Is a search page", isSearchUrl(ytSearch), true);

/* ---- Instagram ---- */
g = "Instagram";
const IG = "https://www.instagram.com";
check(g, `${IG}/anamunley`, "Saves as", tier(`${IG}/anamunley`), "Series");
check(g, `${IG}/anamunley`, "Series type", collectionKindFromUrl(`${IG}/anamunley`), "social");
check(g, `${IG}/reel/DdCuExample/`, "Saves as", tier(`${IG}/reel/DdCuExample/`), "One item");
check(g, `${IG}/reel/DdCuExample/`, "Type", label(`${IG}/reel/DdCuExample/`), "Reel");
check(g, `${IG}/p/x/`, "Type", label(`${IG}/p/x/`), "Post");
check(g, `${IG}/tv/abc/`, "Saves as (/tv/ isn't a language)", tier(`${IG}/tv/abc/`), "One item");

/* ---- Hallow ---- */
g = "Hallow";
const HA = "https://hallow.com";
check(g, HA, "Saves as", tier(HA), "Series");
check(g, HA, "From", orgBrandName(HA), "Hallow");
check(g, HA, "Format", detectMedia(HA), "text");
check(g, HA, "Tags", tagsFromUrl(HA), []);
const prayer = `${HA}/prayers/1019175`;
check(g, prayer, "Saves as", tier(prayer), "One item");
check(g, prayer, "Type", label(prayer), "Episode");
check(g, prayer, "Format", detectMedia(prayer), "audio");
check(g, prayer, "Tags", tagsFromUrl(prayer), ["Prayer"]);
check(g, `${HA}/collections/2230/`, "Saves as", tier(`${HA}/collections/2230/`), "Series");
check(
  g,
  `${HA}/collections/2230/`,
  "Series type",
  collectionKindFromUrl(`${HA}/collections/2230/`),
  "series",
);
const esPrayer = `${HA}/es/prayers/11128715/`;
check(g, esPrayer, "Saves as", tier(esPrayer), "One item");
check(g, esPrayer, "Tags", tagsFromUrl(esPrayer), ["Prayer"]);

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
check(g, PV_SEARCH, "Is a search page", isSearchUrl(PV_SEARCH), true);
check(g, PV_SEARCH, "Platform", detectPlatform(PV_SEARCH), "primevideo");
check(g, PV_SEASON, "Is a search page", isSearchUrl(PV_SEASON), false);
check(g, PV_SEASON, "Platform", detectPlatform(PV_SEASON), "primevideo");
check(g, PV_SEASON, "Series type", collectionKindFromUrl(PV_SEASON), "tv");
check(g, PV_SEASON, "Format", detectMedia(PV_SEASON), "video");
check(
  g,
  PV_SEASON,
  "Type of an episode in it",
  pieceLabel(detectCategory(PV_SEASON), { url: PV_SEASON, collectionKind: "tv" }),
  "Episode",
);
check(
  g,
  PV_SEASON,
  "Link saved without tracking",
  canonicalUrl(PV_SEASON),
  "https://www.amazon.com/gp/video/detail/B0H2JLWW81",
);
check(g, PV_MOVIE, "Is a search page", isSearchUrl(PV_MOVIE), false);
check(g, PV_MOVIE, "Saves as", tier(PV_MOVIE), "One item");
check(g, PV_MOVIE, "Type", label(PV_MOVIE), "Movie");
check(
  g,
  PV_MOVIE,
  "Link saved without tracking",
  canonicalUrl(PV_MOVIE),
  "https://www.amazon.com/gp/video/detail/B09PQDYN2R",
);
check(
  g,
  'Title "Watch The Chosen | Prime Video"',
  "Series name",
  streamingTitleParts("Watch The Chosen | Prime Video").name,
  "The Chosen",
);
check(
  g,
  "Sample page: series, no season named",
  "Reads page as",
  pageOf(seasonPage("Watch The Chosen | Prime Video")),
  "season: The Chosen",
);
const s1 = seasonPage("Watch The Chosen - Season 1 | Prime Video");
check(g, "Sample page: season 1", "Reads page as", pageOf(s1), "season: The Chosen, season 1");
check(
  g,
  "Sample page: season 1",
  "Episodes, in order, no repeats",
  parsePrimeVideoPage(s1)?.episodes.map((e) => e.number),
  [1, 2],
);
check(g, "Sample page: movie", "Reads page as", pageOf(moviePage), "movie: Elf");
check(
  g,
  "Sample page: Amazon's blank page",
  "Reads page as",
  pageOf("<title>Amazon.com</title>"),
  "not a title page",
);
check(
  g,
  "Season 1, episode 2",
  "Saved title",
  episodeTitle(1, { number: 2, title: "Shabbat" }),
  "S1 E2: Shabbat",
);

/* ---- Everything else ---- */
g = "Other";
const book = "https://www.amazon.com/dp/0062316095";
check(g, book, "Type", label(book), "Book");
check(
  g,
  "https://example.com/hallow",
  "Known organization",
  orgBrandName("https://example.com/hallow"),
  null,
);
check(
  g,
  "An item in a Podcast",
  "Type",
  pieceLabel("post", { collectionKind: "podcast" }),
  "Episode",
);
check(
  g,
  "An item in a Series",
  "Type",
  pieceLabel("post", { collectionKind: "series" }),
  "Episode",
);
check(
  g,
  "An item in a YouTube Channel",
  "Type",
  pieceLabel("post", { collectionKind: "youtube" }),
  "Video",
);
check(
  g,
  "An item in a Program",
  "Type",
  pieceLabel("post", { collectionKind: "program" }),
  "Lesson",
);

const failed = checks.filter((c) => !c.pass);
for (const c of failed)
  console.log(`✗ ${c.input}\n    ${c.what}: expected ${c.expected}, got ${c.actual}`);
console.log(`rule checks: ${checks.length - failed.length} of ${checks.length} pass`);

if (process.argv.includes("--report")) {
  const dir = new URL("../docs/test-results/", import.meta.url);
  const live = JSON.parse(readFileSync(new URL("paste-live.json", dir), "utf8")) as LiveFile;
  writeFileSync(new URL("paste-link-tests.html", dir), renderReport(checks, live, new Date()));
  const n = (s: string) => live.rows.filter((r) => r.status === s).length;
  console.log(
    `live (${live.ran}): ${n("pass")} pass, ${n("fail")} fail, ${n("decide")} to decide, ${n("untested")} not tested`,
  );
  console.log("wrote docs/test-results/paste-link-tests.html");
}
process.exit(failed.length ? 1 : 0);
