# Handoff — MyPlanner (personal)

**Read this first when picking up the work.** It's the short "where are we right now" note.
Rewrite it (don't append) at the end of every session. The lasting overview is `context\CONTEXT.md`; history is in `context\session-log.md`.

Last updated: 2026-12-15 (tweaks batch 2: categories, filters, events, timeline)

## Where things stand
- Live at https://nosilaax.github.io/MyPlanner/: login screen + Primary Pop (commit 87f4bda), then tweaks batches 1 + 2 (check `git log` to confirm they were pushed).
- Batch 1: "containers" → "categories"; bucket badges (To Do ✎ yellow, Doing ▶ blue, Done ✓ green); centered pills.
- Batch 2: card categories shared with Home (`js/cats.js`); board Filters panel; red + per bucket; calendar events + editor (`js/events.js`); Titles / More details; Today's Timeline on Home. sw.js v6.
- Ali has more tweaks coming.

## Next steps
1. Take Ali's next batch of tweaks.
2. **Ali:** Supabase "Allow new users to sign up" ON if friends should make accounts; Site URL = `https://nosilaax.github.io/MyPlanner/` (+ Redirect URLs).
3. **Ali:** sign in on the computer and phone against the real Supabase project; check sync both ways (events sync too: they're in the same planner document).

## Open questions
- Optional extras not built (not asked for): "Forgot password?", "player name" on sign-up, repeating events. In `backlog.md`.

## Reminders for whoever picks this up
- Claude never writes the Supabase key into any file, doc or memory (Ali pastes it into config.js). The secret/service_role key never goes anywhere near the app.
- Changed app files? Bump `CACHE_VERSION` in `app\sw.js`; new JS file goes in `APP_FILES`.
- The repo is public: no secret keys, backups or personal data in commits. (The publishable key in config.js is fine and intended.)
- Don't overwrite `app\js\config.js` from a work copy: the one on Ali's PC has the real values.
- Folder tools can write files to Ali's PC; git commit/push goes through a Remote Control session there.
