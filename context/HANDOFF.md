# Handoff — MyPlanner (personal)

**Read this first when picking up the work.** It's the short "where are we right now" note.
Rewrite it (don't append) at the end of every session. The lasting overview is `context\CONTEXT.md`; history is in `context\session-log.md`.

Last updated: 2026-12-15 (login screen + Primary Pop)

## Where things stand
- Live at https://nosilaax.github.io/MyPlanner/ (the OLD version until the new code is pushed).
- On Ali's PC (not pushed yet): a pixel login screen in front of the whole app (SIGN IN / NEW PLAYER, "Stay signed in"), and a new default theme, Primary Pop (red, blue, yellow, green). sw.js is at v4.
- The app now reads the Supabase URL + publishable key from `app\js\config.js`, which gets published (Ali chose this so friends can sign up). It's EMPTY until Ali pastes the two values in.

## Just done (last session)
- `js/login.js` (new), login markup in `index.html`, login styles at the end of `css/style.css`, Primary Pop theme in `style.css` + `js/themes.js`.
- `js/sync.js`: sign in / create account / sign out for the login screen; "Stay signed in" (localStorage vs sessionStorage); clears the planner off the device on sign-out (once uploaded) and when a different account signs in; locks a tab if another tab signs in as someone else.
- Settings › Sync is now "Account & sync": status, Sync now, Sign out (sign-in moved to the login screen).
- `.gitignore` no longer hides `js/config.js`; `sw.js` caches `login.js` + `config.js`.
- Tested in Chrome with a pretend Supabase (all flows passed, no console errors). Not yet tried against the real Supabase project.

## Next steps
1. **Ali:** open `app\js\config.js`, paste the Project URL and the **publishable** key (Supabase › Project Settings › API Keys) between the quotes. Never the secret key.
2. **Ali:** Supabase › Authentication › Sign In / Providers › Email: turn **"Allow new users to sign up"** ON if friends should be able to create accounts (leave OFF for just you). Decide on **"Confirm email"** (ON = new players click an emailed link first).
3. **Ali:** Supabase › Authentication › URL Configuration: Site URL = `https://nosilaax.github.io/MyPlanner/`, and add it under Redirect URLs (needed for confirmation emails).
4. **Together:** commit + push (Remote Control session on Ali's PC), then check the live login on the computer and phone.
5. **Ali:** install on the phone, sign in, check sync both ways.

## Open questions
- Optional extras not built (not asked for): "Forgot password?" and a "player name" on sign-up. In `backlog.md`.

## Reminders for whoever picks this up
- Claude never writes the Supabase key into any file, doc or memory (Ali's rule; Ali pastes it into config.js). The secret/service_role key never goes anywhere near the app.
- Changed app files? Bump `CACHE_VERSION` in `app\sw.js`; new JS file goes in `APP_FILES`.
- The repo is public: no secret keys, backups or personal data in commits. (The publishable key in config.js is fine and intended.)
