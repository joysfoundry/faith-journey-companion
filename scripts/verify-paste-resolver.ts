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
} from "../src/lib/prayer/knowledge";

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

console.log(fail ? `\n${fail} FAILED` : "\nall checks pass");
process.exit(fail ? 1 : 0);
