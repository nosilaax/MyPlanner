# Environment & Gotchas — MyPlanner (personal)

Part of the MyPlanner context. Read `context\CONTEXT.md` first.
Last verified: 2026-12-14

## Running it
- Needs a web server (ES modules don't load from `file://`). Easiest: `npx serve app` (needs Node.js) and open the address it prints. VS Code's "Live Server" extension also works.
- The service worker (offline + install) only runs on `https://` or `http://localhost`. Opening it from another device via `http://192.168.x.x` works as a website but won't install. To install on a phone, host it on HTTPS.

## Gotchas
- **Changed the app but the browser shows the old one?** Before sw.js v3 the app was cache-first, so one hard refresh (Ctrl+Shift+R) is needed once to get past the old service worker. From v3 on it's network-first: a normal refresh shows changes when online.
- Added a file? Add it to `APP_FILES` in `sw.js`.
- `localStorage` holds ~5 MB of text (the planner data). Attachments go to IndexedDB, which allows much more. If storage is ever full, the save label shows "Not saved!" and a toast says so.
- Safari on iPhone can clear site data for websites not opened in ~7 days, but **not** for apps added to the Home Screen. Install it, and keep backups.
- CSS rules that set `display` override the `hidden` attribute; style.css has `#mp-app [hidden]{display:none !important}` for that. Keep it.
- A new dark theme must be added to `DARK_THEMES` in `js/themes.js` and to the dark selectors in style.css (search `arcade-night`).
- From the work version: Windows paths with spaces need quotes; normalize CRLF→LF before scripted find/replace.

## Sync gotchas
- Supabase › Authentication › URL Configuration › Site URL must be where the app runs (e.g. `http://localhost:3000`, later the GitHub Pages address), or the account confirmation email link goes nowhere useful.
- A missing `js/config.js` shows as a 404 in the browser console. That's normal (it's optional).
- Sync tests used a pretend Supabase injected as `window.supabase` (test scripts not kept in the app folder).

## Testing (how it was verified)
Playwright driving Chrome against `npx http-server app -p 8123 -c-1`: a desktop script, an iPhone 13 emulation script, and a PWA/backup script. Use `localStorage.getItem("myplanner.data")` to check what was saved.
