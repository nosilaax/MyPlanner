/* =====================================================================
   notes.js — Reminders, shown as floating sticky notes on a dotted board.

   Each note has a title, body, created date, category (sets its color)
   and an optional bell date. Notes can be dragged anywhere (mouse or
   finger), moved with arrow keys, and sorted into a neat grid.

   Bell date highlights (weekends don't count, holidays aren't known):
     within 3 weekdays  → amber "Coming up"
     within 1 weekday   → red "Due today / tomorrow / <weekday>"
     date passed        → dark red "Overdue", striped, with a wiggle
   While the app is open, a toast pops when a note's date arrives.

   Position: x is a 0..1 fraction of the board's free width (so notes
   stay put when the window is resized), y is pixels from the top.
   ===================================================================== */
import { app, $, el, icon, uid, clamp, popButton, inkFor, parseDay, dayKey, fmtDay, startOfDay, dueStatus, toast, SWATCHES } from "./utils.js";
import { state, save, BUILTIN_CATS, MAX_CATS, MAX_NOTES } from "./store.js";
import { renderStats } from "./home.js";

const NOTES_MIN_H = 340;
let notesEls = {};          // note id → its element on the page
let pop = { mode: null, note: null, trigger: null, form: null, confirm: null };   // the bell/category pop-over
let lastSort = null;
let arrangeTimer = null;

export function allCats() { return BUILTIN_CATS.concat(state.data.categories); }
export function catById(id) { return allCats().find((c) => c.id === id) || BUILTIN_CATS[0]; }

// Each note gets a small, stable tilt worked out from its id (so it doesn't change on every redraw).
function tiltFor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) { h = (h * 31 + id.charCodeAt(i)) | 0; }
  return ((Math.abs(h) % 9) - 4) * 0.5;
}

function isDue(r, now) { const d = parseDay(r.due); return !!d && d <= startOfDay(now); }
function isEmptyNote(r) { return !r.text.trim() && !r.body.trim(); }

// Tell the rest of the app (calendar, stats) that notes changed, and save.
function changed() {
  renderStats();
  document.dispatchEvent(new CustomEvent("mp:notes"));
  save();
}

/* ------------------------------------------------------------ layout */
// Measurements of the notes board. --note-w/--note-h come from CSS (smaller on phones).
function noteBox() {
  const b = $("mp-notes");
  const cs = getComputedStyle(b);
  // When Home's module has a set height, the board scrolls, so its full height is scrollHeight.
  return { b, W: b.clientWidth, H: b.closest(".has-height") ? b.scrollHeight : b.clientHeight, pad: 12, gap: 14,
    w: parseFloat(cs.getPropertyValue("--note-w")) || 188, h: parseFloat(cs.getPropertyValue("--note-h")) || 164 };
}
const xPx = (r, m) => Math.round(clamp(r.x || 0, 0, 1) * Math.max(0, m.W - m.w));
function setPos(r, px, py, m) {
  r.x = m.W - m.w > 0 ? Math.round(clamp(px / (m.W - m.w), 0, 1) * 10000) / 10000 : 0;
  r.y = Math.max(0, Math.round(py));
}
const gridCols = (m) => Math.max(1, Math.floor((m.W - 2 * m.pad + m.gap) / (m.w + m.gap)));
function gridSpot(i, m) {
  const cols = gridCols(m);
  return { x: m.pad + (i % cols) * (m.w + m.gap), y: m.pad + Math.floor(i / cols) * (m.h + m.gap) };
}

// The first grid spot that no other note is (mostly) covering.
function findFreeSpot(m, ignore) {
  const taken = state.data.reminders.filter((o) => o !== ignore && o.x !== null && o.y !== null).map((o) => ({ x: xPx(o, m), y: o.y }));
  for (let i = 0; i < MAX_NOTES + 1; i++) {
    const s = gridSpot(i, m);
    if (!taken.some((q) => Math.abs(q.x - s.x) < m.w * 0.75 && Math.abs(q.y - s.y) < m.h * 0.75)) { return s; }
  }
  return { x: m.pad, y: m.pad };
}

// Moves every note element to its saved spot, and grows the board tall enough to hold them.
// Array order = stacking order (last one is on top).
export function layoutNotes() {
  let m = noteBox();
  if (!m.W) { return; }   // the Home screen is hidden right now; we'll lay out when it's shown
  let need = 0;
  state.data.reminders.forEach((r) => { need = Math.max(need, (r.y || 0) + m.h + m.pad); });
  m.b.style.minHeight = Math.max(NOTES_MIN_H, need) + "px";
  m = noteBox();
  state.data.reminders.forEach((r, i) => {
    const n = notesEls[r.id];
    if (!n) { return; }
    n.style.left = Math.min(xPx(r, m), Math.max(0, m.W - m.w)) + "px";
    n.style.top = r.y + "px";
    n.style.zIndex = String(i + 1);
  });
  $("mp-notes-empty").hidden = state.data.reminders.length > 0;
}

/* ------------------------------------------------------------ drawing */
export function renderNotes() {
  closePop(false);
  Object.keys(notesEls).forEach((k) => notesEls[k].remove());
  notesEls = {};
  const m = noteBox();
  let placed = false;
  state.data.reminders.forEach((r) => {
    if ((r.x === null || r.y === null) && m.W) {
      const s = findFreeSpot(m, r);
      setPos(r, s.x, s.y, m);
      placed = true;
    }
    const n = buildNote(r);
    m.b.appendChild(n);
    notesEls[r.id] = n;
    updateNote(r);
  });
  layoutNotes();
  if (placed) { save(); }
}

function buildNote(r) {
  const n = el("div", "mp-note");
  n.setAttribute("data-id", r.id);
  n.tabIndex = 0;
  n.style.setProperty("--tilt", tiltFor(r.id) + "deg");

  const flag = el("span", "mp-note-flag");   // the "Coming up" / "Overdue" tag on top
  flag.hidden = true;
  const head = el("div", "mp-note-head");
  const bell = el("button", "mp-note-bell");
  bell.type = "button";
  bell.appendChild(icon("px-bell"));
  const title = el("input", "mp-note-title");
  title.maxLength = 120;
  title.placeholder = "Title";
  title.value = r.text;
  title.setAttribute("aria-label", "Note title");
  const date = el("span", "mp-note-date");
  const x = el("button", "mp-note-x", "×");
  x.type = "button";
  head.appendChild(bell);
  head.appendChild(title);
  head.appendChild(date);
  head.appendChild(x);

  const body = el("textarea", "mp-note-body");
  body.maxLength = 2000;
  body.placeholder = "Write a note…";
  body.value = r.body;
  body.setAttribute("aria-label", "Note text");

  const foot = el("div", "mp-note-foot");
  const cat = el("button", "mp-note-cat");
  cat.type = "button";
  cat.appendChild(icon("px-tag"));
  cat.appendChild(el("span", "mp-note-cat-name"));
  const due = el("button", "mp-note-due");
  due.type = "button";
  foot.appendChild(cat);
  foot.appendChild(due);

  n.appendChild(flag);
  n.appendChild(head);
  n.appendChild(body);
  n.appendChild(foot);
  n._refs = { flag, bell, title, date, x, body, cat, due };   // handy references for updateNote()

  title.addEventListener("input", () => { r.text = title.value; updateNote(r); changed(); });
  title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); body.focus(); } });
  body.addEventListener("input", () => { r.body = body.value; changed(); });
  bell.addEventListener("click", () => openPop("bell", r, bell));
  due.addEventListener("click", () => openPop("bell", r, bell));
  cat.addEventListener("click", () => openPop("cat", r, cat));
  x.addEventListener("click", () => deleteNote(r));
  // A note left completely empty is removed when you click away from it.
  n.addEventListener("focusout", (e) => {
    const to = e.relatedTarget;
    if (to && (n.contains(to) || $("mp-note-pop").contains(to))) { return; }
    if (pop.note === r) { return; }
    if (isEmptyNote(r) && state.data.reminders.indexOf(r) >= 0) { deleteNote(r); }
  });
  n.addEventListener("pointerdown", (e) => startDrag(e, r, n));
  // Keyboard: arrows move a focused note (Shift = bigger steps), Enter starts editing.
  n.addEventListener("keydown", (e) => {
    if (e.target !== n) { return; }
    if (e.key === "Enter") { e.preventDefault(); title.focus(); return; }
    const step = e.shiftKey ? 40 : 10;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) { return; }
    e.preventDefault();
    const m = noteBox();
    setPos(r, clamp(xPx(r, m) + d[0], 0, m.W - m.w), clamp(r.y + d[1], 0, Math.max(0, m.H - m.h)), m);
    layoutNotes();
    save();
  });
  return n;
}

// Refreshes one note's color, dates and highlight without rebuilding it (so typing isn't interrupted).
function updateNote(r) {
  const n = notesEls[r.id];
  if (!n) { return; }
  const f = n._refs;
  const c = catById(r.cat);
  n.style.setProperty("--note-bg", c.color);
  n.style.setProperty("--note-ink", inkFor(c.color));
  n.setAttribute("data-cat", c.id);
  n.setAttribute("aria-label", "Sticky note: " + (r.text || "untitled") + ". Arrow keys move it, Enter edits it.");
  if (document.activeElement !== f.title) { f.title.value = r.text; }
  if (document.activeElement !== f.body) { f.body.value = r.body; }
  const cd = new Date(r.created);
  f.date.textContent = fmtDay(cd);
  f.date.title = "Created " + cd.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  f.x.setAttribute("aria-label", "Delete note: " + (r.text || "untitled"));
  f.x.title = "Delete note";
  f.cat.lastChild.textContent = c.name;
  f.cat.title = "Category: " + c.name;
  f.cat.setAttribute("aria-label", "Category: " + c.name + ". Change category");

  const d = parseDay(r.due);
  const st = dueStatus(r.due, new Date());
  f.bell.classList.toggle("is-set", !!d);
  f.bell.title = d ? "Reminder on " + fmtDay(d, true) + " (change)" : "Set a reminder date";
  f.bell.setAttribute("aria-label", f.bell.title);
  f.due.hidden = !d;
  f.due.textContent = "";
  if (d) {
    f.due.appendChild(icon("px-bell"));
    f.due.appendChild(el("span", null, fmtDay(d, true)));
    f.due.setAttribute("aria-label", "Reminder on " + fmtDay(d, true) + ". Change date");
  }
  ["soon", "urgent", "over"].forEach((lv) => n.classList.toggle("is-" + lv, !!st && st.level === lv));
  f.flag.hidden = !st;
  f.flag.textContent = st ? st.label : "";
}

/* ------------------------------------------------------------ add / delete / drag */
// Adds a note. Options let the calendar add one with a date and title already filled in.
export function addNote(opts = {}) {
  if (state.data.reminders.length >= MAX_NOTES) { toast("You've hit the " + MAX_NOTES + "-note limit. Clear a few first.", "error"); return null; }
  const r = { id: uid(), text: opts.text || "", body: "", created: Date.now(), due: opts.due || "", cat: "general", x: null, y: null };
  if (isDue(r, new Date())) { state.notified[r.id] = true; }   // no "it's due!" toast for a note you just made
  const m = noteBox();
  if (m.W) { const s = findFreeSpot(m, r); setPos(r, s.x, s.y, m); }
  state.data.reminders.push(r);
  const n = buildNote(r);
  m.b.appendChild(n);
  notesEls[r.id] = n;
  updateNote(r);
  layoutNotes();
  if (opts.focus !== false) { n._refs.title.focus(); }
  if (r.text) { changed(); }
  return r;
}

function deleteNote(r) {
  state.data.reminders = state.data.reminders.filter((o) => o !== r);
  if (pop.note === r) { closePop(false); }
  const n = notesEls[r.id];
  delete notesEls[r.id];
  if (n) { n.classList.add("is-leaving"); setTimeout(() => n.remove(), 170); }
  layoutNotes();
  changed();
}

// Puts a note on top of the others (moves it to the end of the list).
function bringToFront(r) {
  const list = state.data.reminders;
  if (list[list.length - 1] === r) { return false; }
  state.data.reminders = list.filter((o) => o !== r).concat([r]);
  layoutNotes();
  return true;
}

// Dragging uses "pointer events", which work the same for a mouse, a pen or a finger.
function startDrag(e, r, n) {
  if (e.button !== 0) { return; }
  const raised = bringToFront(r);
  if (e.target.closest("input, textarea, button")) { if (raised) { save(); } return; }   // let you type/click normally
  e.preventDefault();
  n.focus({ preventScroll: true });
  const m = noteBox();
  const sx = e.clientX, sy = e.clientY, ox = n.offsetLeft, oy = n.offsetTop;
  let moved = false;
  try { n.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
  function move(ev) {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) { return; }   // ignore tiny jiggles (it's a click)
    moved = true;
    n.classList.add("is-dragging");
    n.style.left = clamp(ox + dx, 0, Math.max(0, m.W - m.w)) + "px";
    n.style.top = clamp(oy + dy, 0, Math.max(0, m.H - m.h)) + "px";
  }
  function end() {
    n.removeEventListener("pointermove", move);
    n.removeEventListener("pointerup", end);
    n.removeEventListener("pointercancel", end);
    n.classList.remove("is-dragging");
    if (moved) { setPos(r, parseFloat(n.style.left), parseFloat(n.style.top), m); layoutNotes(); }
    if (moved || raised) { save(); }
  }
  n.addEventListener("pointermove", move);
  n.addEventListener("pointerup", end);
  n.addEventListener("pointercancel", end);
}

// Used by the calendar: show Home, scroll to the note, and give it a little bounce.
export function focusNote(id) {
  const n = notesEls[id];
  if (!n) { return; }
  n.scrollIntoView({ block: "center", behavior: "smooth" });
  n.focus({ preventScroll: true });
  n.classList.remove("is-flash");
  void n.offsetWidth;
  n.classList.add("is-flash");
}

/* ------------------------------------------------------------ sorting: re-arranges notes into a neat grid */
const SORTS = [
  { id: "created-desc", group: "Created date",  name: "Newest → oldest" },
  { id: "created-asc",  group: "Created date",  name: "Oldest → newest" },
  { id: "due-desc",     group: "Reminder date", name: "Latest → earliest" },
  { id: "due-asc",      group: "Reminder date", name: "Earliest → latest" },
  { id: "cat",          group: "Category",      name: "Group by category" }
];

function sortNotes(kind) {
  const order = {};
  allCats().forEach((c, i) => { order[c.id] = i; });
  const newest = (a, b) => b.created - a.created;
  const list = state.data.reminders.slice().sort((a, b) => {
    if (kind === "created-asc") { return a.created - b.created; }
    if (kind === "created-desc") { return newest(a, b); }
    if (kind === "cat") { return ((order[a.cat] || 0) - (order[b.cat] || 0)) || newest(a, b); }
    const da = parseDay(a.due), db = parseDay(b.due);
    if (!da || !db) { return da ? -1 : db ? 1 : newest(a, b); }   // undated notes go last
    return (kind === "due-asc" ? da - db : db - da) || newest(a, b);
  });
  const m = noteBox();
  list.forEach((r, i) => { const s = gridSpot(i, m); setPos(r, s.x, s.y, m); });
  state.data.reminders = list;
  lastSort = kind;
  m.b.classList.add("is-arranging");   // CSS animates the notes sliding into place
  clearTimeout(arrangeTimer);
  arrangeTimer = setTimeout(() => m.b.classList.remove("is-arranging"), 450);
  layoutNotes();
  save();
}

function renderSortMenu() {
  const menu = $("mp-rem-sort-menu");
  menu.textContent = "";
  let group = null;
  SORTS.forEach((s) => {
    if (s.group !== group) { group = s.group; menu.appendChild(el("div", "mp-menu-group", group)); }
    const b = el("button", "mp-menu-item", s.name);
    b.type = "button";
    b.setAttribute("role", "menuitemradio");
    b.setAttribute("aria-checked", s.id === lastSort ? "true" : "false");
    b.addEventListener("click", () => { closeSort(true); sortNotes(s.id); });
    menu.appendChild(b);
  });
}
function openSort() {
  renderSortMenu();
  $("mp-rem-sort-menu").hidden = false;
  $("mp-rem-sort").setAttribute("aria-expanded", "true");
  const first = $("mp-rem-sort-menu").querySelector(".mp-menu-item");
  if (first) { first.focus(); }
}
function closeSort(restore) {
  const menu = $("mp-rem-sort-menu");
  if (menu.hidden) { return; }
  menu.hidden = true;
  $("mp-rem-sort").setAttribute("aria-expanded", "false");
  if (restore) { $("mp-rem-sort").focus(); }
}

/* ------------------------------------------------------------ pop-over: bell date or category */
function openPop(mode, r, trigger) {
  const p = $("mp-note-pop");
  if (!p.hidden && pop.note === r && pop.mode === mode) { closePop(true); return; }
  closeSort(false);
  pop = { mode, note: r, trigger, form: null, confirm: null };
  p.hidden = false;
  renderPop();
  const first = p.querySelector("input, button");
  if (first) { first.focus(); }
}

function closePop(restore) {
  const p = $("mp-note-pop");
  if (p.hidden) { return; }
  const r = pop.note, t = pop.trigger;
  p.hidden = true;
  p.textContent = "";
  pop = { mode: null, note: null, trigger: null, form: null, confirm: null };
  if (restore && t && document.body.contains(t)) { t.focus(); }
  setTimeout(() => {
    const n = r && notesEls[r.id];
    if (n && isEmptyNote(r) && !n.contains(document.activeElement)) { deleteNote(r); }
  }, 0);
}

function placePop() {
  const p = $("mp-note-pop");
  if (!pop.trigger || p.hidden) { return; }
  const ar = app.getBoundingClientRect(), tr = pop.trigger.getBoundingClientRect();
  p.style.left = clamp(tr.left - ar.left - 8, 8, Math.max(8, app.clientWidth - p.offsetWidth - 8)) + "px";
  p.style.top = (tr.bottom - ar.top + 8) + "px";
}

function setDue(r, value) {
  r.due = parseDay(value) ? value : "";
  if (isDue(r, new Date())) { state.notified[r.id] = true; }
  updateNote(r);
  changed();
}

function renderPop() {
  const p = $("mp-note-pop");
  p.textContent = "";
  if (pop.mode === "bell") { renderBellPop(p, pop.note); } else { renderCatPop(p, pop.note); }
  placePop();
}
function focusPop(s) { const e = $("mp-note-pop").querySelector(s); if (e) { e.focus(); } }

function renderBellPop(p, r) {
  p.setAttribute("aria-label", "Reminder date");
  p.appendChild(el("div", "mp-pop-title", "Remind me on"));
  const input = el("input", "mp-input");
  input.type = "date";
  input.value = r.due;
  input.setAttribute("aria-label", "Reminder date");
  input.addEventListener("change", () => setDue(r, input.value));
  p.appendChild(input);

  const quick = el("div", "mp-pop-row");
  const today = startOfDay(new Date());
  const nextBiz = new Date(today);
  do { nextBiz.setDate(nextBiz.getDate() + 1); } while (nextBiz.getDay() === 0 || nextBiz.getDay() === 6);
  const week = new Date(today);
  week.setDate(week.getDate() + 7);
  [["Today", today], ["Next weekday", nextBiz], ["In a week", week]].forEach((q) => {
    quick.appendChild(popButton(q[0], "mp-chip mp-chip-btn", () => { input.value = dayKey(q[1]); setDue(r, input.value); }));
  });
  p.appendChild(quick);
  p.appendChild(el("p", "mp-pop-hint", "The note lights up 3 weekdays before this date and turns urgent 1 weekday before. It also shows on the calendar."));
  const actions = el("div", "mp-pop-actions");
  actions.appendChild(popButton("Clear date", "mp-link-btn", () => { setDue(r, ""); closePop(true); }));
  actions.appendChild(popButton("Done", "mp-btn mp-btn-sm mp-btn-primary", () => closePop(true)));
  p.appendChild(actions);
}

function renderCatPop(p, r) {
  p.setAttribute("aria-label", "Category");
  p.appendChild(el("div", "mp-pop-title", "Category"));
  const list = el("div", "mp-cat-list");
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", "Category");
  const current = catById(r.cat).id;
  allCats().forEach((c) => {
    const row = el("div", "mp-cat-row");
    const opt = el("button", "mp-cat-opt");
    opt.type = "button";
    opt.setAttribute("role", "radio");
    opt.setAttribute("aria-checked", c.id === current ? "true" : "false");
    const dot = el("span", "mp-cat-dot");
    dot.style.background = c.color;
    opt.appendChild(dot);
    opt.appendChild(el("span", "mp-cat-name", c.name));
    opt.addEventListener("click", () => { r.cat = c.id; updateNote(r); changed(); closePop(true); });
    row.appendChild(opt);
    const custom = state.data.categories.indexOf(c) >= 0;   // only your own categories can be edited/deleted
    if (custom) {
      const edit = popButton("✎", "mp-cat-tool", () => { pop.form = { id: c.id, name: c.name, color: c.color }; pop.confirm = null; renderPop(); focusPop(".mp-cat-form input"); });
      edit.setAttribute("aria-label", "Edit category " + c.name);
      edit.title = "Rename or recolor";
      const del = popButton("🗑", "mp-cat-tool", () => { pop.confirm = c.id; pop.form = null; renderPop(); focusPop(".mp-pop-confirm button"); });
      del.setAttribute("aria-label", "Delete category " + c.name);
      del.title = "Delete category";
      row.appendChild(edit);
      row.appendChild(del);
    }
    list.appendChild(row);
    if (custom && pop.confirm === c.id) {
      const conf = el("div", "mp-pop-confirm");
      conf.appendChild(el("div", null, "Delete “" + c.name + "”? Its notes move to General."));
      const row2 = el("div", "mp-pop-row");
      row2.appendChild(popButton("Delete", "mp-btn mp-btn-sm mp-btn-danger", () => deleteCategory(c.id)));
      row2.appendChild(popButton("Cancel", "mp-btn mp-btn-sm", () => { pop.confirm = null; renderPop(); focusPop(".mp-cat-opt"); }));
      conf.appendChild(row2);
      list.appendChild(conf);
    }
  });
  p.appendChild(list);
  if (pop.form) {
    p.appendChild(renderCatForm(r));
  } else if (state.data.categories.length < MAX_CATS) {
    p.appendChild(popButton("+ Create your own", "mp-link-btn mp-cat-add", () => {
      pop.form = { id: null, name: "", color: SWATCHES[0] }; pop.confirm = null; renderPop(); focusPop(".mp-cat-form input");
    }));
  } else {
    p.appendChild(el("p", "mp-pop-hint", "You've reached " + MAX_CATS + " custom categories."));
  }
}

// The "new category" / "edit category" form inside the category pop-over.
function renderCatForm(r) {
  const f = pop.form;
  const form = el("form", "mp-cat-form");
  form.noValidate = true;
  const name = el("input", "mp-input");
  name.maxLength = 40;
  name.placeholder = "Category name";
  name.value = f.name;
  name.setAttribute("aria-label", "Category name");
  form.appendChild(name);

  const sw = el("div", "mp-swatches");
  sw.setAttribute("role", "group");
  sw.setAttribute("aria-label", "Color");
  const color = el("input", "mp-color-input");
  color.type = "color";
  color.value = f.color;
  color.title = "Pick any color";
  color.setAttribute("aria-label", "Pick any color");
  const preview = el("div", "mp-cat-preview", "Preview");
  const msg = el("div", "mp-pop-msg");
  msg.setAttribute("aria-live", "polite");
  function mark() {
    sw.querySelectorAll(".mp-swatch").forEach((b) => b.setAttribute("aria-pressed", b.getAttribute("data-color") === f.color ? "true" : "false"));
    preview.style.background = f.color;
    preview.style.color = inkFor(f.color);
  }
  SWATCHES.forEach((hex) => {
    const b = popButton("", "mp-swatch", () => { f.color = hex; color.value = hex; mark(); });
    b.style.background = hex;
    b.setAttribute("data-color", hex);
    b.setAttribute("aria-label", "Color " + hex);
    sw.appendChild(b);
  });
  color.addEventListener("input", () => { f.color = color.value.toLowerCase(); mark(); });
  name.addEventListener("input", () => { f.name = name.value; msg.textContent = ""; name.classList.remove("is-invalid"); });
  sw.appendChild(color);
  form.appendChild(sw);
  form.appendChild(preview);
  form.appendChild(msg);

  const actions = el("div", "mp-pop-actions");
  actions.appendChild(popButton("Cancel", "mp-link-btn", () => { pop.form = null; renderPop(); focusPop(".mp-cat-opt"); }));
  const submit = el("button", "mp-btn mp-btn-sm mp-btn-primary", f.id ? "Save" : "Add");
  submit.type = "submit";
  actions.appendChild(submit);
  form.appendChild(actions);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = f.name.trim();
    const clash = allCats().some((c) => c.id !== f.id && c.name.toLowerCase() === n.toLowerCase());
    if (!n || clash) {
      msg.textContent = n ? "There's already a category called “" + n + "”." : "Give it a name.";
      name.classList.add("is-invalid");
      name.focus();
      return;
    }
    if (f.id) {
      const c = state.data.categories.find((o) => o.id === f.id);
      if (c) { c.name = n; c.color = f.color; }
    } else {
      const id = "c_" + uid();
      state.data.categories.push({ id, name: n, color: f.color });
      r.cat = id;
    }
    state.data.reminders.forEach(updateNote);
    changed();
    if (f.id) { pop.form = null; renderPop(); focusPop(".mp-cat-opt"); } else { closePop(true); }
  });
  mark();
  return form;
}

function deleteCategory(id) {
  state.data.categories = state.data.categories.filter((c) => c.id !== id);
  state.data.reminders.forEach((r) => { if (r.cat === id) { r.cat = "general"; } updateNote(r); });
  pop.confirm = null;
  changed();
  renderPop();
  focusPop(".mp-cat-opt");
}

/* ------------------------------------------------------------ alerts */
// On start-up: one toast summing up what's overdue / due today.
export function primeReminderAlerts() {
  const now = new Date();
  let over = 0, today = 0;
  state.data.reminders.forEach((r) => {
    if (!isDue(r, now)) { return; }
    state.notified[r.id] = true;
    if (dueStatus(r.due, now).level === "over") { over++; } else { today++; }
  });
  const parts = [];
  if (over) { parts.push(over + " overdue reminder" + (over > 1 ? "s" : "")); }
  if (today) { parts.push(today + (over ? "" : " reminder" + (today > 1 ? "s" : "")) + " due today"); }
  if (parts.length) { toast("You have " + parts.join(" and ") + ".", "bell"); }
}

// Every 30 seconds: refresh highlights, and toast once for any note whose day has just arrived.
function tickReminders() {
  const now = new Date();
  state.data.reminders.forEach((r) => {
    if (isDue(r, now) && !state.notified[r.id]) {
      state.notified[r.id] = true;
      toast("Reminder: " + (r.text || "untitled note"), "bell");
    }
    updateNote(r);
  });
  renderStats();
}

export function wireReminders() {
  $("mp-rem-new").addEventListener("click", () => addNote());
  $("mp-rem-sort").addEventListener("click", () => { if ($("mp-rem-sort-menu").hidden) { openSort(); } else { closeSort(false); } });
  $("mp-rem-sort-menu").addEventListener("keydown", function (e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") { return; }
    e.preventDefault();
    const items = [...this.querySelectorAll(".mp-menu-item")];
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
  });
  document.addEventListener("pointerdown", (e) => {
    const p = $("mp-note-pop");
    if (!p.hidden && !p.contains(e.target) && !(pop.trigger && pop.trigger.contains(e.target)) &&
        !(pop.mode === "bell" && pop.note && notesEls[pop.note.id] && notesEls[pop.note.id]._refs.due.contains(e.target))) {
      closePop(false);
    }
    if (!$("mp-rem-sort-menu").hidden && !$("mp-rem-sort-menu").contains(e.target) && !$("mp-rem-sort").contains(e.target)) { closeSort(false); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") { return; }
    if (!$("mp-note-pop").hidden) { closePop(true); }
    if (!$("mp-rem-sort-menu").hidden) { closeSort(true); }
  });
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { layoutNotes(); placePop(); }, 120);
  });
  setInterval(tickReminders, 30000);
}
