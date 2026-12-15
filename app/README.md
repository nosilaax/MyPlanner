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

## Turn on sync (phone ⇄ computer)
Uses your free Supabase project. One-time setup:
1. **Database:** Supabase › SQL Editor › New query. Paste all of `..\context\supabase-setup.sql`, click Run. (Creates the table, the privacy rules and a private bucket for attachments.)
2. **Sign-in settings:** Authentication › URL Configuration › Site URL = where you open the app = `https://nosilaax.github.io/MyPlanner/` (also add it, and `http://localhost:3000` if you still use that, under Redirect URLs).
3. **In the app:** ⚙ Settings › Sync. Paste the Project URL and the **publishable** key (Project Settings › API Keys), click Connect. They're saved only in this browser.
4. Click **Create my account** (email + password), confirm the email, then **Sign in**. Everything already on this device is uploaded.
5. Back in Supabase: Authentication › Sign In / Providers › Email › turn off "Allow new users to sign up", so nobody else can make an account.
6. On the phone (open https://nosilaax.github.io/MyPlanner/ and install it first): Settings › Sync, same URL + key, Sign in. It downloads your planner.

Never paste the **secret** (service_role) key into the app or anywhere public. The app refuses it.

## Changing the app
- Code is in `js/` (start with `main.js`), styles in `css/style.css`, the page in `index.html`. Every file has comments explaining what it does.
- To publish a change: commit it and `git push`. The repo is public, so never commit keys or backups.
- After changing files, bump `CACHE_VERSION` in `sw.js` (e.g. `"v3"` → `"v4"`) so old cached copies are cleared.
- New JS file? Also add it to `APP_FILES` in `sw.js`.
- More detail: `..\context\CONTEXT.md` and `..\context\app-structure.md`.
