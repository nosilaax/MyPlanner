# Handoff — MyPlanner (personal)

**Read this first when picking up the work.** It's the short "where are we right now" note.
Rewrite it (don't append) at the end of every session. The lasting overview is `context\CONTEXT.md`; history is in `context\session-log.md`.

Last updated: 2026-12-15 (tweaks batch 8: Refresh app button + move categories between tabs)

## Where things stand
- Live at https://nosilaax.github.io/MyPlanner/: up to batch 7 (9839dec). Batch 8 is on branch `claude/pixel-world` until Ali OKs it; check `git log` to see if main has it.
- Batch 8: Settings › Refresh app (sync, update, reload); category ⋯ menu › "Move category to This Week / Today" (moves the category and all its to-dos; merges into a same-named category there). sw.js v13.
- Batch 7 (live): Settings switch to hide character-theme walkers; auto sync (Realtime live updates, 20 s checks, sync on focus, upload on hide). sw.js v11.
- Batch 6 (live): section renamed "Character themes"; Four Elements got 7 original wanderers, better effects, lanterns, mountains, scroll headings, emblem. sw.js v10. (Ali wanted the show's real characters; can't do copyrighted characters, so they're original.)
- Batch 5 (live): Primary Pop Dark theme; "Character themes" group in the Theme menu with Four Elements (original roaming pixel wanderers, `js/roamers.js`). sw.js v9.
- Batch 3: card limit box fixed; character creator after sign-up (`js/avatar.js`, `js/world.js`); pixel home (yard, inside, signs); little you walking in the planner (`js/minime.js`); 🏠 header button; Settings › My character & pixel home. sw.js v7.
- Ali has more tweaks coming.

## Next steps
1. Ali tries the new themes and gives feedback (more character themes can be added; see roamers.js header).
1b. **Ali:** run step 4 of `context\supabase-setup.sql` in the Supabase SQL Editor (turns on live updates), then check Settings › Account & sync says "Auto sync is on (live)" on phone and laptop.
2. Take Ali's next batch of tweaks.
3. **Ali:** Supabase "Allow new users to sign up" ON if friends should make accounts; Site URL = `https://nosilaax.github.io/MyPlanner/` (+ Redirect URLs).

## Open questions
- None right now. (Ali confirmed: pixel home every time, with the Settings switch.)
- Ideas not built: Homie Hangs itself, decorating inside, garden. In `backlog.md`.

## Reminders for whoever picks this up
- Claude never writes the Supabase key into any file, doc or memory (Ali pastes it into config.js). The secret/service_role key never goes anywhere near the app.
- Changed app files? Bump `CACHE_VERSION` in `app\sw.js`; new JS file goes in `APP_FILES`.
- The repo is public: no secret keys, backups or personal data in commits. (The publishable key in config.js is fine and intended.)
- Don't overwrite `app\js\config.js` from a work copy: the one on Ali's PC has the real values.
- Folder tools can write files to Ali's PC; git commit/push goes through a Remote Control session there.
