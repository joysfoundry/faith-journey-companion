---
id: ACTS-204
title: One org, many typed channels — content files under its channel/series (the Ascension model)
spine:
status: In Progress
origin: human-directed
approved_by: JC
depends_on: []
relates_to: [ACTS-186, ACTS-202]
started_at: 2026-09-15T00:00:00-0700
updated:    2026-12-30T18:38:12-0800
latest_handoff: stories/ACTS-204/session-02.md
sessions: 2
---

## Goal
As a user pasting links from a big publisher, I want everything to thread under **one Vessel**
with its **shows/series as channels** and each item filed **under the right channel** — without
me having to decide "is this a channel or content?" each time. The nomenclature is confusing
today (JC: *"this is confusing… and it will be for customers"*), so the paste flow must infer it.

## The Ascension model (JC walkthrough, 2026-09-15)
Ascension Press is one org with many properties under `ascensionpress.com` / `app.ascensionpress.com`:
- **Shop** → books (store)
- **Programs** (Bible Timeline, Genesis, Great Adventure, Bible in a Year) → structured study series
- **App & Media → Podcasts** (Bible in a Year, Catechism in a Year, Rosary in a Year, Catholic Classics)
- **App & Media → Videos** (The Bible Timeline Show, Sunday Homilies with Fr. Mike Schmitz)
- **App & Media → Articles**
- **App & Media → Prayers** (Novena to St. Joseph, Litany of Humility, …)

Three tiers, **all under Ascension Press**:
`Vessel (org) → Channel (a typed series/show) → Content (the items)`.
A video series is like a YouTube channel + its videos; a podcast series like a podcast + episodes;
a program is a structured study series + its lessons.

## Maps to the app's existing model
The tiers already exist: `KnowledgeItem.voice_id` (Vessel) → `channel_id` (Channel) → the item +
its `category`. **Gaps:**
1. **Channel has no `kind`** — it's `{platform, url, label}`. Add a type (podcast / video / program /
   store / articles) so a Vessel's channels are meaningful. *(Data-shape change — flag.)*
2. **Content doesn't auto-file under its channel by URL.** An episode
   `…/podcasts/homily?episodeId=…` should match the "Sunday Homilies" channel (query stripped,
   most-specific path prefix wins) and save as content there — not as a loose item. Distinguish a
   channel/section root (`/podcasts/homily`) from an item (has `?episodeId=` / a deeper path).
3. **Category by path** — DONE (ACTS-186 session 02): path-aware `detectCategory`
   (podcast/video/program/book), replacing the blanket `ascensionpress.com → program`. (Note:
   video-vs-podcast can't always be inferred from a `/podcasts/` URL — Ascension's homilies are
   video under a "podcasts" path — so leave the category editable.)
4. **Prayers route to the Prayer/Devotion model**, not the library — a novena/litany paste should
   become a devotion, not an "article". (Cross-model routing — its own decision.)
5. **Author ≠ publisher, and a channel can be tied to an individual** — "Sunday Homilies with Fr.
   Mike Schmitz": the channel is published by Ascension (org) but **hosted/recorded by Fr. Mike**
   (individual). So a channel may carry its own **host/author Voice** distinct from the Vessel that
   owns it — an org can host many people's shows, and one person (Fr. Mike) appears across an org
   channel *and* his own. Ties to [[ACTS-202]] (channel↔Voice many-to-many). Likely a
   `channel.host_voice_id` (or per-item author) alongside the owning Vessel.

7. **Containers have no status; only content does (JC, 2026-09-15).** A channel/series is a
   **container**, so it must **not** show Not started / In progress / Finished; a **content item**
   *within* it is completable (viewed/not) and carries status. This is uniform across kinds:
   - **Video** — Sunday Homilies (the show) = container, no status; one homily video = content,
     has status. Like a YouTube channel vs a video on it.
   - **Podcast** — the podcast (Spotify / Apple / Ascension) = container, no status; an episode =
     content, has status.
   - **Program** — the program/series = container; a lesson/part = content with status.

   **Root cause of the screenshot bug (JC):** "Sunday Homilies" is **mislabeled as a Program** —
   a *completable content category* — so it inherited status pills. It should be a **channel
   (container)**, which has none. So the fix is the model itself (a series is a channel, not a
   KnowledgeItem with a completable category), not a per-item pill toggle. `hasStatus` (see
   `knowledge.ts`) applies to content items, never to a channel/series.

6. **Prayers thread to a Vessel via their Source (JC, 2026-09-15).** A prayer/devotion already has
   a **Source**, and ACTS-186 gave `Source.attribution_voice_id`. So USCCB — which has **both**
   programs (library content under the USCCB Vessel) **and** prayers (devotions) — threads both to
   the one USCCB Vessel: the prayer's Source links to the USCCB Voice. Prayer routing should set
   that link so a novena/litany from USCCB (or Ascension) shows under the same Vessel as its
   content.

## Make it easier (paste-flow UX)
Infer, don't interrogate: paste → recognize the **org** (brand map, done) → recognize the **type**
(path, done) → if the URL lives under a channel you already have, **file it as content there**;
if it's a new section root, offer it as a **channel**. The user shouldn't have to name the tier.

## Acceptance criteria
- [ ] Channel gains a `kind`; a Vessel's channels render by type. *(kind ✅ session 01; render-by-type = the views, open)*
- [x] A channel/series shows **no status**; only content items are completable (viewed/not). *(session 01, `d02dd60`)*
- [ ] A channel can carry a **host/author Voice** distinct from the owning Vessel (Fr. Mike).
- [x] Pasting an item under an existing channel files it as content of that channel (path match). *(slice d, 2026-10-02: `resolveCollection`, most-specific path wins)*
- [x] Channel-vs-content is inferred in the paste flow (minimal decisions). *(slice d: `detectSourceType` + editable card — One item/Collection toggle, "Part of" autocomplete, canonical/original URL)*
- [ ] Prayer/novena/litany routing decided; prayer Source links to its Vessel (USCCB case).
- [ ] No reset; existing channels/content migrate cleanly.

## Tests
**📋 Results page (JC reviews here):** https://claude.ai/artifact/KvZrRQhGqQTQdTPhvfK8aT (private;
slug `993f2958-6d33-4823-b8e1-373ef3aae3e0`). Every test, its link, latest output, pass/fail.
**To run, revise, add or automate a test:** `docs/test-results/README.md`. Tests have permanent IDs:
PL-… (live, `paste-cases.json`) and PR-… (rules, `scripts/verify-paste-resolver.ts`); every run is kept
in `paste-runs.json`. Refresh the page (SAME slug) whenever the paste flow changes.
**Suite name: Add to Vessels** (2026-12-30). PL = functional tests, PR = unit checks; end-to-end journeys
(Vessel → reflection / daily prayer) come later as their own suite. `scripts/paste-live.mjs` runs the PL
tests in a clean hidden Chrome and photographs each card; the page enlarges a photo on click.
**Run 4, 2026-12-30 (`338a88c`), PL-10 only:** pass with JC's Instagram reel link. Found and fixed: the
share code `cnvx` was left on the saved link (PR-72 added; unit checks 72/72). Latest of each: 25 pass,
0 fail, PL-12 for JC to decide, PL-04 and PL-19 not tested (JC: separate story). A run can now cover one
test; every other test keeps its own latest result. Template + dashboard spun off to ACTS-209.
**Run 3, 2026-12-30 (`67d8bef`):** same results as run 2, now with photos.
**Run 2, 2026-12-30 (`67d8bef`):** rules 71/71; live 24 pass, 0 fail, 1 for JC to decide, 3 not tested.
Fixed: PL-03 homilies are a Series (the page's own data shows video episodes), PL-06 Ascension video is
From Ascension Press, PL-23 an episode's own link saves that episode, PL-25 Season 2 says already saved;
plus two found this run: PL-26 Amazon's blank page is retried, then says so instead of saving a junk
movie, and PL-28 a homily episode files under Sunday Homilies (its own title isn't picked up yet).
An episode picked from its season now saves its own link. Waiting on JC: PL-12 (Daily Fr. Mike or
Minute Homilies?), and links for PL-04 and PL-19.
**Run 1, 2026-12-30:** rule checks 66/66; live 18 pass, 4 fail, 1 for JC to decide, 4 not tested. Fails:
`/podcasts/homily` guessed Podcast (planned: video series); an Ascension YouTube video is From "YouTube"
instead of Ascension Press; a Prime Video episode's own link opens as the whole series; pasting Season 2
as a Series adds a second "The Chosen". Corrects the 2026-12-16 note below: an episode DOES have its own
link (it serves the season page); Amazon returned a blank page on 4 of 10 direct requests. Now covered:
a Hallow episode and a Season 2 episode both file under an already-saved series.

No runner yet (ACTS-92). **Slice d verified 2026-10-02** (tsx script + dev preview): show URL
`…/podcasts/homily?utm_source=…` → Collection (Podcast) under new org Ascension Press, tracking
stripped; episode `…/podcasts/homily?episodeId=…&stkn=…&entryPoint=…` → One item, Part of Sunday
Homilies, `original_url` kept + survives reload; re-paste of the show → "Already saved" (save
disabled); `…/podcasts` (the session-01 bug) → Collection matched to Ascension Press by brand;
YouTube `watch?v=` → content with a new-collection prefill at the uploader's `@handle`; "Part of"
autocomplete re-points From to the collection's owner. Verify: an episode URL files under its show; a section root becomes a
channel; category by path; a shop link → book; existing data still loads.
**Paste-gap fixes verified 2026-11-08** (`npx tsx scripts/verify-paste-resolver.ts`, 12 checks pass,
plus dev preview): `…/study-plans/<id>` → Collection · Program; `youtube.com/@AscensionPresents` →
From **Ascension Press · Organization** (`ORG_HANDLES`; a handle spelling a known brand, e.g.
`@hallow`, maps too; `@anamunley` stays individual); a reel's Type reads **Reel**, a YouTube watch →
**Video**, a piece under a podcast → **Episode** (`pieceLabel`, display only; stored category stays
`post`).
**Hallow prayers verified 2026-12-11** (JC chose audio + Prayer tag): `hallow.com/prayers/<id>` →
One item · **Episode** · audio, with a removable **Prayer** tag chip on the paste card (`tagsFromUrl`:
any `/prayers/<x>` page); saved in the dev preview as `category: post, media: audio, tags: [Prayer]`.
`hallow.com` root unchanged (collection, untagged). Script now runs 19 checks, all pass.
**Format picker on the paste card, verified 2026-12-11** (dev preview): content mode shows a Format
select next to Type, pre-set to the best guess (Hallow prayer → Audio). Switching it to Text and saving
stored `media: text` (tag kept); the untouched default stored `media: audio`. Hallow pages don't say
whether a prayer has audio, so the guess stays Audio and the user corrects read-only ones here.
**Series model, verified 2026-12-11** (JC: umbrella word = **Series**; "Show" = a movie or TV series):
kinds are now Series · Podcast · YouTube Channel · Program · Movie or TV Series · Social Profile ·
Website · Articles · Store. Legacy `video` ("Show") collections normalize on load → `youtube` (on
YouTube) or `series` (anywhere else), no reset. Paste card: toggle reads **One item | Series** with
JC's descriptions; re-running Look up keeps the toggle; Program dropped from one-item types (a piece
in a program shows "Lesson"); vessel pages say "Series". Hallow: `/collections/<id>` → Series;
`/es/`-style language prefixes ignored; an episode page's embedded `collection_id` + `media_type` /
`has_video` fill **Part of** (the series, named from its page title) and **Format**; title's
" | Hallow" suffix stripped. Dev preview: `hallow.com/collections/2230` → Series "Hallowed Be Thy Day"
from Hallow; toggle survived a second Look up; `hallow.com/es/prayers/11128715` → Episode · Audio ·
Prayer tag · Part of new Series "Hallowed Be Thy Day". Script: 28 checks pass. Not tested: an episode
filing under an already-saved series (would need saving into JC's local data).
**Prime Video (movies & TV), verified 2026-12-16** (JC's 5 cases, from a Prime Video search; real
URL shapes may differ outside search): new platform **Prime Video** (`primevideo`: primevideo.com,
amazon `/gp/video/…`, amazon search with `search-alias=instant-video`) — no longer "Book" from a
store. `streaming.ts` reads the page: a **season** (title "Watch X - Season N | Prime Video", embedded
episode list) or a **movie**; an episode has NO page of its own (its ASIN opens Amazon's home), so
an episode is saved from its season. Dev preview: (1) search URL → card shows only "This is a search
results page…" + Clear (nothing to save; `isSearchUrl` also covers YouTube/Google/`/search?q=`);
(3) season → Series "The Chosen" · Movie or TV Series · From new org "The Chosen"; (4) same link,
One item → "Episode" picker (S1 E1…E8), picking E2 → title "S1 E2: Shabbat", Type Episode, Video,
Part of new Series "The Chosen"; (5) movie → One item "Elf" · Movie · Video · From General.
Tracking params `ref_`/`jic`/`crid`/`sprefix` stripped. (2) series without a season: no URL yet —
covered by unit checks on a season-less title. A later season files under the saved series **by
name**. Script: 46 checks pass. Not tested live: Season 2 matching a saved "The Chosen".

## Update 2026-12-30: PL-12 settled, three Hallow tests added
- **PL-12 (JC):** the link is both. *Daily Fr. Mike* is the series and *Minute Homilies* is its subtitle:
  short excerpts of Fr. Mike's longer homilies. The app already files it under Daily Fr. Mike, so only
  the test's expected answer changed. Supersedes the PL-12 questions above.
- **PL-29** `collections/50` (Homilies, the full-length ones) and **PL-30** `collections/2728` (Daily
  Homily, several priests): pass.
- **PL-31** `pages/12` (Daily Prayers) is a menu of many series and was saving as one audio Episode.
  **JC: save it as a Series.** Fixed for every `hallow.com/pages/…` link: Series, kind Website, never
  labeled audio (`isHallowMenuPage` in `knowledge.ts`; unit checks PR-73 to PR-76).
- Run 5 covered PL-12 and the three new tests; run 6 covered all ten Hallow tests after the fix. Latest
  of each: 29 pass, 0 fail, 2 not tested (PL-04, PL-19). Unit checks 76 of 76.
- PL-30 is a case for the open "host Voice separate from the Vessel" item: one series, five priests.
