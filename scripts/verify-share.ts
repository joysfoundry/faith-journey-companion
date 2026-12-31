/**
 * Checks that a follow-along link can never carry the sharer's private words (ACTS-169).
 *   npx tsx scripts/verify-share.ts
 */
import LZString from "lz-string";

import { generatePrayerSession } from "../src/lib/prayer/compiler";
import { createSeedDatabase } from "../src/lib/prayer/seed";
import {
  buildSharePayload,
  cleanEncodedShare,
  decodeShare,
  encodeShare,
  toShareItem,
} from "../src/lib/prayer/share";

let failed = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failed++;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What is really inside a link, read without the app's own filter. */
const raw = (encoded: string) => LZString.decompressFromEncodedURIComponent(encoded) ?? "";

const shareable = {
  decade: 1,
  heading: "Heading",
  presentation: "text",
  fruit: "Humility",
  scripture_text: "Verse",
  external_options: [{ label: "App", url: "https://example.com" }],
  segment_labels: ["Verse"],
};
const priv = {
  response: "PRIVATE reflection",
  reflection_id: "PRIVATE id",
  open_prayer: "PRIVATE prayer",
  saved_prayer_id: "PRIVATE saved",
  some_future_key: "PRIVATE future",
};
const item = { kind: "reflection" as const, title: "Reflect", body: "Prompt" };

const cleaned = toShareItem({ ...item, configuration: { ...shareable, ...priv } });
check("keeps every shareable field", same(cleaned.configuration, shareable));
check("drops private and unknown fields", !JSON.stringify(cleaned).includes("PRIVATE"));

// A link as it was made before the fix, with private words at every level.
const oldLink = LZString.compressToEncodedURIComponent(
  JSON.stringify({
    v: 1,
    cover: { title: "Lectio", date: "2026-09-01", purpose: "For peace", sender: "PRIVATE name" },
    items: [{ ...item, configuration: { ...shareable, ...priv }, note: "PRIVATE note" }],
    extra: "PRIVATE extra",
  }),
);
check("test link really holds private words", raw(oldLink).includes("PRIVATE"));

const opened = decodeShare(oldLink);
check(
  "opening an old link drops private words",
  !!opened && !JSON.stringify(opened).includes("PRIVATE"),
);
check(
  "opening an old link keeps the devotion",
  opened?.cover.title === "Lectio" &&
    opened.cover.purpose === "For peace" &&
    opened.items[0]?.body === "Prompt" &&
    same(opened.items[0]?.configuration, shareable),
);

const reencoded = cleanEncodedShare(oldLink);
check("server copy holds no private words", !!reencoded && !raw(reencoded).includes("PRIVATE"));
check("cleaning twice changes nothing", !!reencoded && cleanEncodedShare(reencoded) === reencoded);
check("a broken link is refused", cleanEncodedShare("garbage") === null);

// Every seeded devotion must come through the filter unchanged.
const db = createSeedDatabase();
const changed = db.templates.filter((template) => {
  const { session, items } = generatePrayerSession(db, template, {});
  const link = encodeShare(buildSharePayload(session, items));
  return cleanEncodedShare(link) !== link;
});
check(`all ${db.templates.length} seeded devotions share unchanged`, changed.length === 0);

console.log(failed ? `${failed} check(s) failed` : "All share checks passed");
process.exit(failed ? 1 : 0);
