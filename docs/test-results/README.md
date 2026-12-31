# Test suite: Add to Vessels (ACTS-204)

Results page: https://claude.ai/artifact/KvZrRQhGqQTQdTPhvfK8aT (private to JC)

| ID | Level | What it proves | Where it's defined |
|---|---|---|---|
| **PR-01…** | Unit | One link rule is right, offline | `scripts/verify-paste-resolver.ts` |
| **PL-01…** | Functional | One feature works the way a person uses it, with real links | `paste-cases.json` |
| later | End to end | A journey across features, e.g. add to a Vessel, then use it in a reflection or daily prayer | a suite of its own; see `docs/E2E-TEST-PLAN.md` |

IDs are permanent. Never renumber or reuse one; a new test takes the next number. A new way of adding to
Vessels (by hand, say) joins this suite with its own letters.

## Repeat one test by hand
1. Open the app in a **private window**, so nothing is saved yet and your own journal isn't touched.
2. Find the ID on the results page and follow its Steps.
3. Compare the card with Expected.

## Revise or add a live test
Edit `paste-cases.json`. Each test has:
- `steps`: in order, any of `{"paste": link}`, `{"lookup": true}`, `{"switch": "One item" | "Series"}`,
  `{"episode": 2}`, `{"save": true}`.
- `expect`: the card, in the words on screen. Only the fields you list are compared.
- `needs`: why it can't run yet (delete this once it can).
- `decide`: a question for JC if the result differs, shown as "Your call" instead of a fail.

## Run just one test
Same steps as below, but name the IDs in step 2: `node scripts/paste-live.mjs http://localhost:8080 PL-10`.
Only those results change. Every other test keeps its own latest result, and each row on the page says
which run its result came from. Use this for a new link or a one-test fix; run everything when shared
paste code changes.

## Rerun everything (under a minute)
1. `npm run dev`
2. `node scripts/paste-live.mjs http://localhost:8080` (use the address step 1 printed)
3. `npx tsx scripts/verify-paste-resolver.ts --live --report`
4. Republish `paste-link-tests.html` and `shots/` to the same results page.

Step 2 opens a hidden, temporary Chrome, so your own tabs and journal aren't touched. It runs three
sessions side by side and photographs every card.

Step 3 adds a run to `paste-runs.json`. Every run is kept, which is how the page marks what failed before. To rebuild the page without a new live run, leave out `--live`.

The live tests use real sites, so a failure can be the site's doing (Amazon sometimes answers with a
blank page). Rerun that one ID before calling it a bug.

## Automating it (recommended for ACTS-92; not installed yet)
- **Playwright** for the PL tests. It drives a real browser, starts each test with empty storage, and
  gives a screenshot and trace on failure. One spec can loop over `paste-cases.json`:
  each step maps to one action, and `expect` maps to the card's labelled fields
  (`Title`, `Type`, `Format`, `Part of a series`, `Collection name`, `Collection kind`).
- **Vitest** for the PR checks. The app already uses Vite, so it needs almost no setup.
- `scripts/paste-live.mjs` is the stand-in until then; Playwright replaces it, and the cases file stays.
- **Two speeds:** run PR checks on every change, and the live PL tests before a publish. Real sites
  are too changeable to block every commit.
