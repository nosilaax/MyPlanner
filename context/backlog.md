# Backlog — MyPlanner (personal)

Part of the MyPlanner context. Ideas, not promises. Ali decides what's next.

## Next up
- [ ] Ali adds the Pages address to Supabase › Authentication › URL Configuration (Site URL + Redirect URLs).
- [ ] Ali pastes the Supabase URL + publishable key into `app\js\config.js`, then commits + pushes the login screen / Primary Pop update.
- [ ] Ali decides on Supabase "Allow new users to sign up" (ON if friends should make accounts) and "Confirm email".
- [ ] Ali installs it on the phone (Add to Home Screen), signs in on the login screen, and checks a change made on one device shows on the other.
- [x] Login screen (sign in / new player / stay signed in) and Primary Pop theme (2026-12-15).
- [ ] Ali uses it for a few days and gives feedback; adjust together.
- [x] Supabase set up: SQL run, account made, new sign-ups off, computer connected (2026-12-14).
- [x] Host it so it can be installed on the phone: https://nosilaax.github.io/MyPlanner/ (2026-12-14).

## Ideas
- Homie Hangs (visit friends' homes / hang out), decorating the inside of your house, planting the garden (e.g. as a reward for finished to-dos).
- More character options (hats, outfits) and a character name.
- Ali's own pixel sprites for character themes (Ali plans to draw them; e.g. upload a sprite sheet and use it in roamers.js).
- Repeating events; reminders/notifications before an event.
- Drag events on the timeline / calendar to change their time or day.
- Saved board filters (e.g. "Groceries due this week").
- "Forgot password?" on the login screen (Supabase sends a reset email; the app needs a "set a new password" step).
- Optional "player name" on NEW PLAYER that fills in the greeting.
- Smarter sync merge (per item, so offline edits on both devices both survive), and live updates (Supabase Realtime) instead of a 60 s check.
- Real phone notifications for reminders (needs a push service, or a native wrapper).
- More than one board (e.g. Home, Business ideas, Event planning).
- Dates on to-dos so they show on the calendar; repeating to-dos/reminders.
- Week view on the calendar; drag cards onto a day.
- Card colors/labels separate from bucket colors.
- Touch drag-and-drop for cards and to-dos (today: ◀ ▶ buttons and ⋮⋮ › Move to).
- Native app via Capacitor.
- Grocery lists, meal tracking, fitness, mind maps (from the project's bigger "life management" goal).
