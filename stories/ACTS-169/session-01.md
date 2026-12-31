---
story: ACTS-169
session: 01
wrapped_at: 2026-12-30T19:29:42-0800
status: Done
final: true
---

## What happened
Links shared before the September 2026 fix could still carry a journaled reflection. JC is the only
user, so JC chose the short route: filter every link instead of exporting, counting and rewriting
stored rows.
- `decodeShare` keeps shareable fields only, on short and long links.
- The server runs `cleanEncodedShare` on every save and every load (`share.functions.ts`).
- `scripts/verify-share.ts` guards it (9 checks).

## Acceptance criteria
Met, with two changed by JC's choice: the count was skipped, and stored rows are cleaned when opened
rather than rewritten.

## Verified (and how)
- Unit checks, `tsc` and eslint clean.
- Local app with a fake database: old short link, old long link, save from an old browser, broken link.
- **Live app after Publish (2026-12-30):** a made-up long link holding fake private words opened with the
  prayer showing and the words gone. The server's save and load were tested locally only, not live.

## Git state at handoff
`8c8805d` pushed and Published. These closing notes are committed, not pushed (JC pushes).

## Known limits (accepted)
- Rows already in the database keep their old contents; they never leave the server uncleaned.
- A long link still carries its contents inside the address itself.

## Next
ACTS-204: the remaining label choices.
