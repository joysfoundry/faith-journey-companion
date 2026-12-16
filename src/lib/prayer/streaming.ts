/**
 * Streaming titles (ACTS-204, JC 2026-12-16): what a pasted Prime Video page IS.
 *
 * Prime Video has three page shapes, and the URL alone can't tell them apart —
 * a season and a movie are both `/gp/video/detail/<ASIN>`:
 * - a **season** of a TV series ("Watch The Chosen - Season 1 | Prime Video"),
 *   which also lists its episodes (number + title) in embedded JSON;
 * - a **movie** ("Watch Elf | Prime Video");
 * - an **episode has no page of its own** — its ASIN opens Amazon's home page —
 *   so an episode is saved by pasting its season and picking it from the list.
 *
 * Pure functions (no fetch) so the link preview and the verify script share them.
 */

export type StreamingEpisode = { number: number; title: string };

export type StreamingInfo = {
  /** What the page is: one season of a TV series, or a movie. */
  type: "season" | "movie";
  /** The series or movie name, without "Watch", the season, or the site suffix. */
  name: string;
  /** The season number when the page names one. */
  season: number | undefined;
  /** A season's episodes, in order (empty for a movie). */
  episodes: StreamingEpisode[];
};

/**
 * "Watch The Chosen - Season 1 | Prime Video" → { name: "The Chosen", season: 1 };
 * "Watch Elf | Prime Video" → { name: "Elf" }. Also takes the title with no
 * "Watch" / no suffix, and "Season 1" written as "S1".
 */
export function streamingTitleParts(title: string): { name: string; season: number | undefined } {
  let t = title.trim();
  t = t.replace(/\s+[|–—]\s+(Prime Video|Amazon\.com|Amazon)$/i, "");
  t = t.replace(/^Watch\s+/i, "");
  const m = t.match(/^(.*\S)\s*[-–—:,]\s*(?:Season|S)\s*(\d+)$/i);
  if (m) return { name: (m[1] ?? t).trim(), season: Number(m[2]) };
  return { name: t.trim(), season: undefined };
}

/** JSON string unescape for the few escapes Amazon emits in titles. */
function unescapeJson(s: string): string {
  try {
    return JSON.parse(`"${s}"`) as string;
  } catch {
    return s;
  }
}

/**
 * Read a Prime Video detail page's HTML. `null` when it isn't a recognizable
 * season or movie page (a search page, Amazon's home page, a sign-in wall).
 */
export function parsePrimeVideoPage(html: string): StreamingInfo | null {
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? "";
  if (!/Prime Video/i.test(title)) return null;
  const types = new Set([...html.matchAll(/"titleType":"(season|movie)"/g)].map((m) => m[1]));
  const type: StreamingInfo["type"] | null = types.has("season")
    ? "season"
    : types.has("movie")
      ? "movie"
      : null;
  if (!type) return null;
  const { name, season } = streamingTitleParts(decodeEntities(title));

  const episodes: StreamingEpisode[] = [];
  if (type === "season") {
    const seen = new Set<string>();
    const entry = /"([A-Z0-9]{10})":\{"title":"((?:[^"\\]|\\.)*)"/g;
    for (const m of html.matchAll(entry)) {
      const asin = m[1] ?? "";
      if (seen.has(asin)) continue;
      // This entry's fields run until the next `"<ASIN>":{"title":` entry.
      const rest = html.slice((m.index ?? 0) + m[0].length);
      const next = rest.search(/"[A-Z0-9]{10}":\{"title":"/);
      const body = next >= 0 ? rest.slice(0, next) : rest.slice(0, 4000);
      if (!/"titleType":"episode"/.test(body)) continue;
      const n = body.match(/"episodeNumber":(\d+)/)?.[1];
      if (!n) continue;
      seen.add(asin);
      episodes.push({ number: Number(n), title: unescapeJson(m[2] ?? "") });
    }
    episodes.sort((a, b) => a.number - b.number);
  }
  return { type, name, season, episodes };
}

/** "S1 E2: Shabbat" — an episode's saved title (no season → "E2: Shabbat"). */
export function episodeTitle(season: number | undefined, ep: StreamingEpisode): string {
  return `${season ? `S${season} ` : ""}E${ep.number}: ${ep.title}`;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}
