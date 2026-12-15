# Decisions — MyPlanner (personal)

Part of the MyPlanner context. Newest first.

- **2026-12-15 · One shared category list = Home's to-do categories.** Ali asked for a board "category" synced with the to-do list. Rather than a third list, cards and events store a category NAME from Home's "My own" to-do categories; new ones made from a card/event appear on Home. (Sticky-note categories stay separate.)
- **2026-12-15 · Events are their own thing** (`state.data.events`), not cards: they have times, places and can span days. Calendar shows them first; Home shows today's on a timeline.
- **2026-12-15 · Red "+" in each bucket header opens the card editor** for that bucket (replaced the quick-add box at the bottom, at Ali's request).

- **2026-12-15 · Login screen in front of everything, accounts for friends.** Ali wanted a sign in / create account screen in the pixel style. Each account has its own planner (the existing one-row-per-user table + Row Level Security already keeps them private). Whether friends can make accounts is Supabase's "Allow new users to sign up" switch.
- **2026-12-15 · Supabase URL + publishable key published in `js/config.js`** (Ali's choice; replaces the 2026-12-14 "typed per device" decision below). Without it, a friend couldn't create an account. The publishable key is designed to be public; RLS does the protecting. Ali pastes the values; Claude never writes the key anywhere. The app refuses a secret key in config.js too.
- **2026-12-15 · "Stay signed in" = where the sign-in is kept.** Ticked: localStorage (stays). Unticked: sessionStorage (gone when the browser/app closes). Devices signed in before this change count as ticked.
- **2026-12-15 · Sign-out clears the device.** So the next person on a shared device can't see your planner. Only once everything is uploaded; unsynced changes stay until the same account signs back in. A different account signing in always clears the previous one's planner first (it never gets uploaded into the wrong account).
- **2026-12-15 · Primary Pop is the default theme**, and every device switches to it once (then your Theme menu choice sticks). The login screen always uses it.

- **2026-12-15 · Handoff note kept separate from CONTEXT.md.** CONTEXT.md is the lasting overview (what the app is, rules, where things are) and changes slowly. `HANDOFF.md` is short and fully rewritten at the end of each session (status, what was just done, next steps, open questions), so a new session knows exactly where to pick up without CONTEXT.md filling up with day-to-day detail.

- **2026-12-14 · Hosted on GitHub Pages from a public repo.** The free plan only allows Pages on public repos; Ali agreed public is fine because there are no secrets in the code and the data is protected by Supabase sign-in + Row Level Security. Published by a GitHub Actions workflow so the `app\` folder can stay where it is.
- **2026-12-14 · Service worker switched to network-first (sw.js v3).** Cache-first meant new features (like Sync) didn't show until a second refresh, which confused things. Now online = newest files; offline (or no answer in 3 s) = cached copy.

- **2026-12-14 · Sync with Supabase, whole planner as one JSON row per user.** Simplest thing that works for one person on two devices; no need to split the data into tables yet. Two devices can't overwrite each other blindly: uploads use a version number. If both changed, the most recent edit wins and the other copy is kept for download (no per-item merge yet).
- **2026-12-14 · Email + password sign-in (not magic link).** A magic link opens in Safari, not in the installed iPhone app (they have separate storage), so the app would never see the sign-in. After making the account, turn off new sign-ups in Supabase.
- **2026-12-14 · The Supabase URL + publishable key are typed into Settings on each device**, not put in the code. Ali asked that the key not be stored in files or memory. It's still visible to that browser (any web app's key is), which is fine because Row Level Security only lets Ali's signed-in account read anything. Optional `js/config.js` is git-ignored. The app refuses a `sb_secret_`/service_role key.
- **2026-12-14 · Supabase library kept as a local copy** (`vendor/supabase.js`) instead of loaded from a CDN, so the installed app still opens offline.

- **2026-12-14 · Plain JavaScript (ES modules), no build step, no framework.** Reuses the proven work-version code almost line for line, Ali reads JS comfortably, and there's nothing to install to run it. Ali's separate "Second Brain" app uses Vite + React + TypeScript; merging the two later is possible but wasn't the priority here.
- **2026-12-14 · PWA first, native later.** A PWA installs from the browser today. For a real app-store app later, wrap the same `app\` folder with Capacitor (no rewrite).
- **2026-12-14 · Data on the device (localStorage + IndexedDB), with backup files.** No accounts or servers to set up. Trade-off: phone and computer don't sync. All storage code sits in `js/store.js` + `js/files.js` so a cloud backend (e.g. Supabase) can slot in later.
- **2026-12-14 · ADO board → kanban with buckets Ali makes.** Kept from the ADO version: card editor with rich text, tags, priority, attachments (picker, drag-drop, paste), ◀ ▶ moves, WIP limits, to-do containers linked to board items. Dropped: team view, person colors, assignee/reassign, sprints, swimlanes, story points, value area, "Open in ADO". Added: due dates, quick add per bucket, filter box, Done-bucket switch, card colors via bucket colors.
- **2026-12-14 · "Acceptance criteria" became "Notes"**, and "story containers" became "card containers" (their to-dos are the card's checklist).
- **2026-12-14 · Calendar shows cards with due dates + reminders with bell dates.** To-dos have no dates, so they're not on it. Weeks start on Sunday.
- **2026-12-14 · Note categories:** built-ins are General, Home, Planning (work had General, Admin, Work Planning).
- **2026-12-14 · Screens:** Home (greeting, to-dos, reminders), Board, Calendar, switched by a top tab bar (desktop) or bottom tab bar (phone).
