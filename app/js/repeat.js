/* =====================================================================
   repeat.js — the rules for RECURRING to-dos ("resets every Monday").

   A recurring to-do is one to-do that un-checks itself at 12 AM on the
   days you picked. Its schedule is saved on the to-do as `repeat`:

     repeat = {
       freq:  "daily" | "weekly" | "days" | "monthly",
       every: 1,              1 = every, 2 = every other, 3 = every 3rd…
       days:  [1, 3, 5],      weekdays, 0 = Sunday … 6 = Saturday
                              ("weekly" has exactly one, "days" one or more)
       date:  15,             day of the month (only used by "monthly")
       start: "2026-12-23"    the first day it counts from. "Every other"
                              needs this to know WHICH weeks are the on weeks.
     }

   HOW THE RESET WORKS (there's no job running at midnight on a server)
   Checking a to-do off also saves the day you did it (`doneOn`). To see if
   it should be un-checked, we ask: "has one of its reset days started since
   then?" The answer only depends on saved dates, so it's right even if
   the app was closed for a week, and your phone and computer always agree.

   Nothing in this file touches the screen. It's all date math.
   ===================================================================== */
import { parseDay, dayKey, todayKey, startOfDay } from "./utils.js";

export const FREQS = [["daily", "Daily"], ["weekly", "Weekly"], ["days", "Certain days"], ["monthly", "Monthly"]];
export const DAY_LETTERS = ["S", "M", "T", "W", "Th", "F", "Sa"];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// The choices in the "How often" list for each kind: [the number saved as `every`, what you see].
export const EVERY = {
  daily:   [[1, "Every day"], [2, "Every other day"], [3, "Every 3 days"], [4, "Every 4 days"], [5, "Every 5 days"], [6, "Every 6 days"]],
  weekly:  [[1, "Once a week"], [2, "Every other week"], [3, "Every 3 weeks"], [4, "Every 4 weeks"]],
  days:    [[1, "Every week"], [2, "Every other week"], [3, "Every 3 weeks"], [4, "Every 4 weeks"]],
  monthly: [[1, "Once a month"], [2, "Every other month"], [3, "Every 3 months"], [6, "Every 6 months"], [12, "Once a year"]]
};

/* ------------------------------------------------------------ date helpers */
// n days after d. (Adding 24 hours would be wrong on the two days a year the clocks change.)
function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
// Whole days from a to b. Rounding hides the 23- and 25-hour days when the clocks change.
function daysBetween(a, b) { return Math.round((b - a) / 864e5); }
function sundayOf(d) { return addDays(d, -d.getDay()); }
// "The 31st" in a shorter month means that month's last day.
function dateInMonth(d, date) { return Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()); }

/* ------------------------------------------------------------ the schedule */
// Is `d` (a Date at midnight) one of this schedule's reset days?
function resetsOn(r, start, d) {
  if (d < start) { return false; }
  if (r.freq === "daily") { return daysBetween(start, d) % r.every === 0; }
  if (r.freq === "monthly") {
    const months = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
    return months % r.every === 0 && d.getDate() === dateInMonth(d, r.date);
  }
  // "weekly" and "days": the right weekday, in a week that counts (weeks start on Sunday).
  const weeks = daysBetween(sundayOf(start), sundayOf(d)) / 7;
  return weeks % r.every === 0 && r.days.indexOf(d.getDay()) >= 0;
}

// The next reset day after `from` (a Date), as a Date. "Once a year" is the longest wait we allow,
// so looking a bit over 2 years ahead always finds one.
export function nextReset(r, from = new Date()) {
  const start = parseDay(r.start);
  let d = addDays(startOfDay(from), 1);
  if (d < start) { d = start; }
  for (let i = 0; i < 800; i++, d = addDays(d, 1)) { if (resetsOn(r, start, d)) { return d; } }
  return null;
}

// Un-checks a to-do if a reset day has started since it was checked off. Returns true if it did.
export function resetIfDue(t) {
  if (!t.repeat || !t.done) { return false; }
  // The first reset day after the day it was done. If that's today or earlier, it's time.
  const next = nextReset(t.repeat, parseDay(t.doneOn) || parseDay(t.repeat.start));
  if (!next || dayKey(next) > todayKey()) { return false; }
  t.done = false;
  t.doneOn = "";
  return true;
}

// Checks a to-do on or off, remembering the day (the reset above needs it).
export function setDone(t, done) {
  t.done = !!done;
  t.doneOn = done ? todayKey() : "";
}

/* ------------------------------------------------------------ making and cleaning a schedule */
// What you get when you first tick "Recurring task": every day.
export function newRepeat() {
  const now = new Date();
  return { freq: "daily", every: 1, days: [now.getDay()], date: now.getDate(), start: todayKey() };
}

// Sets the start to the first matching day from today on. So "every other Monday" set up on a
// Wednesday starts with the Monday that's coming, not one that already passed.
export function withStart(r) {
  const today = startOfDay(new Date());
  const every1 = Object.assign({}, r, { every: 1, start: dayKey(today) });
  const first = resetsOn(every1, today, today) ? today : nextReset(every1, today);
  return Object.assign({}, r, { start: dayKey(first) });
}

// Same schedule? (The start day doesn't count: that's worked out, not something you pick.)
export function sameRepeat(a, b) {
  const key = (r) => (r ? [r.freq, r.every, r.freq === "weekly" || r.freq === "days" ? r.days.join() : "", r.freq === "monthly" ? r.date : ""].join("|") : "");
  return key(a) === key(b);
}

// Cleans a saved schedule (store.js calls this). Anything broken = null = not recurring.
export function normRepeat(r) {
  if (!r || typeof r !== "object" || !EVERY[r.freq] || !parseDay(r.start)) { return null; }
  const start = parseDay(r.start);
  let days = [0, 1, 2, 3, 4, 5, 6].filter((n) => Array.isArray(r.days) && r.days.indexOf(n) >= 0);
  if (!days.length) { days = [start.getDay()]; }
  if (r.freq === "weekly") { days = days.slice(0, 1); }
  return {
    freq: r.freq,
    every: EVERY[r.freq].some((o) => o[0] === r.every) ? r.every : 1,
    days,
    date: Number.isInteger(r.date) && r.date >= 1 && r.date <= 31 ? r.date : start.getDate(),
    start: r.start
  };
}

/* ------------------------------------------------------------ words */
export function ordinal(n) {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
  return n + tail;
}

// The short label on the to-do: "Every other day", "Mon, Wed, Fri", "Once a month on the 1st".
export function describeRepeat(r) {
  const often = EVERY[r.freq].find((o) => o[0] === r.every)[1];
  if (r.freq === "daily") { return often; }
  if (r.freq === "monthly") { return often + " on the " + ordinal(r.date); }
  if (r.freq === "weekly") { return often + " on " + DAY_SHORT[r.days[0]]; }
  const key = r.days.join("");
  const names = key === "0123456" ? "Every day" : key === "12345" ? "Weekdays" : key === "06" ? "Weekends" : r.days.map((n) => DAY_SHORT[n]).join(", ");
  return names + (r.every > 1 ? ", " + often.toLowerCase() : "");
}
