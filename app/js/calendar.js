/* =====================================================================
   calendar.js — the Calendar screen.

   A month grid (weeks start on Sunday) showing:
     - board cards that have a due date  (open the card editor on click)
     - sticky-note reminders with a bell date (jump to the note on Home)
   The checkboxes at the top hide/show each kind.

   Pick a day to see everything on it in the list below the grid, and
   to add something for that day:
     type a title → "Add reminder" (a sticky note dated that day)
                 or "Add card"     (a card in your first bucket, due that day)
   "+ Card due this day" opens the full card editor with the date set.

   On a phone the grid shows small dots instead of titles; tap a day
   to see its list.
   ===================================================================== */
import { $, el, icon, parseDay, dayKey, todayKey, fmtDay, dueStatus, popButton } from "./utils.js";
import { state } from "./store.js";
import { isCardDone, bucketById, createCard, boardChanged } from "./board.js";
import { openEditor } from "./editor.js";
import { addNote, catById, focusNote } from "./notes.js";

const MAX_CHIPS = 3;   // per day cell, before "+2 more"
const cal = { month: null, day: todayKey(), showCards: true, showNotes: true };   // month = first day of the shown month

// Everything with a date, grouped by "YYYY-MM-DD".
function itemsByDay() {
  const map = {};
  const add = (key, item) => { (map[key] = map[key] || []).push(item); };
  if (cal.showCards) {
    state.data.board.cards.forEach((c) => { if (parseDay(c.due)) { add(c.due, { kind: "card", card: c, done: isCardDone(c) }); } });
  }
  if (cal.showNotes) {
    state.data.reminders.forEach((r) => { if (parseDay(r.due)) { add(r.due, { kind: "note", note: r }); } });
  }
  // Unfinished things first, then cards before notes, then A–Z.
  Object.keys(map).forEach((k) => map[k].sort((a, b) =>
    (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.kind === b.kind ? 0 : a.kind === "card" ? -1 : 1) || label(a).localeCompare(label(b))));
  return map;
}
const label = (it) => (it.kind === "card" ? it.card.title : it.note.text || "Untitled note");

function chipColor(it) {
  if (it.kind === "note") { return catById(it.note.cat).color; }
  const k = bucketById(it.card.bucket);
  return (k && k.color) || "";
}

function openItem(it) {
  if (it.kind === "card") { openEditor(it.card.id); return; }
  // Jump to Home, then highlight the note once the screen is showing.
  location.hash = "#home";
  setTimeout(() => focusNote(it.note.id), 80);
}

/* ------------------------------------------------------------ drawing */
export function renderCalendar() {
  if (!cal.month) { const t = new Date(); cal.month = new Date(t.getFullYear(), t.getMonth(), 1); }
  const grid = $("mp-cal-grid");
  grid.textContent = "";
  $("mp-cal-title").textContent = cal.month.toLocaleDateString([], { month: "long", year: "numeric" });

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
      const items = byDay[key] || [];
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
        chip.appendChild(el("span", "mp-cal-chip-text", label(it)));
        chip.title = (it.kind === "card" ? "Card: " : "Reminder: ") + label(it);
        chip.addEventListener("click", (e) => { e.stopPropagation(); pickDay(key, false); openItem(it); });
        chips.appendChild(chip);
      });
      if (items.length > MAX_CHIPS) { chips.appendChild(el("span", "mp-cal-more", "+" + (items.length - MAX_CHIPS) + " more")); }
      cell.appendChild(chips);
      cell.addEventListener("click", () => pickDay(key, true));
      row.appendChild(cell);
    }
    grid.appendChild(row);
  }
  renderDay();
}

// The list under the grid for the picked day.
function renderDay() {
  const d = parseDay(cal.day);
  const isToday = cal.day === todayKey();
  $("mp-cal-day-title").textContent = (isToday ? "Today · " : "") + d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const ul = $("mp-cal-day-list");
  ul.textContent = "";
  const items = itemsByDay()[cal.day] || [];
  if (!items.length) {
    ul.appendChild(el("li", "mp-empty mp-empty-sm", "Nothing on this day" + (cal.showCards && cal.showNotes ? "." : " (some things are hidden by the filters above).")));
  }
  const now = new Date();
  items.forEach((it) => {
    const li = el("li", "mp-item mp-cal-item is-" + it.kind + (it.done ? " is-done" : ""));
    const c = chipColor(it);
    if (c) { li.style.setProperty("--chip", c); }
    const kind = el("span", "mp-cal-kind", it.kind === "card" ? "CARD" : "REMINDER");
    li.appendChild(kind);
    const main = el("div", "mp-item-main");
    main.appendChild(el("span", "mp-item-text", label(it)));
    let sub = "";
    if (it.kind === "card") {
      const k = bucketById(it.card.bucket);
      sub = "In " + (k ? k.name : "?") + (it.done ? " (done)" : "");
      const st = it.done ? null : dueStatus(it.card.due, now);
      if (st) { sub += " · " + st.label; }
    } else {
      sub = catById(it.note.cat).name + (it.note.body ? " · " + it.note.body.slice(0, 80) + (it.note.body.length > 80 ? "…" : "") : "");
    }
    main.appendChild(el("span", "mp-small mp-muted", sub));
    li.appendChild(main);
    li.appendChild(popButton(it.kind === "card" ? "Open" : "Show", "mp-btn mp-btn-sm", () => openItem(it)));
    ul.appendChild(li);
  });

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

function pickDay(key, focusCell) {
  cal.day = key;
  const d = parseDay(key);
  if (d.getMonth() !== cal.month.getMonth() || d.getFullYear() !== cal.month.getFullYear()) { cal.month = new Date(d.getFullYear(), d.getMonth(), 1); }
  renderCalendar();
  if (focusCell) { const c = $("mp-cal-grid").querySelector('[data-day="' + key + '"]'); if (c) { c.focus({ preventScroll: true }); } }
}

function shiftMonth(n) {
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
  ["mp:board", "mp:notes"].forEach((ev) => document.addEventListener(ev, () => { if (state.view === "calendar") { renderCalendar(); } }));
}

