/* =====================================================================
   events.js — calendar EVENTS: the event editor pop-up, the helpers the
   calendar uses to draw them, and Home's "Today" timeline.

   An event (state.data.events, shape documented in store.js) has:
     title, description, location,
     start + end date  (end later than start = it spans several days),
     all day  OR  a From / To time,
     a category (the shared list from cats.js) and an optional color.
   Color: the event's own color if you picked one, else its category's
   color, else the theme's accent.

   Opened from: Calendar "+ Event", a day's list, an event bubble, and
   the Today timeline on Home.
   ===================================================================== */
import { $, el, uid, colorRow, parseDay, todayKey, fmtDay, toast } from "./utils.js";
import { state, save, MAX_EVENTS } from "./store.js";
import { catColor, fillCategorySelect, wireCategoryPicker } from "./cats.js";
import { trapFocus } from "./editor.js";

const ev = { id: null, color: "", initial: null, returnFocus: null, confirm: false, askedDiscard: false };

/* ------------------------------------------------------------ helpers (calendar.js uses these) */
export function findEvent(id) { return state.data.events.find((e) => e.id === id) || null; }

// Events that happen on a day ("YYYY-MM-DD"), including ones that started earlier and run through it.
// All-day ones first, then by start time, then A–Z.
export function eventsOnDay(key) {
  return state.data.events.filter((e) => e.start <= key && e.end >= key).sort((a, b) =>
    (a.allDay ? 0 : 1) - (b.allDay ? 0 : 1) || (a.time || "").localeCompare(b.time || "") || a.title.localeCompare(b.title));
}

// The color to draw an event in ("" = use the theme's accent).
export function eventColor(e) { return e.color || catColor(e.cat) || ""; }

// "9:30 AM", from "09:30".
export function fmtTime(t) {
  if (!t) { return ""; }
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// "All day", "9:30 AM", "9:30 AM – 11 AM". For a multi-day event, `key` says which day we're
// drawing, so the middle days read "All day" and the last day "until 3 PM".
export function eventTimeLabel(e, key) {
  if (e.allDay) { return "All day"; }
  const multi = e.start !== e.end;
  if (multi && key && key !== e.start) {
    if (key === e.end && e.endTime) { return "until " + fmtTime(e.endTime); }
    return "All day";
  }
  return fmtTime(e.time) + (e.endTime && !multi ? " – " + fmtTime(e.endTime) : multi ? " →" : "");
}

// "Dec 15 – Dec 17" for multi-day events, "" otherwise.
export function eventSpanLabel(e) {
  if (e.start === e.end) { return ""; }
  return fmtDay(parseDay(e.start)) + " – " + fmtDay(parseDay(e.end));
}

/* ------------------------------------------------------------ the editor */
function msg(text, isError) {
  const m = $("mp-ev-msg");
  m.textContent = text || "";
  m.className = "mp-ed-msg" + (isError ? " is-error" : "");
}

// Times only make sense when it's not "All day", so hide them then.
function showTimes() {
  const allDay = $("mp-ev-allday").checked;
  document.querySelectorAll("#mp-ev-modal .mp-ev-time").forEach((n) => { n.hidden = allDay; });
}

function renderColors() {
  const host = $("mp-ev-colors");
  host.textContent = "";
  host.appendChild(colorRow(ev.color, (c) => { ev.color = c; renderColors(); }));
}

function values() {
  return {
    title: $("mp-ev-title").value.replace(/\s+/g, " ").trim(),
    start: $("mp-ev-start").value,
    end: $("mp-ev-end").value,
    allDay: $("mp-ev-allday").checked,
    time: $("mp-ev-time").value,
    endTime: $("mp-ev-endtime").value,
    location: $("mp-ev-location").value.trim(),
    cat: $("mp-ev-cat").value === "__new__" ? "" : $("mp-ev-cat").value,
    color: ev.color,
    desc: $("mp-ev-desc").value.trim()
  };
}
const dirty = () => !!ev.initial && JSON.stringify(values()) !== JSON.stringify(ev.initial);

// id = an event's id, or null for a new one. preset can fill in { start } (a day) for a new one.
export function openEvent(id, preset = {}) {
  const e = id ? findEvent(id) : null;
  if (id && !e) { toast("That event doesn't exist any more.", "error"); return; }
  ev.id = e ? e.id : null;
  ev.color = e ? e.color : "";
  ev.returnFocus = document.activeElement;
  ev.askedDiscard = false;
  $("mp-ev-heading-text").textContent = e ? "Edit event" : "New event";
  $("mp-ev-save").textContent = e ? "Save" : "Add event";
  $("mp-ev-delete").hidden = !e;
  const day = preset.start && parseDay(preset.start) ? preset.start : todayKey();
  $("mp-ev-title").value = e ? e.title : "";
  $("mp-ev-start").value = e ? e.start : day;
  $("mp-ev-end").value = e ? e.end : day;
  $("mp-ev-allday").checked = e ? e.allDay : !preset.time;
  $("mp-ev-time").value = e ? e.time : (preset.time || "");
  $("mp-ev-endtime").value = e ? e.endTime : "";
  $("mp-ev-location").value = e ? e.location : "";
  fillCategorySelect($("mp-ev-cat"), e ? e.cat : "");
  $("mp-ev-cat-new").hidden = true;
  $("mp-ev-desc").value = e ? e.desc : "";
  renderColors();
  showTimes();
  confirmDelete(false);
  msg("");
  ev.initial = values();
  $("mp-ev-modal").hidden = false;
  document.body.classList.add("mp-noscroll");
  $("mp-ev-title").focus();
}

export function closeEvent(force) {
  if ($("mp-ev-modal").hidden) { return; }
  if (!force && dirty() && !ev.askedDiscard) {
    // Ask once: a second Cancel/✕/Esc closes without saving.
    ev.askedDiscard = true;
    msg("You have unsaved changes. Cancel again to throw them away, or Save.", true);
    return;
  }
  ev.askedDiscard = false;
  ev.initial = null;
  $("mp-ev-modal").hidden = true;
  document.body.classList.remove("mp-noscroll");
  if (ev.returnFocus && document.body.contains(ev.returnFocus)) { ev.returnFocus.focus({ preventScroll: true }); }
}

function confirmDelete(on) {
  ev.confirm = on;
  $("mp-ev-confirm").hidden = !on;
  $("mp-ev-actions").hidden = on;
  if (on) { $("mp-ev-no").focus(); }
}

// Tells the calendar and Home that events changed, then saves.
function eventsChanged() {
  document.dispatchEvent(new CustomEvent("mp:events"));
  save();
}

function saveEvent() {
  const v = values();
  if (!v.title) { $("mp-ev-title").classList.add("is-invalid"); $("mp-ev-title").focus(); msg("A title is required.", true); return; }
  if (!parseDay(v.start)) { $("mp-ev-start").focus(); msg("Pick a start date.", true); return; }
  if (!parseDay(v.end)) { v.end = v.start; }
  if (v.end < v.start) { $("mp-ev-end").focus(); msg("The end date is before the start date.", true); return; }
  if (!v.allDay && !v.time) { $("mp-ev-time").focus(); msg("Add a start time, or tick All day.", true); return; }
  if (!v.allDay && v.endTime && v.start === v.end && v.endTime < v.time) { $("mp-ev-endtime").focus(); msg("The end time is before the start time.", true); return; }
  if (v.allDay) { v.time = ""; v.endTime = ""; }
  const now = Date.now();
  if (ev.id) {
    const e = findEvent(ev.id);
    if (!e) { closeEvent(true); return; }
    Object.assign(e, v, { updated: now });
    toast("Saved ✓");
  } else {
    if (state.data.events.length >= MAX_EVENTS) { msg("You have the most events allowed (" + MAX_EVENTS + "). Delete some old ones first.", true); return; }
    state.data.events.push(Object.assign({ id: "e_" + uid(), created: now, updated: now }, v));
    toast("Added “" + v.title + "” ✓");
  }
  closeEvent(true);
  eventsChanged();
}

function deleteEvent() {
  const e = findEvent(ev.id);
  if (!e) { closeEvent(true); return; }
  state.data.events = state.data.events.filter((o) => o !== e);
  closeEvent(true);
  eventsChanged();
  toast("Deleted “" + e.title + "”.");
}

/* ------------------------------------------------------------ Home: today's timeline */
// Shows today's events on Home: all-day ones as a row of pills at the top, then a
// vertical timeline of hours with each timed event placed at its time, and a red
// "now" line. The hours shown stretch to fit (at least 8 AM – 8 PM).
export function renderTimeline() {
  const host = $("mp-timeline");
  if (!host) { return; }
  const key = todayKey();
  const list = eventsOnDay(key);
  host.textContent = "";
  $("mp-timeline-date").textContent = new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

  // A multi-day event counts as all-day on its middle days; on its first/last day it has a time.
  const timed = [], allDay = [];
  list.forEach((e) => {
    const startMin = e.allDay ? null : key === e.start ? toMin(e.time) : 0;
    let endMin = e.allDay ? null : key === e.end && e.endTime ? toMin(e.endTime) : key === e.start && e.start === e.end ? (e.endTime ? toMin(e.endTime) : startMin + 60) : 24 * 60;
    if (e.allDay || (key !== e.start && key !== e.end)) { allDay.push(e); return; }
    if (endMin <= startMin) { endMin = startMin + 30; }
    timed.push({ e, startMin, endMin });
  });

  if (allDay.length) {
    const row = el("div", "mp-tl-allday");
    row.appendChild(el("span", "mp-tl-allday-label", "ALL DAY"));
    allDay.forEach((e) => row.appendChild(eventPill(e, key)));
    host.appendChild(row);
  }
  if (!list.length) {
    host.appendChild(el("div", "mp-empty mp-empty-sm", "Nothing scheduled today. Hit “+ Event” to add something."));
    return;
  }
  if (!timed.length) { return; }

  // Hours to show: 8 AM to 8 PM, stretched to fit the earliest/latest event.
  let first = 8, last = 20;
  timed.forEach((t) => { first = Math.min(first, Math.floor(t.startMin / 60)); last = Math.max(last, Math.ceil(t.endMin / 60)); });
  last = Math.min(24, last);
  const HOUR = 48;   // pixels per hour
  const grid = el("div", "mp-tl-grid");
  grid.style.height = (last - first) * HOUR + "px";
  for (let h = first; h < last; h++) {
    const line = el("div", "mp-tl-hour");
    line.style.top = (h - first) * HOUR + "px";
    line.appendChild(el("span", "mp-tl-hour-label", fmtTime((h < 10 ? "0" : "") + h + ":00").replace(":00", "")));
    grid.appendChild(line);
  }
  // Events that overlap in time sit side by side (simple columns: each event takes the first free one).
  const cols = [];
  timed.sort((a, b) => a.startMin - b.startMin).forEach((t) => {
    let c = cols.findIndex((end) => end <= t.startMin);
    if (c < 0) { c = cols.length; cols.push(0); }
    cols[c] = t.endMin;
    t.col = c;
  });
  timed.forEach((t) => {
    const b = eventPill(t.e, key, true);
    b.style.top = ((t.startMin / 60) - first) * HOUR + "px";
    b.style.height = Math.max(22, ((t.endMin - t.startMin) / 60) * HOUR - 3) + "px";
    b.style.left = "calc(56px + (100% - 60px) * " + t.col + " / " + cols.length + ")";
    b.style.width = "calc((100% - 60px) / " + cols.length + " - 4px)";
    grid.appendChild(b);
  });
  // The "now" line (only if now is within the hours shown).
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  if (nowMin >= first * 60 && nowMin <= last * 60) {
    const line = el("div", "mp-tl-now");
    line.style.top = ((nowMin / 60) - first) * HOUR + "px";
    line.title = "Now";
    grid.appendChild(line);
  }
  host.appendChild(grid);
}

function toMin(t) { const [h, m] = (t || "00:00").split(":").map(Number); return h * 60 + m; }

// One event as a colored button (opens the editor).
function eventPill(e, key, block) {
  const b = el("button", block ? "mp-tl-event" : "mp-tl-pill");
  b.type = "button";
  const c = eventColor(e);
  if (c) { b.style.setProperty("--chip", c); }
  b.appendChild(el("span", "mp-tl-title", e.title));
  const sub = [block ? eventTimeLabel(e, key) : "", e.location].filter(Boolean).join(" · ");
  if (sub) { b.appendChild(el("span", "mp-tl-sub", sub)); }
  b.title = e.title + " · " + eventTimeLabel(e, key) + (e.location ? " · " + e.location : "");
  b.addEventListener("click", () => openEvent(e.id));
  return b;
}

/* ------------------------------------------------------------ wiring */
export function wireEvents() {
  $("mp-ev-form").addEventListener("submit", (e) => { e.preventDefault(); saveEvent(); });
  $("mp-ev-cancel").addEventListener("click", () => closeEvent(false));
  $("mp-ev-x").addEventListener("click", () => closeEvent(false));
  $("mp-ev-backdrop").addEventListener("click", () => closeEvent(false));
  $("mp-ev-delete").addEventListener("click", () => confirmDelete(true));
  $("mp-ev-yes").addEventListener("click", deleteEvent);
  $("mp-ev-no").addEventListener("click", () => { confirmDelete(false); $("mp-ev-title").focus(); });
  $("mp-ev-allday").addEventListener("change", showTimes);
  $("mp-ev-title").addEventListener("input", () => { $("mp-ev-title").classList.remove("is-invalid"); ev.askedDiscard = false; msg(""); });
  // Moving the start date past the end date drags the end date along (so it never ends before it starts).
  $("mp-ev-start").addEventListener("change", () => {
    const s = $("mp-ev-start").value, e = $("mp-ev-end").value;
    if (s && (!e || e < s)) { $("mp-ev-end").value = s; }
  });
  // Picking a To time before a From time? Nudge To to one hour after From.
  $("mp-ev-time").addEventListener("change", () => {
    const t = $("mp-ev-time").value, end = $("mp-ev-endtime").value;
    if (t && (!end || end <= t) && $("mp-ev-start").value === $("mp-ev-end").value) {
      const m = Math.min(toMin(t) + 60, 23 * 60 + 59);
      $("mp-ev-endtime").value = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    }
  });
  wireCategoryPicker($("mp-ev-cat"), $("mp-ev-cat-new"), $("mp-ev-cat-name"), $("mp-ev-cat-add"));
  $("mp-ev-modal").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); if (ev.confirm) { confirmDelete(false); } else { closeEvent(false); } }
    else if (e.key === "Tab") { trapFocus(e, "#mp-ev-modal .mp-modal-box"); }
    else if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && !e.target.closest(".mp-cat-new")) {
      e.preventDefault();   // Enter in a box saves (like the card editor's title), except in the new-category box
      saveEvent();
    }
  });
  // Home's timeline: "+ Event" button, and redraw when events change or the minute ticks over.
  $("mp-timeline-add").addEventListener("click", () => openEvent(null, { start: todayKey() }));
  document.addEventListener("mp:events", renderTimeline);
  setInterval(() => { if (state.view === "home") { renderTimeline(); } }, 60 * 1000);
}
