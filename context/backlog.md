# Backlog — MyPlanner (personal)

Part of the MyPlanner context. Ideas, not promises. Ali decides what's next.

## Next up
- [ ] Ali runs step 4 of `context\supabase-setup.sql` in Supabase's SQL Editor (live sync), then checks Settings says "Auto sync is on (live)" on phone and laptop.
- [ ] Make sure sync is live between phone and laptop (Ali's to-do): edit on one, see it on the other.
- [ ] Ali adds the Pages address to Supabase › Authentication › URL Configuration (Site URL + Redirect URLs).
- [x] Ali pasted the Supabase URL + publishable key into `app\js\config.js`; login / Primary Pop pushed (2026-12-15).
- [x] Tweaks batches 1–8 (2026-12-15): categories rename, board filters, events, timeline, character + pixel home, Primary Pop Dark, Four Elements character theme, sprite switch, auto sync, Refresh app, move categories between tabs.
- [ ] Ali decides on Supabase "Allow new users to sign up" (ON if friends should make accounts) and "Confirm email".
- [ ] Ali installs it on the phone (Add to Home Screen), signs in on the login screen, and checks a change made on one device shows on the other.
- [x] Login screen (sign in / new player / stay signed in) and Primary Pop theme (2026-12-15).
- [ ] Ali uses it for a few days and gives feedback; adjust together.
- [x] Supabase set up: SQL run, account made, new sign-ups off, computer connected (2026-12-14).
- [x] Host it so it can be installed on the phone: https://nosilaax.github.io/MyPlanner/ (2026-12-14).

## Ideas
- Google Calendar: pick which calendars to show; two-way (add events to Google); background refresh with a server (Supabase Edge Function + refresh token) so it never needs a tap; publish the Google app (verification) to drop the 7-day re-approval.
- Homie Hangs (visit friends' homes / hang out), decorating the inside of your house, planting the garden (e.g. as a reward for finished to-dos).
- More character options (outfits) and a character name.
- More character themes (original designs only).
- Ali's own pixel sprites for character themes (Ali plans to draw them; e.g. upload a sprite sheet and use it in roamers.js).
- Repeating events; reminders/notifications before an event.
- Drag events on the timeline / calendar to change their time or day.
- Saved board filters (e.g. "Groceries due this week").
- "Forgot password?" on the login screen (Supabase sends a reset email; the app needs a "set a new password" step).
- Optional "player name" on NEW PLAYER that fills in the greeting.
- Smarter sync merge (per item, so offline edits on both devices both survive). (Live updates via Realtime were added 2026-12-15.)
- Real phone notifications for reminders (needs a push service, or a native wrapper).
- More than one board (e.g. Home, Business ideas, Event planning).
- Dates on to-dos so they show on the calendar; repeating to-dos/reminders.
- Week view on the calendar; drag cards onto a day.
- Card colors/labels separate from bucket colors.
- Touch drag-and-drop for cards and to-dos (today: ◀ ▶ buttons and ⋮⋮ › Move to).
- Native app via Capacitor.
- Grocery lists, meal tracking, fitness, mind maps (from the project's bigger "life management" goal).
