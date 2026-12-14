# App structure — MyPlanner (personal)

Part of the MyPlanner context. Read `context\CONTEXT.md` first.
Last verified: 2026-12-14 against the code in `app\`.

## Files (`app\`)
| File | What it does |
|---|---|
| `index.html` | The one page. All 3 screens, the card editor, settings, pixel icons (`<symbol id="px-...">`). JS finds elements by their `mp-` ids |
| `manifest.webmanifest` | PWA info: name, icons, colors, start page, shortcuts |
| `sw.js` | Service worker: caches app files for offline + install. Bump `CACHE_VERSION` on changes |
| `css/style.css` | All styles. Themes = CSS variables on `#mp-app[data-theme]`. Phone rules in `@media (max-width: 700px)` |
| `css/font-ps2p.css` | Pixel heading font, embedded (no internet needed) |
| `icons/` | App icons (pixel heart). Regenerate with any image tool; sizes 32, 180, 192, 512, maskable 512 |
| `js/main.js` | Start-up, screen switching (`#home`/`#board`/`#calendar`), service worker registration, save-on-close |
| `js/store.js` | **The data seam.** `state.data`, `normalize()` (cleans any loaded data), `save()`/`flush()`/`load()` (localStorage) |
| `js/files.js` | Attachment bytes in IndexedDB (`putFile`, `getFile`, `deleteFile`), base64 helpers for backups |
| `js/utils.js` | Shared helpers: elements, dates, `dueStatus()` (Coming up/Due/Overdue rule), toasts, colors |
| `js/themes.js` | Theme list + menu, background stars |
| `js/home.js` | Greeting, stat chips, confetti |
| `js/todos.js` | To-dos and containers |
| `js/notes.js` | Sticky-note reminders |
| `js/board.js` | Buckets, cards, drag/drop, bucket pop-over |
| `js/editor.js` | Card editor: fields, rich text (`cleanHtml` sanitizer), checklist, attachments |
| `js/calendar.js` | Month grid + day list |
| `js/settings.js` | Name, backup download/restore, storage info |
| `js/sync.js` | Supabase sync: connect (URL + publishable key saved in the browser), sign-in, upload/download with version numbers, conflicts, attachments in Storage, the Settings › Sync panel |
| `js/config.example.js` | Optional template for `js/config.js` (git-ignored) with the Supabase URL + publishable key |
| `vendor/supabase.js` | Supabase JS library v2.120.0 (UMD copy, so it works offline). Loaded only when sync is set up |

Modules talk to each other by importing functions, plus a few browser events for "something changed": `mp:todos`, `mp:notes`, `mp:board`, `mp:theme`, `mp:open-card`.

## Data model (version 1)
Saved as JSON in localStorage key `myplanner.data` (theme also in `myplanner.theme`). Full shape is documented at the top of `js/store.js`. Summary:
- `name`, `theme`
- `todos.daily[]`, `todos.weekly[]`: `{id, text, done, box, desc}` (`box` "" = running list)
- `todos.boxes[]`: `{id, list, kind: "custom"|"card", title, color, collapsed, card?}`
- `categories[]` (custom only) and `reminders[]`: `{id, text, body, created, due, cat, x, y}`
- `board.buckets[]`: `{id, name, color, wip, done}` (array order = column order)
- `board.cards[]`: `{id, title, bucket, priority 0-3, due, tags[], desc, notes, files[], created, updated}` (array order = order in its bucket)
- Attachments: bytes in IndexedDB db `myplanner`, store `files`, key = file id. Cards keep `{id, name, size, type, date}`.
Keys starting with `_` are screen-only and never saved.

## Sync (Supabase)
- Cloud: table `public.planner_docs` (one row per user: `user_id`, `data` jsonb = the whole saved doc, `version`, `updated_at`); private Storage bucket `attachments` at `<user id>/<file id>`. RLS: own row/folder only. SQL: `context\supabase-setup.sql`.
- This browser: `myplanner.supabase` (URL + key), `myplanner.auth` (sign-in), `myplanner.sync` (`base` version, `dirty`, uploaded file ids), `myplanner.sync.other` (copy that lost a conflict).
- Flow: `store.flush()` calls the `onSaved` hook → upload 2 s later. Download on start, on return to the app, when back online, every 60 s. Upload only succeeds if the cloud is still at `base` (else download first). Both changed → newer `updated` wins, other kept for "Download the other copy". First connect with data on both sides → you choose. Cloud data is not applied while the card editor is open or you're typing (next check picks it up).
- Files: after a sync, uploads attachments the cloud lacks and downloads ones this device lacks; unused cloud files older than a day are deleted (max once a day).

## Behaviors worth knowing
- **Card containers:** a to-do container linked to a card is that card's checklist (card shows `2/5`). Title follows the card. Greys out when the card is in a Done bucket or deleted. Steps can also be added from the card editor (goes to the Today container, created if needed).
- **Done buckets:** cards there are "finished": no due warnings, not counted in "cards in progress", linked containers grey out. Starter buckets: To Do, Doing, Done (Done flagged).
- **"cards in progress"** = cards not in the first bucket and not in a Done bucket. **"due today"** = reminders + unfinished cards dated today or earlier.
- **Saving:** every change calls `save()` (300 ms debounce); also flushes when the app is hidden/closed. Two tabs stay in sync via the `storage` event.
- **Attachments:** 25 MB per file, 50 per card. Existing card: saved instantly. New card: staged, attached on Create, thrown away on Cancel. Unused stored files are swept 3 s after start-up.
- **Phones:** bottom tab bar, ◀ ▶ always visible on cards, buckets swipe sideways one at a time, editor goes full screen, calendar shows dots. Inputs are 16px so iOS doesn't zoom.

## Verified 2026-12-14
Playwright + Chrome against `npx http-server app`: desktop run 28/28 checks (to-dos, containers, notes + bell, buckets, quick add, arrows, editor with priority/date/tag/rich text/attachment/checklist, new bucket, calendar chips + quick add, save + reload, settings name, 2 themes), phone (iPhone 13 emulation) 6/6 (tab bar, note drag, arrows, no sideways overflow), PWA (service worker active, 22 files cached), backup → wipe → restore including an attachment's bytes. No console errors. Screenshots reviewed in Pixel Pink, Arcade Night, Classic Light.
Not yet tested on a real phone (hosted since 2026-12-14; Ali to try it).
