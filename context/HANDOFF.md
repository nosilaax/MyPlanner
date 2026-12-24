# Handoff — MyPlanner (personal)

**Read this first when picking up the work.** It's the short "where are we right now" note.
Rewrite it (don't append) at the end of every session. The lasting overview is `context\CONTEXT.md`; history is in `context\session-log.md`.

Last updated: 2026-12-23 (Draw tab palm fix, sw v25)

## Where things stand
- **2026-12-23, palm fix (sw v25):** Ali tried the Draw tab on the real iPad and the palm left marks. Quick palm taps just before the pencil are now removed, and a finger can't draw within 3 s of the stylus (`PALM_DRAW_MS` in draw.js).
- **2026-12-23, live (PR 4, Ali OK'd):** Mind Map › Draw sub tab for Apple Pencil / stylus (`js/draw.js`, `js/ink.js`, `state.data.drawing`). Tested with simulated stylus input in Chromium only, so it needs a try on Ali's real iPad. Refresh every device: an old copy still open drops the drawing when it saves.
- **2026-12-23, live (PR 3, Ali OK'd):** Home modules are resized by dragging a bottom corner (width + height, `h`); the size buttons and the photo Height choice are gone. Refresh every device (an old copy drops `h`).
- **2026-12-23, live (PR 2, Ali OK'd):** customizable Home: pencil on the Welcome box, drag modules between rows, widths 1/4 to full, empty space, photo modules with borders. See "Customizable Home" in `app-structure.md`. Refresh the app on every device: an old copy still open drops the new `home` field when it saves.
- **2026-12-23, live (PR 1, Ali OK'd):** recurring to-dos (`js/repeat.js`, picker in the to-do edit form, 12 AM reset). Rules in `app-structure.md`. Refresh the app on every device (an old copy still open drops the new `repeat` field when it saves).
- Live at https://nosilaax.github.io/MyPlanner/ up to batch 10 (8e795c6, sw v16; Ali's PC pulled). Then Ali's Google Client ID went into `app\js\google-config.js` (sw v17), so the Google import is switched on. Clean up calendar opened from Settings now shows in front of Settings (`#mp-clean-modal` z-index 95), sw v18 (live). **Live (sw v20, 2026-12-15):** Calendar: click an empty part of a day → mini quick-add pop-up (title → all-day event, or More details…); double-click → day pop-out (whole day big, ◀ ▶ days, + Event / + Card; single click waits 280 ms so a double never also opens the mini pop-up). Plus Calendar "Categories ▾" filter (Show all default, Untick all, one tick per category; to-do/card/event categories joined BY NAME with sticky-note categories; "No category"; saved as `state.data.calHide` = the hidden names, so it syncs) + the pixel-home Skip button can't fire twice (it doubled the reminder toast).
- Batch 10: **Import from Google Calendar** (Settings › Connections; `js/gcal.js`): a one-time COPY into your own events (Ali, 2026-12-15), not a live link. Google's sign-in pop-up (no secret, no Supabase setup) → read events 1 month back to 12 months ahead → "Found 57 · 12 already imported. Import 45?" → they become normal synced events (with `gid`). Token is revoked right after. "Import again" skips every Google id ever imported (`state.data.gcalSeen`), even deleted ones. Client ID goes in `app\js\google-config.js` (public; Ali pastes it). Plus **Clean up calendar** (`js/cleanup.js`; Calendar "🧹 Clean up" + Settings): duplicate groups by name + description (exact copies pre-ticked), All events list with search + Google-only filter, bulk delete with a confirm. sw v16.
- **Ali's Google setup** (steps sent in the thread): Google Cloud project, enable Calendar API, Google Auth Platform (External, Testing, test users ≤100), scope calendar.readonly, Web client with origins https://nosilaax.github.io + http://localhost:3000. Client ID added 2026-12-15. If the import says "access blocked", check the Google account is on the test-users list and the origin is listed.
- Batch 9 (Ali: push it all together once ready): **Mind Map tab** (`js/mindmap.js`: floating head, main/side thought balloons with physics, connect lines; `state.data.mindmap`), **Today's Timeline is now a 12 AM–12 AM schedule** (30-min slots, click or drag to quick-add, "More details…" opens the full event pop-up), **mini you walks flush on the Welcome card's bottom edge**, plus: the yard is bigger and closer (house sized from the character so the door is ~82% of your height; grass line lower), the character is bigger (`--me` 6/5/4/3 by screen size), and the character is chibi (head drawn 1.5x by `headPainter` in avatar.js, short body). Inside door scales too. sw.js v15. (Live.)
- What shipped on 2026-12-15, oldest first:
  - Login screen + Primary Pop default theme (87f4bda).
  - Batches 1–2: "containers" → "categories", bucket badges, board categories + Filters, calendar events, Today's Timeline (20335da).
  - Batch 3: character creator, pixel home, mini you (345a0ab).
  - Batch 4: creator only for new accounts; mini you uses empty space / the header bar, never resizes anything (8da242c).
  - Batch 5: Primary Pop Dark; "Character themes" group with Four Elements (a1a50a9).
  - Batch 6: richer Four Elements (7 original wanderers, lanterns, mountains, emblem) (3f7711c).
  - Batch 7: Settings switch to hide theme wanderers; auto sync with Supabase Realtime (9839dec).
  - Batch 8: Settings › Refresh app; move a whole category between Today and This Week (f90f7a4).
- Ali asked for the real Avatar: The Last Airbender characters; Claude can't make copyrighted characters or look-alikes, so all characters are original. Ali may draw their own sprites later (backlog).

## Next steps
1. **Ali:** try Settings › Connections › Import from Google Calendar on the live app (laptop + phone).
2. **Ali:** run step 4 of `context\supabase-setup.sql` in the Supabase SQL Editor (turns on live sync), then check Settings › Account & sync says "Auto sync is on (live)" on phone and laptop, and that an edit on one shows on the other.
3. Take Ali's next batch of tweaks.
4. **Ali:** Supabase Site URL = `https://nosilaax.github.io/MyPlanner/` (+ Redirect URLs); "Allow new users to sign up" ON if friends should make accounts.

## Open questions
- None right now. Ideas not built (Homie Hangs, decorating inside, garden, more character themes, Ali's own sprites) are in `backlog.md`.

## Reminders for whoever picks this up
- Claude never writes the Supabase key into any file, doc or memory (Ali pastes it into config.js). The secret/service_role key never goes anywhere near the app. Never overwrite `app\js\config.js` on Ali's PC.
- Changed app files? Bump `CACHE_VERSION` in `app\sw.js` (now v25); new JS file goes in `APP_FILES`. New saved fields go in `normalize()` in store.js.
- The repo is public: no secret keys, backups or personal data in commits. (The publishable key in config.js is fine and intended.)
- Ask Ali before pushing to `main` (it updates the live app). Flow used this session: commit to branch `claude/pixel-world`, show Ali, push to main on their OK, then `git pull` on Ali's PC.
- Characters in themes must be original designs.
