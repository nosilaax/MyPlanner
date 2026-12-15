# MyPlanner (personal)

To-dos, sticky-note reminders, a kanban board with your own buckets, and a calendar. Works on a computer and installs on a phone like an app.

## Run it on your computer
1. Install Node.js once (https://nodejs.org) if you don't have it.
2. Open a terminal in the `MyPlanner` folder and run:
   ```
   npx serve app
   ```
3. Open the address it prints (usually http://localhost:3000).

(Double-clicking `index.html` won't work: the JavaScript files need a web server.)

## Put it on your phone
It's hosted free on GitHub Pages: **https://nosilaax.github.io/MyPlanner/**
Every push to the `main` branch of https://github.com/nosilaax/MyPlanner republishes the `app` folder automatically (see `.github/workflows/pages.yml`), usually within a minute.
Open that address on your phone:
   - **iPhone:** Safari › Share › Add to Home Screen.
   - **Android:** Chrome › ⋮ menu › Install app.

Your data is saved on each device and, with sync on, kept the same on both (see below). Backups still work: Settings (⚙) › Download a backup.

## Signing in, and sync (phone ⇄ computer)
Since 2026-12-15 the app opens on a pixel **login screen**: SIGN IN, or NEW PLAYER to create an account. Tick **Stay signed in on this device** on your own phone/computer; leave it off on a shared one (you're signed out when the browser or app is closed). Each account has its own private planner, kept in your free Supabase project. One-time setup (already done, kept for reference):
1. **Database:** Supabase › SQL Editor › New query. Paste all of `..\context\supabase-setup.sql`, click Run. (Creates the table, the privacy rules and a private bucket for attachments.)
2. **Sign-in settings:** Authentication › URL Configuration › Site URL = where you open the app = `https://nosilaax.github.io/MyPlanner/` (also add it, and `http://localhost:3000` if you still use that, under Redirect URLs).
3. **Connection details:** open `js/config.js` and paste the Project URL and the **publishable** key (Project Settings › API Keys) between the quotes. That file is published with the site, so every device (and friends) just opens the site and signs in. (If it's left empty, the login screen asks for them instead and keeps them in that browser only.)
4. **Who can make accounts:** Authentication › Sign In / Providers › Email › "Allow new users to sign up". ON = friends can use NEW PLAYER. OFF = only existing accounts can sign in (NEW PLAYER says accounts are turned off). "Confirm email" ON means new players must click a link in an email before signing in.
5. On any device: open https://nosilaax.github.io/MyPlanner/ (install it to the home screen if you like) and sign in. It downloads your planner.

**Signing out** (⚙ Settings › Account & sync › Sign out) uploads everything, then clears the planner off that device so the next person can't see it. It comes back when you sign in again. If something couldn't be uploaded (offline), it stays on the device until you sign back in with the same account.

Never paste the **secret** (service_role) key into the app or anywhere public. The app refuses it.

## Changing the app
- Code is in `js/` (start with `main.js`), styles in `css/style.css`, the page in `index.html`. Every file has comments explaining what it does.
- To publish a change: commit it and `git push`. The repo is public, so never commit keys or backups.
- After changing files, bump `CACHE_VERSION` in `sw.js` (e.g. `"v4"` → `"v5"`) so old cached copies are cleared.
- New JS file? Also add it to `APP_FILES` in `sw.js`.
- More detail: `..\context\CONTEXT.md` and `..\context\app-structure.md`.
