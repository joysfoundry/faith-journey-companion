// ACTS-204: run the paste resolver over JC's example URLs (Table 2 of session-02).
// Usage: npx tsx scripts/verify-paste-resolver.ts
import {
  collectionKindFromUrl,
  collectionRootOf,
  detectCategory,
  detectMedia,
  detectSourceType,
  detectVoiceKind,
  orgBrandName,
  pieceLabel,
  tagsFromUrl,
  detectPlatform,
  isSearchUrl,
} from "../src/lib/prayer/knowledge";
import {
  episodeTitle,
  parsePrimeVideoPage,
  streamingTitleParts,
} from "../src/lib/prayer/streaming";

const URLS = [
  "https://ascensionpress.com",
  "https://app.ascensionpress.com/podcasts/bible",
  "https://app.ascensionpress.com/podcasts/homily",
  "https://app.ascensionpress.com/study-plans/0dc5a1b2",
  "https://www.youtube.com/@AscensionPresents",
  "https://www.youtube.com/watch?v=6108EZAt-FA",
  "https://www.youtube.com/@anamunley",
  "https://www.youtube.com/watch?v=Q-D3YLXg710",
  "https://www.instagram.com/anamunley",
  "https://www.instagram.com/reel/DdCuExample/",
  "https://hallow.com",
  "https://hallow.com/prayers/1019175",
  "https://app.ascensionpress.com/podcasts/homily?episodeId=abc",
  "https://www.youtube.com/@hallow",
];

let fail = 0;
const expect = (cond: boolean, msg: string) => {
  if (!cond) {
    fail++;
    console.log(`  ✗ ${msg}`);
  }
};

for (const u of URLS) {
  const tier = detectSourceType(u);
  const root = collectionRootOf(u);
  const label =
    tier === "collection"
      ? `kind=${collectionKindFromUrl(u)}`
      : `type=${pieceLabel(detectCategory(u), {
          url: u,
          media: detectMedia(u),
          collectionKind: root ? collectionKindFromUrl(root) : undefined,
        })} media=${detectMedia(u)}`;
  console.log(
    `${u}\n  ${tier} · ${label} · from=${orgBrandName(u) ?? "(handle)"} (${detectVoiceKind(u)})`,
  );
}

// Gap 1: study plans are a program collection.
expect(
  detectSourceType("https://app.ascensionpress.com/study-plans/0dc5") === "collection",
  "study-plan → collection",
);
expect(
  collectionKindFromUrl("https://app.ascensionpress.com/study-plans/0dc5") === "program",
  "study-plan → program",
);
// Gap 2: YouTube org handles.
expect(
  orgBrandName("https://www.youtube.com/@AscensionPresents") === "Ascension Press",
  "@AscensionPresents → Ascension Press",
);
expect(
  detectVoiceKind("https://www.youtube.com/@AscensionPresents") === "organization",
  "@AscensionPresents → org",
);
expect(orgBrandName("https://www.youtube.com/@hallow") === "Hallow", "@hallow → Hallow");
expect(orgBrandName("https://www.youtube.com/@anamunley") === null, "@anamunley stays individual");
expect(orgBrandName("https://example.com/hallow") === null, "website path is not a handle");
// Gap 3: piece nouns.
expect(
  pieceLabel("post", { url: "https://www.youtube.com/watch?v=x" }) === "Video",
  "watch → Video",
);
expect(pieceLabel("post", { url: "https://www.instagram.com/reel/x/" }) === "Reel", "reel → Reel");
expect(
  pieceLabel("post", { url: "https://x.com/a", collectionKind: "podcast" }) === "Episode",
  "podcast child → Episode",
);
expect(
  pieceLabel("post", { url: "https://www.instagram.com/p/x/" }) === "Post",
  "IG photo stays Post",
);
expect(pieceLabel("book", {}) === "Book", "book unchanged");

// Hallow prayers: an audio Episode tagged Prayer; the bare site stays a collection.
const hallowPrayer = "https://hallow.com/prayers/1019175";
expect(detectSourceType(hallowPrayer) === "content", "hallow prayer → content");
expect(detectMedia(hallowPrayer) === "audio", "hallow prayer → audio");
expect(
  pieceLabel(detectCategory(hallowPrayer), { url: hallowPrayer, media: "audio" }) === "Episode",
  "hallow prayer → Episode",
);
expect(tagsFromUrl(hallowPrayer).join() === "Prayer", "hallow prayer → Prayer tag");
expect(detectMedia("https://hallow.com") === "text", "hallow.com root unchanged");
expect(tagsFromUrl("https://hallow.com").length === 0, "hallow.com root untagged");
expect(tagsFromUrl("https://www.youtube.com/watch?v=x").length === 0, "video untagged");

// Series model (JC 2026-12-11): Hallow collections are a Series; /es/ prefix ignored.
expect(
  detectSourceType("https://hallow.com/collections/2230/") === "collection",
  "hallow collection → series tier",
);
expect(
  collectionKindFromUrl("https://hallow.com/collections/2230") === "series",
  "hallow collection → Series kind",
);
expect(
  detectSourceType("https://hallow.com/es/prayers/11128715/") === "content",
  "/es/ episode → one item",
);
expect(
  tagsFromUrl("https://hallow.com/es/prayers/11128715/").join() === "Prayer",
  "/es/ episode → Prayer tag",
);
expect(detectSourceType("https://www.instagram.com/tv/abc/") === "content", "/tv/ is not a locale");
expect(
  collectionKindFromUrl("https://www.youtube.com/@anamunley") === "youtube",
  "YouTube → YouTube Channel",
);
expect(pieceLabel("post", { collectionKind: "series" }) === "Episode", "series child → Episode");
expect(pieceLabel("post", { collectionKind: "youtube" }) === "Video", "channel child → Video");
expect(pieceLabel("post", { collectionKind: "program" }) === "Lesson", "program child → Lesson");

// Prime Video (JC 2026-12-16). Real links from a Prime Video search; the page
// fixtures below copy the SHAPE of the real pages (title + embedded JSON), trimmed.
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

// 1. Where a series resides: a Prime Video search → nothing to save, paste a result.
expect(isSearchUrl(PV_SEARCH), "PV search → search page");
expect(detectPlatform(PV_SEARCH) === "primevideo", "PV search → Prime Video");
expect(!isSearchUrl(PV_SEASON) && !isSearchUrl(PV_MOVIE), "title pages aren't searches");
expect(isSearchUrl("https://www.youtube.com/results?search_query=rosary"), "YouTube search");
// 2. A series with no season in its title.
const s2 = streamingTitleParts("Watch The Chosen | Prime Video");
expect(s2.name === "The Chosen" && s2.season === undefined, "series w/o season → name only");
const p2 = parsePrimeVideoPage(seasonPage("Watch The Chosen | Prime Video"));
expect(
  p2?.type === "season" && p2.name === "The Chosen" && p2.season === undefined,
  "page w/o season → series",
);
// 3. A series from a specified season → Series "The Chosen", Season 1, episodes in order.
const p3 = parsePrimeVideoPage(seasonPage("Watch The Chosen - Season 1 | Prime Video"));
expect(
  p3?.type === "season" && p3.name === "The Chosen" && p3.season === 1,
  "season page → The Chosen S1",
);
expect(p3?.episodes.map((e) => e.number).join() === "1,2", "episodes de-duped + ordered");
expect(detectPlatform(PV_SEASON) === "primevideo", "season → Prime Video platform");
expect(collectionKindFromUrl(PV_SEASON) === "tv", "season → Movie or TV Series kind");
expect(detectCategory(PV_SEASON) !== "book", "PV title is never a Book");
expect(detectMedia(PV_SEASON) === "video", "PV → video");
// 4. An episode: same link as its season; picked from the season's list.
expect(episodeTitle(1, { number: 2, title: "Shabbat" }) === "S1 E2: Shabbat", "episode title");
expect(
  pieceLabel("post", { url: PV_SEASON, collectionKind: "tv" }) === "Episode",
  "PV episode → Episode",
);
// 5. A movie → One item, "Movie", from General.
const p5 = parsePrimeVideoPage(moviePage);
expect(p5?.type === "movie" && p5.name === "Elf" && p5.episodes.length === 0, "movie page → Elf");
expect(detectSourceType(PV_MOVIE) === "content", "movie → one item");
expect(pieceLabel("post", { url: PV_MOVIE }) === "Movie", "PV alone → Movie");
// Not Prime Video: an Amazon book stays a Book; a non-title page parses to null.
expect(detectCategory("https://www.amazon.com/dp/0062316095") === "book", "amazon book still Book");
expect(parsePrimeVideoPage("<title>Amazon.com</title>") === null, "episode ASIN page → null");

console.log(fail ? `\n${fail} FAILED` : "\nall checks pass");
process.exit(fail ? 1 : 0);
