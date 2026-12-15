/* =====================================================================
   utils.js — small helpers used all over the app.

   Nothing in here knows about to-dos, notes or cards. It's just
   "make an element", "format a date", "show a toast", color math, etc.
   Every other file imports what it needs from here, e.g.:
       import { el, toast } from "./utils.js";
   ===================================================================== */

// The outer <div id="mp-app">. Themes are set on it, and pop-ups are positioned inside it.
export const app = document.getElementById("mp-app");

// Shortcut for document.getElementById, so code reads $("mp-board") instead of the long version.
export function $(id) { return document.getElementById(id); }

// Make an element in one line: el("button", "mp-btn", "Save") → <button class="mp-btn">Save</button>
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) { e.className = cls; }
  if (text !== undefined && text !== null) { e.textContent = text; }
  return e;
}

// Make one of the pixel icons from index.html, e.g. icon("px-bell").
// SVG elements need the special "namespace" version of createElement, which is why this looks odd.
export function icon(id, cls) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("class", "mp-icon" + (cls ? " " + cls : ""));
  s.setAttribute("aria-hidden", "true");
  const u = document.createElementNS(ns, "use");
  u.setAttribute("href", "#" + id);
  s.appendChild(u);
  return s;
}

// A small button that runs onClick. type="button" stops it from submitting a surrounding <form>.
export function popButton(text, cls, onClick) {
  const b = el("button", cls || "mp-btn mp-btn-sm", text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

// A unique id. It starts with the current time (in base 36) plus 5 random characters,
// so ids also sort roughly by when they were made.
export function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// Builds a CSS selector that finds an element by its data-key attribute.
// CSS.escape protects against keys that contain odd characters.
export function sel(key) { return '[data-key="' + (window.CSS && CSS.escape ? CSS.escape(key) : key) + '"]'; }

// Keep v between lo and hi.
export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* ------------------------------------------------------------ toasts (the little pop-up messages) */
// kind: undefined (normal), "error" (red, stays longer) or "bell" (reminder, with a ringing bell)
export function toast(msg, kind) {
  const t = el("div", "mp-toast" + (kind ? " is-" + kind : ""));
  if (kind === "bell") { t.appendChild(icon("px-bell")); }
  t.appendChild(el("span", null, msg));
  // Tapping a toast dismisses it (handy on phones where it may cover a button).
  t.addEventListener("click", () => t.remove());
  $("mp-toasts").appendChild(t);
  setTimeout(() => t.remove(), kind === "error" ? 8000 : kind === "bell" ? 10000 : 3800);
}

/* ------------------------------------------------------------ dates
   Dates are stored as plain "YYYY-MM-DD" text (e.g. "2026-12-14"). That avoids time-zone
   surprises: a reminder for the 14th is the 14th wherever you are. */
export function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

// "2026-12-14" → a Date at midnight that day, or null if the text isn't a real date.
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  if (!m) { return null; }
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  // new Date(2026, 1, 31) quietly becomes March 3rd, so check the month didn't roll over.
  return isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1 ? null : d;
}

// A Date → "2026-12-14"
export function dayKey(d) {
  const p = (n) => (n < 10 ? "0" : "") + n;
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

export function todayKey() { return dayKey(new Date()); }

// A Date → "Dec 14" (or "Mon, Dec 14"). Adds the year only when it isn't this year.
export function fmtDay(d, withWeekday) {
  const o = { month: "short", day: "numeric" };
  if (withWeekday) { o.weekday = "short"; }
  if (d.getFullYear() !== new Date().getFullYear()) { o.year = "numeric"; }
  return d.toLocaleDateString([], o);
}

// How many weekdays (Mon–Fri) there are after today, up to and including `due`.
// -1 means the date has already passed. Used for the "Coming up" / "Due tomorrow" highlights.
export function businessDaysUntil(due, now) {
  const day = startOfDay(now);
  if (due < day) { return -1; }
  if (due - day > 40 * 864e5) { return 99; }   // far away: don't bother counting
  let n = 0;
  while (day < due) {
    day.setDate(day.getDate() + 1);
    if (day.getDay() !== 0 && day.getDay() !== 6) { n++; }
  }
  return n;
}

// The shared "how urgent is this date?" rule, used by sticky notes AND board cards:
//   over   = the date has passed            → "Overdue"
//   urgent = today or the next weekday      → "Due today" / "Due tomorrow" / "Due Mon"
//   soon   = within 3 weekdays              → "Coming up"
// Returns null when the date is further away (or there's no date).
export function dueStatus(dueText, now) {
  const d = parseDay(dueText);
  if (!d) { return null; }
  const n = businessDaysUntil(d, now);
  if (n < 0) { return { level: "over", label: "Overdue" }; }
  if (n <= 1) {
    const days = Math.round((d - startOfDay(now)) / 864e5);
    return { level: "urgent", label: days === 0 ? "Due today" : days === 1 ? "Due tomorrow" :
      "Due " + d.toLocaleDateString([], { weekday: "short" }) };
  }
  if (n <= 3) { return { level: "soon", label: "Coming up" }; }
  return null;
}

/* ------------------------------------------------------------ files */
export function fileExt(name) {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name || "");
  return m ? m[1].toLowerCase() : "";
}

export function fmtSize(n) {
  if (typeof n !== "number" || n < 0) { return ""; }
  if (n < 1024) { return n + " B"; }
  if (n < 1024 * 1024) { return Math.max(1, Math.round(n / 1024)) + " KB"; }
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

/* ------------------------------------------------------------ colors
   Swatches offered in every color picker (sticky-note categories, to-do categories, buckets). */
export const SWATCHES = ["#ffd1e8", "#ffd6b8", "#fff1a8", "#dcf5c4", "#c6f0ec", "#cfe6ff", "#e2d6ff", "#eeeeee"];

// How bright a color is, 0 (black) to 1 (white), using the official accessibility (WCAG) formula.
export function lumOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

// Dark or white text, whichever is easier to read on top of `hex`.
export function inkFor(hex) {
  const L = lumOf(hex);
  return (L + 0.05) / 0.0725 >= 1.05 / (L + 0.05) ? "#2a2730" : "#ffffff";
}

// Turn hue/saturation/lightness numbers back into "#rrggbb".
function hslHex(h, s, l) {
  const f = (k) => {
    const x = (k + h / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(x - 3, 9 - x, 1));
    return ("0" + Math.round(c * 255).toString(16)).slice(-2);
  };
  return "#" + f(0) + f(8) + f(4);
}

// The same hue as `hex`, but darkened (light themes) or lightened (dark themes) until it stands
// out enough to be seen. Pastel category colors would make invisible checkboxes otherwise.
export function strongFor(hex, dark) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let l = (max + min) / 2, h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    if (h < 0) { h += 360; }
  }
  const bg = dark ? 0.034 : 1, need = dark ? 3 : 3.4;
  const ok = (c) => { const L = lumOf(c); return (Math.max(L, bg) + 0.05) / (Math.min(L, bg) + 0.05) >= need; };
  let out = hex;
  if (!ok(out) && s > 0.08) { s = Math.max(s, 0.55); }
  while (!ok(out) && (dark ? l < 1 : l > 0)) {
    l = Math.max(0, Math.min(1, l + (dark ? 0.02 : -0.02)));
    out = hslHex(h, s, l);
  }
  return out;
}

// A row of color swatches plus "no color" and "any color" buttons. onPick("#rrggbb" or "") runs on click.
export function colorRow(current, onPick, allowNone = true) {
  const sw = el("div", "mp-swatches");
  sw.setAttribute("role", "group");
  sw.setAttribute("aria-label", "Color");
  if (allowNone) {
    const none = popButton("", "mp-swatch mp-swatch-none", () => onPick(""));
    none.setAttribute("aria-label", "No color");
    none.title = "No color";
    none.setAttribute("aria-pressed", current ? "false" : "true");
    sw.appendChild(none);
  }
  SWATCHES.forEach((hex) => {
    const b = popButton("", "mp-swatch", () => onPick(hex));
    b.style.background = hex;
    b.setAttribute("aria-label", "Color " + hex);
    b.setAttribute("aria-pressed", current === hex ? "true" : "false");
    sw.appendChild(b);
  });
  const pick = el("input", "mp-color-input");
  pick.type = "color";
  pick.value = current || SWATCHES[0];
  pick.title = "Pick any color";
  pick.setAttribute("aria-label", "Pick any color");
  pick.addEventListener("change", () => onPick(pick.value.toLowerCase()));
  sw.appendChild(pick);
  return sw;
}

// Puts a pop-over just under the button that opened it, kept inside the screen.
export function placeUnder(pop, trigger) {
  if (!trigger || !document.body.contains(trigger)) { return; }
  const ar = app.getBoundingClientRect(), tr = trigger.getBoundingClientRect();
  // Line up with the trigger's left edge when it sits on the left half of its card, else its right edge.
  const card = trigger.closest(".mp-card") || app, cr = card.getBoundingClientRect();
  const left = (tr.left + tr.right) / 2 < (cr.left + cr.right) / 2 ? tr.left - ar.left : tr.right - ar.left - pop.offsetWidth;
  pop.style.left = clamp(left, 8, Math.max(8, app.clientWidth - pop.offsetWidth - 8)) + "px";
  pop.style.top = (tr.bottom - ar.top + 8) + "px";
}
