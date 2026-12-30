# Session summary — 2026-12-30 · ACTS-208 Caro Family Rosary, second revision

One story, start to finish (worked 2026-12-26, published and wrapped 2026-12-30).

## What happened (in order)
1. Showed JC the seeded rosary's opening steps in the app; filed **ACTS-208**.
2. JC edited the rosary in the app and asked to sing the chorus again after the verse. The song
   picker couldn't repeat a part, so it now can (`250fa56`): tap again to repeat, × to remove. No
   data-shape change.
3. Pulled JC's saved version into the seed (`b42a8d2`): St. Michael Prayer before Intentions;
   Fatima Hymn chorus → verse → chorus after decades 1–4; longer Hail, Holy Queen.
4. One-time update for existing installs, key `acts-208-caro-rosary`.
5. Story closed (`f07f13f`); JC pushed and published.

**JC's decisions:** the longer Hail, Holy Queen is for **everyone's** rosaries; everyone prays the
closing collect, so its "R." stays; existing installs get the update.

## Verified (and how)
- In the local app: fresh install, ACTS-207-era install, reworded Hail, Holy Queen kept, later
  edits kept, deleted rosary stays deleted, JC's own install. Types and lint clean.
- On myoravia.lovable.app: the published code contains the new seed key and the new picker. Read
  from the code only, not clicked through.
- JC began testing the live app; no results were reported before the wrap.

## Git state at handoff
ACTS-208 is committed, pushed and published. This summary and the board edit are committed, not
pushed (JC pushes).

## Parked / next
- Known: the Mater Dei rosary prays "Pray for us, O holy Mother of God" twice (end of the Litany of
  Loreto, then Hail, Holy Queen).
- No automated tests for the seed update (runner = ACTS-92).
- The `prod` tag was not moved after this publish (`scripts/published.sh mark f07f13f`).
- ACTS-204 (collection model) is still the open story.

## Next session — opener (paste to start)
> ACTS-208 is done and published. If the live Caro Family Rosary test turned up anything, start
> there (seed: `caroRosaryItems()` in `src/lib/prayer/seed.ts`; existing installs:
> `applySeedUpdates` in `src/lib/prayer/store.ts`, which needs a **new key** per change).
> Otherwise `/continue ACTS-204`.
