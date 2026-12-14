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
A phone can only install it from an `https://` address, so it needs to be hosted somewhere. Free option: **GitHub Pages**.
1. Put the `app` folder in a GitHub repository.
2. Repository › Settings › Pages › deploy from the branch, folder `/app` (or move the files to the root or `/docs`).
3. Open the Pages address on your phone:
   - **iPhone:** Safari › Share › Add to Home Screen.
   - **Android:** Chrome › ⋮ menu › Install app.

Your data is saved on each device and, with sync on, kept the same on both (see below). Backups still work: Settings (⚙) › Download a backup.

## Turn on sync (phone ⇄ computer)
Uses your free Supabase project. One-time setup:
1. **Database:** Supabase › SQL Editor › New query. Paste all of `..\context\supabase-setup.sql`, click Run. (Creates the table, the privacy rules and a private bucket for attachments.)
2. **Sign-in settings:** Authentication › URL Configuration › Site URL = where you open the app (e.g. `http://localhost:3000` for now; change it to the GitHub Pages address later).
3. **In the app:** ⚙ Settings › Sync. Paste the Project URL and the **publishable** key (Project Settings › API Keys), click Connect. They're saved only in this browser.
4. Click **Create my account** (email + password), confirm the email, then **Sign in**. Everything already on this device is uploaded.
5. Back in Supabase: Authentication › Sign In / Providers › Email › turn off "Allow new users to sign up", so nobody else can make an account.
6. On the phone (once hosted): Settings › Sync, same URL + key, Sign in. It downloads your planner.

Never paste the **secret** (service_role) key into the app or anywhere public. The app refuses it.

## Changing the app
- Code is in `js/` (start with `main.js`), styles in `css/style.css`, the page in `index.html`. Every file has comments explaining what it does.
- After changing files, bump `CACHE_VERSION` in `sw.js` (e.g. `"v3"` → `"v4"`) so old cached copies are cleared.
- New JS file? Also add it to `APP_FILES` in `sw.js`.
- More detail: `..\context\CONTEXT.md` and `..\context\app-structure.md`.
