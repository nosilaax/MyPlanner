# Environment & Gotchas — MyPlanner (personal)

Part of the MyPlanner context. Read `context\CONTEXT.md` first.
Last verified: 2026-12-15

## Running it
- Installed on Ali's PC: Node.js (for `npx`), Python (`py` in Git Bash), Git and the GitHub CLI (`gh`, see Hosting).
- Needs a web server (ES modules don't load from `file://`). Easiest: `npx serve app` (needs Node.js) and open the address it prints. VS Code's "Live Server" extension also works.
- The service worker (offline + install) only runs on `https://` or `http://localhost`. Opening it from another device via `http://192.168.x.x` works as a website but won't install. To install on a phone, host it on HTTPS.

## Hosting (GitHub Pages)
- Repo: https://github.com/nosilaax/MyPlanner (public). Site: https://nosilaax.github.io/MyPlanner/
- `.github\workflows\pages.yml` publishes only the `app\` folder on every push to `main` (Pages' "deploy from branch" can't use an `app/` folder, so it uses GitHub Actions). Re-run by hand: repo › Actions › Publish to GitHub Pages › Run workflow.
- GitHub CLI was installed without admin rights at `%LOCALAPPDATA%\Programs\gh-cli\bin\gh.exe` (not on PATH; winget's installer needed an admin prompt). Git uses it for GitHub sign-in (`gh auth setup-git`), so plain `git push` works.
- Commits use GitHub's private no-reply email (repo-local git config), so Ali's real email isn't public.
- Renaming the repo later changes the site address (the `/MyPlanner/` part). Then update Supabase's URL Configuration and reinstall the app on the phone.
- Claude's in-app browser pane refuses service workers ("unknown error when fetching the script"); that's the pane, not the app. Headless Edge confirmed the worker registers on the live site.
- In Git Bash, `python` is a Microsoft Store stub; use `py`.

## Gotchas
- **Changed the app but the browser shows the old one?** Before sw.js v3 the app was cache-first, so one hard refresh (Ctrl+Shift+R) is needed once to get past the old service worker. From v3 on it's network-first: a normal refresh shows changes when online.
- Added a file? Add it to `APP_FILES` in `sw.js`.
- `localStorage` holds ~5 MB of text (the planner data). Attachments go to IndexedDB, which allows much more. If storage is ever full, the save label shows "Not saved!" and a toast says so.
- Safari on iPhone can clear site data for websites not opened in ~7 days, but **not** for apps added to the Home Screen. Install it, and keep backups.
- CSS rules that set `display` override the `hidden` attribute; style.css has `#mp-app [hidden]{display:none !important}` for that. Keep it.
- A new dark theme must be added to `DARK_THEMES` in `js/themes.js` and to the dark selectors in style.css (search `arcade-night`).
- From the work version: Windows paths with spaces need quotes; normalize CRLF→LF before scripted find/replace.

## Sync gotchas
- Supabase › Authentication › URL Configuration › Site URL must be where the app runs (e.g. `http://localhost:3000`, now also `https://nosilaax.github.io/MyPlanner/`), or the account confirmation email link goes nowhere useful.
- `js/config.js` is now published and listed in `sw.js` APP_FILES. Don't delete it (the service worker install would fail); leave its values empty instead if needed.
- "Signups not allowed" from Supabase = "Allow new users to sign up" is off (the app shows "New accounts are turned off…"). Supabase's built-in email sender only sends a few emails an hour, so several friends signing up at once with "Confirm email" on can hit "rate limit".
- Testing the login: a pretend `window.supabase` (fake users + rows in localStorage) injected before main.js, run with Playwright + Chrome. Not kept in the app folder.
- Sync tests used a pretend Supabase injected as `window.supabase` (test scripts not kept in the app folder).

## Testing (how it was verified)
Playwright driving Chrome against `npx http-server app -p 8123 -c-1`: a desktop script, an iPhone 13 emulation script, and a PWA/backup script. Use `localStorage.getItem("myplanner.data")` to check what was saved.
