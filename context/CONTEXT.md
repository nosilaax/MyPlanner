# MyPlanner (personal) — Context

Last updated: 2026-12-15 (docs review + handoff file) · Started (personal version): 2026-12-14
Forked from the work MyPlanner (Dataiku + Azure DevOps), which still lives on at work. This folder is now the **personal** version.

## Start Here
- **Picking up where the last session stopped?** Read `context\HANDOFF.md` first: current status, what was just done, the next steps and open questions. This file is the lasting overview; HANDOFF is the short "where are we right now" note.
- **What it is:** a personal planner web app that installs on a phone like an app (a PWA). Home = greeting + to-dos + sticky-note reminders; Board = kanban with buckets you make; Calendar = month view of card due dates and reminder dates.
- **Where the code is:** `app\` (plain HTML/CSS/JavaScript, no build step). Start with `app\README.md`.
- **Status (2026-12-14):** first version built and tested in a browser (desktop + phone size, offline, backup/restore).
- **Live site (2026-12-14):** https://nosilaax.github.io/MyPlanner/ (GitHub Pages, public repo https://github.com/nosilaax/MyPlanner). Every push to `main` republishes the `app\` folder automatically (`.github\workflows\pages.yml`).
- **Sync (2026-12-14):** phone ⇄ computer sync through Supabase is built (`js/sync.js`, SQL in `context\supabase-setup.sql`) and Ali has set it up on their Supabase project (table + rules created, account made with email + password, new sign-ups turned off, URL + publishable key typed in on the computer). Setup steps: `app\README.md` › Turn on sync.
- **Next:** see `context\HANDOFF.md` (short version: Ali adds the Pages address to Supabase's URL Configuration, installs the app on the phone, signs in there, and gives feedback).

## What it does (requirements)
- **R1 To-dos** (same as work version): Today / This Week tabs, running list, containers ("My own", or linked to a board card), check-off confetti, edit, details, drag or ⋮⋮ › Move to, move between tabs, clear completed, progress bar.
- **R2 Reminders** (same as work version): draggable sticky notes, categories (General, Home, Planning + your own), bell date with Coming up / Due / Overdue highlights (weekdays only), sort menu, toasts while open.
- **R3 Board** (replaces the ADO board): buckets you create, rename, recolor, reorder, delete, give a card limit, or mark as a **Done bucket**. Cards have title, bucket, priority, due date, tags, rich-text description + notes, checklist, attachments. Drag-and-drop, ◀ ▶ buttons, quick add per bucket, filter box.
- **R4 Calendar** (new): month grid with cards + reminders, filters, day list with quick add (reminder or card), arrow-key navigation.
- **R5 Themes:** the same 8 themes (Pixel Pink default).
- **R6 Phone-friendly + installable:** bottom tab bar on phones, offline via service worker, home-screen icon. Built so it can later be wrapped as a native app.
- **R7 Your data stays yours:** everything is saved on the device first (works offline); Settings has backup download/restore.
- **R8 Sync:** optional, via Supabase. Sign in with email + password in Settings › Sync; Row Level Security means only Ali's account can read the data.

## Non-Negotiables (how Ali wants it built)
- Code is **commented thoroughly in plain language** (Ali knows JS; keep it readable enough to rebuild by hand).
- **Docs are updated at the end of every session**: rewrite `HANDOFF.md`, add to `session-log.md`, and update this file, `decisions.md` and `backlog.md` where something changed.
- Build what's asked, then adjust together. Don't pile on unrequested features.

## Things to Remember
- **Publishing changes:** commit and `git push` from the `MyPlanner` folder; the site updates in about a minute. The repo is **public** (the free plan needs that for Pages): never commit keys, backups or personal data. `.gitignore` keeps out `app\js\config.js`, backup files, and the old work files.
- **Bump `CACHE_VERSION` in `app\sw.js`** whenever you change app files (tidies old cached copies). Since v3 the service worker is network-first, so changes show on the next refresh.
- New JS file? Add it to `APP_FILES` in `app\sw.js` too, or it won't work offline.
- The app must be opened through a web server (`npx serve app`), not by double-clicking `index.html` (JS modules don't load from `file://`).
- Data is saved in the browser first, then synced to Supabase when signed in. **Never put the Supabase secret/service_role key in the app.** The publishable key + URL are typed into Settings › Sync on each device (kept in that browser only) or in the git-ignored `app\js\config.js`. Don't write the key into docs, memory or committed files (Ali's request).

## Read Map
| File | What's in it | When to read |
|---|---|---|
| `context\HANDOFF.md` | Where things stand right now: last session, next steps, open questions | **First, every session** |
| `app\README.md` | How to run, test, host and install it | Before running or publishing |
| `context\app-structure.md` | Files, data model, how each screen works | When changing the code |
| `context\decisions.md` | Why things are the way they are | Before changing direction |
| `context\backlog.md` | Ideas and next steps | When asking "what's next?" |
| `context\environment-and-gotchas.md` | Tooling, testing, traps | Before running scripts or tests |
| `context\supabase-setup.sql` | The SQL that creates the Supabase table, privacy rules and attachments bucket | Setting up or changing Supabase |
| `context\session-log.md` | Session history | Only when checking when something changed |

**Work-version leftovers (not used by the personal app):** `MyPlanner\` (Dataiku webapp code), `context\ado-board.md`, `context\webapp-myplanner.md`. Kept for reference only and git-ignored (not on GitHub); safe to delete whenever Ali wants.
