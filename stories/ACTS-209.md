---
id: ACTS-209
title: Reusable test-suite template + app quality dashboard
spine:
status: To Do
origin: human-directed
approved_by: JC
depends_on: []
relates_to: [ACTS-92, ACTS-204, ACTS-91, ACTS-170]
started_at:
updated: 2026-12-30T17:28:00-0800
latest_handoff: null
sessions: 0
---

## Goal
As the maintainer, I want the "Add to Vessels" results page turned into a template any project can
use, plus one dashboard for the quality of the whole app, so that each change runs only the tests
it needs and I can see at a glance what is healthy, what broke, and what hasn't been checked lately.

## Starting point (built in ACTS-204)
- Suite, cases, run history, photos and page: `docs/test-results/` (start with its `README.md`).
- Live runner `scripts/paste-live.mjs`, page builder `scripts/paste-report.ts`, unit checks
  `scripts/verify-paste-resolver.ts`.
- Running one test by ID already works, and each test keeps its own latest result and run date.

## What to run, and when (JC's direction 2026-12-30, with proposed details)
| When | Runs |
|---|---|
| One new or changed test | That test only; the page updates only that row |
| Any code change | All unit checks (seconds), plus the tests linked to the changed code |
| `/wrap`, or before Publish | High-priority tests in the areas touched |
| On demand | One test, a picked list, a category, a priority, or everything |
| Nightly | Tests affected that day + JC's chosen list + all end-to-end tests |
| Weekly (proposed) | Everything. Live tests can break when a site changes, with no change in our code |

Tests whose code wasn't touched are skipped by default and shown as "Skipped, last passed <date>",
never as a pass. There is always an option to run them anyway.

## Acceptance criteria
**Template**
- [ ] A project supplies its suite, cases, run history and a small adapter for its app's actions;
      the page and runner logic are shared. Proven on a second suite or project before we call it done.
- [ ] Each case has: permanent ID, category, priority, level (unit / functional / end to end), the
      code it covers, and related test IDs.
- [ ] Each case is **fixed** (one run, exact match) or **varies** (several runs, firm rules first, a
      rubric score only where rules can't measure, a pass mark such as 9 of 10). Every answer is saved.
- [ ] Each result shows the date run, code version, and what triggered it, with the test's past runs.
- [ ] From a change, list the tests that cover it and the ones it might affect, with the reason. A
      changed file that no test covers is reported as a gap.
- [ ] Commands: one ID, several IDs, category, priority, affected, everything.

**Global commands** (JC, 2026-12-30: usable from any project, alongside `/start`, `/wrap`, etc.)
- [ ] One global `/test` command in `~/.claude/commands/`, proposed forms: `/test PL-10` (one or several
      IDs), `/test affected`, `/test <category>`, `/test priority`, `/test all` (full regression),
      `/test status` (latest results, runs nothing).
- [ ] It reads each project's own suite settings, so nothing about Oravia is written into it. In a project
      with no suite, it says so and offers to set one up from the template.
- [ ] Every run updates that project's results page and dashboard, and reports pass, fail and skipped.
- [ ] `/wrap` offers the high-priority tests for the areas touched; JC can skip it.
- [ ] Listed in the global `WORKFLOW.md`.

**Dashboard**
- [ ] Every suite on one page: pass, fail, needs a decision, skipped, not tested, by app area.
- [ ] What changed since the last run: newly failing, newly fixed.
- [ ] Out of date: tests whose code changed since they last ran, or not run in N days.
- [ ] Unreliable: tests that flip between pass and fail with no code change (e.g. Amazon's blank pages),
      kept apart from real failures.
- [ ] Coverage gaps: app areas or stories with no tests.
- [ ] Trend over time, and a plain "ready to Publish?" line based on high-priority tests.
- [ ] Shows when the nightly run last finished, so a run that never happened can't look healthy.

**Nightly**
- [ ] Runs the nightly row above and updates the dashboard; tells JC only about new failures.

## To decide
- Where the nightly runs. JC's Mac must be awake; GitHub Actions doesn't need it, but some sites may
  block it. Suggestion: unit and end-to-end tests on GitHub, live-link tests on the Mac.
- Which tests are high priority, and JC's nightly list.
- Boundary with ACTS-92: it installs Playwright and Vitest; this story uses them. The template and
  dashboard can start on today's runner.

## Suggested order
1. Add category, priority, covered code and related tests to the existing cases; "run affected".
2. Pull the shared parts into the template; prove it on a second suite, ideally the first end-to-end
   one: add to a Vessel, then use it in a reflection or daily prayer.
3. Dashboard. 4. Nightly run.

Not in this story: PL-04 and PL-19, which still need links (JC is handling them separately).

## Tests
- **Unit**: choosing affected tests from a list of changed files; pass marks for "varies" tests;
  latest-result, skipped, out-of-date and unreliable rules.
- **Integration**: a single-test run changes only that test's row.
- **E2E**: the first end-to-end suite above (see `docs/E2E-TEST-PLAN.md`).
