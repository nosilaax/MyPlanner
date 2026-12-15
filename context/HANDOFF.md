# Handoff — MyPlanner (personal)

**Read this first when picking up the work.** It's the short "where are we right now" note.
Rewrite it (don't append) at the end of every session. The lasting overview is `context\CONTEXT.md`; history is in `context\session-log.md`.

Last updated: 2026-12-15 (tweaks batch 4: creator only for new accounts, mini character placement)

## Where things stand
- Live at https://nosilaax.github.io/MyPlanner/: login + Primary Pop (87f4bda), batches 1 + 2 (20335da), batch 3 (345a0ab). Batch 4 is on branch `claude/pixel-world` until Ali OKs it; check `git log` to see if main has it.
- Batch 4: creator only after NEW PLAYER sign-up; mini you walks in the empty space of the Welcome card, and on the header's colored bar on Board/Calendar (no layout changes). sw.js v8.
- Batch 3: card limit box fixed; character creator after sign-up (`js/avatar.js`, `js/world.js`); pixel home (yard, inside, signs); little you walking in the planner (`js/minime.js`); 🏠 header button; Settings › My character & pixel home. sw.js v7.
- Ali has more tweaks coming.

## Next steps
1. Ali tries the character + home on the computer and phone and gives feedback.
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
