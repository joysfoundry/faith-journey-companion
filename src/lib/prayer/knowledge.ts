import type {
  Collection,
  CollectionKind,
  CollectionPlatform,
  ID,
  KnowledgeCategory,
  KnowledgeItem,
  KnowledgeStatus,
  LinkPlatform,
  MediaFormat,
  Prayer,
  QuoteKind,
  Source,
  Voice,
  VoiceKind,
} from "./types";

/**
 * The user-facing name for the "who" concept — a person/org/ministry God works
 * through. Kept in ONE place so it can be renamed without touching the app.
 */
export const VOICE_LABEL = "Vessels";
export const VOICE_LABEL_SINGULAR = "Vessel";

/**
 * Every distinct tag already used across content and prayers, de-duped
 * case-insensitively (first-seen spelling wins) and sorted. Feeds the tag
 * autocomplete so the vocabulary stays connected instead of fragmenting
 * (ACTS-186). Tags are still loose strings — a real Tag entity is ACTS-203.
 */
export function allTags(items: KnowledgeItem[], prayers: Prayer[]): string[] {
  const seen = new Map<string, string>();
  const add = (t: string) => {
    const trimmed = t.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) seen.set(key, trimmed);
  };
  for (const it of items) (it.tags ?? []).forEach(add);
  for (const p of prayers) (p.tags ?? []).forEach(add);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/**
 * Suggestions for a provenance "Source" field (ACTS-186): the Vessels you
 * already have (so a source can LINK to its publisher, e.g. USCCB) plus the
 * distinct Source names you've used before (so the same provenance isn't retyped
 * differently). Voice ids are prefixed `voice:`; source-name-only suggestions
 * `src:` — the caller reads the prefix to decide whether to store a link.
 */
export function sourceAttributionSuggestions(
  voices: Voice[],
  sources: Source[],
): { id: string; name: string; sublabel?: string | undefined }[] {
  const out: { id: string; name: string; sublabel?: string | undefined }[] = [];
  const voiceNames = new Set(voices.map((v) => v.name.trim().toLowerCase()));
  for (const v of voices) {
    out.push({
      id: `voice:${v.id}`,
      name: v.name,
      sublabel: VOICE_KIND_LABELS[v.kind].toLowerCase(),
    });
  }
  const seen = new Set<string>();
  for (const s of sources) {
    const key = s.name.trim().toLowerCase();
    if (!key || seen.has(key) || voiceNames.has(key)) continue;
    seen.add(key);
    out.push({ id: `src:${s.name.trim()}`, name: s.name.trim(), sublabel: "source" });
  }
  return out;
}

/**
 * The user-facing name for the whole *section* (Home card, nav, page title,
 * back buttons). Separate from the concept label so the two can diverge; both
 * are "Vessels" today. Route `/formation`, code identifiers stay `Knowledge`.
 */
export const SECTION_LABEL = "Vessels";

/**
 * The fuller name for the section, used where there's room to say what it holds
 * (the Home card header, the `/formation` page title). Tight spots — nav, back
 * buttons, meta titles — keep the short {@link SECTION_LABEL}.
 */
export const SECTION_LABEL_LONG = "Vessels of Knowledge";

/* -------------------------------- Content -------------------------------- */

/** Human labels for a content item's category (used in rows, the Add picker). */
export const CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  book: "Book",
  article: "Article",
  post: "Post",
  quote: "Quote",
  program: "Program",
};

/** The content categories offered in the Add form, in menu order (ACTS-204:
 *  `video`/`podcast` retired — those are FORMATS, carried by `media`). */
export const CATEGORY_OPTIONS: KnowledgeCategory[] = [
  "book",
  "article",
  "post",
  "quote",
  "program",
];

/**
 * Home / Library grouping for Content. Several categories collapse into one
 * display group ("Media" gathers video/podcast/article/post).
 */
export type KnowledgeGroup = "program" | "book" | "media" | "quote";

export const GROUP_LABELS: Record<KnowledgeGroup, string> = {
  program: "Programs",
  book: "Books",
  media: "Media",
  quote: "Quotes",
};

// ACTS-204: the "Media" catch-all filter is retired — format is its own axis
// (`media`) now, so article/post are just references reachable via All/Voices.
// "media" stays as an internal group bucket (no pill).
export const GROUP_ORDER: KnowledgeGroup[] = ["program", "book", "quote"];

/** Which display group a content item belongs to. */
export function groupOf(category: KnowledgeCategory): KnowledgeGroup {
  if (category === "program") return "program";
  if (category === "book") return "book";
  if (category === "quote") return "quote";
  return "media"; // article | post — references (no filter pill, ACTS-204)
}

/** A quote = content whose payload is text (`body`), not a title or a link. */
export function isQuote(item: KnowledgeItem): boolean {
  return item.category === "quote";
}

/** The quotation text, from `body` (falls back to `title` for legacy safety). */
export function quoteBody(item: KnowledgeItem): string {
  return (item.body ?? item.title ?? "").trim();
}

/* ------------------- Quote ↔ source content (ACTS-183) ------------------- */

/**
 * The content item a quote was saved *from*, resolved via `source_item_id`.
 * Undefined when the quote is unlinked or the source no longer exists.
 */
export function sourceItemOf(
  item: KnowledgeItem,
  items: KnowledgeItem[],
): KnowledgeItem | undefined {
  if (!item.source_item_id) return undefined;
  return items.find((i) => i.id === item.source_item_id);
}

/**
 * Every quote saved from a given content item — the reverse of `source_item_id`,
 * powering the "Quotes from this" listing on any content's detail page. Works for
 * any category (book, podcast, video, article, post), newest first.
 */
export function quotesFromItem(sourceId: ID, items: KnowledgeItem[]): KnowledgeItem[] {
  return items
    .filter((i) => i.category === "quote" && i.source_item_id === sourceId)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/**
 * The content category to mint when turning a quote into a new source item via
 * "Add as content" — a book quote makes a `book`, an article quote an `article`,
 * and an open/scripture quote defaults to `book` (the user can change it). The
 * link (`source_item_id`) is orthogonal to `quote_kind`, so this is only a
 * sensible starting category, not a constraint.
 */
export function defaultSourceCategory(quote: KnowledgeItem): KnowledgeCategory {
  const k = quoteKind(quote);
  if (k === "book") return "book";
  if (k === "article") return "article";
  return "book";
}

/* --------------------------- Quote kinds (ACTS-181) ---------------------- */

/** Human labels for the kind chooser when adding/editing a quote. */
export const QUOTE_KIND_LABELS: Record<QuoteKind, string> = {
  open: "Heard / read",
  scripture: "Scripture",
  book: "Book",
  article: "Article",
};

/** Quote kinds offered in the chooser, in menu order. */
export const QUOTE_KIND_OPTIONS: QuoteKind[] = ["open", "scripture", "book", "article"];

/** The effective kind of a quote — legacy quotes with none read as "open". */
export function quoteKind(item: KnowledgeItem): QuoteKind {
  return item.quote_kind ?? "open";
}

/**
 * The attribution byline for a quote — the words after the em dash. Scripture
 * shows its citation ("Lk 1:26–38"); everything else shows the Vessel (author),
 * else a free-text `creator`, with the book/media name (`source`) appended when
 * present. `hideVoice` drops the Vessel name under its own group header.
 */
export function quoteByline(
  item: KnowledgeItem,
  voices?: Voice[],
  opts?: { hideVoice?: boolean | undefined },
): string | undefined {
  if (quoteKind(item) === "scripture") return item.scripture_ref?.trim() || undefined;
  const voiceName =
    !opts?.hideVoice && item.voice_id
      ? voices?.find((v) => v.id === item.voice_id)?.name
      : undefined;
  const who = voiceName ?? item.creator?.trim();
  return [who, item.source?.trim()].filter(Boolean).join(", ") || undefined;
}

/**
 * The label to show for a content item. A quote has no title, so use a trimmed
 * snippet of its text; everything else uses its `title`.
 */
export function contentTitle(item: KnowledgeItem): string {
  if (item.category !== "quote") return item.title;
  const q = quoteBody(item);
  if (!q) return "Quote";
  return q.length > 60 ? `${q.slice(0, 57).trimEnd()}…` : q;
}

/**
 * A Bible-reading program. These display under the Home "Word" section instead
 * of the Knowledge → Programs group (still a `program` in the Library).
 */
export function isScriptureProgram(item: KnowledgeItem): boolean {
  return item.category === "program" && !!item.reads_scripture;
}

/** Best-guess default for the "reads through Scripture" toggle when adding a program. */
export function detectScriptureProgram(url?: string, title?: string, source?: string): boolean {
  const hay = `${url ?? ""} ${title ?? ""} ${source ?? ""}`.toLowerCase();
  if (/reading-plans?/.test(hay) && hay.includes("bible.com")) return true;
  return /\bbible\b|\bscripture\b|\bgospel\b|\bnew testament\b|\bold testament\b/.test(hay);
}

/* -------------------------------- Voices --------------------------------- */

export const VOICE_KIND_LABELS: Record<VoiceKind, string> = {
  individual: "Individual",
  organization: "Organization",
  ministry: "Ministry",
};

export const VOICE_KIND_OPTIONS: VoiceKind[] = ["individual", "organization", "ministry"];

/* ------------------------- Channels / link platforms ---------------------- */

/** Human labels for a channel/link platform. */
export const LINK_PLATFORM_LABELS: Record<LinkPlatform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  x: "X",
  facebook: "Facebook",
  podcast: "Podcast",
  primevideo: "Prime Video",
  website: "Website",
  store: "Store",
  other: "Link",
};

/**
 * A channel's primary distribution (ACTS-204) — the first {platform, url}, which
 * Home/pins open and which drives the icon/label. undefined only for a malformed
 * channel with no platforms.
 */
export function collectionPrimary(channel: Collection): CollectionPlatform | undefined {
  return channel.platforms[0];
}

/** Every {platform, url} a channel is distributed on. */
export function collectionPlatforms(channel: Collection): CollectionPlatform[] {
  return channel.platforms;
}

/** Display label for a channel — its show name if set, else the primary platform. */
export function collectionLabel(channel: Collection): string {
  const primary = collectionPrimary(channel);
  return channel.label?.trim() || (primary ? LINK_PLATFORM_LABELS[primary.platform] : "Collection");
}

/**
 * The user-facing word for a channel's KIND (ACTS-204) — how the middle tier is
 * shown so the loaded word "channel" never surfaces: "Sunday Homilies · Series".
 * The umbrella word in the UI is **Series** (JC, 2026-12-11); "Show" was retired —
 * a show is a movie or TV series (`tv`).
 */
export const COLLECTION_KIND_LABELS: Record<CollectionKind, string> = {
  series: "Series",
  podcast: "Podcast",
  youtube: "YouTube Channel",
  program: "Program",
  tv: "Movie or TV Series",
  social: "Social Profile",
  articles: "Articles",
  store: "Store",
  other: "Website",
};

/** Collection kinds offered in the editor, in menu order. */
export const COLLECTION_KIND_OPTIONS: CollectionKind[] = [
  "series",
  "podcast",
  "youtube",
  "program",
  "tv",
  "social",
  "other",
  "articles",
  "store",
];

/**
 * What a channel's CONTENT is called, derived from its kind (ACTS-204) — the
 * container names its children. A "lesson" is a lesson because it sits in a
 * program, even when the lesson is really a video; a "post" may be a reel or a
 * picture. `count` picks the plural. The underlying media can still vary.
 */
export function contentNoun(kind: CollectionKind | undefined, count = 1): string {
  const nouns: Record<CollectionKind, [string, string]> = {
    series: ["episode", "episodes"],
    podcast: ["episode", "episodes"],
    youtube: ["video", "videos"],
    program: ["lesson", "lessons"],
    tv: ["episode", "episodes"],
    social: ["post", "posts"],
    articles: ["article", "articles"],
    store: ["product", "products"],
    other: ["item", "items"],
  };
  const pair = nouns[kind ?? "other"];
  return count === 1 ? pair[0] : pair[1];
}

/**
 * The display noun for one piece of Content (ACTS-204). A `post` is the
 * catch-all for a media piece, so name it by what it is: its collection's noun
 * when it's filed under one (a podcast's piece is an "Episode"), else from the
 * link (a reel → "Reel", a YouTube/Vimeo link → "Video", a podcast app →
 * "Episode") or its format (video/audio). Other categories keep their label.
 * Display only — the stored `category` is unchanged.
 */
export function pieceLabel(
  category: KnowledgeCategory,
  ctx: {
    url?: string | undefined;
    media?: MediaFormat | undefined;
    collectionKind?: CollectionKind | undefined;
  } = {},
): string {
  if (category !== "post") return CATEGORY_LABELS[category];
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const kind = ctx.collectionKind;
  if (kind && kind !== "social" && kind !== "store" && kind !== "other") {
    return cap(contentNoun(kind));
  }
  const { host, path } = hostAndPath(ctx.url);
  if (/\/(reels?)\//.test(`${path}/`)) return "Reel";
  if (/\/shorts\//.test(`${path}/`)) return "Short";
  if (host.includes("youtube.com") || host.includes("youtu.be") || host.includes("vimeo.com")) {
    return "Video";
  }
  if (host.includes("podcasts.apple.com") || host.includes("open.spotify.com")) return "Episode";
  // Prime Video: under a TV series it's an Episode (above); on its own, a Movie.
  if (isPrimeVideo(ctx.url)) return "Movie";
  if (ctx.media === "video") return "Video";
  if (ctx.media === "audio") return "Episode";
  return CATEGORY_LABELS.post;
}

/** Display label for a media format (ACTS-204). */
export const MEDIA_LABELS: Record<MediaFormat, string> = {
  text: "Text",
  audio: "Audio",
  video: "Video",
  image: "Image",
};

/** Media formats offered in the editor, in menu order. */
export const MEDIA_OPTIONS: MediaFormat[] = ["text", "audio", "video", "image"];

/**
 * The default media format for a channel kind (ACTS-204) — a podcast is audio, a
 * show is video, articles are text. A starting guess the user can change (a
 * program lesson may be text or video; a social post may be image or video).
 */
export function mediaFromCollectionKind(kind: CollectionKind | undefined): MediaFormat {
  switch (kind) {
    case "series": // most ongoing series are listened to (Hallow, homilies) — editable
    case "podcast":
      return "audio";
    case "youtube":
    case "tv":
      return "video";
    case "program":
      return "video";
    case "social":
      return "image";
    case "articles":
      return "text";
    default:
      return "text";
  }
}

/**
 * Backfill a media format from the legacy content `category` (ACTS-204) — so
 * items saved before the media axis existed still filter by format. A best
 * guess, editable afterward.
 */
export function mediaFromCategory(category: KnowledgeCategory): MediaFormat {
  switch (category) {
    case "post":
      return "image";
    case "book":
    case "article":
    case "quote":
    case "program":
    default:
      return "text";
  }
}

/**
 * Best-guess media format from a URL (ACTS-204) — used when creating content from
 * a pasted link, more accurate than guessing from the category. YouTube/Vimeo/
 * TikTok/a reel → video; a podcast host → audio; Instagram (non-reel) → image;
 * else text. Editable afterward.
 */
export function detectMedia(url?: string): MediaFormat {
  const { host, path } = hostAndPath(url);
  if (!host) return "text";
  if (
    host.includes("youtube.com") ||
    host.includes("youtu.be") ||
    host.includes("vimeo.com") ||
    host.includes("tiktok.com") ||
    /\/reel\//.test(path)
  ) {
    return "video";
  }
  if (host.includes("podcasts.apple.com") || host.includes("open.spotify.com")) return "audio";
  if (isAudioAppItem(host, path)) return "audio";
  if (isPrimeVideo(url)) return "video";
  if (host.includes("instagram.com")) return "image";
  return "text";
}

/**
 * Audio-first prayer apps (ACTS-204): an item page on Hallow is a guided audio
 * session (`hallow.com/prayers/1019175`), not an article. The bare site and its
 * menu pages stay collections.
 */
function isAudioAppItem(host: string, path: string): boolean {
  return (
    host.includes("hallow.com") &&
    path.replace(/\/+$/, "").length > 0 &&
    !isHallowMenuPage(host, path)
  );
}

/**
 * A Hallow menu page (`hallow.com/pages/12`, "Daily Prayers") lists many series, so
 * it's a Website collection, not something you listen to (ACTS-204, JC 2026-12-30).
 */
function isHallowMenuPage(host: string, path: string): boolean {
  return host.includes("hallow.com") && /^\/([a-z]{2}\/)?pages(\/|$)/.test(path);
}

/**
 * Starter tags read from a pasted link (ACTS-204) — a page under a `/prayers/`
 * section is tagged **Prayer** (Hallow's guided prayers, Ascension's novenas).
 * Suggested on the paste card; the user can drop it.
 */
export function tagsFromUrl(url?: string): string[] {
  const { path } = hostAndPath(url);
  return /\/prayers?\/[^/]+/.test(path) ? ["Prayer"] : [];
}

/**
 * Infer a channel's kind from its platform (ACTS-204) — the load-time backfill
 * for collections saved before `kind` existed, and the starting guess when a new
 * channel is added. A best guess only: a `/podcasts/` URL can hold a video show
 * (Ascension's homilies), so the kind stays editable.
 */
export function kindFromPlatform(platform: LinkPlatform): CollectionKind {
  switch (platform) {
    case "podcast":
      return "podcast";
    case "youtube":
      return "youtube";
    case "primevideo":
      return "tv";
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
}

/** The channel a content item came from, resolved against its Voice (if any). */
export function collectionOf(
  item: KnowledgeItem,
  voice: Voice | undefined,
): Collection | undefined {
  if (!voice || !item.collection_id) return undefined;
  return voice.collections?.find((c) => c.id === item.collection_id);
}

/** Platforms offered in the channel/link editor, in menu order. */
export const LINK_PLATFORM_OPTIONS: LinkPlatform[] = [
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

function hostAndPath(url?: string): { host: string; path: string } {
  const raw = (url ?? "").trim().toLowerCase();
  if (!raw) return { host: "", path: "" };
  try {
    const u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    return { host: u.hostname.replace(/^www\./, ""), path: u.pathname };
  } catch {
    return { host: raw, path: "" };
  }
}

/** Best-guess platform for a pasted link. */
export function detectPlatform(url?: string): LinkPlatform {
  const { host } = hostAndPath(url);
  if (!host) return "website";
  if (host.includes("instagram.com")) return "instagram";
  if (host.includes("tiktok.com")) return "tiktok";
  if (host.includes("youtube.com") || host.includes("youtu.be")) return "youtube";
  if (host.includes("x.com") || host.includes("twitter.com")) return "x";
  if (host.includes("facebook.com") || host.includes("fb.com")) return "facebook";
  if (host.includes("podcasts.apple.com") || host.includes("open.spotify.com")) return "podcast";
  if (isPrimeVideo(url)) return "primevideo";
  if (host.includes("amazon.") || host.includes("a.co") || host.includes("audible."))
    return "store";
  return "website";
}

/**
 * A Prime Video link (ACTS-204): primevideo.com, Amazon's video pages
 * (`amazon.com/gp/video/detail/<ASIN>`), or an Amazon search scoped to video
 * (`search-alias=instant-video`). Movies and TV — never a book.
 */
function isPrimeVideo(url?: string): boolean {
  const raw = (url ?? "").toLowerCase();
  const { host, path } = hostAndPath(raw);
  if (host.includes("primevideo.com")) return true;
  if (!host.includes("amazon.")) return false;
  return /^\/gp\/video\//.test(path) || /search-alias(=|%3d)instant-video/.test(raw);
}

/**
 * A search-results page (ACTS-204) — not a title, a series or a channel, so
 * there's nothing to save: Amazon `/s?…field-keywords=`, YouTube
 * `/results?search_query=`, Google, a site's `/search?q=`. The paste card says
 * to open the result and paste its link instead.
 */
export function isSearchUrl(url?: string): boolean {
  const { host, segs, params } = urlParts(url);
  if (!host) return false;
  const first = (segs[0] ?? "").toLowerCase();
  if (
    host.includes("amazon.") &&
    (first === "s" || params.has("field-keywords") || params.has("k"))
  )
    return true;
  if (host.includes("youtube.com") && first === "results") return true;
  if (/(^|\.)google\./.test(host) && first === "search") return true;
  return first === "search" && (params.has("q") || params.has("query"));
}

/**
 * Platforms whose channel is identified by an @username (Instagram, TikTok, X,
 * podcast) rather than a channel/show/site *name* (YouTube, website, …). Drives
 * the channel-name field's style and placeholder ("@username" vs "Collection name").
 */
export function isHandlePlatform(p: LinkPlatform): boolean {
  return p === "instagram" || p === "tiktok" || p === "x" || p === "podcast";
}

/** A "/p/", "/reel/", "/status/"… segment anywhere in the path = a single post. */
const POST_PATH = /\/(p|reel|reels|tv|status|watch|video|shorts|posts?)\//;

/**
 * A stable identity ("who posted this") pulled from a social URL: the platform
 * plus the account handle. Two URLs from the same account resolve to the same
 * identity, so a pasted post can be matched back to a saved Voice's channel.
 */
export function identityFromUrl(url?: string): { platform: LinkPlatform; handle: string } | null {
  const { host, path } = hostAndPath(url);
  if (!host) return null;
  const platform = detectPlatform(url);
  const segments = path.split("/").filter(Boolean);
  if (segments.length === 0) return null;

  if (platform === "youtube") {
    const seg = segments[0];
    if (!seg) return null;
    if (seg === "watch" || seg === "shorts") return null;
    if ((seg === "c" || seg === "channel" || seg === "user") && segments[1]) {
      return { platform, handle: segments[1].replace(/^@/, "") };
    }
    return { platform, handle: seg.replace(/^@/, "") };
  }

  if (POST_PATH.test(path)) {
    const lead = segments[0];
    if (lead && !/^(p|reel|reels|tv|status|watch|video|shorts|posts?)$/.test(lead)) {
      return { platform, handle: lead.replace(/^@/, "") };
    }
    return null;
  }
  const handle = segments[0];
  if (!handle) return null;
  return { platform, handle: handle.replace(/^@/, "") };
}

function sameIdentity(
  a: { platform: LinkPlatform; handle: string },
  b: { platform: LinkPlatform; handle: string },
): boolean {
  return a.platform === b.platform && a.handle.toLowerCase() === b.handle.toLowerCase();
}

/**
 * Find the saved Voice (and matching channel) a URL belongs to, by matching the
 * URL's identity against each Voice's collections. Powers auto-linking a pasted
 * post to its Voice.
 */
export function matchVoice(
  url: string | undefined,
  voices: Voice[],
): { voice: Voice; channel: Collection } | undefined {
  const id = identityFromUrl(url);
  if (!id) return undefined;
  for (const voice of voices) {
    for (const channel of voice.collections ?? []) {
      // A channel may be distributed on several platforms — match any of them.
      for (const p of channel.platforms) {
        const ci = identityFromUrl(p.url);
        if (ci && sameIdentity(ci, id)) return { voice, channel };
      }
    }
  }
  return undefined;
}

/* --------------------- Paste resolver (ACTS-204 slice d) -------------------- */

/**
 * Query params that only track a share/click — never part of what the link
 * *is*. Stripped for the canonical URL; the pasted original is kept alongside.
 */
const TRACKING_PARAM =
  /^(utm_[a-z_]+|stkn|entrypoint|si|igsh|igshid|cnvx|fbclid|gclid|dclid|mc_cid|mc_eid|ref_src|feature|ref_|jic|crid|sprefix)$/i;

/**
 * The canonical form of a pasted link (ACTS-204): tracking params stripped
 * (`utm_*`, `stkn`, `entryPoint`, `si`, `igsh`, `fbclid`…), the fragment and a
 * trailing slash dropped. Identity-bearing params (`v=`, `episodeId=`, `list=`,
 * `i=`) stay. Path case is preserved (paths are case-sensitive). An unparseable
 * string comes back trimmed and untouched.
 */
export function canonicalUrl(url: string): string {
  const raw = url.trim();
  try {
    const u = new URL(raw);
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) u.searchParams.delete(key);
    }
    u.hash = "";
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString();
  } catch {
    return raw;
  }
}

/** A site-language path prefix: `es`, `en-us`, `pt_BR`. A known-language list, so
 *  real two-letter paths (`/tv/`, `/go/`) aren't mistaken for one. */
const LOCALE_SEG =
  /^(en|es|fr|de|it|pt|pl|nl|la|ko|ja|zh|tl|vi|uk|ru|hu|cs|sk|hr|sl|lt|lv|ar|he|sw)([-_][a-z]{2})?$/i;

/** Host (no www) + path segments + params of a URL, case-preserving; a leading
 *  language prefix is dropped so `/es/prayers/1` reads like `/prayers/1`. */
function urlParts(url?: string): { host: string; segs: string[]; params: URLSearchParams } {
  try {
    const u = new URL((url ?? "").trim());
    const segs = u.pathname.split("/").filter(Boolean);
    // A language prefix (`/es/prayers/…`, `/pt-br/…`) isn't part of what the link IS.
    if (segs.length > 1 && LOCALE_SEG.test(segs[0] ?? "")) segs.shift();
    return {
      host: u.hostname.toLowerCase().replace(/^www\./, ""),
      segs,
      params: u.searchParams,
    };
  } catch {
    return { host: "", segs: [], params: new URLSearchParams() };
  }
}

/** Query params that name ONE item on a site (an episode, a lesson, a post). */
const ITEM_PARAM = /^(episodeid|episode|lessonid|lesson|postid|post|articleid|itemid|id|v|p|i)$/i;

/** Section words whose root AND a named child are containers (/podcasts, /podcasts/homily). */
const SERIES_SECTION =
  /^(podcasts?|shows?|series|collections?|programs?|courses?|channels?|playlists?|study-plans?|reading-plans?)$/i;
/** Section words whose root is a container but whose children are items (/articles/foo). */
const LIST_SECTION =
  /^(videos?|articles?|blog|news|shop|store|products?|books?|posts?|prayers?|episodes?|watch)$/i;

/**
 * Collection or Content? (ACTS-204) — decided by the URL's SHAPE, pattern-only
 * (no fetch). An account root, a show/series page or a bare site is a
 * **Collection**; a specific video/reel/episode/article is **Content**. A best
 * guess the paste card lets the user flip.
 */
export function detectSourceType(url?: string): "collection" | "content" {
  const { host, segs, params } = urlParts(url);
  if (!host) return "content";
  const platform = detectPlatform(url);
  const first = segs[0] ?? "";

  if (platform === "youtube") {
    if (host.includes("youtu.be")) return "content";
    if (/^(watch|shorts|live|embed)$/i.test(first)) return "content";
    if (first === "playlist" && params.has("list")) return "collection";
    // /@handle, /c/x, /channel/x, /user/x (+ an optional tab like /videos).
    return segs.length ? "collection" : "content";
  }
  if (
    platform === "instagram" ||
    platform === "tiktok" ||
    platform === "x" ||
    platform === "facebook"
  ) {
    if (POST_PATH.test(`/${segs.join("/")}/`)) return "content";
    return segs.length === 1 ? "collection" : "content";
  }
  if (host.includes("open.spotify.com")) return first === "show" ? "collection" : "content";
  if (host.includes("podcasts.apple.com")) return params.has("i") ? "content" : "collection";
  if (platform === "store") return "content";
  // Prime Video: a title page is a season or a movie — only the page can tell
  // (see streaming.ts); the paste card sets the tier from it. URL-only: one item.
  if (platform === "primevideo") return "content";

  // Generic site / org app.
  if ([...params.keys()].some((k) => ITEM_PARAM.test(k))) return "content";
  if (segs.length === 0) return "collection";
  if (isHallowMenuPage(host, `/${segs.join("/")}`)) return "collection";
  if (SERIES_SECTION.test(first) && segs.length <= 2) return "collection";
  if (LIST_SECTION.test(first) && segs.length === 1) return "collection";
  return "content";
}

/**
 * Best-guess Collection kind from a URL (ACTS-204) — the path first
 * (`/podcasts` → podcast, `/programs` → program, `/articles` → articles, a shop →
 * store), else from the platform. Editable: Ascension's homilies are a video
 * show under a `/podcasts/` path.
 */
export function collectionKindFromUrl(url?: string): CollectionKind {
  const { host, segs } = urlParts(url);
  if (host.includes("open.spotify.com") || host.includes("podcasts.apple.com")) return "podcast";
  const platform = detectPlatform(url);
  if (platform !== "website") return kindFromPlatform(platform);
  const path = `/${segs.join("/").toLowerCase()}/`;
  if (/\/podcasts?\//.test(path)) return "podcast";
  if (/\/(programs?|courses?|study|studies|study-plans?|reading-plans?)\//.test(path))
    return "program";
  if (/\/(collections?|series|shows?|videos?|watch|channels?|playlists?)\//.test(path))
    return "series";
  if (/\/(articles?|blog|news|posts?)\//.test(path)) return "articles";
  if (/\/(shop|store|products?|books?)\//.test(path)) return "store";
  return "other";
}

/**
 * Where a piece of Content's parent Collection most likely lives (ACTS-204) —
 * pre-fills "Part of → new collection". An item named by a query param
 * (`/podcasts/homily?episodeId=…`) → the path without it (`/podcasts/homily`);
 * a social post → the account home; a deeper site path → its parent. "" when
 * the URL doesn't name its container (a bare YouTube `watch?v=`).
 */
export function collectionRootOf(url?: string): string {
  const { host, segs, params } = urlParts(url);
  if (!host) return "";
  const platform = detectPlatform(url);
  if (
    platform === "youtube" ||
    platform === "store" ||
    platform === "primevideo" ||
    host.includes("open.spotify.com")
  )
    return "";
  if (
    platform === "instagram" ||
    platform === "tiktok" ||
    platform === "x" ||
    platform === "facebook"
  ) {
    const id = identityFromUrl(url);
    if (!id) return "";
    const lead = segs[0] ?? "";
    return `https://${host}/${lead.startsWith("@") ? lead : id.handle}`;
  }
  if (host.includes("podcasts.apple.com")) {
    const u = new URL((url ?? "").trim());
    u.search = "";
    return canonicalUrl(u.toString());
  }
  const origin = (() => {
    try {
      return new URL((url ?? "").trim()).origin;
    } catch {
      return "";
    }
  })();
  if ([...params.keys()].some((k) => ITEM_PARAM.test(k))) {
    return segs.length ? `${origin}/${segs.join("/")}` : "";
  }
  if (segs.length >= 2) return `${origin}/${segs.slice(0, -1).join("/")}`;
  return "";
}

/** Collapse a URL to `host/path` (no www, no query/hash/trailing slash) for path matching. */
function pathKey(url?: string): { host: string; path: string } {
  const { host, segs } = urlParts(url);
  return { host, path: segs.join("/").toLowerCase() };
}

/**
 * Find the Collection a pasted URL belongs to (ACTS-204). Site links match by
 * **path prefix** on the same host — the most specific collection wins, so an
 * episode `…/podcasts/homily?episodeId=…` files under "Sunday Homilies"
 * (`…/podcasts/homily`) rather than under the broader `…/podcasts` or the bare
 * site. Social/YouTube links fall back to account identity (`matchVoice`).
 * `exact` reports whether the URL IS the collection (a duplicate collection
 * paste). A bare-site collection only identifies the Vessel for a deep link — the
 * shop book isn't "part of" the website — so `channel` is then undefined.
 */
export function resolveCollection(
  url: string | undefined,
  voices: Voice[],
): { voice: Voice; channel?: Collection | undefined; exact: boolean } | undefined {
  const target = pathKey(url);
  if (!target.host) return undefined;
  const isCollectionUrl = detectSourceType(url) === "collection";
  let best: { voice: Voice; channel: Collection; len: number } | undefined;
  for (const voice of voices) {
    for (const channel of voice.collections ?? []) {
      for (const p of channel.platforms) {
        const c = pathKey(p.url);
        if (c.host !== target.host) continue;
        const prefix = !c.path || target.path === c.path || target.path.startsWith(`${c.path}/`);
        if (!prefix) continue;
        const len = c.path ? c.path.split("/").length : 0;
        if (!best || len > best.len) best = { voice, channel, len };
      }
    }
  }
  if (best) {
    const samePath = best.channel.platforms.some((p) => {
      const c = pathKey(p.url);
      return c.host === target.host && c.path === target.path;
    });
    const exact = samePath && isCollectionUrl;
    if (best.len > 0 || exact) return { voice: best.voice, channel: best.channel, exact };
  }
  // Identity (platform + @handle) only means something on account platforms; a
  // website "handle" is just its first path segment, which collides across hosts.
  const platform = detectPlatform(url);
  const byIdentity = platform === "website" ? undefined : matchVoice(url, voices);
  if (byIdentity) return { ...byIdentity, exact: isCollectionUrl };
  return best ? { voice: best.voice, channel: undefined, exact: false } : undefined;
}

/**
 * Known org/company/reference hosts → the **brand name** to use for the Vessel,
 * so a pasted link resolves to one well-named organization no matter which
 * subdomain or path it came from (`ascensionpress.com`, `app.ascensionpress.com/…`
 * both → "Ascension Press"). Match is by registrable domain (substring), so
 * subdomains are covered. Extend as new orgs come up.
 */
const ORG_BRANDS: Record<string, string> = {
  "hallow.com": "Hallow",
  "usccb.org": "USCCB",
  "vatican.va": "Vatican",
  "magnificat.com": "Magnificat",
  "ewtn.com": "EWTN",
  "catholic.com": "Catholic Answers",
  "ascensionpress.com": "Ascension Press",
  "bible.com": "YouVersion",
  "youversion.com": "YouVersion",
};

/**
 * Known org ACCOUNTS on handle platforms (YouTube, Instagram…) whose handle
 * doesn't spell the brand — `@AscensionPresents` is Ascension Press. Keys are
 * lowercase handles without the @. Extend as new orgs come up.
 */
const ORG_HANDLES: Record<string, string> = {
  ascensionpresents: "Ascension Press",
};

/** Letters/digits only, lowercase — "Ascension Press" → "ascensionpress". */
function squash(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The brand name for a known org link, or null (ACTS-204). A known org HOST
 * (`app.ascensionpress.com/…`) or a known org ACCOUNT on a handle platform —
 * listed in `ORG_HANDLES`, or a handle that spells a known brand exactly
 * (`@hallow`, `@usccb`) — so a YouTube/Instagram paste lands on the same
 * organization Vessel as the org's website.
 */
export function orgBrandName(url?: string): string | null {
  const { host } = hostAndPath(url);
  if (!host) return null;
  for (const [domain, brand] of Object.entries(ORG_BRANDS)) {
    if (host.includes(domain)) return brand;
  }
  if (detectPlatform(url) === "website") return null;
  const handle = identityFromUrl(url)?.handle;
  if (!handle) return null;
  const key = squash(handle);
  if (ORG_HANDLES[key]) return ORG_HANDLES[key];
  for (const brand of Object.values(ORG_BRANDS)) {
    if (squash(brand) === key) return brand;
  }
  return null;
}

/** Best-guess kind for a Voice created from a pasted URL. */
export function detectVoiceKind(url?: string): VoiceKind {
  return orgBrandName(url) ? "organization" : "individual";
}

/** A Voice seed built from a single pasted link — the "create from this URL" tap. */
export function voiceFromLink(url: string): {
  name: string;
  kind: VoiceKind;
  platform: LinkPlatform;
} {
  const id = identityFromUrl(url);
  const platform = detectPlatform(url);
  const name = id?.handle ? `@${id.handle}` : hostAndPath(url).host || "New voice";
  return { name, kind: detectVoiceKind(url), platform };
}

/** True when a freshly-created draft Voice was never touched (safe to discard). */
export function isEmptyDraftVoice(
  voices: Voice[],
  items: KnowledgeItem[],
  voiceId: string,
): boolean {
  const v = voices.find((x) => x.id === voiceId);
  if (!v) return false;
  // "Untitled" = a legacy ghost: an empty draft whose "" name was rewritten on
  // an older hydration (see normalizeVoice). Treat it as untouched so it can be
  // pruned like any other empty draft.
  const untouchedName = !v.name.trim() || v.name === "New voice" || v.name === "Untitled";
  const noChannels = !(v.collections ?? []).length;
  const noContent = !items.some((i) => i.voice_id === voiceId);
  return untouchedName && noChannels && noContent;
}

/* -------------------------------- Sorting -------------------------------- */

/**
 * Whether a category tracks progress (Not started → In progress → Finished).
 * Completable works do — a book you read, a program you follow, a video/podcast
 * you get through. "General" references (an article/post link, a quote) don't:
 * you don't "finish" a website, so they carry no status and sink below the
 * things you're working through.
 */
export function hasStatus(category: KnowledgeCategory, media?: MediaFormat): boolean {
  // A book/program is completable; and anything you get *through* — a video you
  // watch or audio you listen to (ACTS-204: video/podcast are now `media`, not a
  // category). Articles/posts/quotes are references — no status.
  return category === "book" || category === "program" || media === "audio" || media === "video";
}

/**
 * Order content: status-bearing items (books, programs, things you watch/listen
 * to) first — regardless of whether they've been started — then the status-less
 * references (articles/posts/quotes). Alphabetical by title within each tier.
 */
export function byStatusThenTitle(a: KnowledgeItem, b: KnowledgeItem): number {
  const aHas = hasStatus(a.category, a.media);
  const bHas = hasStatus(b.category, b.media);
  if (aHas !== bHas) return aHas ? -1 : 1;
  return (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });
}

export const STATUS_STEPS: { key: KnowledgeStatus; label: string }[] = [
  { key: "not_started", label: "Not started" },
  { key: "in_progress", label: "In progress" },
  { key: "finished", label: "Finished" },
];

/** The display label for a status key (falls back to "Not started"). */
export function statusLabel(status: KnowledgeStatus | undefined): string {
  return STATUS_STEPS.find((s) => s.key === status)?.label ?? "Not started";
}

/**
 * The next status in the cycle, wrapping Finished → Not started (ACTS-145) — so a
 * single tap on the Home eyebrow advances progress and can loop back to correct a
 * mis-tap without a menu.
 */
export function nextStatus(current: KnowledgeStatus | undefined): KnowledgeStatus {
  const i = STATUS_STEPS.findIndex((s) => s.key === current);
  const next = STATUS_STEPS[(i + 1) % STATUS_STEPS.length];
  return next ? next.key : "not_started";
}

/**
 * Heuristic auto-categorization of a piece of Content from a URL — no AI.
 * Returns a best-guess content category the user can override. (Deciding
 * whether something is a Voice vs Content is a separate, explicit choice.)
 */
export function detectCategory(url?: string, _title?: string): KnowledgeCategory {
  const raw = (url ?? "").trim().toLowerCase();
  if (!raw) return "book"; // title-only entries are usually books

  const { host, path } = hostAndPath(raw);

  // Bible reading plans → program.
  if ((host.includes("bible.com") || host.includes("youversion")) && /reading-plans?/.test(path)) {
    return "program";
  }

  // Host-specific media platforms → `post` (a media piece); the video/audio
  // distinction now lives in `media` (see `detectMedia`), not the category.
  if (host.includes("youtube.com") || host.includes("youtu.be") || host.includes("vimeo.com")) {
    return "post";
  }
  if (host.includes("podcasts.apple.com") || host.includes("open.spotify.com")) return "post";
  if (
    host.includes("instagram.com") ||
    host.includes("x.com") ||
    host.includes("twitter.com") ||
    host.includes("facebook.com") ||
    host.includes("tiktok.com")
  ) {
    return "post";
  }
  // Prime Video before the Amazon → book rule: a movie or an episode is a media piece.
  if (isPrimeVideo(raw)) return "post";
  if (host.includes("amazon.") || host.includes("a.co") || host.includes("audible.")) return "book";
  // An audio-app item (a Hallow prayer) is a media piece — shown as an "Episode".
  if (isAudioAppItem(host, path)) return "post";

  // Path-aware for org/app sites that host many content types under one domain
  // (Ascension: podcasts, video series, programs/studies, a book shop). Key off
  // the PATH, not the host — one Ascension link is not always a "program".
  if (/\/(videos?|watch|series|episodes?|podcasts?)(\/|$)/.test(path)) return "post";
  if (/reading-plans?|study-plans?|\/(programs?|plans?|study|studies|courses?)(\/|$)/.test(path)) {
    return "program";
  }
  if (/\/(shop|store|products?|books?)(\/|$)/.test(path)) return "book";

  return "article";
}

/* ------------------------------- Subtitles ------------------------------- */

/** The platform of a content item's primary link, as a byline — "Instagram". */
function primaryLinkPlatformLabel(item: KnowledgeItem): string | undefined {
  const links = item.links ?? [];
  const link = links.find((l) => l.pinned) ?? links[0];
  // "other" ("Link") is meaningless as a byline; skip it.
  return link && link.platform !== "other" ? LINK_PLATFORM_LABELS[link.platform] : undefined;
}

/**
 * Pretty one-line detail for a Content row: "Category · who · source". The
 * "who" is the Voice, else a typed creator, else — for unattributed content
 * only — the platform of its primary link (so an Instagram post with no author
 * reads "Post · Instagram"). Pass `hideVoice` (e.g. under a Voice's own group,
 * where the header already names it) to drop the Voice name while still showing
 * the platform for unattributed items.
 */
export function knowledgeSubtitle(
  item: KnowledgeItem,
  voices?: Voice[],
  opts?: { hideVoice?: boolean | undefined },
): string {
  const voice = item.voice_id ? voices?.find((v) => v.id === item.voice_id) : undefined;
  const voiceName = !opts?.hideVoice ? voice?.name : undefined;
  const platform = item.voice_id ? undefined : primaryLinkPlatformLabel(item);
  const who = voiceName ?? item.creator ?? platform;
  const label = pieceLabel(item.category, {
    url: primaryUrl(item),
    media: item.media,
    collectionKind: collectionOf(item, voice)?.kind,
  });
  return [label, who, item.source].filter(Boolean).join(" · ");
}

/** The best single URL to open for a content item (pinned link first). */
export function primaryUrl(item: KnowledgeItem): string | undefined {
  const links = item.links ?? [];
  return (links.find((l) => l.pinned) ?? links[0])?.url;
}

/** Pretty one-line detail for a Voice row. */
export function voiceSubtitle(voice: Voice): string {
  const count = voice.collections?.length ?? 0;
  const collections = count ? `${count} ${count === 1 ? "collection" : "collections"}` : undefined;
  return [VOICE_KIND_LABELS[voice.kind], collections].filter(Boolean).join(" · ");
}

/* -------------------------------- Home ----------------------------------- */

/**
 * A row surfaced on the Home Vessels card. Three sources feed it: a pinned
 * Voice channel, a pinned Content link, and an item-level pin (ACTS-137/177).
 * `url` is absent for a URL-less item pin — the row then opens the owner's
 * detail page instead of an external link.
 */
export interface PinnedLink {
  ownerId: ID;
  ownerName: string;
  ownerType: "voice" | "content";
  /** Platform of the external link, when there is one (drives the subtitle fallback). */
  platform?: LinkPlatform | undefined;
  /** External URL to open. Absent = a URL-less item pin → open the owner detail page. */
  url?: string | undefined;
  label?: string | undefined;
  /** Subtitle override for the row (an item pin shows its category, e.g. "Book"). */
  subtitle?: string | undefined;
  /** Content pins only: the owning item's category — drives the Home status eyebrow. */
  category?: KnowledgeCategory | undefined;
  /** Content pins only: the owning item's progress status (ACTS-145). */
  status?: KnowledgeStatus | undefined;
}

/**
 * Every pinned channel + content link, for the Home Vessels section. Ordered
 * to match the /formation library and voice pages (ACTS-134): status-bearing
 * owners (a book/program/video/podcast you're working through) first, then
 * status-less references (voice websites, articles/posts/quotes), A–Z by owner
 * name within each tier. A voice owner is always a reference (you don't "finish"
 * a channel).
 */
export function pinnedLinks(voices: Voice[], items: KnowledgeItem[]): PinnedLink[] {
  const out: PinnedLink[] = [];
  for (const v of voices) {
    for (const c of v.collections ?? []) {
      const primary = collectionPrimary(c);
      if (c.pinned && primary)
        out.push({
          ownerId: v.id,
          ownerName: v.name,
          ownerType: "voice",
          platform: primary.platform,
          url: primary.url,
          label: c.label,
        });
    }
  }
  for (const it of items) {
    for (const l of it.links ?? []) {
      if (l.pinned)
        out.push({
          ownerId: it.id,
          ownerName: it.title,
          ownerType: "content",
          platform: l.platform,
          url: l.url,
          label: l.label,
          category: it.category,
          status: it.status,
        });
    }
  }
  // Item-level pins (ACTS-137): a pinned item surfaces itself even with no
  // pinned link. If it already contributed a pinned-link row above, it's
  // on Home already — skip it here so an item with a pinned link shows once.
  const pinnedLinkItemIds = new Set(
    items.filter((it) => (it.links ?? []).some((l) => l.pinned)).map((it) => it.id),
  );
  for (const it of items) {
    if (!it.pinned || pinnedLinkItemIds.has(it.id)) continue;
    // No pinned link here (those were excluded), so primaryUrl falls back to
    // the first link — or is absent, meaning the row opens the item detail page.
    const url = primaryUrl(it);
    out.push({
      ownerId: it.id,
      ownerName: contentTitle(it),
      ownerType: "content",
      platform: url ? it.links?.[0]?.platform : undefined,
      url,
      subtitle: CATEGORY_LABELS[it.category],
      category: it.category,
      status: it.status,
    });
  }
  const categoryById = new Map(items.map((it) => [it.id, it.category]));
  const statusBearing = (pin: PinnedLink) => {
    const category = pin.ownerType === "content" ? categoryById.get(pin.ownerId) : undefined;
    return category ? hasStatus(category) : false;
  };
  return out.sort((a, b) => {
    const aHas = statusBearing(a);
    const bHas = statusBearing(b);
    if (aHas !== bHas) return aHas ? -1 : 1;
    return a.ownerName.localeCompare(b.ownerName, undefined, { sensitivity: "base" });
  });
}
