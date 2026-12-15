/* =====================================================================
   calendar.js — the Calendar screen.

   A month grid (weeks start on Sunday) showing:
     - EVENTS (events.js), on every day they span  (open the event editor)
     - board cards that have a due date  (open the card editor on click)
     - sticky-note reminders with a bell date (jump to the note on Home)
   The checkboxes at the top hide/show each kind. "Titles / More details"
   picks what the bubbles show: just the title, or also the time, place
   and category (saved as state.data.calDetails, so it follows you).
   "+ Event" opens the event editor.

   "Categories ▾" opens a tick list of every category (Show all is the
   default). Untick one and its events, cards and reminders leave the
   calendar. The list joins the to-do/card/event categories with the
   sticky-note (reminder) categories BY NAME, so "Home" covers both.
   "No category" covers events and cards without one. What you untick
   is saved as state.data.calHide, so it follows you to your phone.

   Pick a day to see everything on it in the list below the grid, and
   to add something for that day:
     type a title → "Add reminder" (a sticky note dated that day)
                 or "Add card"     (a card in your first bucket, due that day)
   "+ Card due this day" opens the full card editor with the date set.

   Click an empty part of a day (tap on a phone) for a mini pop-up
   right there: type a title → Add (an all-day event that day), or
   "More details…" for the full event pop-up with the title filled in.
   Double-click a day for the DAY POP-OUT: that whole day, big, with
   ◀ ▶ to step through days. (A double click never also opens the
   mini pop-up: a single click waits a moment to be sure it's single.)

   On a phone the grid shows small dots instead of titles; tap a day
   to see its list.
   ===================================================================== */
import { app, $, el, icon, parseDay, dayKey, todayKey, fmtDay, dueStatus, popButton, toast } from "./utils.js";
import { state } from "./store.js";
import { isCardDone, bucketById, createCard, boardChanged } from "./board.js";
import { openEditor, trapFocus } from "./editor.js";
import { addNote, catById, allCats, focusNote } from "./notes.js";
import { allCategories } from "./cats.js";
import { eventsOnDay, eventColor, eventTimeLabel, eventSpanLabel, openEvent, quickAddEvent } from "./events.js";
import { save } from "./store.js";

const MAX_CHIPS = 3;   // per day cell, before "+2 more"
const cal = { month: null, day: todayKey(), showCards: true, showNotes: true, showEvents: true };   // month = first day of the shown month

/* ------------------------------------------------------------ category filter */
const NONE = "__none__";   // the "No category" entry in state.data.calHide

// Is this category name ticked? ("" = no category.) Names are compared in lowercase.
function catShown(name) {
  const hide = state.data.calHide || [];
  if (!hide.length) { return true; }                       // the usual case: Show all
  return !hide.includes(name ? name.trim().toLowerCase() : NONE);
}
// The category name each kind of thing uses.
const noteCatName = (r) => catById(r.cat).name;

// Every category for the tick list, A–Z, once per name: [{ name, color }].
// To-do/card/event categories (cats.js) + sticky-note categories (notes.js), joined by name.
function filterCats() {
  const out = allCategories().map((c) => ({ name: c.name, color: c.color }));
  allCats().forEach((c) => {
    const found = out.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
    if (!found) { out.push({ name: c.name, color: c.color || "" }); }
    else if (!found.color && c.color) { found.color = c.color; }
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// "Categories: All" or "Categories: 2 of 5" on the button.
function catButtonLabel() {
  const cats = filterCats();
  const total = cats.length + 1;                         // + "No category"
  const shown = cats.filter((c) => catShown(c.name)).length + (catShown("") ? 1 : 0);
  const btn = $("mp-cal-cat-btn");
  btn.textContent = "Categories: " + (shown === total ? "All" : shown + " of " + total) + " \u25BE";
  btn.classList.toggle("is-on", shown !== total);        // highlighted while something is hidden
}

// Draws the tick list (only while it's open).
function renderCatList() {
  const box = $("mp-cal-cats");
  if (box.hidden) { return; }
  box.textContent = "";
  const hide = state.data.calHide || [];
  const cats = filterCats();
  // One checkbox row. key = the lowercase name (or NONE); color = the little swatch.
  const row = (labelText, checked, onChange, color, extraClass) => {
    const lab = el("label", "mp-check-label mp-cal-cat" + (extraClass ? " " + extraClass : ""));
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = checked;
    box.addEventListener("change", () => onChange(box.checked));
    lab.appendChild(box);
    if (color !== undefined) {
      const dot = el("span", "mp-cal-cat-dot");
      if (color) { dot.style.background = color; } else { dot.classList.add("is-blank"); }
      lab.appendChild(dot);
    }
    lab.appendChild(document.createTextNode(labelText));
    return lab;
  };
  // Top row: "Show all" (ticked when nothing is hidden; ticking it shows everything again;
  // unticking it hides everything) and "Untick all", so you can then tick just the one or two you want.
  const top = el("div", "mp-cal-cats-top");
  const hideAll = () => { state.data.calHide = cats.map((c) => c.name.toLowerCase()).concat(NONE); catsChanged(); };
  top.appendChild(row("Show all", !hide.length, (on) => { if (on) { state.data.calHide = []; catsChanged(); } else { hideAll(); } }, undefined, "is-all"));
  const none = popButton("Untick all", "mp-btn mp-btn-sm", hideAll);
  none.id = "mp-cal-cats-none";
  top.appendChild(none);
  box.appendChild(top);
  cats.forEach((c) => {
    const key = c.name.toLowerCase();
    box.appendChild(row(c.name, catShown(c.name), (on) => setHidden(key, !on), c.color));
  });
  box.appendChild(row("No category", catShown(""), (on) => setHidden(NONE, !on), ""));
}

function setHidden(key, hidden) {
  const hide = (state.data.calHide || []).filter((k) => k !== key);
  if (hidden) { hide.push(key); }
  state.data.calHide = hide;
  catsChanged();
}
// Saves and redraws. The tick list is rebuilt, so keyboard focus goes back to the same row.
function catsChanged() {
  const boxes = [...$("mp-cal-cats").querySelectorAll("input")];
  const at = boxes.indexOf(document.activeElement);
  save();
  renderCalendar();
  if (at >= 0) { const again = $("mp-cal-cats").querySelectorAll("input")[at]; if (again) { again.focus(); } }
}

function toggleCatList(open) {
  const box = $("mp-cal-cats");
  box.hidden = open === undefined ? !box.hidden : !open;
  $("mp-cal-cat-btn").setAttribute("aria-expanded", box.hidden ? "false" : "true");
  renderCatList();
}

/* ------------------------------------------------------------ what's on each day */
// Everything with a date, grouped by "YYYY-MM-DD".
function itemsByDay() {
  const map = {};
  const add = (key, item) => { (map[key] = map[key] || []).push(item); };
  if (cal.showCards) {
    state.data.board.cards.forEach((c) => { if (parseDay(c.due) && catShown(c.cat)) { add(c.due, { kind: "card", card: c, done: isCardDone(c) }); } });
  }
  if (cal.showNotes) {
    state.data.reminders.forEach((r) => { if (parseDay(r.due) && catShown(noteCatName(r))) { add(r.due, { kind: "note", note: r }); } });
  }
  // Unfinished things first, then cards before notes, then A–Z.
  Object.keys(map).forEach((k) => map[k].sort((a, b) =>
    (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.kind === b.kind ? 0 : a.kind === "card" ? -1 : 1) || label(a).localeCompare(label(b))));
  return map;
}
const label = (it) => (it.kind === "event" ? it.event.title : it.kind === "card" ? it.card.title : it.note.text || "Untitled note");

// Everything on one day: events first (in time order), then cards and reminders.
function itemsOn(key, byDay) {
  const events = cal.showEvents ? eventsOnDay(key).filter((e) => catShown(e.cat)).map((e) => ({ kind: "event", event: e })) : [];
  return events.concat(byDay[key] || []);
}

function chipColor(it) {
  if (it.kind === "event") { return eventColor(it.event); }
  if (it.kind === "note") { return catById(it.note.cat).color; }
  const k = bucketById(it.card.bucket);
  return (k && k.color) || "";
}

function openItem(it) {
  if (it.kind === "event") { openEvent(it.event.id); return; }
  if (it.kind === "card") { openEditor(it.card.id); return; }
  // Jump to Home, then highlight the note once the screen is showing.
  location.hash = "#home";
  setTimeout(() => focusNote(it.note.id), 80);
}

/* ------------------------------------------------------------ drawing */
export function hideCalendarExtras() { clearTimeout(singleTimer); closeDayQuick(); closeDayView(false); }

export function renderCalendar() {
  // Keep the Titles / More details switch matching the saved choice (it can change on another device).
  const on = !!state.data.calDetails;
  $("mp-cal-detail-on").classList.toggle("is-active", on);
  $("mp-cal-detail-off").classList.toggle("is-active", !on);
  if (!cal.month) { const t = new Date(); cal.month = new Date(t.getFullYear(), t.getMonth(), 1); }
  const grid = $("mp-cal-grid");
  grid.textContent = "";
  $("mp-cal-title").textContent = cal.month.toLocaleDateString([], { month: "long", year: "numeric" });
  catButtonLabel();
  renderCatList();

  // Weekday names along the top.
  const head = el("div", "mp-cal-row mp-cal-head");
  head.setAttribute("role", "row");
  for (let i = 0; i < 7; i++) {
    const d = new Date(2026, 1, 1 + i);   // Feb 1, 2026 was a Sunday
    const h = el("div", "mp-cal-dow", d.toLocaleDateString([], { weekday: "short" }));
    h.setAttribute("role", "columnheader");
    head.appendChild(h);
  }
  grid.appendChild(head);

  const byDay = itemsByDay();
  const today = todayKey();
  const start = new Date(cal.month);
  start.setDate(1 - start.getDay());      // back up to the Sunday on or before the 1st
  const now = new Date();
  for (let w = 0; w < 6; w++) {
    const row = el("div", "mp-cal-row");
    row.setAttribute("role", "row");
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
      const key = dayKey(d);
      const items = itemsOn(key, byDay);
      const out = d.getMonth() !== cal.month.getMonth();
      const cell = el("div", "mp-cal-cell" + (out ? " is-out" : "") + (key === today ? " is-today" : "") + (key === cal.day ? " is-picked" : "") +
        (d.getDay() === 0 || d.getDay() === 6 ? " is-weekend" : ""));
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("data-day", key);
      cell.setAttribute("aria-selected", key === cal.day ? "true" : "false");
      cell.tabIndex = key === cal.day ? 0 : -1;
      cell.setAttribute("aria-label", d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) +
        (items.length ? ", " + items.length + " item" + (items.length === 1 ? "" : "s") : ""));
      cell.appendChild(el("span", "mp-cal-num", String(d.getDate())));

      // Wide screens: up to 3 titled chips. Phones (CSS): the same chips shrink to dots.
      const chips = el("div", "mp-cal-chips");
      items.slice(0, MAX_CHIPS).forEach((it) => {
        const st = it.kind === "card" && !it.done ? dueStatus(it.card.due, now) : null;
        const chip = el("button", "mp-cal-chip is-" + it.kind + (it.done ? " is-done" : "") + (st && st.level === "over" ? " is-over" : ""));
        chip.type = "button";
        chip.tabIndex = -1;
        const c = chipColor(it);
        if (c) { chip.style.setProperty("--chip", c); }
        if (it.kind === "note") { chip.appendChild(icon("px-bell")); }
        if (it.kind === "event") {
          // A multi-day event: rounded only at its ends, so it reads as one bar across the days.
          if (it.event.start !== it.event.end) {
            chip.classList.add("is-span");
            if (key !== it.event.start) { chip.classList.add("is-cont"); }
            if (key !== it.event.end) { chip.classList.add("is-more"); }
          }
        }
        chip.appendChild(el("span", "mp-cal-chip-text", label(it)));
        // "More details": a second line with the time / place / category.
        if (state.data.calDetails) {
          const extra = detailText(it, key);
          if (extra) { chip.classList.add("has-extra"); chip.appendChild(el("span", "mp-cal-chip-extra", extra)); }
        }
        chip.title = ({ event: "Event: ", card: "Card: ", note: "Reminder: " })[it.kind] + label(it) + (detailText(it, key) ? " · " + detailText(it, key) : "");
        chip.addEventListener("click", (e) => { e.stopPropagation(); pickDay(key, false); openItem(it); });
        chips.appendChild(chip);
      });
      if (items.length > MAX_CHIPS) { chips.appendChild(el("span", "mp-cal-more", "+" + (items.length - MAX_CHIPS) + " more")); }
      cell.appendChild(chips);
      cell.addEventListener("click", (e) => dayClick(key, e));
      row.appendChild(cell);
    }
    grid.appendChild(row);
  }
  renderDay();
  renderDayView();
}

// The list under the grid for the picked day.
function renderDay() {
  const d = parseDay(cal.day);
  const isToday = cal.day === todayKey();
  $("mp-cal-day-title").textContent = (isToday ? "Today · " : "") + d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const ul = $("mp-cal-day-list");
  ul.textContent = "";
  const items = itemsOn(cal.day, itemsByDay());
  if (!items.length) {
    ul.appendChild(el("li", "mp-empty mp-empty-sm", "Nothing on this day" + (filtersOn() ? " (some things are hidden by the filters above)." : ".")));
  }
  const now = new Date();
  items.forEach((it) => ul.appendChild(dayRow(it, cal.day, now, openItem)));

  // Quick add for this day.
  const form = el("form", "mp-add mp-cal-quick");
  form.noValidate = true;
  form.autocomplete = "off";
  const input = el("input", "mp-input mp-input-sm");
  input.id = "mp-cal-quick-input";
  input.placeholder = "Add something on " + fmtDay(d) + "…";
  input.maxLength = 120;
  input.setAttribute("aria-label", "Title for a new reminder or card on " + fmtDay(d, true));
  const addNoteBtn = popButton("Add reminder", "mp-btn mp-btn-sm mp-btn-primary", () => quickAdd("note"));
  const addCardBtn = popButton("Add card", "mp-btn mp-btn-sm", () => quickAdd("card"));
  form.appendChild(input);
  form.appendChild(addNoteBtn);
  form.appendChild(addCardBtn);
  form.addEventListener("submit", (e) => { e.preventDefault(); quickAdd("note"); });
  function quickAdd(kind) {
    const text = input.value.replace(/\s+/g, " ").trim();
    if (!text) { input.focus(); input.classList.add("is-invalid"); setTimeout(() => input.classList.remove("is-invalid"), 400); return; }
    if (kind === "note") { addNote({ text, due: cal.day, focus: false }); }
    else { const card = createCard({ title: text.slice(0, 255), due: cal.day }); if (card) { boardChanged(); } }
    renderCalendar();
    const again = $("mp-cal-quick-input");
    if (again) { again.focus(); }
  }
  const li = el("li", "mp-cal-quick-row");
  li.appendChild(form);
  ul.appendChild(li);
}

// One row of a day's list (used under the grid and in the day pop-out).
// onOpen(it) runs when you press its Open / Show button. full = show the whole description
// (the day pop-out has room for it; the list under the grid cuts it at 80 letters).
function dayRow(it, key, now, onOpen, full) {
  const cut = (t) => (full || t.length <= 80 ? t : t.slice(0, 80) + "…");
  const li = el("li", "mp-item mp-cal-item is-" + it.kind + (it.done ? " is-done" : ""));
  const c = chipColor(it);
  if (c) { li.style.setProperty("--chip", c); }
  const kind = el("span", "mp-cal-kind", ({ event: "EVENT", card: "CARD", note: "REMINDER" })[it.kind]);
  li.appendChild(kind);
  const main = el("div", "mp-item-main");
  main.appendChild(el("span", "mp-item-text", label(it)));
  let sub = "";
  if (it.kind === "event") {
    const e = it.event;
    sub = [eventTimeLabel(e, key), eventSpanLabel(e), e.location, e.cat].filter(Boolean).join(" · ") +
      (e.desc ? " · " + cut(e.desc) : "");
  } else if (it.kind === "card") {
    const k = bucketById(it.card.bucket);
    sub = "In " + (k ? k.name : "?") + (it.done ? " (done)" : "");
    const st = it.done ? null : dueStatus(it.card.due, now);
    if (st) { sub += " · " + st.label; }
  } else {
    sub = catById(it.note.cat).name + (it.note.body ? " · " + cut(it.note.body) : "");
  }
  main.appendChild(el("span", "mp-small mp-muted", sub));
  li.appendChild(main);
  li.appendChild(popButton(it.kind === "note" ? "Show" : "Open", "mp-btn mp-btn-sm", () => onOpen(it)));
  return li;
}

// The extra line a bubble shows with "More details" on.
function detailText(it, key) {
  if (it.kind === "event") { return [eventTimeLabel(it.event, key), it.event.location].filter(Boolean).join(" · "); }
  if (it.kind === "card") { const k = bucketById(it.card.bucket); return [k ? k.name : "", it.card.cat].filter(Boolean).join(" · "); }
  return catById(it.note.cat).name;
}

// Titles / More details switch.
function setDetails(on) {
  state.data.calDetails = on;
  $("mp-cal-detail-on").classList.toggle("is-active", on);
  $("mp-cal-detail-off").classList.toggle("is-active", !on);
  $("mp-cal-detail-on").setAttribute("aria-pressed", on ? "true" : "false");
  $("mp-cal-detail-off").setAttribute("aria-pressed", on ? "false" : "true");
  save();
  renderCalendar();
}

/* ------------------------------------------------------------ click = quick add, double click = day pop-out */
// A click picks the day right away. The mini pop-up waits 280 ms: if a second click on the
// same day comes in that time, it's a DOUBLE click → the day pop-out instead (no mini pop-up).
// (Counted by hand instead of the browser's "dblclick", because phones don't reliably send that,
// and the first click redraws the grid, so the second click lands on a brand-new cell.)
const DOUBLE_MS = 280;
let lastTap = { key: "", at: 0 };
let singleTimer = 0;
function dayClick(key, e) {
  const now = Date.now();
  const twice = lastTap.key === key && now - lastTap.at < DOUBLE_MS;
  clearTimeout(singleTimer);
  closeDayQuick();
  if (twice) {
    lastTap = { key: "", at: 0 };
    openDayView(key);
    return;
  }
  lastTap = { key, at: now };
  pickDay(key, true);
  const x = e.clientX, y = e.clientY;
  singleTimer = setTimeout(() => { if (state.view === "calendar") { openDayQuick(key, x, y); } }, DOUBLE_MS);
}

// The mini pop-up: a title box + Add / More details… / ✕, placed where you clicked
// (nudged to stay on screen). It lives in the app's main box (where the theme's colors and fonts
// apply), not inside the grid, so redrawing the grid doesn't remove it.
function openDayQuick(key, x, y) {
  closeDayQuick();
  const d = parseDay(key);
  const box = el("div", "mp-cal-qpop");
  box.id = "mp-cal-qpop";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Add an event on " + fmtDay(d, true));
  box.appendChild(el("div", "mp-cal-qpop-when", "New event · " + d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })));
  const input = el("input", "mp-input");
  input.placeholder = "Add a title…";
  input.maxLength = 80;
  input.setAttribute("aria-label", "New event title");
  const row = el("div", "mp-cal-qpop-row");
  const add = popButton("Add", "mp-btn mp-btn-primary mp-btn-sm", () => go());
  const more = popButton("More details…", "mp-btn mp-btn-sm", () => {
    const title = input.value.trim();
    closeDayQuick();
    openEvent(null, { start: key, title });
  });
  const x2 = popButton("✕", "mp-btn mp-btn-ghost mp-btn-sm", () => closeDayQuick(true));
  x2.setAttribute("aria-label", "Cancel");
  row.append(add, more, x2);
  box.append(input, row);
  app.appendChild(box);

  // Place it just below-right of the click, then pull it back inside the window if it sticks out.
  const r = box.getBoundingClientRect();
  const left = Math.max(8, Math.min(x - 20, window.innerWidth - r.width - 8));
  const top = y + 12 + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height - 12) : y + 12;
  box.style.left = left + "px";
  box.style.top = top + "px";

  function go() {
    const title = input.value.replace(/\s+/g, " ").trim();
    if (!title) { input.focus(); input.classList.add("is-invalid"); setTimeout(() => input.classList.remove("is-invalid"), 400); return; }
    const ev = quickAddEvent(key, title);
    if (!ev) { return; }
    closeDayQuick(true);
    // If your category filter hides events with no category, say so (otherwise it looks like nothing happened).
    toast("Added “" + title + "” ✓" + (catShown("") && cal.showEvents ? "" : " (hidden by your calendar filters)"));
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); go(); }
    if (e.key === "Escape") { e.preventDefault(); closeDayQuick(true); }
  });
  input.focus();
  // A click anywhere else closes it (after this click has finished).
  setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
}
function outside(e) { const box = $("mp-cal-qpop"); if (box && !box.contains(e.target)) { closeDayQuick(); } }
// backToDay = put keyboard focus back on the picked day (after Add / ✕ / Escape).
function closeDayQuick(backToDay) {
  document.removeEventListener("pointerdown", outside, true);
  const box = $("mp-cal-qpop");
  if (box) { box.remove(); }
  if (backToDay) { const c = $("mp-cal-grid").querySelector('[data-day="' + cal.day + '"]'); if (c) { c.focus({ preventScroll: true }); } }
}

/* ------------------------------------------------------------ the day pop-out */
let dayView = { key: "", returnFocus: null };
function openDayView(key) {
  closeDayQuick();
  dayView.key = key;
  dayView.returnFocus = document.activeElement;
  $("mp-dayview").hidden = false;
  document.body.classList.add("mp-noscroll");
  renderDayView();
  $("mp-dayview-x").focus();
}
function renderDayView() {
  if ($("mp-dayview").hidden) { return; }
  const key = dayView.key;
  const d = parseDay(key);
  $("mp-dayview-title").textContent = (key === todayKey() ? "Today · " : "") + d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const ul = $("mp-dayview-list");
  ul.textContent = "";
  const items = itemsOn(key, itemsByDay());
  if (!items.length) {
    ul.appendChild(el("li", "mp-empty", "Nothing on this day yet" + (filtersOn() ? " (some things may be hidden by your calendar filters)." : ".")));
  }
  // Opening something closes the pop-out first (the editor opens on top of the calendar).
  const now = new Date();
  items.forEach((it) => ul.appendChild(dayRow(it, key, now, (x) => { closeDayView(false); openItem(x); }, true)));
}
function closeDayView(restoreFocus = true) {
  if ($("mp-dayview").hidden) { return; }
  $("mp-dayview").hidden = true;
  document.body.classList.remove("mp-noscroll");
  if (restoreFocus) {
    const c = $("mp-cal-grid").querySelector('[data-day="' + cal.day + '"]');
    if (c) { c.focus({ preventScroll: true }); }
  }
}
// ◀ ▶ in the pop-out: step a day (the calendar behind follows along).
function stepDayView(n) {
  const d = parseDay(dayView.key);
  d.setDate(d.getDate() + n);
  dayView.key = dayKey(d);
  pickDay(dayView.key, false);
  renderDayView();
}
const filtersOn = () => !(cal.showCards && cal.showNotes && cal.showEvents && !(state.data.calHide || []).length);

function pickDay(key, focusCell) {
  cal.day = key;
  const d = parseDay(key);
  if (d.getMonth() !== cal.month.getMonth() || d.getFullYear() !== cal.month.getFullYear()) { cal.month = new Date(d.getFullYear(), d.getMonth(), 1); }
  renderCalendar();
  if (focusCell) { const c = $("mp-cal-grid").querySelector('[data-day="' + key + '"]'); if (c) { c.focus({ preventScroll: true }); } }
}

function shiftMonth(n) {
  closeDayQuick();
  cal.month = new Date(cal.month.getFullYear(), cal.month.getMonth() + n, 1);
  // Keep the picked day in the shown month (same day number, or the month's last day).
  const old = parseDay(cal.day);
  const last = new Date(cal.month.getFullYear(), cal.month.getMonth() + 1, 0).getDate();
  cal.day = dayKey(new Date(cal.month.getFullYear(), cal.month.getMonth(), Math.min(old.getDate(), last)));
  renderCalendar();
}

export function wireCalendar() {
  $("mp-cal-prev").addEventListener("click", () => shiftMonth(-1));
  $("mp-cal-next").addEventListener("click", () => shiftMonth(1));
  $("mp-cal-today").addEventListener("click", () => pickDay(todayKey(), false));
  $("mp-cal-show-cards").addEventListener("change", (e) => { cal.showCards = e.target.checked; renderCalendar(); });
  $("mp-cal-show-notes").addEventListener("change", (e) => { cal.showNotes = e.target.checked; renderCalendar(); });
  $("mp-cal-show-events").addEventListener("change", (e) => { cal.showEvents = e.target.checked; renderCalendar(); });
  $("mp-cal-cat-btn").addEventListener("click", () => toggleCatList());
  // Day pop-out buttons. (Opening the event/card editor closes the pop-out first.)
  $("mp-dayview-x").addEventListener("click", () => closeDayView());
  $("mp-dayview-backdrop").addEventListener("click", () => closeDayView());
  $("mp-dayview-prev").addEventListener("click", () => stepDayView(-1));
  $("mp-dayview-next").addEventListener("click", () => stepDayView(1));
  $("mp-dayview-event").addEventListener("click", () => { const k = dayView.key; closeDayView(false); openEvent(null, { start: k }); });
  $("mp-dayview-card").addEventListener("click", () => { const k = dayView.key; closeDayView(false); openEditor(null, { due: k }); });
  $("mp-dayview").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeDayView(); }
    else if (e.key === "Tab") { trapFocus(e, "#mp-dayview .mp-modal-box"); }
  });
  // Escape closes the tick list and puts you back on its button.
  $("mp-cal-cats").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); toggleCatList(false); $("mp-cal-cat-btn").focus(); } });
  $("mp-cal-detail-off").addEventListener("click", () => setDetails(false));
  $("mp-cal-detail-on").addEventListener("click", () => setDetails(true));
  $("mp-cal-add-event").addEventListener("click", () => openEvent(null, { start: cal.day }));
  $("mp-cal-add-day-event").addEventListener("click", () => openEvent(null, { start: cal.day }));
  $("mp-cal-add-card").addEventListener("click", () => openEditor(null, { due: cal.day }));
  $("mp-cal-add-note").addEventListener("click", () => { const i = $("mp-cal-quick-input"); if (i) { i.focus(); } });
  // Arrow keys move between days (like a date picker); Enter/space is a normal click.
  $("mp-cal-grid").addEventListener("keydown", (e) => {
    const cell = e.target.closest && e.target.closest(".mp-cal-cell");
    if (!cell) { return; }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) {
      e.preventDefault();
      const d = parseDay(cell.getAttribute("data-day"));
      d.setDate(d.getDate() + step);
      pickDay(dayKey(d), true);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pickDay(cell.getAttribute("data-day"), true);
    }
  });
  // Anything that changes cards or notes redraws the calendar (only matters while it's showing).
  ["mp:board", "mp:notes", "mp:events"].forEach((ev) => document.addEventListener(ev, () => { if (state.view === "calendar") { renderCalendar(); } }));
}

