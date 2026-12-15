# Handoff — MyPlanner (personal)

**Read this first when picking up the work.** It's the short "where are we right now" note.
Rewrite it (don't append) at the end of every session. The lasting overview is `context\CONTEXT.md`; history is in `context\session-log.md`.

Last updated: 2026-12-15

## Where things stand
- The app works and is live at https://nosilaax.github.io/MyPlanner/ (pushes to `main` republish it in about a minute).
- Supabase sync is built and Ali has set it up on the computer (account made, new sign-ups off).
- Not yet done: installing it on the phone, and checking sync between the phone and the computer for real.

## Just done (last session)
- Reviewed every context doc against the code and fixed stale lines.
- Added this HANDOFF file and linked it from CONTEXT.md.

## Next steps
1. **Ali:** Supabase › Authentication › URL Configuration: set Site URL to `https://nosilaax.github.io/MyPlanner/` and add it under Redirect URLs (keep `http://localhost:3000` there too if still used).
2. **Ali:** on the phone, open the site, Add to Home Screen, then Settings › Sync: type in the URL + publishable key and sign in.
3. **Ali:** make a change on one device and check it shows on the other (the app checks the cloud every minute and when you come back to it).
4. **Together:** go through Ali's feedback after a few days of use; pick the next feature from `context\backlog.md`.

## Open questions
- None waiting on Ali right now beyond the steps above.

## Reminders for whoever picks this up
- Never write the Supabase key into any file, doc or memory (Ali's rule). The secret/service_role key never goes anywhere near the app.
- Changed app files? Bump `CACHE_VERSION` in `app\sw.js`; new JS file goes in `APP_FILES`.
- The repo is public: no keys, backups or personal data in commits.
