# Backlog — MyPlanner (personal)

Part of the MyPlanner context. Ideas, not promises. Ali decides what's next.

## Next up
- [ ] Ali runs `context\supabase-setup.sql` in Supabase, connects + signs in on the computer (moves existing data up), then on the phone once hosted. Then turns off new sign-ups.
- [ ] Ali tries it locally (`npx serve app`) and gives feedback.
- [x] Host it so it can be installed on the phone: https://nosilaax.github.io/MyPlanner/ (2026-12-14).
- [ ] Ali adds the Pages address to Supabase › Authentication › URL Configuration (Site URL + Redirect URLs), installs it on the phone, tests on the real phone.

## Ideas
- Smarter sync merge (per item, so offline edits on both devices both survive), and live updates (Supabase Realtime) instead of a 60 s check.
- Real phone notifications for reminders (needs a push service, or a native wrapper).
- More than one board (e.g. Home, Business ideas, Event planning).
- Dates on to-dos so they show on the calendar; repeating to-dos/reminders.
- Week view on the calendar; drag cards onto a day.
- Card colors/labels separate from bucket colors.
- Touch drag-and-drop for cards and to-dos (today: ◀ ▶ buttons and ⋮⋮ › Move to).
- Native app via Capacitor.
- Grocery lists, meal tracking, fitness, mind maps (from the project's bigger "life management" goal).
