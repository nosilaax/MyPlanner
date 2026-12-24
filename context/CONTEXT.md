# MyPlanner (personal) — Context

Last updated: 2026-12-15 (through tweaks batch 8: live sync, character themes, Refresh, move categories) · Started (personal version): 2026-12-14
Forked from the work MyPlanner (Dataiku + Azure DevOps), which still lives on at work. This folder is now the **personal** version.

## Start Here
- **Picking up where the last session stopped?** Read `context\HANDOFF.md` first: current status, what was just done, the next steps and open questions. This file is the lasting overview; HANDOFF is the short "where are we right now" note.
- **What it is:** a personal planner web app that installs on a phone like an app (a PWA). Home = greeting + to-dos + sticky-note reminders; Board = kanban with buckets you make; Calendar = month view of card due dates and reminder dates.
- **Where the code is:** `app\` (plain HTML/CSS/JavaScript, no build step). Start with `app\README.md`.
- **Status (2026-12-15):** live and in use. Built 2026-12-14; on 2026-12-15 it got the login screen, Primary Pop (+ Dark), the pixel character/home, character themes, auto sync and 8 batches of Ali's tweaks (all pushed; latest app commit f90f7a4, sw.js v13).
- **Live site (2026-12-14):** https://nosilaax.github.io/MyPlanner/ (GitHub Pages, public repo https://github.com/nosilaax/MyPlanner). Every push to `main` republishes the `app\` folder automatically (`.github\workflows\pages.yml`).
- **Sync (2026-12-14):** phone ⇄ computer sync through Supabase is built (`js/sync.js`, SQL in `context\supabase-setup.sql`) and Ali has set it up on their Supabase project (table + rules created, account made with email + password, new sign-ups turned off, URL + publishable key typed in on the computer). Setup steps: `app\README.md` › Signing in, and sync.
- **Login (2026-12-15):** a pixel login screen (sign in / new player, stay signed in) comes first, and Primary Pop is the default theme. The URL + publishable key are in the published `app\js\config.js` (Ali pasted them).
- **Auto sync (2026-12-15):** live updates through Supabase Realtime, plus a check every 20 s, on focus and when back online; changes upload right away when the app is hidden/closed. Live mode needs step 4 of `supabase-setup.sql` (Ali to run); without it the 20 s check still works.
- **Next:** see `context\HANDOFF.md` (short version: Ali runs SQL step 4 for live sync, checks phone ⇄ laptop sync, and sends more tweaks).

## What it does (requirements)
- **R1 To-dos** (same as work version): Today / This Week tabs, running list, to-do categories (called "containers" before 2026-12-15; "My own", or linked to a board card), check-off confetti, edit, details, drag or ⋮⋮ › Move to, move between tabs (single to-dos, or a **whole category** via its ⋯ menu; same-named categories merge), clear completed, progress bar.
- **R2 Reminders** (same as work version): draggable sticky notes, categories (General, Home, Planning + your own), bell date with Coming up / Due / Overdue highlights (weekdays only), sort menu, toasts while open.
- **R3 Board** (replaces the ADO board): buckets you create, rename, recolor, reorder, delete, give a card limit, or mark as a **Done bucket**. Cards have title, bucket, priority, due date, tags, **category** (shared with Home's to-do categories), rich-text description + notes, checklist, attachments. Drag-and-drop, ◀ ▶ buttons, red **+** on each bucket header, title search + **Filters** panel (category, tag, created date, due date).
- **R4 Calendar** (new): month grid with **events**, cards + reminders, filters (kind checkboxes + a "Categories ▾" tick list, default Show all), click a day to quick-add an event, double-click for a big day pop-out, "Titles / More details" switch for the bubbles, **+ Event** (description, time, location, multi-day, category, color), day list with quick add (reminder or card), arrow-key navigation.
- **R4b Today's Timeline** (Home, under To-Dos + Reminders): a 12 AM–12 AM day schedule in 30-minute slots (scrolls; starts near now), all-day ones on top, red "now" line. Click or drag on a time to quick-add an event; "More details…" opens the full pop-up.
- **R4d Mind Map** (2026-12-15): a tab with your character's floating head and thought balloons: main thoughts (color you pick) and smaller side thoughts, on strings with physics, draggable, connectable. Synced like everything else. **Draw** sub tab (2026-12-23): write and sketch over the bubbles with an Apple Pencil, stylus, finger or mouse.
- **R4e Customizable Home** (2026-12-23): the pencil on the Welcome box lets you drag modules between rows, set widths (1/4 to full row), leave empty space, and add photos with borders (style, thickness, design, theme or any color).
- **R4c Character + pixel home** (2026-12-15): a NEW account makes a pixel character (existing accounts get a starter one; change it in Settings), then you land outside your house (walk around, go inside, "MyPlanner" sign into the app, "Homie Hangs" coming soon). A little you walks and emotes in the empty space of the Welcome card or on the header's colored bar (nothing gets resized) and jumps between tabs. Settings switches for both.
- **R5b Character themes** (2026-12-15): a Theme menu section whose themes add pixel characters roaming the bottom of the screen. First one: **Four Elements**: original wanderers (lantern keeper, tide dancer, frost weaver, stone gardener, kite flyer, spirit fox, paper crane) with bending-style effects, paper lanterns, far mountains, scroll headings and an element emblem. All characters are original designs (no copyrighted characters). A Settings switch hides the wanderers. Ali may draw their own sprites later.
- **R5 Themes:** 9 themes; **Primary Pop** (red/blue/yellow/green) is the default and the login screen's look (added 2026-12-15). Pixel Pink and the other 7 are still in the Theme menu. **Primary Pop Dark** added 2026-12-15.
- **R6 Phone-friendly + installable:** bottom tab bar on phones, offline via service worker, home-screen icon. Built so it can later be wrapped as a native app.
- **R7 Your data stays yours:** everything is saved on the device first (works offline); Settings has backup download/restore and **Refresh app** (sync, get the newest version, reload).
- **R8 Accounts + sync:** a pixel login screen (sign in / create account, "Stay signed in") comes up before anything else. Each account has its own private planner in Supabase (Row Level Security: you only ever see your own). Signing out clears the device. Auto sync keeps every signed-in device up to date (see above).

## Non-Negotiables (how Ali wants it built)
- Code is **commented thoroughly in plain language** (Ali knows JS; keep it readable enough to rebuild by hand).
- **Docs are updated at the end of every session**: rewrite `HANDOFF.md`, add to `session-log.md`, and update this file, `decisions.md` and `backlog.md` where something changed.
- Build what's asked, then adjust together. Don't pile on unrequested features.

## Things to Remember
- **Publishing changes:** commit and `git push` from the `MyPlanner` folder; the site updates in about a minute. The repo is **public** (the free plan needs that for Pages): never commit keys, backups or personal data. `.gitignore` keeps out backup files and the old work files.
- **Bump `CACHE_VERSION` in `app\sw.js`** whenever you change app files (tidies old cached copies). Since v3 the service worker is network-first, so changes show on the next refresh.
- New JS file? Add it to `APP_FILES` in `app\sw.js` too, or it won't work offline.
- The app must be opened through a web server (`npx serve app`), not by double-clicking `index.html` (JS modules don't load from `file://`).
- Data is saved in the browser first, then synced to Supabase when signed in. **Never put the Supabase secret/service_role key in the app.** Since 2026-12-15 the URL + publishable key live in `app\js\config.js`, which IS published (Ali's choice, so friends can sign up); Ali pastes them in. Claude still never writes the key into docs, memory or files (Ali's request).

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
