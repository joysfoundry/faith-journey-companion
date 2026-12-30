# Paste-link tests (ACTS-204)

Results page: https://claude.ai/artifact/KvZrRQhGqQTQdTPhvfK8aT (private to JC)

| ID | What it is | Where it's defined |
|---|---|---|
| **PL-01…** | Live test: a real link pasted into the running app | `paste-cases.json` |
| **PR-01…** | Rule check: the link rules alone, offline | `scripts/verify-paste-resolver.ts` |

IDs are permanent. Never renumber or reuse one; a new test takes the next number.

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

## Rerun everything (about a minute)
1. `npm run dev`, then open **Vessels › Add** in a private window.
2. In the browser console:
   `const m = await import("/scripts/paste-live-runner.js"); copy(JSON.stringify({ code: "<commit>", cards: await m.run() }))`
3. Paste that into a file, e.g. `/tmp/cards.json`, then:
   `npx tsx scripts/verify-paste-resolver.ts --live /tmp/cards.json --report`
4. Republish `paste-link-tests.html` to the same results page.

Step 3 adds a run to `paste-runs.json`. The page compares the last two runs, which is how it marks
what failed last time. To rebuild the page without a new live run, leave out `--live`.

The live tests use real sites, so a failure can be the site's doing (Amazon sometimes answers with a
blank page). Rerun that one ID, `m.run(["PL-23"])`, before calling it a bug.

## Automating it (recommended for ACTS-92; not installed yet)
- **Playwright** for the PL tests. It drives a real browser, starts each test with empty storage, and
  gives a screenshot and trace on failure. One spec can loop over `paste-cases.json`:
  each step maps to one action, and `expect` maps to the card's labelled fields
  (`Title`, `Type`, `Format`, `Part of a series`, `Collection name`, `Collection kind`).
- **Vitest** for the PR checks. The app already uses Vite, so it needs almost no setup.
- **Two speeds:** run PR checks on every change, and the live PL tests before a publish. Real sites
  are too changeable to block every commit.
