/**
 * Local persistence layer. Shaped like a repository so it can be swapped for
 * Supabase queries without touching UI or domain logic.
 */
import { createContext, useContext } from "react";
import type {
  AppSettings,
  Database,
  HowTo,
  ID,
  ImportDraft,
  Intention,
  KnowledgeCategory,
  KnowledgeItem,
  KnowledgeStatus,
  MassExperience,
  Collection,
  CollectionKind,
  CollectionPlatform,
  KnowledgeLink,
  MediaFormat,
  LinkPlatform,
  MysteryContent,
  Prayer,
  PrayerSession,
  PrayerTemplate,
  PrayerVersion,
  QuoteKind,
  QuoteTouch,
  Reflection,
  SessionContext,
  SessionItem,
  SessionPlan,
  Source,
  TemplateItem,
  Voice,
  VoiceKind,
} from "./types";
import { RECURRENCE_ONCE, type Recurrence } from "./types";
import {
  BIBLE_TRANSLATIONS,
  DEFAULT_TRANSLATION,
  normalizeReference,
  shownBibleVersionIds,
  type BibleTranslation,
} from "@/lib/bible/apps";
import {
  CARO_ROSARY_SEED_UPDATE,
  createSeedDatabase,
  HAIL_HOLY_QUEEN_BEFORE_208,
  LECTIO_TEMPLATE_ID,
} from "./seed";
import { detectRepetitionCount, stripRepetition } from "./importer";
import {
  completeSessionItem,
  defaultContext,
  generatePrayerSession,
  newId,
  nextOccurrence,
  todayISO,
  uncompleteSessionItem,
} from "./compiler";

export const STORAGE_KEY = "prayer-companion-db-v41";

/**
 * Migrate a legacy string recurrence ("daily"/"custom"/…) to the structured
 * calendar model. Objects pass through untouched. Used when loading old data.
 */
function migrateRecurrence(value: unknown): Recurrence {
  if (value && typeof value === "object" && "freq" in (value as Record<string, unknown>)) {
    const r = value as Recurrence;
    return { freq: r.freq, interval: r.interval ?? 1, count: r.count, until: r.until };
  }
  switch (value) {
    case "daily":
      return { freq: "daily", interval: 1 };
    case "weekly":
      return { freq: "weekly", interval: 1 };
    case "monthly":
      return { freq: "monthly", interval: 1 };
    default: // "none" | "custom" | undefined
      return { ...RECURRENCE_ONCE };
  }
}

/** Variant group a prayer belongs to. Standalone prayers are their own group. */
export function variantGroupId(prayer: Prayer): ID {
  return prayer.variant_group_id ?? prayer.id;
}

/** All wordings of the same prayer, default first, then alphabetical by label. */
export function variantsOf(db: Database, prayer: Prayer): Prayer[] {
  const group = variantGroupId(prayer);
  return db.prayers
    .filter((p) => variantGroupId(p) === group)
    .sort(
      (a, b) =>
        Number(Boolean(b.is_default_variant)) - Number(Boolean(a.is_default_variant)) ||
        (a.variant_label ?? "").localeCompare(b.variant_label ?? ""),
    );
}

/**
 * Backfills the variant model and splits legacy multi-version prayers so each
 * wording is its own record. Safe to run on every load.
 */
export function normalizeVariants(db: Database): Database {
  const prayers: Prayer[] = [];
  const versions = [...db.prayer_versions];

  for (const prayer of db.prayers) {
    const group = variantGroupId(prayer);
    const own = versions.filter((v) => v.prayer_id === prayer.id);
    const primary = own.find((v) => v.id === prayer.default_version_id) ?? own[0];
    prayers.push({
      ...prayer,
      variant_group_id: group,
      variant_label: prayer.variant_label ?? primary?.label ?? "Traditional",
      is_default_variant: prayer.is_default_variant ?? true,
      ...(primary ? { default_version_id: primary.id } : {}),
    });

    // Legacy shape: extra versions on one prayer become sibling records.
    for (const extra of own.filter((v) => v.id !== primary?.id)) {
      const cloneId = `${prayer.id}--${extra.id}`;
      if (db.prayers.some((p) => p.id === cloneId)) continue;
      prayers.push({
        ...prayer,
        id: cloneId,
        variant_group_id: group,
        variant_label: extra.label,
        is_default_variant: false,
        favorite: false,
        default_version_id: extra.id,
      });
      const index = versions.findIndex((v) => v.id === extra.id);
      if (index >= 0) versions[index] = { ...extra, prayer_id: cloneId };
    }
  }

  // Guarantee exactly one default per group.
  const seen = new Set<ID>();
  const withDefaults = prayers.map((p) => {
    const group = variantGroupId(p);
    if (p.is_default_variant && !seen.has(group)) {
      seen.add(group);
      return p;
    }
    return { ...p, is_default_variant: false };
  });
  for (const group of new Set(withDefaults.map(variantGroupId))) {
    if (seen.has(group)) continue;
    const first = withDefaults.find((p) => variantGroupId(p) === group);
    if (first) first.is_default_variant = true;
  }

  // Migrate stored plans to the structured recurrence model and anchor the
  // series (starts_on) so "Day N of M" has a fixed reference. Idempotent.
  const todayStr = todayISO();
  const session_plans = (db.session_plans ?? []).map((plan) => {
    const recurrence = migrateRecurrence((plan as { recurrence?: unknown }).recurrence);
    const next = {
      ...plan,
      recurrence,
      ...(plan.starts_on ? {} : plan.date ? { starts_on: plan.date } : {}),
    };
    // An endless daily plan is due every day. `date` only advances on finish
    // (one step at a time), so a missed day — or a seeded plan anchored at
    // SEED_EPOCH — leaves it in the past and it drops off Home (which shows
    // `date === today`). Roll an overdue endless-daily plan up to today.
    // Bounded series (count/until) and other frequencies are left untouched.
    if (
      recurrence.freq === "daily" &&
      recurrence.interval === 1 &&
      recurrence.count == null &&
      recurrence.until == null &&
      next.date != null &&
      next.date < todayStr
    ) {
      next.date = todayStr;
    }
    return next;
  });

  // Knowledge library: migrate the store onto the three-level model
  // (Voice → Collection → Content). Legacy `person`/`resource` knowledge_items
  // become Voices; the rest stay Content (with `author_id` → `voice_id` and
  // `url` folded into `links`). Also handles legacy `learning_items`. Idempotent.
  const legacy = (db as { learning_items?: unknown }).learning_items;
  const rawKnowledge = Array.isArray(db.knowledge_items)
    ? db.knowledge_items
    : Array.isArray(legacy)
      ? (legacy as unknown[])
      : [];
  const rawVoices = Array.isArray(db.voices) ? db.voices : [];

  const voices: Voice[] = rawVoices.map((v) =>
    normalizeVoice(v as unknown as Record<string, unknown>),
  );
  const knowledge_items: KnowledgeItem[] = [];
  for (const raw of rawKnowledge) {
    const rec = raw as Record<string, unknown>;
    const cat = (typeof rec["category"] === "string" ? rec["category"] : "") as string;
    if (cat === "person" || cat === "resource") {
      voices.push(voiceFromLegacyItem(rec));
    } else {
      knowledge_items.push(normalizeContent(rec));
    }
  }

  // ACTS-183: the Bible is a book in the library, modeled one-per-translation
  // ("Bible — NABRE", …) plus a version-less "Bible" for Unknown. Ensure all exist
  // (idempotent — no STORAGE_KEY bump, no reset), then link any scripture quote not
  // yet tied to a source to the reader's Settings translation (default), so each
  // version's page lists its saved verses ("Quotes from this"). Per-book grouping
  // (by citation, in the Voices view) is independent and unaffected.
  const ensureBook = (id: string, title: string, links?: KnowledgeLink[]) => {
    if (!knowledge_items.some((i) => i.id === id)) {
      // No default reading status (ACTS-189): a Bible is dipped into, not read
      // start-to-finish, so the stepper shows with nothing selected until chosen.
      knowledge_items.push({
        id,
        title,
        category: "book",
        source: "Sacred Scripture",
        ...(links ? { links } : {}),
        created_at: "2020-01-01T00:00:00.000Z",
      });
    }
  };
  ensureBook(BIBLE_BOOK_ID, "Bible"); // Unknown / unspecified version
  for (const t of BIBLE_TRANSLATIONS)
    ensureBook(bibleVersionBookId(t.id), `Bible — ${t.id}`, [bibleVersionLink(t)]);

  const settingsTranslation =
    (db as { settings?: { bible_translation?: string } }).settings?.bible_translation ??
    DEFAULT_TRANSLATION;
  const defaultVersionBook = BIBLE_TRANSLATIONS.some((t) => t.id === settingsTranslation)
    ? bibleVersionBookId(settingsTranslation)
    : BIBLE_BOOK_ID;
  for (let i = 0; i < knowledge_items.length; i++) {
    let it = knowledge_items[i]!;
    // ACTS-189 data repair: the seeded St. Padre Pio saying was once mis-typed as
    // the scripture Lk 1:26-38 (linked to NABRE). It's his words, not Scripture —
    // strip the scripture shape wherever that stale record persisted.
    if (it.id === "know-pio-quote" && it.quote_kind === "scripture") {
      const fixed = { ...it, quote_kind: "open" as const };
      delete fixed.scripture_ref;
      delete fixed.source_item_id;
      delete fixed.source;
      it = knowledge_items[i] = fixed;
    }
    // ACTS-189: clear the legacy default "not_started" on Bible books so a
    // reference starts unset (a status the reader deliberately set is left alone).
    if (isBibleBookId(it.id) && it.status === "not_started") {
      const fixed = { ...it };
      delete fixed.status;
      it = knowledge_items[i] = fixed;
    }
    // ACTS-183: link an unlinked scripture quote to the reader's version book.
    if (it.category === "quote" && it.quote_kind === "scripture" && !it.source_item_id) {
      knowledge_items[i] = { ...it, source_item_id: defaultVersionBook, source: "Bible" };
    }
  }

  // ACTS-191: collapse duplicate scripture quotes — same passage + Bible version —
  // into one, merging their touch logs so each Lectio sitting stays a "prayed" touch
  // behind the single quote. Different verse ranges (13:4 vs 13:4-13) and different
  // translations keep their own quote. Repairs dupes minted before dedup-on-finish.
  const scriptureSlot = new Map<string, number>();
  const dedupedKnowledge: KnowledgeItem[] = [];
  for (const it of knowledge_items) {
    if (it.category === "quote" && it.quote_kind === "scripture" && it.scripture_ref?.trim()) {
      const key = scriptureQuoteKey(it.scripture_ref, it.source_item_id ?? "");
      const slot = scriptureSlot.get(key);
      if (slot != null) {
        const keep = dedupedKnowledge[slot]!;
        dedupedKnowledge[slot] = { ...keep, touches: mergeTouches(keep.touches, it.touches) };
        continue;
      }
      scriptureSlot.set(key, dedupedKnowledge.length);
    }
    dedupedKnowledge.push(it);
  }

  return {
    ...db,
    prayers: withDefaults,
    prayer_versions: versions,
    session_plans,
    voices,
    knowledge_items: dedupedKnowledge,
  };
}

/**
 * The Bible in the library is modeled as one book *per translation* — "Bible —
 * NABRE", "Bible — NIV", … — each with its own reader link (ACTS-183/JC: "put the
 * version of the bible as the bible"). A scripture quote's `source_item_id` names
 * which, so the linked book **is** the version. `BIBLE_BOOK_ID` is the version-less
 * "Bible" for **Unknown**.
 */
export const BIBLE_BOOK_ID = "know-bible";

/** Stable id for a translation's Bible book, e.g. "NABRE" → "know-bible-nabre". */
export const bibleVersionBookId = (translationId: string): string =>
  `know-bible-${translationId.toLowerCase()}`;

const BIBLE_BOOK_ID_SET = new Set<string>([
  BIBLE_BOOK_ID,
  ...BIBLE_TRANSLATIONS.map((t) => bibleVersionBookId(t.id)),
]);

/** Whether an id is one of the seeded Bible books (the plain "Bible" or a version). */
export const isBibleBookId = (id: string): boolean => BIBLE_BOOK_ID_SET.has(id);

/**
 * Identity key for a scripture quote (ACTS-191): the citation (case- and
 * whitespace-insensitive) paired with the Bible-version book. Two Lectios on the
 * same passage in the same version collapse to one quote; a different translation
 * stays its own quote. Used to dedup on finish and to merge legacy duplicates on load.
 */
export const scriptureQuoteKey = (ref: string, versionBook: string): string =>
  `${ref.trim().toLowerCase().replace(/\s+/g, " ")}|${versionBook}`;

/**
 * Canonicalize a scripture quote's citation on write (ACTS-194) so the same
 * passage lands the same `scripture_ref` however it was typed — "1 cor 13:8" and
 * "1 Corinthians 13:8" both become the canonical form. Non-scripture quotes and
 * empty refs pass through untouched; an unrecognized book is left as typed.
 */
function normalizeScriptureRef(item: KnowledgeItem): KnowledgeItem {
  if (item.category !== "quote" || item.quote_kind !== "scripture") return item;
  if (!item.scripture_ref?.trim()) return item;
  const normalized = normalizeReference(item.scripture_ref);
  return normalized === item.scripture_ref ? item : { ...item, scripture_ref: normalized };
}

/** Parse/validate a stored quote touch log (ACTS-191); undefined when absent/empty. */
function normalizeTouches(raw: unknown): QuoteTouch[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const touches = raw
    .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
    .map((t) => ({
      kind: "prayed" as const,
      ...(typeof t["session_id"] === "string" ? { session_id: t["session_id"] } : {}),
      at: typeof t["at"] === "string" ? t["at"] : new Date().toISOString(),
    }));
  return touches.length ? touches : undefined;
}

/** Concatenate two touch logs, dropping duplicate sessions (ACTS-191). */
function mergeTouches(
  a: QuoteTouch[] | undefined,
  b: QuoteTouch[] | undefined,
): QuoteTouch[] | undefined {
  const all = [...(a ?? []), ...(b ?? [])];
  if (!all.length) return undefined;
  const seen = new Set<string>();
  const out: QuoteTouch[] = [];
  for (const t of all) {
    const key = t.session_id ?? `${t.kind}:${t.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Book id → its translation id, or undefined for the version-less "Bible". */
const BIBLE_BOOK_ID_TO_TRANSLATION = new Map<string, string>(
  BIBLE_TRANSLATIONS.map((t) => [bibleVersionBookId(t.id), t.id]),
);

/**
 * Whether a Bible book should appear given the reader's chosen versions (ACTS-188).
 * Non-Bible ids and the version-less "Bible" (Unknown) always return true; a version
 * book shows only when its translation is in `shownBibleVersionIds(settings)`. Hiding
 * only affects display — the book (and any quote linked to it) is never deleted.
 */
export const isBibleBookVisible = (
  id: string,
  settings: {
    bible_versions_shown?: string[] | undefined;
    bible_translation?: string | undefined;
  },
): boolean => {
  const translationId = BIBLE_BOOK_ID_TO_TRANSLATION.get(id);
  if (translationId === undefined) return true; // not a version book (incl. Unknown)
  return shownBibleVersionIds(settings).has(translationId);
};

/** A "where to read it" link for a translation — USCCB for NABRE, else Bible Gateway. */
function bibleVersionLink(t: BibleTranslation): KnowledgeLink {
  const url =
    t.id === "NABRE"
      ? "https://bible.usccb.org/bible"
      : `https://www.biblegateway.com/passage/?search=Genesis+1&version=${t.gateway}`;
  return { platform: "website", url, label: t.label };
}

const LINK_PLATFORMS: LinkPlatform[] = [
  "instagram",
  "tiktok",
  "youtube",
  "x",
  "facebook",
  "podcast",
  "primevideo",
  "website",
  "store",
  "other",
];

const VOICE_KINDS: VoiceKind[] = ["individual", "organization", "ministry"];

const CONTENT_CATEGORIES: KnowledgeCategory[] = ["book", "article", "post", "quote", "program"];

const coercePlatform = (p: unknown): LinkPlatform =>
  typeof p === "string" && (LINK_PLATFORMS as string[]).includes(p) ? (p as LinkPlatform) : "other";

const detectPlatformSimple = (url: string): LinkPlatform => {
  const u = url.toLowerCase();
  if (u.includes("instagram.com")) return "instagram";
  if (u.includes("tiktok.com")) return "tiktok";
  if (u.includes("youtube.com") || u.includes("youtu.be")) return "youtube";
  if (u.includes("x.com") || u.includes("twitter.com")) return "x";
  if (u.includes("facebook.com")) return "facebook";
  if (u.includes("podcasts.apple.com") || u.includes("open.spotify.com")) return "podcast";
  if (
    u.includes("primevideo.com") ||
    (u.includes("amazon.") && (u.includes("/gp/video/") || u.includes("instant-video")))
  )
    return "primevideo";
  if (u.includes("amazon.") || u.includes("a.co") || u.includes("audible.")) return "store";
  return "website";
};

const COLLECTION_KINDS: CollectionKind[] = [
  "series",
  "podcast",
  "youtube",
  "program",
  "tv",
  "social",
  "articles",
  "store",
  "other",
];

/** Infer a channel kind from its platform — the load-time backfill for collections
 *  saved before `kind` existed (ACTS-204). Mirrors `kindFromPlatform` in
 *  knowledge.ts (kept local to the persistence layer, like `detectPlatformSimple`).
 *  A starting guess only; the kind stays editable. */
const collectionKindFromPlatform = (p: LinkPlatform): CollectionKind => {
  switch (p) {
    case "podcast":
      return "podcast";
    case "youtube":
      return "youtube";
    case "store":
      return "store";
    case "instagram":
    case "tiktok":
    case "x":
    case "facebook":
      return "social";
    default:
      return "other";
  }
};

/** Keep a stored channel kind if valid, else backfill it from the platform. The
 *  retired `video` ("Show") kind becomes `youtube` on YouTube, else `series` —
 *  in place on load, no reset (2026-12). */
const coerceCollectionKind = (k: unknown, platform: LinkPlatform): CollectionKind => {
  if (k === "video") return platform === "youtube" ? "youtube" : "series";
  return typeof k === "string" && (COLLECTION_KINDS as string[]).includes(k)
    ? (k as CollectionKind)
    : collectionKindFromPlatform(platform);
};

const MEDIA_FORMATS: MediaFormat[] = ["text", "audio", "video", "image"];

/** Backfill a media format from a legacy content-type string (ACTS-204) — sees
 *  the retired `video`/`podcast` (and older `sermon`/`show`) values so an item's
 *  format survives even as those stop being categories. */
const mediaFromLegacyType = (t: string): MediaFormat => {
  switch (t) {
    case "video":
    case "sermon":
    case "show":
    case "newsletter":
      return "video";
    case "podcast":
      return "audio";
    case "post":
      return "image";
    default:
      return "text"; // book, article, quote, program
  }
};

/** Keep a stored media format if valid, else backfill it from the legacy type. */
const coerceMedia = (m: unknown, legacyType: string): MediaFormat =>
  typeof m === "string" && (MEDIA_FORMATS as string[]).includes(m)
    ? (m as MediaFormat)
    : mediaFromLegacyType(legacyType);

const genId = (prefix: string): string => `${prefix}-${Math.random().toString(36).slice(2)}`;

const strOf = (raw: Record<string, unknown>, k: string): string | undefined =>
  typeof raw[k] === "string" && raw[k] ? (raw[k] as string) : undefined;

/** Normalize a raw links array into Content links (platform/url/label/pinned).
 *  ACTS-177: `favorite` → `pinned`. Prefer the new field, fall back to legacy
 *  `favorite` so pins set before the rename survive (no reset). */
function normalizeLinks(raw: unknown): KnowledgeLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (l): l is Record<string, unknown> =>
        !!l && typeof l === "object" && typeof (l as { url?: unknown }).url === "string",
    )
    .map((l) => ({
      platform: coercePlatform(l["platform"]),
      url: l["url"] as string,
      label: typeof l["label"] === "string" && l["label"] ? (l["label"] as string) : undefined,
      pinned: Boolean(l["pinned"] ?? l["favorite"]) || undefined,
      // ACTS-204: the link as pasted (tracking params and all), when `url` was cleaned.
      original_url: strOf(l, "original_url"),
    }));
}

/** Normalize raw collections (links with a stable id). Each becomes a one-platform
 *  channel; kind is inferred from the platform — these come from legacy
 *  `person.links` that predate `kind` and multi-platform (ACTS-204). */
function normalizeCollections(raw: unknown): Collection[] {
  return normalizeLinks(raw).map((l) => ({
    id: genId("chan"),
    platforms: [{ platform: l.platform, url: l.url }],
    kind: collectionKindFromPlatform(l.platform),
    label: l.label,
    pinned: l.pinned,
  }));
}

/** Normalize a stored Voice record. */
function normalizeVoice(raw: Record<string, unknown>): Voice {
  const kindRaw = strOf(raw, "kind") ?? "";
  const kind = (VOICE_KINDS as string[]).includes(kindRaw) ? (kindRaw as VoiceKind) : "individual";
  // ACTS-204: Channel was renamed Collection. Read the new `collections` key,
  // falling back to the legacy `channels` so existing data loads unchanged.
  const rawCollections = raw["collections"] ?? raw["channels"];
  const collections = Array.isArray(rawCollections)
    ? (rawCollections as unknown[]).map((c) => {
        const rec = c as Record<string, unknown>;
        const id = strOf(rec, "id") ?? genId("chan");
        // Multi-platform (ACTS-204): read the new `platforms` list, else migrate
        // the pre-204 scalar `platform`/`url` into a one-item list.
        const platforms: CollectionPlatform[] = Array.isArray(rec["platforms"])
          ? (rec["platforms"] as unknown[]).map((p) => {
              const pr = p as Record<string, unknown>;
              return { platform: coercePlatform(pr["platform"]), url: strOf(pr, "url") ?? "" };
            })
          : [{ platform: coercePlatform(rec["platform"]), url: strOf(rec, "url") ?? "" }];
        const primaryPlatform = platforms[0]?.platform ?? "other";
        return {
          id,
          platforms,
          // Keep a saved kind; backfill from the primary platform for pre-204 collections.
          kind: coerceCollectionKind(rec["kind"], primaryPlatform),
          label: strOf(rec, "label"),
          pinned: Boolean(rec["pinned"] ?? rec["favorite"]) || undefined,
        };
      })
    : [];
  return {
    id: strOf(raw, "id") ?? genId("voice"),
    // Preserve an empty name verbatim — a fresh draft saves `name: ""`, and
    // rewriting that to "Untitled" here (strOf treats "" as absent) would make
    // the empty draft undiscardable. The UI falls back to "Untitled" for display.
    name:
      typeof raw["name"] === "string"
        ? (raw["name"] as string)
        : (strOf(raw, "title") ?? "Untitled"),
    kind,
    collections: collections.length ? collections : undefined,
    notes: strOf(raw, "notes"),
    created_at: strOf(raw, "created_at") ?? new Date().toISOString(),
  };
}

/** Convert a legacy `person`/`resource` knowledge_item into a Voice. */
function voiceFromLegacyItem(raw: Record<string, unknown>): Voice {
  const isOrg = Boolean(raw["is_organization"]) || strOf(raw, "category") === "resource";
  const pinned = Boolean(raw["pinned"] ?? raw["favorite"]) || undefined;
  // person: accounts came in `links`; resource: a single `url`.
  const collections: Collection[] = normalizeCollections(raw["links"]);
  const url = strOf(raw, "url");
  if (url) {
    const platform = detectPlatformSimple(url);
    collections.push({
      id: genId("chan"),
      platforms: [{ platform, url }],
      kind: collectionKindFromPlatform(platform),
      pinned,
    });
  } else if (pinned && collections[0]) {
    // A pinned person had no scalar url — keep it on Home via its first channel.
    collections[0] = { ...collections[0], pinned: true };
  }
  return {
    id: strOf(raw, "id") ?? genId("voice"),
    name: strOf(raw, "title") ?? strOf(raw, "name") ?? "Untitled",
    kind: isOrg ? "organization" : "individual",
    collections: collections.length ? collections : undefined,
    notes: strOf(raw, "notes"),
    created_at: strOf(raw, "created_at") ?? new Date().toISOString(),
  };
}

/** Coerce a stored/legacy record into a valid Content KnowledgeItem. */
function normalizeContent(raw: Record<string, unknown>): KnowledgeItem {
  const candidate = strOf(raw, "category") ?? strOf(raw, "content_type") ?? "book";
  let mapped =
    candidate === "sermon" || candidate === "show" || candidate === "newsletter"
      ? "video"
      : candidate === "course"
        ? "program"
        : candidate === "other"
          ? "article"
          : candidate;
  // Media backfill reflects the format BEFORE video/podcast are retired below.
  const media = coerceMedia(raw["media"], mapped);
  // ACTS-204: video/podcast are formats now (carried by `media`), not categories.
  if (mapped === "video" || mapped === "podcast") mapped = "post";
  const category = (CONTENT_CATEGORIES as string[]).includes(mapped)
    ? (mapped as KnowledgeCategory)
    : "book";
  const status = ["not_started", "in_progress", "finished"].includes(strOf(raw, "status") ?? "")
    ? (raw["status"] as KnowledgeStatus)
    : "not_started";
  // Fold a legacy scalar `url` into links (carrying its pinned state).
  const links = normalizeLinks(raw["links"]);
  const url = strOf(raw, "url");
  if (url && !links.some((l) => l.url === url)) {
    links.unshift({
      platform: detectPlatformSimple(url),
      url,
      pinned: Boolean(raw["pinned"] ?? raw["favorite"]) || undefined,
    });
  }
  const tags = Array.isArray(raw["tags"])
    ? (raw["tags"] as unknown[]).filter((t): t is string => typeof t === "string" && !!t)
    : undefined;
  // A quote's kind (ACTS-181). Pre-181 quotes have none → default "open", so no
  // STORAGE_KEY bump / reset is needed: every existing quote reads as it did.
  const quote_kind =
    category === "quote"
      ? ((["open", "scripture", "book", "article"].includes(strOf(raw, "quote_kind") ?? "")
          ? (raw["quote_kind"] as QuoteKind)
          : "open") satisfies QuoteKind)
      : undefined;
  return {
    id: strOf(raw, "id") ?? genId("know"),
    // A quote has no title (its text lives in `body`); don't fabricate one.
    title: strOf(raw, "title") ?? (category === "quote" ? "" : "Untitled"),
    category,
    // ACTS-204: the media format (computed above; backfilled for pre-204 items).
    media,
    voice_id: strOf(raw, "voice_id") ?? strOf(raw, "author_id"),
    // ACTS-204: read the new key, falling back to the legacy `channel_id`.
    collection_id: strOf(raw, "collection_id") ?? strOf(raw, "channel_id"),
    body: strOf(raw, "body"),
    creator: strOf(raw, "creator"),
    quote_kind,
    scripture_ref: strOf(raw, "scripture_ref"),
    source: strOf(raw, "source"),
    // ACTS-183: the content item this quote was saved from. Pre-183 items have
    // none → undefined, so no STORAGE_KEY bump / reset is needed.
    source_item_id: strOf(raw, "source_item_id"),
    // ACTS-191: the quote's engagement log (Lectio prayings). Migrate the earlier
    // single `source_session_id` shape into a first "prayed" touch. Pre-191 quotes
    // have neither → undefined, so no STORAGE_KEY bump / reset is needed.
    touches:
      normalizeTouches(raw["touches"]) ??
      (typeof raw["source_session_id"] === "string"
        ? [
            {
              kind: "prayed" as const,
              session_id: raw["source_session_id"] as string,
              at: strOf(raw, "created_at") ?? new Date().toISOString(),
            },
          ]
        : undefined),
    notes: strOf(raw, "notes"),
    status,
    start_date: strOf(raw, "start_date"),
    target_date: strOf(raw, "target_date"),
    reads_scripture: Boolean(raw["reads_scripture"]) || undefined,
    links: links.length ? links : undefined,
    // Item-level "Pin to Home" (ACTS-137/177). Was dropped on load before — now
    // preserved so an item pinned with no/unpinned link survives a reload.
    pinned: Boolean(raw["pinned"] ?? raw["favorite"]) || undefined,
    tags: tags && tags.length ? tags : undefined,
    created_at: strOf(raw, "created_at") ?? new Date().toISOString(),
  };
}

/**
 * One-time seed updates for existing installs (ACTS-207, ACTS-208). A seed change alone
 * never reaches stored data — `{...seed, ...parsed}` keeps each stored
 * collection whole — and a STORAGE_KEY bump would reset everyone. Instead each
 * update runs once, then its key is recorded in `settings.seed_updates_applied`
 * so a later user edit is never overwritten. Fresh installs carry every key in
 * their seed settings already.
 */
function applySeedUpdates(db: Database, seed: Database): Database {
  const applied = db.settings?.seed_updates_applied ?? [];
  if (applied.includes(CARO_ROSARY_SEED_UPDATE)) return db;
  let next = db;
  // Re-seed the Caro Family Rosary's steps with the family's current order.
  // A deleted copy stays deleted; the template record (name etc.) is kept.
  const caroId = "tpl-caro-rosary";
  if (db.templates.some((t) => t.id === caroId)) {
    const items = seed.template_items.filter((i) => i.template_id === caroId);
    const needed = new Set(items.map((i) => i.prayer_id).filter(Boolean));
    const missing = seed.prayers.filter(
      (p) => needed.has(p.id) && !db.prayers.some((q) => q.id === p.id),
    );
    const missingIds = new Set(missing.map((p) => p.id));
    next = {
      ...db,
      prayers: [...db.prayers, ...missing],
      prayer_versions: [
        ...db.prayer_versions,
        ...seed.prayer_versions.filter(
          (v) => missingIds.has(v.prayer_id) && !db.prayer_versions.some((w) => w.id === v.id),
        ),
      ],
      template_items: [...db.template_items.filter((i) => i.template_id !== caroId), ...items],
    };
  }
  // The longer Hail, Holy Queen, for every rosary (ACTS-208). Only an untouched
  // copy, or one differing from the new wording just in spacing, is replaced —
  // anyone's own wording stays.
  const squash = (t: string) => t.replace(/\s+/g, " ").trim();
  const queen = seed.prayer_versions.find((v) => v.id === "hail-holy-queen-v1");
  if (queen) {
    const replaceable = [HAIL_HOLY_QUEEN_BEFORE_208, queen.body].map(squash);
    next = {
      ...next,
      prayer_versions: next.prayer_versions.map((v) =>
        v.id === queen.id && replaceable.includes(squash(v.body)) ? { ...v, body: queen.body } : v,
      ),
    };
  }
  return {
    ...next,
    settings: { ...next.settings, seed_updates_applied: [...applied, CARO_ROSARY_SEED_UPDATE] },
  };
}

export function loadDatabase(): Database {
  if (typeof window === "undefined") return normalizeVariants(createSeedDatabase());
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeVariants(createSeedDatabase());
    const parsed = JSON.parse(raw) as Partial<Database>;
    const seed = createSeedDatabase();
    return normalizeVariants(applySeedUpdates({ ...seed, ...parsed }, seed));
  } catch {
    return normalizeVariants(createSeedDatabase());
  }
}

export function saveDatabase(db: Database) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export interface AppStore {
  db: Database;
  ready: boolean;
  reset: () => void;
  toggleFavorite: (prayerId: ID) => void;
  upsertPrayer: (prayer: Prayer, version: PrayerVersion) => void;
  addPrayerVersion: (version: PrayerVersion) => void;
  addPrayerVariant: (
    basePrayerId: ID,
    variant: { label: string; body: string; makeDefault?: boolean },
  ) => void;
  setDefaultVariant: (prayerId: ID) => void;
  deletePrayer: (prayerId: ID) => void;
  saveTemplate: (template: PrayerTemplate, items: TemplateItem[]) => void;
  deleteTemplate: (templateId: ID) => void;
  toggleTemplateFavorite: (templateId: ID) => void;
  duplicateTemplate: (templateId: ID) => ID | undefined;
  deleteHowTo: (howToId: ID) => void;
  saveHowTo: (howTo: HowTo) => void;
  createTemplateFromHowTo: (howToId: ID) => ID | undefined;
  startSession: (templateId: ID, ctx: Partial<SessionContext>) => PrayerSession | undefined;
  startBuiltSession: (
    templateId: ID | null,
    items: TemplateItem[],
    ctx: Partial<SessionContext>,
    title?: string,
    planId?: ID,
  ) => PrayerSession | undefined;
  startSinglePrayer: (prayerId: ID, ctx?: Partial<SessionContext>) => PrayerSession | undefined;
  /**
   * Start praying in your own words right now — a one-off session holding a
   * single Open Prayer step (ACTS-108, PRD §23A "from the Prayer Library").
   * Needs no Prayer record, because an open prayer has no words until the
   * person prays them.
   */
  startOpenPrayer: (ctx?: Partial<SessionContext>) => PrayerSession | undefined;
  setCursor: (sessionId: ID, cursor: number) => void;
  toggleItemDone: (itemId: ID) => void;
  /**
   * Save the user's written response to a `reflection` session step. Creates (or
   * updates) a `Reflection` dual-linked to the step (`session_item`) and the
   * session (`prayer_session`), stores the text on the item's `configuration`,
   * and marks the step complete. Empty text clears the entry and re-opens the step.
   */
  saveSessionReflection: (sessionId: ID, itemId: ID, text: string) => void;
  /**
   * Complete an Open Prayer step (ACTS-108). `text` is what the user chose to
   * write, and may be empty — praying without capturing is a finished prayer,
   * so the step completes either way and the item is never pruned.
   */
  saveSessionOpenPrayer: (sessionId: ID, itemId: ID, text: string) => void;
  /** Re-open a completed Open Prayer step, keeping anything already written. */
  reopenSessionOpenPrayer: (itemId: ID) => void;
  /**
   * Keep what was prayed as a reusable Personal Prayer, under the user's own
   * title. Only meaningful when words were actually written; saving twice is a
   * no-op, so the offer can stay on screen without risking duplicates.
   */
  saveOpenPrayerAsPrayer: (itemId: ID, title: string) => void;
  /**
   * Set the passage every scripture step in a session reads (Lectio: one passage,
   * re-read). `reference` is the citation; `text` is the optional pasted passage
   * text, propagated to each scripture step's body (empty leaves them reference-only).
   */
  setSessionPassage: (sessionId: ID, reference: string, text: string) => void;
  finishSession: (sessionId: ID) => void;
  deleteSession: (sessionId: ID) => void;
  /** Reap this session on exit if it's an empty Lectio (ACTS-141); no-op otherwise. */
  pruneEmptyLectioSession: (sessionId: ID) => void;
  saveSessionPlan: (plan: SessionPlan) => void;
  deleteSessionPlan: (planId: ID) => void;
  addIntention: (intention: Intention) => void;
  saveImportDraft: (draft: ImportDraft) => void;
  applyImportDraft: (draftId: ID) => void;
  addSource: (source: Source) => void;
  upsertSource: (source: Source) => void;
  upsertMysteryContent: (content: MysteryContent) => void;
  deleteMysteryBody: (bodyKey: string) => void;
  addReflection: (reflection: Reflection) => void;
  updateReflection: (reflection: Reflection) => void;
  deleteReflection: (id: ID) => void;
  addKnowledgeItem: (item: KnowledgeItem) => void;
  updateKnowledgeItem: (item: KnowledgeItem) => void;
  setKnowledgeStatus: (id: ID, status: KnowledgeStatus) => void;
  deleteKnowledgeItem: (id: ID) => void;
  toggleItemPinned: (id: ID) => void;
  toggleContentLinkPin: (itemId: ID, linkIndex: number) => void;
  upsertVoice: (voice: Voice) => void;
  deleteVoice: (id: ID) => void;
  toggleCollectionPin: (voiceId: ID, collectionId: ID) => void;
  addMassExperience: (mass: MassExperience) => void;
  /** Pin the devotion the Home "daily" prayer card starts; undefined = the default Rosary. */
  setDailyTemplate: (templateId: ID | undefined) => void;
  /** Merge a partial patch into app-level settings (Bible app, translation, …). */
  updateSettings: (patch: Partial<AppSettings>) => void;
  /**
   * Log today's Daily Rosary as prayed in an external app (e.g. Hallow) — a
   * completed, item-less session so history/streaks count it. Idempotent: at most
   * one external daily log per day. The caller opens the app's URL separately.
   */
  logExternalDailyRosary: (opts: { appLabel: string; url: string }) => void;
}

export const AppStoreContext = createContext<AppStore | null>(null);

export function useApp(): AppStore {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useApp must be used inside <AppStoreProvider>");
  return ctx;
}

/**
 * Turns one how-to step into the devotion component it describes, so a guide
 * populates a real template instead of a list of plain headings.
 */
function templateItemFromStep(
  db: Database,
  raw: string,
): Partial<TemplateItem> & { kind: TemplateItem["kind"] } {
  const text = raw.trim();
  const repetition =
    Number(
      /[(\s]x\s*(\d+)|\((\d+)\s*x\)/i.exec(text)?.[1] ?? /\((\d+)\s*x\)/i.exec(text)?.[1] ?? 1,
    ) || 1;
  const clean = text
    .replace(/[(\s]x\s*\d+\)?/i, "")
    .replace(/\(\d+\s*x\)/i, "")
    .trim();

  // Versicle / response pair, written on one or two lines.
  const vr = /v[/.\s]*\.?\s*(.+?)\s*r[/.\s]*\.?\s*(.+)/is.exec(text);
  if (/\bv\s*\/?\.\s*/i.test(text) && vr) {
    return {
      kind: "salutation",
      label: clean.split(/[:\n]/)[0]?.slice(0, 60) || "Salutation",
      versicle: vr[1]?.trim(),
      response: vr[2]?.trim(),
      repetition_count: repetition,
    };
  }

  if (/\b(mystery|mysteries|decade)\b/i.test(clean)) {
    return { kind: "mystery_placeholder", label: clean };
  }

  if (/\b(intention|petition)s?\b/i.test(clean)) {
    return { kind: "intention", label: clean };
  }

  // Match a library prayer by title mentioned in the step.
  const match = db.prayers
    .filter((p) => p.is_default_variant !== false)
    .find((p) => p.title.length > 3 && clean.toLowerCase().includes(p.title.toLowerCase()));
  if (match) {
    return { kind: "prayer", prayer_id: match.id, repetition_count: repetition };
  }

  return { kind: "heading", label: clean || text };
}

/**
 * Whether a Lectio session is "empty" and safe to reap (ACTS-141): it's a Lectio,
 * carries no journaling (no `Reflection` links back to it), and shows no progress
 * (no `complete` step). Conservative — any engagement (a saved reflection or a
 * completed step) keeps it.
 */
function isEmptyLectioSession(db: Database, sessionId: ID): boolean {
  const session = db.sessions.find((s) => s.id === sessionId);
  if (!session || session.template_id !== LECTIO_TEMPLATE_ID) return false;
  const hasReflection = db.reflections.some((r) =>
    r.links.some((l) => l.target_type === "prayer_session" && l.target_id === sessionId),
  );
  if (hasReflection) return false;
  return !db.session_items.some(
    (i) => i.session_id === sessionId && i.completion_status === "complete",
  );
}

/**
 * Record a finished session's chosen scripture as a kept quote (ACTS-191). A Lectio
 * sitting (or any session whose reader set a `scripture` step's passage) "is a
 * scripture quote, viewed and reflected upon". One quote per passage + Bible version:
 * if it already exists, append a `"prayed"` touch (the library shows the quote once;
 * the touch log counts the sittings); otherwise mint it — `source: "Bible"`,
 * `source_item_id` = the reader's version book, no personal Vessel. Returns the
 * (possibly updated) knowledge_items; unchanged when no passage was chosen. Different
 * verse ranges and translations keep their own quote (distinct key); re-finishing the
 * same session never double-counts.
 */
function recordScripturePrayed(db: Database, session: PrayerSession): KnowledgeItem[] {
  const scripture = db.session_items.find(
    (i) => i.session_id === session.id && i.kind === "scripture" && (i.reference || i.body),
  );
  const ref = normalizeReference(scripture?.reference ?? "");
  const text = scripture?.body?.trim() ?? "";
  if (!ref && !text) return db.knowledge_items;
  const versionBook = BIBLE_TRANSLATIONS.some((t) => t.id === db.settings.bible_translation)
    ? bibleVersionBookId(db.settings.bible_translation!)
    : bibleVersionBookId(DEFAULT_TRANSLATION);
  const touch: QuoteTouch = {
    kind: "prayed",
    session_id: session.id,
    at: new Date().toISOString(),
  };
  const key = scriptureQuoteKey(ref, versionBook);
  const idx = db.knowledge_items.findIndex(
    (i) =>
      i.category === "quote" &&
      i.quote_kind === "scripture" &&
      !!i.scripture_ref?.trim() &&
      scriptureQuoteKey(i.scripture_ref, i.source_item_id ?? "") === key,
  );
  if (idx >= 0) {
    const existing = db.knowledge_items[idx]!;
    if ((existing.touches ?? []).some((t) => t.session_id === session.id)) {
      return db.knowledge_items; // already counted this sitting
    }
    return db.knowledge_items.map((it, i) =>
      i === idx ? { ...it, touches: [...(it.touches ?? []), touch] } : it,
    );
  }
  const quote: KnowledgeItem = {
    id: newId("know"),
    title: "", // a quote's payload is its body, not a title
    category: "quote",
    quote_kind: "scripture",
    // The passage text is the quote; fall back to the reference so it's never empty.
    body: text || ref,
    scripture_ref: ref || undefined,
    source: "Bible",
    source_item_id: versionBook,
    touches: [touch],
    created_at: new Date().toISOString(),
  };
  return [quote, ...db.knowledge_items];
}

/* ---------------- pure reducers used by the provider ---------------- */

export const mutations = {
  toggleFavorite(db: Database, prayerId: ID): Database {
    return {
      ...db,
      prayers: db.prayers.map((p) => (p.id === prayerId ? { ...p, favorite: !p.favorite } : p)),
    };
  },
  upsertPrayer(db: Database, prayer: Prayer, version: PrayerVersion): Database {
    const exists = db.prayers.some((p) => p.id === prayer.id);
    const versionExists = db.prayer_versions.some((v) => v.id === version.id);
    return {
      ...db,
      prayers: exists
        ? db.prayers.map((p) => (p.id === prayer.id ? prayer : p))
        : [...db.prayers, prayer],
      prayer_versions: versionExists
        ? db.prayer_versions.map((v) => (v.id === version.id ? version : v))
        : [...db.prayer_versions, version],
    };
  },
  addPrayerVersion(db: Database, version: PrayerVersion): Database {
    return { ...db, prayer_versions: [...db.prayer_versions, version] };
  },
  /** Adds another wording of a prayer as its own record in the same group. */
  addPrayerVariant(
    db: Database,
    basePrayerId: ID,
    variant: { label: string; body: string; makeDefault?: boolean },
  ): Database {
    const base = db.prayers.find((p) => p.id === basePrayerId);
    if (!base) return db;
    const now = new Date().toISOString();
    const prayerId = newId("prayer");
    const versionId = newId("ver");
    const group = variantGroupId(base);
    const next: Database = {
      ...db,
      prayers: [
        ...db.prayers,
        {
          ...base,
          id: prayerId,
          variant_group_id: group,
          variant_label: variant.label,
          is_default_variant: false,
          favorite: false,
          default_version_id: versionId,
          created_at: now,
        },
      ],
      prayer_versions: [
        ...db.prayer_versions,
        {
          id: versionId,
          prayer_id: prayerId,
          label: variant.label,
          body: variant.body,
          language: "en",
          created_at: now,
        },
      ],
    };
    return variant.makeDefault ? mutations.setDefaultVariant(next, prayerId) : next;
  },
  /** Makes one wording the default for its whole variant group. */
  setDefaultVariant(db: Database, prayerId: ID): Database {
    const target = db.prayers.find((p) => p.id === prayerId);
    if (!target) return db;
    const group = variantGroupId(target);
    return {
      ...db,
      prayers: db.prayers.map((p) =>
        variantGroupId(p) === group ? { ...p, is_default_variant: p.id === prayerId } : p,
      ),
    };
  },
  deletePrayer(db: Database, prayerId: ID): Database {
    const removed = db.prayers.find((p) => p.id === prayerId);
    let prayers = db.prayers.filter((p) => p.id !== prayerId);
    // Promote a sibling wording when the default one is deleted.
    if (removed?.is_default_variant) {
      const group = variantGroupId(removed);
      const sibling = prayers.find((p) => variantGroupId(p) === group);
      if (sibling) {
        prayers = prayers.map((p) =>
          p.id === sibling.id ? { ...p, is_default_variant: true } : p,
        );
      }
    }
    return {
      ...db,
      prayers,
      prayer_versions: db.prayer_versions.filter((v) => v.prayer_id !== prayerId),
      template_items: db.template_items.filter((i) => i.prayer_id !== prayerId),
    };
  },
  saveTemplate(db: Database, template: PrayerTemplate, items: TemplateItem[]): Database {
    const exists = db.templates.some((t) => t.id === template.id);
    return {
      ...db,
      templates: exists
        ? db.templates.map((t) => (t.id === template.id ? template : t))
        : [...db.templates, template],
      template_items: [
        ...db.template_items.filter((i) => i.template_id !== template.id),
        ...items.map((item, index) => ({ ...item, position: index })),
      ],
    };
  },
  deleteTemplate(db: Database, templateId: ID): Database {
    return {
      ...db,
      templates: db.templates.filter((t) => t.id !== templateId),
      template_items: db.template_items.filter((i) => i.template_id !== templateId),
    };
  },
  toggleTemplateFavorite(db: Database, templateId: ID): Database {
    return {
      ...db,
      templates: db.templates.map((t) =>
        t.id === templateId ? { ...t, favorite: !t.favorite } : t,
      ),
    };
  },
  /** Copy a devotion (and its items) into a new editable, non-built-in devotion. */
  duplicateTemplate(db: Database, templateId: ID): { db: Database; templateId?: ID } {
    const source = db.templates.find((t) => t.id === templateId);
    if (!source) return { db };
    const newId_ = newId("tpl");
    const copy: PrayerTemplate = {
      ...source,
      id: newId_,
      name: `Copy of ${source.name}`,
      built_in: false,
      favorite: false,
      created_at: new Date().toISOString(),
    };
    const items = db.template_items
      .filter((i) => i.template_id === templateId)
      .sort((a, b) => a.position - b.position)
      .map((i, index) => ({ ...i, id: newId("titem"), template_id: newId_, position: index }));
    return {
      db: {
        ...db,
        templates: [copy, ...db.templates],
        template_items: [...db.template_items, ...items],
      },
      templateId: newId_,
    };
  },
  deleteHowTo(db: Database, howToId: ID): Database {
    return { ...db, how_tos: db.how_tos.filter((h) => h.id !== howToId) };
  },
  saveHowTo(db: Database, howTo: HowTo): Database {
    const exists = db.how_tos.some((h) => h.id === howTo.id);
    return {
      ...db,
      how_tos: exists
        ? db.how_tos.map((h) => (h.id === howTo.id ? howTo : h))
        : [...db.how_tos, howTo],
    };
  },
  /**
   * Turns a guide into an editable devotion template. Each instruction becomes a
   * heading item the user can replace with real prayers in the devotion editor.
   */
  createTemplateFromHowTo(db: Database, howToId: ID): { db: Database; templateId?: ID } {
    const howTo = db.how_tos.find((h) => h.id === howToId);
    if (!howTo) return { db };
    /** Re-running rebuilds the devotion from the guide's current steps. */
    const previous = howTo.template_id
      ? db.templates.find((t) => t.id === howTo.template_id)
      : undefined;
    const templateId = previous ? previous.id : newId("tmpl");
    const template: PrayerTemplate = {
      id: templateId,
      name:
        previous?.name ||
        howTo.title.replace(/^how to (pray|say|recite)\s*/i, "").trim() ||
        howTo.title,
      description: previous?.description ?? howTo.summary,
      kind: "standard",
      mystery_presentation: previous?.mystery_presentation ?? "title_only",
      mystery_count: 0,
      built_in: false,
      created_at: previous?.created_at ?? new Date().toISOString(),
      ...(previous?.notes ? { notes: previous.notes } : {}),
      ...(howTo.source_id ? { source_id: howTo.source_id } : {}),
    };
    let mysteryOrdinal = 0;
    const items: TemplateItem[] = howTo.steps.map((step, index) => {
      const parsed = templateItemFromStep(db, step.text);
      if (parsed.kind === "mystery_placeholder") {
        mysteryOrdinal += 1;
        parsed.mystery_ordinal = mysteryOrdinal;
      }
      return {
        id: newId("titem"),
        template_id: templateId,
        position: index,
        repetition_count: 1,
        optional: false,
        ...parsed,
      } as TemplateItem;
    });
    template.mystery_count = mysteryOrdinal;
    if (mysteryOrdinal > 0) template.kind = "rosary";
    return {
      db: {
        ...db,
        templates: previous
          ? db.templates.map((t) => (t.id === templateId ? template : t))
          : [...db.templates, template],
        template_items: [
          ...db.template_items.filter((i) => i.template_id !== templateId),
          ...items,
        ],
        how_tos: db.how_tos.map((h) => (h.id === howToId ? { ...h, template_id: templateId } : h)),
      },
      templateId,
    };
  },
  startSession(
    db: Database,
    templateId: ID,
    ctx: Partial<SessionContext>,
  ): { db: Database; session?: PrayerSession } {
    const template = db.templates.find((t) => t.id === templateId);
    if (!template) return { db };
    const { session, items } = generatePrayerSession(db, template, ctx);
    return {
      db: {
        ...db,
        sessions: [session, ...db.sessions],
        session_items: [...db.session_items, ...items],
      },
      session,
    };
  },
  /**
   * Compile a session from an explicit (session-customized) item list. The base
   * template — when there is one — supplies mystery settings; its stored items
   * are ignored in favor of `sessionItems`. Passing no `templateId` builds an
   * ad-hoc standard session. Nothing about the base template is mutated.
   */
  startBuiltSession(
    db: Database,
    templateId: ID | null,
    sessionItems: TemplateItem[],
    ctx: Partial<SessionContext>,
    title?: string,
    planId?: ID,
  ): { db: Database; session?: PrayerSession } {
    const base = templateId ? db.templates.find((t) => t.id === templateId) : undefined;
    const workId = base?.id ?? newId("adhoc");
    const mysteryCount = sessionItems.filter((i) => i.kind === "mystery_placeholder").length;
    const template: PrayerTemplate = base
      ? { ...base, mystery_count: mysteryCount }
      : {
          id: workId,
          name: title?.trim() || "Prayer session",
          kind: mysteryCount > 0 ? "rosary" : "standard",
          mystery_presentation: "title_and_description",
          mystery_count: mysteryCount,
          built_in: false,
          created_at: new Date().toISOString(),
        };
    const previewDb: Database = {
      ...db,
      template_items: [
        ...db.template_items.filter((i) => i.template_id !== workId),
        ...sessionItems.map((it, i) => ({ ...it, template_id: workId, position: i })),
      ],
    };
    const { session, items } = generatePrayerSession(previewDb, template, ctx);
    // Remember the scheduled day this session fulfilled (the plan's date), kept
    // distinct from `completed_at` — so history can show "scheduled X · done Y"
    // and Home can drop a finished occurrence from "upcoming" (ACTS-192).
    const plan = planId ? db.session_plans.find((p) => p.id === planId) : undefined;
    const titled: PrayerSession = {
      ...session,
      ...(title?.trim() ? { title: title.trim() } : {}),
      ...(planId ? { plan_id: planId } : {}),
      ...(plan?.date ? { scheduled_date: plan.date } : {}),
    };
    return {
      db: {
        ...db,
        sessions: [titled, ...db.sessions],
        session_items: [...db.session_items, ...items],
      },
      session: titled,
    };
  },
  /** Pray a single prayer immediately — a one-item session, no template needed. */
  startSinglePrayer(
    db: Database,
    prayerId: ID,
    ctx: Partial<SessionContext> = {},
  ): { db: Database; session?: PrayerSession } {
    const prayer = db.prayers.find((p) => p.id === prayerId);
    if (!prayer) return { db };
    const version =
      db.prayer_versions.find((v) => v.id === prayer.default_version_id) ??
      db.prayer_versions.find((v) => v.prayer_id === prayerId);
    const context = defaultContext({ progress_mode: "scroll", ...ctx });
    const sessionId = newId("session");
    const session: PrayerSession = {
      id: sessionId,
      template_id: "",
      title: prayer.title,
      context,
      created_at: new Date().toISOString(),
      cursor: 0,
    };
    const item: SessionItem = {
      id: newId("item"),
      session_id: sessionId,
      kind: "prayer",
      position: 0,
      prayer_id: prayer.id,
      prayer_version_id: version?.id,
      title: prayer.title,
      body: version?.body ?? "",
      progress_mode: context.progress_mode,
      completion_status: "pending",
      completion_method: null,
    };
    return {
      db: {
        ...db,
        sessions: [session, ...db.sessions],
        session_items: [...db.session_items, item],
      },
      session,
    };
  },
  /**
   * A one-off Open Prayer session: one step, no devotion, nothing to recite.
   * Deliberately not modeled as a Prayer record — the Prayer library holds
   * wordings, and this is the absence of one.
   */
  startOpenPrayer(
    db: Database,
    ctx: Partial<SessionContext> = {},
  ): { db: Database; session?: PrayerSession } {
    const context = defaultContext({ progress_mode: "scroll", ...ctx });
    const sessionId = newId("session");
    const session: PrayerSession = {
      id: sessionId,
      template_id: "",
      title: "Open Prayer",
      context,
      created_at: new Date().toISOString(),
      cursor: 0,
    };
    const item: SessionItem = {
      id: newId("item"),
      session_id: sessionId,
      kind: "open_prayer",
      position: 0,
      title: "Open Prayer",
      body: "Say whatever you want to say to God — thanks, sorrow, a question, a plea, or nothing in particular. Take as long as you like.",
      progress_mode: context.progress_mode,
      completion_status: "pending",
      completion_method: null,
    };
    return {
      db: {
        ...db,
        sessions: [session, ...db.sessions],
        session_items: [...db.session_items, item],
      },
      session,
    };
  },
  setCursor(db: Database, sessionId: ID, cursor: number): Database {
    return {
      ...db,
      sessions: db.sessions.map((s) => (s.id === sessionId ? { ...s, cursor } : s)),
    };
  },
  toggleItemDone(db: Database, itemId: ID): Database {
    return {
      ...db,
      session_items: db.session_items.map((i) =>
        i.id === itemId
          ? i.completion_status === "complete"
            ? uncompleteSessionItem(i)
            : completeSessionItem(i, "manual")
          : i,
      ),
    };
  },
  saveSessionReflection(db: Database, sessionId: ID, itemId: ID, text: string): Database {
    const item = db.session_items.find((i) => i.id === itemId);
    if (!item || item.kind !== "reflection") return db;
    const body = text.trim();
    const config = (item.configuration ?? {}) as { reflection_id?: ID; response?: string };
    const existingId = config.reflection_id;

    // Emptying the field clears the saved entry and re-opens the step.
    if (!body) {
      return {
        ...db,
        reflections: existingId
          ? db.reflections.filter((r) => r.id !== existingId)
          : db.reflections,
        session_items: db.session_items.map((i) =>
          i.id === itemId ? { ...uncompleteSessionItem(i), configuration: {} } : i,
        ),
      };
    }

    // Dual-link: the movement (session_item) for granularity, the session
    // (prayer_session) for grouping. The movement name is the human tag.
    const sessionTitle = db.sessions.find((s) => s.id === sessionId)?.title;
    const links: Reflection["links"] = [
      { target_type: "session_item", target_id: itemId, label: item.title },
      {
        target_type: "prayer_session",
        target_id: sessionId,
        ...(sessionTitle ? { label: sessionTitle } : {}),
      },
    ];
    const reflectionId = existingId ?? newId("reflection");
    const existing = existingId ? db.reflections.find((r) => r.id === existingId) : undefined;
    const reflection: Reflection = {
      id: reflectionId,
      title: item.title,
      body,
      mode: "written",
      links,
      photo_count: existing?.photo_count ?? 0,
      created_at: existing?.created_at ?? new Date().toISOString(),
    };
    const reflections = existing
      ? db.reflections.map((r) => (r.id === reflectionId ? reflection : r))
      : [reflection, ...db.reflections];

    return {
      ...db,
      reflections,
      session_items: db.session_items.map((i) =>
        i.id === itemId
          ? {
              ...completeSessionItem(i, "manual"),
              configuration: {
                ...(i.configuration ?? {}),
                reflection_id: reflectionId,
                response: body,
              },
            }
          : i,
      ),
    };
  },
  /**
   * Complete an Open Prayer step. Unlike a reflection, an empty body does *not*
   * re-open the step or delete anything: an uncaptured open prayer is saved as
   * an empty, completed item, because the prayer happened between God and the
   * user whether or not any of it was written down (PRD §23A, ACTS-108).
   *
   * The words live on the item's `configuration`, not in the reflections
   * journal — an open prayer is speech *to* God, not a journal entry about it.
   */
  saveSessionOpenPrayer(db: Database, _sessionId: ID, itemId: ID, text: string): Database {
    const item = db.session_items.find((i) => i.id === itemId);
    if (!item || item.kind !== "open_prayer") return db;
    const body = text.trim();
    return {
      ...db,
      session_items: db.session_items.map((i) =>
        i.id === itemId
          ? {
              ...completeSessionItem(i, "manual"),
              configuration: { ...(i.configuration ?? {}), open_prayer: body },
            }
          : i,
      ),
    };
  },
  reopenSessionOpenPrayer(db: Database, itemId: ID): Database {
    const item = db.session_items.find((i) => i.id === itemId);
    if (!item || item.kind !== "open_prayer") return db;
    return {
      ...db,
      session_items: db.session_items.map((i) => (i.id === itemId ? uncompleteSessionItem(i) : i)),
    };
  },
  /**
   * Keep an open prayer as a reusable Personal Prayer (PRD §23A, ACTS-108) —
   * the user's own words, offered back to them as something they can pray again
   * or drop into another devotion.
   *
   * It carries no source: the provenance *is* that the user wrote it, and
   * inventing an origin would be dishonest (see the provenance rules in
   * `taxonomy.ts`). `saved_prayer_id` on the item records that this already
   * happened, so the offer never duplicates the prayer.
   */
  saveOpenPrayerAsPrayer(db: Database, itemId: ID, title: string): Database {
    const item = db.session_items.find((i) => i.id === itemId);
    if (!item || item.kind !== "open_prayer") return db;
    const config = (item.configuration ?? {}) as { open_prayer?: string; saved_prayer_id?: ID };
    const body = (config.open_prayer ?? "").trim();
    // Nothing to keep, or already kept — an uncaptured prayer has no words to save.
    if (!body || config.saved_prayer_id) return db;

    const now = new Date().toISOString();
    const prayerId = newId("prayer");
    const versionId = newId("ver");
    const prayer: Prayer = {
      id: prayerId,
      title: title.trim() || "Open Prayer",
      prayer_type: "other",
      expression_type: "vocal",
      tags: ["Personal"],
      favorite: false,
      default_version_id: versionId,
      created_at: now,
    };
    const version: PrayerVersion = {
      id: versionId,
      prayer_id: prayerId,
      label: "As prayed",
      body,
      language: "en",
      created_at: now,
    };
    return {
      ...db,
      prayers: [...db.prayers, prayer],
      prayer_versions: [...db.prayer_versions, version],
      session_items: db.session_items.map((i) =>
        i.id === itemId
          ? { ...i, configuration: { ...(i.configuration ?? {}), saved_prayer_id: prayerId } }
          : i,
      ),
    };
  },
  setSessionPassage(db: Database, sessionId: ID, reference: string, text: string): Database {
    const ref = reference.trim();
    const body = text.trim();
    return {
      ...db,
      session_items: db.session_items.map((i) =>
        i.session_id === sessionId && i.kind === "scripture"
          ? {
              ...i,
              reference: ref || undefined,
              body: body || undefined,
              title: ref || "Scripture",
            }
          : i,
      ),
    };
  },
  finishSession(db: Database, sessionId: ID): Database {
    const session = db.sessions.find((s) => s.id === sessionId);
    // A recurring plan rolls forward to its next occurrence when finished.
    let session_plans = db.session_plans;
    const plan = session?.plan_id
      ? db.session_plans.find((p) => p.id === session.plan_id)
      : undefined;
    if (plan && plan.recurrence.freq !== "none") {
      // Advance to the next occurrence; a null means the series (count/until) is
      // spent, so leave the plan on its last date and stop rolling forward.
      const nextDate = nextOccurrence(
        plan.starts_on ?? plan.date,
        plan.recurrence,
        plan.date ?? todayISO(),
      );
      if (nextDate) {
        session_plans = db.session_plans.map((p) =>
          p.id === plan.id ? { ...p, date: nextDate } : p,
        );
      }
    }

    let completedPlanId: ID | undefined;
    // A single prayer prayed ad-hoc (search → play → finish; template_id "" and no
    // plan) is captured as a saved session: today, once, so it lands in Sessions.
    if (session && !session.plan_id && session.template_id === "") {
      const planItems: TemplateItem[] = db.session_items
        .filter((i) => i.session_id === sessionId && i.prayer_id)
        .sort((a, b) => a.position - b.position)
        .map((i, idx) => ({
          id: newId("titem"),
          template_id: "",
          kind: "prayer",
          position: idx,
          prayer_id: i.prayer_id,
          ...(i.prayer_version_id ? { prayer_version_id: i.prayer_version_id } : {}),
          repetition_count: 1,
          optional: false,
        }));
      if (planItems.length > 0) {
        completedPlanId = newId("plan");
        session_plans = [
          {
            id: completedPlanId,
            template_id: "",
            purpose: session.title,
            date: todayISO(),
            starts_on: todayISO(),
            recurrence: { ...RECURRENCE_ONCE },
            context: session.context,
            items: planItems,
            created_at: new Date().toISOString(),
          },
          ...session_plans,
        ];
      }
    }

    // ACTS-191: record the chosen scripture as a kept quote — one per passage, a
    // "prayed" touch per sitting (deduped, so the library shows it once).
    const knowledge_items = session ? recordScripturePrayed(db, session) : db.knowledge_items;

    return {
      ...db,
      session_plans,
      knowledge_items,
      sessions: db.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              completed_at: new Date().toISOString(),
              ...(completedPlanId ? { plan_id: completedPlanId } : {}),
            }
          : s,
      ),
    };
  },
  deleteSession(db: Database, sessionId: ID): Database {
    return {
      ...db,
      sessions: db.sessions.filter((s) => s.id !== sessionId),
      session_items: db.session_items.filter((i) => i.session_id !== sessionId),
    };
  },
  /**
   * Drop one Lectio session if it's empty (ACTS-141) — no journaling and no
   * progress. Tapping "Begin" persists a session immediately, so backing out
   * without writing anything leaves an empty sitting behind; this reaps it on
   * exit. No-op for any non-Lectio session or one with content.
   */
  pruneSessionIfEmptyLectio(db: Database, sessionId: ID): Database {
    if (!isEmptyLectioSession(db, sessionId)) return db;
    return {
      ...db,
      sessions: db.sessions.filter((s) => s.id !== sessionId),
      session_items: db.session_items.filter((i) => i.session_id !== sessionId),
    };
  },
  /** Sweep every empty Lectio session (ACTS-141) — a backstop, run on load. */
  pruneEmptyLectioSessions(db: Database): Database {
    const empties = new Set(
      db.sessions.filter((s) => isEmptyLectioSession(db, s.id)).map((s) => s.id),
    );
    if (empties.size === 0) return db;
    return {
      ...db,
      sessions: db.sessions.filter((s) => !empties.has(s.id)),
      session_items: db.session_items.filter((i) => !empties.has(i.session_id)),
    };
  },
  /** Add or update a saved session plan (upsert by id). */
  saveSessionPlan(db: Database, plan: SessionPlan): Database {
    const exists = db.session_plans.some((p) => p.id === plan.id);
    return {
      ...db,
      session_plans: exists
        ? db.session_plans.map((p) => (p.id === plan.id ? plan : p))
        : [plan, ...db.session_plans],
    };
  },
  deleteSessionPlan(db: Database, planId: ID): Database {
    return { ...db, session_plans: db.session_plans.filter((p) => p.id !== planId) };
  },
  addIntention(db: Database, intention: Intention): Database {
    return { ...db, intentions: [...db.intentions, intention] };
  },
  saveImportDraft(db: Database, draft: ImportDraft): Database {
    return {
      ...db,
      sources: db.sources.some((s) => s.id === draft.source.id)
        ? db.sources
        : [...db.sources, draft.source],
      import_drafts: [draft, ...db.import_drafts.filter((d) => d.id !== draft.id)],
    };
  },
  /** Commits a reviewed import draft into the library. */
  applyImportDraft(db: Database, draftId: ID): Database {
    const draft = db.import_drafts.find((d) => d.id === draftId);
    if (!draft) return db;
    let next = db;
    /** Prayers saved by this draft, in document order — used to build the devotion. */
    const bundle: Array<{ prayer_id: ID; repetition_count: number }> = [];
    const headings: Array<{ index: number; label: string }> = [];
    /**
     * Notes the source carries about the devotion. Explicit notes win; otherwise
     * the prose blocks detected in the document (common for imported URLs).
     */
    const sourceNotes =
      draft.devotion?.notes?.trim() ||
      draft.candidates
        .filter((c) => c.classification === "source_material")
        .map((c) => `${c.title}\n${c.body}`.trim())
        .join("\n\n")
        .trim();
    for (const c of draft.candidates) {
      if (c.decision === "skip") continue;
      const repetition_count = detectRepetitionCount(c.title, c.body);
      if (c.decision === "use_existing") {
        if (c.duplicate_of_prayer_id)
          bundle.push({ prayer_id: c.duplicate_of_prayer_id, repetition_count });
        continue;
      }
      if (c.decision === "save_alternate_version" && c.duplicate_of_prayer_id) {
        // Alternate wordings are their own prayer record inside the same group,
        // so the imported devotion can use this exact wording.
        const base = next.prayers.find((p) => p.id === c.duplicate_of_prayer_id);
        const variantId = newId("prayer");
        const variantVersionId = newId("ver");
        if (base) {
          next = mutations.upsertPrayer(
            next,
            {
              ...base,
              id: variantId,
              variant_group_id: variantGroupId(base),
              variant_label: `From ${draft.source.name}`,
              is_default_variant: false,
              favorite: false,
              default_version_id: variantVersionId,
              source_id: draft.source.id,
              created_at: new Date().toISOString(),
            },
            {
              id: variantVersionId,
              prayer_id: variantId,
              label: `From ${draft.source.name}`,
              body: c.body,
              language: "en",
              source_id: draft.source.id,
              created_at: new Date().toISOString(),
            },
          );
          bundle.push({ prayer_id: variantId, repetition_count });
        } else {
          bundle.push({ prayer_id: c.duplicate_of_prayer_id, repetition_count });
        }
        continue;
      }
      if (c.classification === "prayer" || c.classification === "prayer_version") {
        const prayerId = newId("prayer");
        const versionId = newId("ver");
        const title = draft.devotion ? stripRepetition(c.title) || c.title : c.title;
        next = mutations.upsertPrayer(
          next,
          {
            id: prayerId,
            title,
            prayer_type: c.prayer_type ?? "devotional",
            expression_type: c.expression_type ?? "vocal",
            tags: ["imported"],
            favorite: false,
            default_version_id: versionId,
            variant_group_id: prayerId,
            variant_label: "Imported",
            is_default_variant: true,
            source_id: draft.source.id,
            created_at: new Date().toISOString(),
          },
          {
            id: versionId,
            prayer_id: prayerId,
            label: "Imported",
            body: c.body,
            language: "en",
            source_id: draft.source.id,
            created_at: new Date().toISOString(),
          },
        );
        bundle.push({ prayer_id: prayerId, repetition_count });
      }
      if (c.classification === "mystery" || c.classification === "mystery_meditation") {
        headings.push({ index: bundle.length, label: c.title });
      }
      if (c.classification === "how_to") {
        const howToId = newId("howto");
        next = {
          ...next,
          how_tos: [
            ...next.how_tos,
            {
              id: howToId,
              title: c.title,
              summary: `Imported from ${draft.source.name} · source: ${
                draft.source.attribution ?? "self"
              }`,
              source_id: draft.source.id,
              template_id: c.link_template_id,
              steps: c.body
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean)
                .map((text, i) => ({
                  id: `${howToId}-s${i}`,
                  how_to_id: howToId,
                  position: i,
                  text,
                })),
            },
          ],
        };
      }
    }

    // A devotion is a bundle over the same single prayers, never a copy of them.
    if (draft.devotion && bundle.length > 0) {
      const templateId = newId("template");
      const items: TemplateItem[] = [];
      bundle.forEach((entry, index) => {
        const heading = headings.find((h) => h.index === index);
        if (heading) {
          items.push({
            id: newId("titem"),
            template_id: templateId,
            kind: "heading",
            position: items.length,
            label: heading.label,
            repetition_count: 1,
            optional: false,
          });
        }
        items.push({
          id: newId("titem"),
          template_id: templateId,
          kind: "prayer",
          position: items.length,
          prayer_id: entry.prayer_id,
          repetition_count: entry.repetition_count,
          optional: false,
        });
      });
      next = mutations.saveTemplate(
        next,
        {
          id: templateId,
          name: draft.devotion.name,
          description: draft.devotion.description ?? `Imported from ${draft.source.name}`,
          // Notes the source gives about the devotion: whatever the user kept,
          // otherwise the prose blocks detected in the document.
          ...(sourceNotes ? { notes: sourceNotes } : {}),
          kind: "standard",
          mystery_presentation: "title_and_description",
          mystery_count: 0,
          // Reviewed default schedule (e.g. a "54-day" novena detected from the text).
          ...(draft.devotion.recurrence ? { default_recurrence: draft.devotion.recurrence } : {}),
          ...(draft.devotion.hour ? { default_hour: draft.devotion.hour } : {}),
          ...(draft.devotion.start_time ? { default_start_time: draft.devotion.start_time } : {}),
          source_id: draft.source.id,
          built_in: false,
          created_at: new Date().toISOString(),
        },
        items,
      );
      // Imported how-to guides with no target belong to the devotion just created.
      next = {
        ...next,
        how_tos: next.how_tos.map((h) =>
          h.source_id === draft.source.id && !h.template_id ? { ...h, template_id: templateId } : h,
        ),
      };
    }

    return {
      ...next,
      import_drafts: next.import_drafts.filter((d) => d.id !== draftId),
    };
  },

  addSource(db: Database, source: Source): Database {
    return { ...db, sources: [source, ...db.sources] };
  },
  upsertSource(db: Database, source: Source): Database {
    const exists = db.sources.some((s) => s.id === source.id);
    return {
      ...db,
      sources: exists
        ? db.sources.map((s) => (s.id === source.id ? source : s))
        : [source, ...db.sources],
    };
  },

  // --- Mystery bodies (versions) ---------------------------------------
  upsertMysteryContent(db: Database, content: MysteryContent): Database {
    const exists = db.mystery_contents.some((c) => c.id === content.id);
    return {
      ...db,
      mystery_contents: exists
        ? db.mystery_contents.map((c) => (c.id === content.id ? content : c))
        : [...db.mystery_contents, content],
    };
  },
  /** Remove one mystery body (all rows sharing a body_key) — its whole version. */
  deleteMysteryBody(db: Database, bodyKey: string): Database {
    return {
      ...db,
      mystery_contents: db.mystery_contents.filter((c) => (c.body_key ?? "reflection") !== bodyKey),
    };
  },

  // --- Journey layer: Reflection / Learning / Mass ---------------------
  addReflection(db: Database, reflection: Reflection): Database {
    return { ...db, reflections: [reflection, ...db.reflections] };
  },
  updateReflection(db: Database, reflection: Reflection): Database {
    return {
      ...db,
      reflections: db.reflections.map((r) => (r.id === reflection.id ? reflection : r)),
    };
  },
  deleteReflection(db: Database, id: ID): Database {
    return { ...db, reflections: db.reflections.filter((r) => r.id !== id) };
  },
  addKnowledgeItem(db: Database, item: KnowledgeItem): Database {
    return { ...db, knowledge_items: [normalizeScriptureRef(item), ...db.knowledge_items] };
  },
  updateKnowledgeItem(db: Database, item: KnowledgeItem): Database {
    const next = normalizeScriptureRef(item);
    return {
      ...db,
      knowledge_items: db.knowledge_items.map((i) => (i.id === next.id ? next : i)),
    };
  },
  setKnowledgeStatus(db: Database, id: ID, status: KnowledgeStatus): Database {
    return {
      ...db,
      knowledge_items: db.knowledge_items.map((i) => (i.id === id ? { ...i, status } : i)),
    };
  },
  deleteKnowledgeItem(db: Database, id: ID): Database {
    // Drop the item, and clear any quote's `source_item_id` that pointed at it so
    // no dangling reference is left behind (ACTS-183). The quote itself survives —
    // it keeps its free-text `source`; only the link is removed.
    return {
      ...db,
      knowledge_items: db.knowledge_items
        .filter((i) => i.id !== id)
        .map((i) => (i.source_item_id === id ? { ...i, source_item_id: undefined } : i)),
    };
  },
  /** Toggle the item-level "Pin to Home" flag (ACTS-137). Independent of link favorites. */
  toggleItemPinned(db: Database, id: ID): Database {
    return {
      ...db,
      knowledge_items: db.knowledge_items.map((i) =>
        i.id === id ? { ...i, pinned: !i.pinned } : i,
      ),
    };
  },
  /** Toggle a Home pin on one Content link (by item + link index). ACTS-177. */
  toggleContentLinkPin(db: Database, itemId: ID, linkIndex: number): Database {
    return {
      ...db,
      knowledge_items: db.knowledge_items.map((i) =>
        i.id === itemId
          ? {
              ...i,
              links: (i.links ?? []).map((l, idx) =>
                idx === linkIndex ? { ...l, pinned: !l.pinned } : l,
              ),
            }
          : i,
      ),
    };
  },
  upsertVoice(db: Database, voice: Voice): Database {
    const exists = db.voices.some((v) => v.id === voice.id);
    return {
      ...db,
      voices: exists
        ? db.voices.map((v) => (v.id === voice.id ? voice : v))
        : [voice, ...db.voices],
    };
  },
  deleteVoice(db: Database, id: ID): Database {
    return {
      ...db,
      voices: db.voices.filter((v) => v.id !== id),
      // Orphan any content that pointed at this Voice, rather than delete it.
      knowledge_items: db.knowledge_items.map((i) =>
        i.voice_id === id ? { ...i, voice_id: undefined, collection_id: undefined } : i,
      ),
    };
  },
  /** Toggle a Home pin on one Voice channel (by voice + channel id). ACTS-177. */
  toggleCollectionPin(db: Database, voiceId: ID, collectionId: ID): Database {
    return {
      ...db,
      voices: db.voices.map((v) =>
        v.id === voiceId
          ? {
              ...v,
              collections: (v.collections ?? []).map((c) =>
                c.id === collectionId ? { ...c, pinned: !c.pinned } : c,
              ),
            }
          : v,
      ),
    };
  },
  addMassExperience(db: Database, mass: MassExperience): Database {
    return { ...db, mass_experiences: [mass, ...db.mass_experiences] };
  },
  updateSettings(db: Database, patch: Partial<AppSettings>): Database {
    return { ...db, settings: { ...db.settings, ...patch } };
  },
  setDailyTemplate(db: Database, templateId: ID | undefined): Database {
    return { ...db, settings: { ...db.settings, daily_template_id: templateId } };
  },
  logExternalDailyRosary(
    db: Database,
    { appLabel, url }: { appLabel: string; url: string },
  ): Database {
    const today = todayISO();
    // The daily rosary's template — same resolution the daily surfaces use — so
    // this log dedupes against the pinned "Daily Rosary" row's "done today" state.
    const daily =
      (db.settings?.daily_template_id
        ? db.templates.find((t) => t.id === db.settings?.daily_template_id)
        : undefined) ??
      db.templates.find((t) => t.id === "tpl-rosary") ??
      db.templates[0];
    const templateId = daily?.id ?? "tpl-rosary";
    // Idempotent: one external daily log per day (guards double-taps).
    const alreadyLogged = db.sessions.some(
      (s) =>
        !!s.external_app &&
        !s.plan_id &&
        s.template_id === templateId &&
        (s.completed_at ?? "").slice(0, 10) === today,
    );
    if (alreadyLogged) return db;
    const now = new Date().toISOString();
    const session: PrayerSession = {
      id: newId("session"),
      template_id: templateId,
      title: daily?.name ?? "Daily Rosary",
      context: {
        date: today,
        progress_mode: "scroll",
        include_optional: false,
        condition_tags: [],
        prayer_version_overrides: {},
        audio_enabled: false,
      },
      created_at: now,
      completed_at: now,
      cursor: 0,
      external_app: appLabel,
      external_url: url,
    };
    return { ...db, sessions: [session, ...db.sessions] };
  },
};

export type { SessionItem };
