# App structure — MyPlanner (personal)

Part of the MyPlanner context. Read `context\CONTEXT.md` first.
Last verified: 2026-12-15 against the code in `app\` (sw.js v13).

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
| `js/themes.js` | Theme list + menu (groups: Fun, Character themes, Basic), background stars, `DARK_THEMES`, `refreshThemeExtras()` |
| `js/home.js` | Greeting, stat chips, confetti |
| `js/layout.js` | The rules for how Home is arranged (`state.data.home`): rows of 12 units, sizes, moving / swapping / resizing, `normHome()`. No screen code |
| `js/homeedit.js` | Draws Home in that arrangement + customize mode (pencil on the Welcome box): dragging, resizing by the bottom corners, ↑ ↓, empty spaces, Undo / Reset. `homeBusy()` tells sync to wait |
| `js/photos.js` | Home's photo modules: shrink + store the picture, draw the bordered frame, the Edit photo pop-up |
| `js/todos.js` | To-dos and to-do categories (in the code: "boxes"), incl. the "Recurring task" picker in the edit form |
| `js/repeat.js` | Rules for recurring to-dos: next reset day, un-check when due, words for the label (date math only) |
| `js/notes.js` | Sticky-note reminders |
| `js/board.js` | Buckets, cards, drag/drop, bucket pop-over |
| `js/editor.js` | Card editor: fields, rich text (`cleanHtml` sanitizer), checklist, attachments |
| `js/calendar.js` | Month grid + day list (events, cards, reminders), Titles / More details switch, Categories ▾ filter (`calHide`), click a day = quick-add pop-up, double-click = day pop-out |
| `js/events.js` | Calendar events: the event editor pop-up, helpers for drawing them, Home's Today's Timeline |
| `js/cats.js` | The ONE category list (Home's "My own" to-do categories), shared by cards and events; rename/delete follow-through; the category picker |
| `js/settings.js` | Name, backup download/restore, storage info, character/home switches, **Refresh app** (`refreshApp`: save, sync up to 6 s, ask the service worker for new files up to 3 s, reload) |
| `js/sync.js` | Supabase: connect (config.js, or URL + key typed on the login screen), sign in / create account / sign out, "stay signed in", clearing the device on sign-out, upload/download with version numbers, conflicts, attachments in Storage, the Settings › Sync panel |
| `js/avatar.js` | Your pixel character: every option (hair, eyes, colors…) and the code that draws it as an SVG. Saved as numbers in `state.data.avatar` |
| `js/world.js` | Your pixel world after login: character creator, the yard (house, signs, walking), inside the house. Decides creator vs home vs straight to the planner |
| `js/minime.js` | The little you in the planner: walks/emotes in the Welcome card and on top of the Board/Calendar cards, jumps on tab switch |
| `js/mindmap.js` | Mind Map screen: head, thought balloons, physics (`PHYS` numbers at the top), dragging/panning, connect lines, add/edit pop-up, bottom action bar. `mindBusy()` tells sync to wait. Also the Bubbles / Draw sub tabs (`showTab`) and `fillBackdrop()`, the still copy of the bubbles behind the Draw page |
| `js/draw.js` | Mind Map › Draw: stylus / finger / mouse input, palm rejection, pan + pinch, toolbar, undo/redo, the two canvases. `drawBusy()` tells sync to wait |
| `js/ink.js` | One hand-drawn line: points ⇄ short text, dropping points you can't see, the pressure-shaped outline, eraser hit test, `normDrawing()`, size limit `MAX_INK`. No screen code |
| `js/gcal.js` | Import from Google Calendar (one-time copy): Google sign-in pop-up, Calendar API read, "Found… Import?" confirm, adds normal events with `gid`, remembers ids in `gcalSeen`. Client ID in `js/google-config.js` |
| `js/cleanup.js` | Clean up calendar: duplicate groups (name + description), all-events list with search, bulk delete |
| `js/roamers.js` | Character themes: the pixel characters/creatures that wander along the bottom of the screen (theme's `roamers` list in themes.js; walking is CSS), their props and element effects, and the theme's scenery (`decor`: lanterns, mountains, emblem) |
| `js/login.js` | The pixel login screen: loading / connect / sign in + new player / "LEVEL UP!" panes, tabs, animations, locks the app behind it |
| `js/config.js` | Supabase Project URL + **publishable** key, published with the site (Ali pastes them; empty = the login screen asks). `config.example.js` is an old leftover, safe to delete |
| `vendor/supabase.js` | Supabase JS library v2.120.0 (UMD copy, so it works offline). Loaded only when sync is set up |

Modules talk to each other by importing functions, plus a few browser events for "something changed": `mp:todos`, `mp:notes`, `mp:board`, `mp:theme`, `mp:open-card`.

## Data model (version 1)
Saved as JSON in localStorage key `myplanner.data` (theme also in `myplanner.theme`). Full shape is documented at the top of `js/store.js`. Summary:
- `name`, `theme`
- `todos.daily[]`, `todos.weekly[]`: `{id, text, done, box, desc, repeat, doneOn}` (`box` "" = running list; `repeat` = null or `{freq, every, days, date, start}`, see repeat.js; `doneOn` = day it was checked off)
- `todos.boxes[]`: `{id, list, kind: "custom"|"card", title, color, collapsed, card?}`
- `categories[]` (custom only) and `reminders[]`: `{id, text, body, created, due, cat, x, y}`
- `board.buckets[]`: `{id, name, color, wip, done}` (array order = column order)
- `board.cards[]`: `{id, title, bucket, priority 0-3, due, tags[], cat, desc, notes, files[], created, updated}` (array order = order in its bucket). `cat` = a category NAME.
- `events[]`: `{id, title, desc, start, end, allDay, time, endTime, location, cat, color, created, updated}`. Dates "YYYY-MM-DD" (end ≥ start), times "HH:MM". `calDetails` (true/false) = calendar bubbles show more.
- `drawing.strokes[]`: `{id, t: "pen"|"hi", c, w, d}` (`c` "" = the theme's text color, `d` = points as text, see ink.js). Tool choices are per device (`myplanner.draw`, `myplanner.mindTab`).
- Attachments: bytes in IndexedDB db `myplanner`, store `files`, key = file id. Cards keep `{id, name, size, type, date}`.
Keys starting with `_` are screen-only and never saved.

## Sync (Supabase)
- Cloud: table `public.planner_docs` (one row per user: `user_id`, `data` jsonb = the whole saved doc, `version`, `updated_at`); private Storage bucket `attachments` at `<user id>/<file id>`. RLS: own row/folder only. SQL: `context\supabase-setup.sql`.
- This browser: `myplanner.supabase` (URL + key, only if typed on the login screen), `myplanner.auth` (sign-in: in localStorage if "Stay signed in", else sessionStorage), `myplanner.stay` ("1"/"0"), `myplanner.themeIntro` (one-time switch to Primary Pop done), `myplanner.sync` (`base` version, `dirty`, uploaded file ids), `myplanner.sync.other` (copy that lost a conflict).
- Flow: `store.flush()` calls the `onSaved` hook → upload 2 s later (right away when the app is hidden/closed). Download on sign-in/start, on return to the app or window focus, when back online, every 20 s, and **live** via Supabase Realtime (`startLive`: a channel on your planner_docs row; needs step 4 of supabase-setup.sql, falls back to the 20 s check). The regular check asks for the version number only and downloads the planner just when it changed. Upload only succeeds if the cloud is still at `base` (else download first). Both changed → newer `updated` wins, other kept for "Download the other copy". First connect with data on both sides → you choose. Cloud data is not applied while the card editor is open or you're typing (next check picks it up).
- Files: after a sync, uploads attachments the cloud lacks and downloads ones this device lacks; unused cloud files older than a day are deleted (max once a day).

## Categories (js/cats.js)
- The list = names of the "My own" to-do categories on Home (both tabs, de-duplicated). Cards and events store the name.
- Picking "+ New category…" on a card/event adds a category to Home's Today tab. Renaming on Home renames it on cards/events; deleting it (when no category with that name is left) clears it from them.
- Color comes from the Home category. Events can override with their own color.

## Login (js/login.js + sync.js)
- The login screen covers the app until someone is signed in; the app behind it is `inert`. It always shows in Primary Pop; your own theme comes back when you're in.
- sync.js tells login.js what to show via `onAuth(state)`: `loading` → `connect` (no config.js values) → `out` (form) → `in` (LEVEL UP, iris wipe).
- One planner per account on a device. `myplanner.sync`'s `user` says whose planner is on the device. Cleared (data + attachments + other copy) when: nobody's signed in and everything is uploaded; or a different account signs in. A tab locks itself if another tab signs in as someone else.
- Offline with an expired sign-in: you still get in (the stored sign-in is trusted); sync catches up online.
- Reminder toasts and the welcome toast only run after sign-in (`enterPlanner` in main.js); toasts are cleared when the login screen shows.

## Character + pixel home (avatar.js, world.js, minime.js)
- After login, `enterPlanner` (main.js) calls `startWorld(isNew)` (isNew = just made the account on NEW PLAYER). No character yet → waits for the first sync (max 5 s, `afterSync` in sync.js) → new account: creator; existing account: gets the starter character silently (change it in Settings). Then `homeStart` → the yard, else straight to the planner. `afterWorld` (main.js) then plays the greeting, drops the mini you in, and shows reminder toasts.
- `#mp-world` (z-index 85) sits under the login (90); the planner behind it is `inert`. Scenes: maker / yard / inside. House, garden, sun, birds are SVG drawn in world.js; signs, ground, room are CSS.
- To add a character option: add an entry to the list in `OPTIONS` (avatar.js); the creator picks it up. Saved values are indexes, checked by `normalizeAvatar`.
- Mini you (minime.js): Home = inside the Welcome card, in the empty space right of the greeting/subline/chips (lane left edge measured from the text, needs 90 px). Board/Calendar, and Home when theres no room (phones) = on top of the header's colored bar, lands next to the nav tabs, taps pass through it. Nothing is resized for it.
- Sizes: `--me` (art pixel size: 6 / 5 / 4 / 3 by screen) sets the character; `--house-w` is worked out from it so the door is about 82% of your height (capped by the sky height; may poke past phone edges). `--gf` = grass height as a part of the screen.
- Chibi: avatar.js draws the head things through `headPainter` (head-grid numbers × 1.5, snapped to pixels); body is on the real grid from `BODY_TOP` (21).
- Settings: Edit my character, Visit my pixel home, "Start at my pixel home" (`homeStart`), "Show my mini character" (`miniMe`), "Show the wandering characters in character themes" (`themeSprites`; scenery like lanterns stays). Header 🏠 button opens the yard.

## Customizable Home (layout.js, homeedit.js, photos.js)
- `state.data.home = { rows: [[{ id, start, span, h?, photo? }]] }`. `h` = height in px set by dragging a corner (class `.has-height`; the to-do list, notes board or timeline then scrolls inside); no `h` = as tall as its content or row. A row is 12 units (so 1/4, 1/3, 1/2, 2/3, 3/4 and full all fit exactly); unused units are empty space. `todos`, `notes`, `timeline` always exist; photos have ids starting `p_`. The Welcome box is fixed at the top (it holds the pencil).
- Drop rules: between rows = new row; empty space = goes there (shrinks to fit); side of a module = shares the row (equal widths if too full, 4 at most); middle = swap. Growing a module pushes neighbors that no longer fit to a new row below.
- Corner drag: width snaps to `SIZES`; height snaps to the content / the neighbors, else 20px steps. Double-click a corner = back to fitting the content. Arrow keys on the right corner do the same.
- 900px and narrower (corners only change the height there): everything stacks in the same order; two neighboring photos of half a row or less share a line.
- Photo files are stored like attachments (IndexedDB, then the `attachments` bucket). **`fileRefs()` in store.js is the one list of files in use** (sync, backup and the unused-file sweep read it). Add any new kind of stored file there or it gets deleted as unused.
- Pictures are shrunk to 1600px at most and redrawn, which also drops camera info such as location.
- Border = the frame's padding (thickness) + background (design tile); its shape is a CSS mask / clip-path. Colors are saved as a theme color name (follows the theme) or #rrggbb. To add a design: `PATTERNS` in layout.js + `patternCss()` / `TILES` in photos.js. To add a style: `STYLES` + a `.mp-frame.is-…` rule.

## Behaviors worth knowing
- **Card categories:** a to-do category linked to a card is that card's checklist (card shows `2/5`). Title follows the card. Greys out when the card is in a Done bucket or deleted. Steps can also be added from the card editor (goes to the Today category, created if needed).
- **Recurring to-dos:** un-check at 12 AM (device time) on their reset days. Worked out from `doneOn` + the schedule in `resetIfDue`, run by `normTodos` (every load / cloud copy) and by `watchForNewDay` in main.js (midnight, or coming back to the app). The reset itself never calls `save()`: that would make a stale device look newest and beat real edits from another device. An unfinished one just stays unfinished. "Clear completed" keeps recurring ones.
- **Moving a category between tabs:** the category ⋯ menu has "Move category to This Week" (or "to Today"). The category and all its to-dos move. If the other tab already has the same card's category, or a category with the same name, the to-dos join that one instead (`moveBoxToOtherTab` in todos.js).
- **Bucket header badges:** the first non-Done bucket is "to do" (yellow square, ✎), other non-Done buckets are "doing" (blue square, ▶), Done buckets are green (✓). A bucket with its own color keeps it for the square. Decided in `renderBoard` (board.js), colors are `--stage-*` in style.css.
- **Done buckets:** cards there are "finished": no due warnings, not counted in "cards in progress", linked categories grey out. Starter buckets: To Do, Doing, Done (Done flagged).
- **"cards in progress"** = cards not in the first bucket and not in a Done bucket. **"due today"** = reminders + unfinished cards dated today or earlier.
- **Saving:** every change calls `save()` (300 ms debounce); also flushes when the app is hidden/closed. Two tabs stay in sync via the `storage` event.
- **Attachments:** 25 MB per file, 50 per card. Existing card: saved instantly. New card: staged, attached on Create, thrown away on Cancel. Unused stored files are swept 3 s after start-up.
- **Phones:** bottom tab bar, ◀ ▶ always visible on cards, buckets swipe sideways one at a time, editor goes full screen, calendar shows dots. Inputs are 16px so iOS doesn't zoom.

## Verified 2026-12-14
Playwright + Chrome against `npx http-server app`: desktop run 28/28 checks (to-dos, containers, notes + bell, buckets, quick add, arrows, editor with priority/date/tag/rich text/attachment/checklist, new bucket, calendar chips + quick add, save + reload, settings name, 2 themes), phone (iPhone 13 emulation) 6/6 (tab bar, note drag, arrows, no sideways overflow), PWA (service worker active, 22 files cached), backup → wipe → restore including an attachment's bytes. No console errors. Screenshots reviewed in Pixel Pink, Arcade Night, Classic Light.
Not yet tested on a real phone (hosted since 2026-12-14; Ali to try it).
