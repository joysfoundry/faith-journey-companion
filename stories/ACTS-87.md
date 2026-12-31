---
id: ACTS-87
title: Sign in with email, or continue as a guest (this device only)
spine:
status: To Do
origin: human-typed
approved_by: JC
depends_on: [ACTS-82]
relates_to: [ACTS-82, ACTS-88, ACTS-95, ACTS-157, ACTS-161]
started_at: null
updated:    2026-12-30T18:06:24-0800
latest_handoff: null
sessions: 0
---

## Goal
As someone opening Oravia, I want to choose between signing in with my email and continuing as a
guest, so that my prayers and journal can be saved to an account if I want that, and stay only on
this device if I don't.

_JC, 2026-12-30: "add a login with email or use as guest local copy only." Folded into this earlier
story rather than filed as a new one; the guest choice is the new part._

## Context
- **Guest is how the app already works:** everything is in this browser's localStorage. No new
  storage is needed for it, only the choice and clear wording.
- **An account is only useful once data can be saved to it.** That is ACTS-82 (design decided:
  Option C, [`docs/ACTS-82-persistence-design.md`](../docs/ACTS-82-persistence-design.md)).
- Supabase is connected and the generated auth helpers exist
  (`src/integrations/supabase/auth-middleware.ts`, `auth-attacher.ts`). No sign-in screen exists.
- **ACTS-88 (sign up)** may fold in here: with an emailed code, signing up and signing in are the
  same step.

## Acceptance criteria (draft, refine when picked up)
- [ ] First open offers **Sign in with email** and **Continue as guest**, with one plain line each on
      where entries are kept.
- [ ] Guest: works as today, needs no email, and sends no entries to an account.
- [ ] A guest can sign in later from Settings, and is asked before their entries are copied to the
      account. Nothing on the device is lost if the copy fails.
- [ ] Signed in: the same entries appear on a second device.
- [ ] A person can read only their own entries (checked with two accounts).
- [ ] Sign out works, and says what happens to the copy on this device.
- [ ] People already using the app keep their entries and are treated as guests until they choose.
- [ ] Shared `/follow` links still open with no sign-in.
- [ ] "No account, no email" wording is updated in **both** `src/routes/about.tsx` and
      `public/invite.html` (including its preview text).

## Open questions for JC
1. Emailed code (recommended: no password to forget or store) or email and password?
2. On sign-out, keep or clear the copy on this device? (Matters on a shared device.)
3. Does a signed-in person need to work offline?

## Tests
_Planned; no runner yet (ACTS-92)._
- **Unit:** guest-to-account copy keeps every entry; running it twice does not duplicate.
- **Integration:** first-open choice; guest path makes no account calls; sign-out behavior.
- **E2E:** guest, then sign in, then open on a second device; two accounts cannot see each other.
