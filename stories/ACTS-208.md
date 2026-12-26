---
id: ACTS-208
title: Update the seeded Caro Family Rosary (second revision)
spine:
status: Done
origin: human-directed
approved_by: JC
depends_on: []
relates_to: [ACTS-207, ACTS-44]
started_at: 2026-12-26T15:04:54-0800
updated:    2026-12-26T15:27:23-0800
latest_handoff: stories/ACTS-208/session-01.md
sessions: 1
---

## Goal
As the family praying it, I want the **seeded** Caro Family Rosary updated to how we pray it now.

## Current default start (before this story)
Sign of the Cross → Consecration of the Family to the Sacred Heart → Family Consecration to the
Immaculate Heart → Apostles' Creed → Our Father → Hail Mary ×3 → Glory Be → Decade 1.

## Changes wanted
JC edits the rosary in the app; we then pull the saved version into the seed. So far:
- St. Michael Prayer added before Intentions.
- Hail, Holy Queen wording extended (V/R + closing collect). Shared prayer; **JC decided
  2026-12-26: the seed changes for everyone's rosaries**, not just this one. Everyone prays the
  closing collect, so its "R." stays.
- Fatima Hymn repeats the chorus after the verse. Needed the song picker to allow repeats
  (`SongSegmentsEditor`: tap again appends, numbered list with × removes; no data-shape change).

## Where
- Seed: `caroRosaryItems()` in `src/lib/prayer/seed.ts` (template `tpl-caro-rosary`).
- Existing installs: `applySeedUpdates` in `src/lib/prayer/store.ts` runs once per key, so this
  revision needs a **new key** (ACTS-207's is already recorded on current installs).

## Resolution (2026-12-26)
Seed = JC's saved version (47 steps): St. Michael Prayer before Intentions; Fatima Hymn
`[5, d, 5]` after decades 1–4; longer Hail, Holy Queen for every rosary (stray double spaces
removed). Update key is now `acts-208-caro-rosary`. In the Mater Dei rosary, "Pray for us, O holy
Mother of God" is now prayed twice (the Litany of Loreto ends with it just before).

Verified in the browser: fresh install; ACTS-207-era install (updated, other devotions untouched);
reworded Hail, Holy Queen kept; later edits kept; deleted rosary stays deleted; JC's install updated.

## Acceptance criteria
- [x] A song part can be repeated in the picker (Chorus → Verse II → Chorus).
- [x] Seeded steps match the changes JC specifies.
- [x] Existing installs get the update once (JC: yes). It replaces their Caro Rosary steps; a
      reworded Hail, Holy Queen is left alone.
- [x] The devotion page shows the new order.

## Tests
- **Unit**: `tpl-caro-rosary` has the expected item sequence; all `prayer_id`s resolve (planned).
- **Integration**: `applySeedUpdates` applies the new key once on an install holding only the 207 key (planned).
- **E2E**: N/A — seed data change.
