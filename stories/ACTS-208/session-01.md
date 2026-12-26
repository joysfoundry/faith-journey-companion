---
story: ACTS-208
session: 01
wrapped_at: 2026-12-26T15:27:23-0800
status: Done
final: true
---

## What happened
JC edited the Caro Family Rosary in the app; the saved version was pulled into the seed. All
acceptance criteria met.
- Song picker: tapping a part again repeats it; numbered list with × removes (250fa56).
- Seed: St. Michael Prayer before Intentions; Fatima Hymn chorus → verse → chorus after decades
  1–4; longer Hail, Holy Queen for every rosary (b42a8d2).
- Existing installs: one-time update, key `acts-208-caro-rosary`.

## Verified (and how)
In the browser: fresh install, ACTS-207-era install, reworded Hail, Holy Queen, later edits kept,
deleted rosary stays deleted, JC's own install. Types and lint clean. No automated tests (no
runner yet, ACTS-92).

## Git state at handoff
250fa56 and b42a8d2 committed on `main`, not pushed (JC pushes). Not yet published.

## Next
JC pushes and publishes. Known and accepted: the Mater Dei rosary prays "Pray for us, O holy Mother
of God" twice (end of the Litany of Loreto, then Hail, Holy Queen).
