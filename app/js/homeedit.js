/* =====================================================================
   homeedit.js — draws Home in the arrangement you chose, and the
   "customize" mode you open with the pencil on the Welcome box.

   DRAWING: every module gets its row (--r), first unit (--c) and width
   (--w) as CSS variables; the grid in style.css does the rest. On phones
   the CSS ignores those and stacks everything in the same order.

   CUSTOMIZE MODE
   - Drag by the ⠿ handle (with a mouse, anywhere on the module):
       between two rows      → its own new row
       onto an empty space   → sits there (and shrinks if it has to)
       the side of a module  → next to it, sharing the row
       the middle of one     → the two trade places
   - Drag a bottom corner to resize. Sideways it snaps to the widths in
     layout.js; up and down it snaps to the content, its neighbors, or 20 px steps.
   - By keyboard: ↑ ↓ buttons to move, arrow keys on the right corner to resize.
   - "+ Add photo" in every empty space.
   - Every change saves right away. Undo steps back through this session.

   The rules for what fits where are in layout.js; this file only works out
   WHERE you're pointing and then calls one of its functions.
   ===================================================================== */
import { $, el, icon, uid, popButton, toast } from "./utils.js";
import { state, save } from "./store.js";
import { SIZES, COLS, MAX_H, minHeight, BUILTIN, MAX_PHOTOS, defaultHome, normPhoto, allModules, photoFiles, findModule, gapsIn, snapInGap,
  canJoin, canStep, moveToNewRow, moveToGap, moveBeside, swapModules, stepModule, resizeModule, removeModule, addPhoto } from "./layout.js";
import { storePhoto, drawPhoto, forgetPhotos, openPhotoEditor, photoEditorOpen, wirePhotoEditor } from "./photos.js";

let editing = false;
let undo = [];           // earlier arrangements this session, as JSON text (newest last)
let drag = null;         // what's being dragged right now (see startDrag)
let photoSpot = null;    // the empty space a photo is being picked for (null = a new row)
let afterLayout = () => {};   // main.js: re-lay out the sticky notes when their board changes size

const grid = () => $("mp-home-grid");
const modEl = (id) => [...grid().querySelectorAll(":scope > .mp-mod")].find((n) => n.dataset.mod === id);
const nameOf = (m) => (m.photo ? "Photo" : BUILTIN[m.id]);
const stacked = () => window.matchMedia("(max-width: 900px)").matches;   // same width as the @media rule in style.css

// sync.js asks this before it puts another device's changes on screen.
export function homeBusy() { return editing || photoEditorOpen(); }

/* ------------------------------------------------------------ drawing */
export function renderHomeLayout() {
  if (drag) { endDrag(false); }
  const host = grid(), home = state.data.home, mods = allModules(home);
  const focusKey = editing && host.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  host.querySelectorAll(":scope > .mp-slot").forEach((n) => n.remove());
  // Photos that were removed
  host.querySelectorAll(":scope > .mp-photo-mod").forEach((n) => { if (!mods.some((m) => m.id === n.dataset.mod)) { n.remove(); } });

  let before = null;   // the element the next one belongs after
  home.rows.forEach((row, r) => {
    row.forEach((m) => {
      const n = modEl(m.id) || newPhotoEl(m.id);
      place(n, r, m.start, m.span);
      n.classList.toggle("has-height", !!m.h);
      n.style.height = m.h ? m.h + "px" : "";
      if (m.photo) { drawPhoto(n, m.photo); }
      // Page order = reading order (for phones and the Tab key). Only move an element when it's in the
      // wrong place: moving one resets its scrolling (the timeline) and loses the keyboard focus.
      const next = before ? before.nextElementSibling : host.firstElementChild;
      if (n !== next) {
        const list = n.querySelector(".mp-tl-scroll"), was = list ? list.scrollTop : 0;
        host.insertBefore(n, next);
        if (list) { list.scrollTop = was; }   // keep the timeline at the time you were looking at
      }
      before = n;
      drawTools(n, m);
    });
    markPairs(row);
    if (editing) { gapsIn(row).forEach((g) => { before = addSlot(r, g, before); }); }
  });
  if (editing) { addSlot(home.rows.length, null, before); }
  else { forgetPhotos(new Set(photoFiles(home).map((f) => f.id))); }

  host.classList.toggle("is-arranging", editing);
  $("mp-home-bar").hidden = !editing;
  $("mp-home-undo").disabled = !undo.length;
  $("mp-home-edit").setAttribute("aria-pressed", editing ? "true" : "false");
  if (focusKey) { const again = [...host.querySelectorAll("[data-key]")].find((b) => b.dataset.key === focusKey); if (again) { again.focus({ preventScroll: true }); } }
}

function place(n, r, start, span) {
  n.style.setProperty("--r", r + 1);        // CSS grid counts from 1
  n.style.setProperty("--c", start + 1);
  n.style.setProperty("--w", span);
}

function newPhotoEl(id) {
  const n = el("section", "mp-card mp-mod mp-photo-mod");
  n.dataset.mod = id;
  n.setAttribute("aria-label", "Photo");
  return n;
}

// Phones: two neighboring photos that are each half a row or less share one line.
function markPairs(row) {
  const small = (m) => !!m && !!m.photo && m.span <= 6;
  for (let i = 0; i < row.length; i++) {
    const pair = !editing && small(row[i]) && small(row[i + 1]);
    modEl(row[i].id).classList.toggle("is-pair", pair);
    if (pair) { modEl(row[++i].id).classList.add("is-pair"); }
  }
}

// The dashed "+ Add photo" boxes in empty space (customize mode only).
function addSlot(r, gap, before) {
  const b = popButton("+ Add photo", "mp-slot", () => pickPhoto(gap ? { r, start: gap.start, span: gap.span } : null));
  b.dataset.key = "slot" + r + "-" + (gap ? gap.start : "new");
  if (gap) { b.dataset.row = r; b.dataset.start = gap.start; }
  place(b, r, gap ? gap.start : 0, gap ? gap.span : COLS);
  if (before) { before.after(b); } else { grid().prepend(b); }
  return b;
}

/* ------------------------------------------------------------ the controls on each module */
function drawTools(n, m) {
  const old = n.querySelector(":scope > .mp-mod-tools");
  if (old) { old.remove(); }
  // While arranging, the module's own buttons can't be clicked or tabbed to.
  [...n.children].forEach((c) => { c.inert = editing; });
  if (!editing) { return; }

  const home = state.data.home;
  const tools = el("div", "mp-mod-tools");
  const bar = el("div", "mp-mod-bar");
  const key = (b, k) => { b.dataset.key = m.id + ":" + k; return b; };

  const grip = key(popButton("⠿", "mp-mod-grip", () => {}), "grip");
  grip.setAttribute("aria-label", "Drag to move " + nameOf(m) + " (or use the up and down buttons)");
  grip.title = "Drag to move";
  bar.append(grip, el("b", "mp-mod-name", nameOf(m)));

  if (m.photo) {
    const edit = key(popButton("", "mp-mod-btn", () => editPhoto(m.id)), "edit");
    edit.append(icon("px-pencil"), " Edit");
    edit.setAttribute("aria-label", "Edit photo and border");
    bar.append(edit);
  }
  [[-1, "↑", "up"], [1, "↓", "down"]].forEach(([dir, sign, word]) => {
    const b = key(popButton(sign, "mp-mod-btn", () => change(() => stepModule(home, m.id, dir))), word);
    b.setAttribute("aria-label", "Move " + nameOf(m) + " " + word);
    b.title = "Move " + word;
    b.disabled = !canStep(home, m.id, dir);
    bar.append(b);
  });

  tools.append(bar);
  ["left", "right"].forEach((side) => {
    const c = key(popButton("", "mp-corner is-" + side, () => {}), side);
    c.title = "Drag to resize. Double-click to fit the content.";
    c.setAttribute("aria-label", "Resize " + nameOf(m) + ": " + sizeOf(m.span).label + (m.h ? ", " + m.h + " pixels tall" : "") +
      ". Arrow keys change the size, Enter fits the height to the content.");
    if (side === "left") { c.tabIndex = -1; }   // one corner is enough for the keyboard
    c.addEventListener("pointerdown", (e) => { if (e.button === 0) { startResize(e, m.id, side); } });
    c.addEventListener("dblclick", () => fitHeight(m.id));
    c.addEventListener("keydown", (e) => cornerKey(e, m.id));
    tools.append(c);
  });
  tools.addEventListener("pointerdown", (e) => {
    const onGrip = !!e.target.closest(".mp-mod-grip");
    // A finger anywhere else on the module should scroll the page, so touch only drags from the handle.
    if (e.button === 0 && (onGrip || (e.pointerType === "mouse" && !e.target.closest("button")))) { startDrag(e, m.id); }
  });
  n.append(tools);
}

/* ------------------------------------------------------------ changing things */
// Runs one change, remembering how it was before (for Undo), then saves and redraws.
function change(fn) {
  const was = JSON.stringify(state.data.home);
  fn();
  if (JSON.stringify(state.data.home) === was) { return; }
  undo.push(was);
  if (undo.length > 50) { undo.shift(); }
  save();
  renderHomeLayout();
  afterLayout();
}

function undoLast() {
  if (!undo.length) { return; }
  state.data.home = JSON.parse(undo.pop());
  save();
  renderHomeLayout();
  afterLayout();
}

// Back to the original arrangement. Your photos are kept, two to a row, under everything else.
function reset() {
  change(() => {
    const photos = allModules(state.data.home).filter((m) => m.photo);
    const fresh = defaultHome();
    for (let i = 0; i < photos.length; i += 2) {
      fresh.rows.push(photos.slice(i, i + 2).map((m, k) => ({ id: m.id, start: k * 6, span: 6, photo: m.photo })));
    }
    state.data.home = fresh;
  });
}

function setEditing(on) {
  if (editing === on) { return; }
  editing = on;
  undo = [];
  renderHomeLayout();
  if (!on) { afterLayout(); }
}
export function stopHomeEdit() { setEditing(false); }

/* ------------------------------------------------------------ photos */
function pickPhoto(where) {
  if (photoFiles(state.data.home).length >= MAX_PHOTOS) { toast("Your home page can hold " + MAX_PHOTOS + " photos. Remove one first."); return; }
  photoSpot = where;
  $("mp-photo-input").click();
}

async function gotPhoto(file) {
  try {
    const stored = await storePhoto(file);
    const id = "p_" + uid();
    change(() => addPhoto(state.data.home, id, normPhoto({ file: stored }), photoSpot));
    // If you left customize mode while it loaded, the photo is still added; just don't pop anything up.
    if (editing) { modEl(id).scrollIntoView({ block: "center" }); editPhoto(id); }
  } catch (e) { toast(e.message || "Couldn't add that photo.", "error"); }
}

function editPhoto(id) {
  const f = findModule(state.data.home, id);
  if (!f) { return; }
  openPhotoEditor(f.m.photo, {
    shape: modEl(id).clientWidth / modEl(id).clientHeight,
    onSave: (photo) => change(() => { const now = findModule(state.data.home, id); if (now) { now.m.photo = photo; } }),
    // The file itself stays on the device until the next start (main.js sweeps unused files), so Undo works.
    onRemove: () => change(() => removeModule(state.data.home, id))
  });
}

/* ------------------------------------------------------------ dragging
   Pointer events work the same for mouse, finger and pen. We measure every module once at the
   start (in page coordinates, so scrolling doesn't matter) because nothing else moves until you let go.
   Moving and resizing share the same start/stop code. Each gives beginDrag three functions:
     follow(x, y)  the pointer is now here     clean()  put everything back as it was
     drop()        the change to make when you let go (or null for none) */
function beginDrag(e, parts) {
  drag = Object.assign({ pointer: e.pointerId, x0: e.pageX, y0: e.pageY, cx: e.clientX, cy: e.clientY, cy0: e.clientY, moved: false }, parts);
  document.body.classList.add("mp-is-dragging");
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onDragKey, true);
  drag.raf = requestAnimationFrame(tick);
}

const pageBox = (x) => { const r = x.getBoundingClientRect(); return { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY }; };

function startDrag(e, id) {
  if (drag) { return; }
  e.preventDefault();
  const n = modEl(id);
  const box = pageBox;
  const rows = state.data.home.rows.map((row) => {
    const mods = row.map((m) => ({ m, box: box(modEl(m.id)) }));
    return { mods, top: Math.min(...mods.map((x) => x.box.top)), bottom: Math.max(...mods.map((x) => x.box.bottom)) };
  });
  const slots = [...grid().querySelectorAll(".mp-slot[data-row]")].map((s) => ({ r: +s.dataset.row, start: +s.dataset.start, box: box(s) }));
  if (stacked()) { slots.forEach((s) => { rows[s.r].bottom = Math.max(rows[s.r].bottom, s.box.bottom); }); }
  const marker = el("div", "mp-drop"), g = box(grid());
  marker.hidden = true;
  grid().append(marker);
  n.classList.add("is-dragging");
  beginDrag(e, {
    id, n, rows, slots, marker, grid: g, target: null,
    follow(x, y) {
      n.style.transform = "translate(" + (x - drag.x0) + "px," + (y - drag.y0) + "px)";
      drag.target = drag.moved ? findTarget(x, y) : null;
      showMarker(drag.target);
    },
    clean() { marker.remove(); n.classList.remove("is-dragging"); n.style.transform = ""; },
    drop() { return this.target && this.target.go; }
  });
}

function onMove(e) { if (e.pointerId === drag.pointer) { drag.cx = e.clientX; drag.cy = e.clientY; } }
function onUp(e) { if (e.pointerId === drag.pointer) { drag.cx = e.clientX; drag.cy = e.clientY; follow(); endDrag(true); } }
function onCancel(e) { if (e.pointerId === drag.pointer) { endDrag(false); } }
function onDragKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endDrag(false); } }

// Once per screen refresh: scroll when you're near the top/bottom edge, then follow the pointer.
function tick() {
  if (!drag) { return; }
  const edge = 60, bar = $("mp-tabbar").offsetHeight;   // the phone's tab bar covers the bottom of the screen (0 on a computer)
  const top = edge - drag.cy, low = drag.cy - (window.innerHeight - bar - edge);
  // Only when you moved TOWARD that edge: grabbing something that's already near it shouldn't start scrolling.
  if (top > 0 && drag.cy < drag.cy0 - 8) { window.scrollBy(0, -Math.min(16, top / 4)); }
  else if (low > 0 && drag.cy > drag.cy0 + 8) { window.scrollBy(0, Math.min(16, low / 4)); }
  follow();
  drag.raf = requestAnimationFrame(tick);
}

function follow() {
  const x = drag.cx + scrollX, y = drag.cy + scrollY;
  // A tiny wobble (like a plain click) isn't a move.
  drag.moved = drag.moved || Math.hypot(x - drag.x0, y - drag.y0) > 6;
  drag.follow(x, y);
}

// Works out what letting go at (x, y) would do. Gives back null for "nothing", else
// { box: where to draw the marker, line: true for a thin line, go: the change to make }.
function findTarget(x, y) {
  const home = state.data.home, { id, rows, slots, grid: g } = drag, me = findModule(home, id), narrow = stacked();
  const newRow = (at) => {
    if (me.row.length === 1 && (at === me.r || at === me.r + 1)) { return null; }   // it's already there, on its own
    const edge = at === 0 ? rows[0].top - 11 : at === rows.length ? rows[at - 1].bottom + 11 : (rows[at - 1].bottom + rows[at].top) / 2;
    return { line: true, box: { left: g.left, right: g.right, top: edge - 3, bottom: edge + 3 }, go: () => moveToNewRow(home, id, at) };
  };

  // Above everything, below everything, or in the space between two rows
  const r = rows.findIndex((row) => y <= row.bottom);
  if (r < 0) { return newRow(rows.length); }
  const row = rows[r], alone = me.r === r && me.row.length === 1;
  if (y < row.top) { return newRow(r); }
  // The top and bottom edge of a row count as "between" too, so you don't have to hit the thin space exactly.
  const lip = Math.min(30, (row.bottom - row.top) * .2);
  if (!alone && y < row.top + lip) { return newRow(r); }
  if (!alone && y > row.bottom - lip) { return newRow(r + 1); }

  // An empty space (counting the dragged module's own spot as empty)
  if (narrow) {
    const s = slots.find((q) => q.r === r && y >= q.box.top && y <= q.box.bottom);
    const gap = s && gapsIn(home.rows[r]).find((q) => q.start === s.start);
    if (gap) { return { box: s.box, go: () => moveToGap(home, id, r, snapInGap(gap, me.m.span, gap.start)) }; }
  } else {
    const unit = (x - g.left) / (g.right - g.left) * COLS;
    const gap = gapsIn(home.rows[r].filter((m) => m.id !== id)).find((q) => unit >= q.start && unit < q.start + q.span);
    if (gap) {
      const spot = snapInGap(gap, me.m.span, unit);
      if (me.r === r && spot.start === me.m.start && spot.span === me.m.span) { return null; }
      // One unit's width, counting the space after it (so the marker lines up with the real modules)
      const space = parseFloat(getComputedStyle(grid()).columnGap) || 0, w = (g.right - g.left + space) / COLS;
      return { box: { left: g.left + spot.start * w, right: g.left + (spot.start + spot.span) * w - space, top: row.top, bottom: row.bottom },
        go: () => moveToGap(home, id, r, spot) };
    }
  }

  // Over another module: its left/right side = go next to it, the middle = trade places
  const over = row.mods.find((q) => q.m.id !== id && x >= q.box.left && x <= q.box.right && y >= q.box.top && y <= q.box.bottom);
  if (!over) { return null; }
  const part = (x - over.box.left) / (over.box.right - over.box.left);
  if (!narrow && canJoin(home, id, r) && (part < .25 || part > .75)) {
    const side = part < .25 ? "left" : "right", at = side === "left" ? over.box.left - 11 : over.box.right + 11;
    return { line: true, box: { left: at - 3, right: at + 3, top: row.top, bottom: row.bottom }, go: () => moveBeside(home, id, over.m.id, side) };
  }
  return { swap: true, box: over.box, go: () => swapModules(home, id, over.m.id) };
}

function showMarker(t) {
  const mk = drag.marker, g = drag.grid;
  mk.hidden = !t;
  if (!t) { return; }
  mk.className = "mp-drop" + (t.line ? " is-line" : "") + (t.swap ? " is-swap" : "");
  mk.textContent = t.swap ? "Swap places" : "";
  mk.style.left = t.box.left - g.left + "px";
  mk.style.top = t.box.top - g.top + "px";
  mk.style.width = t.box.right - t.box.left + "px";
  mk.style.height = t.box.bottom - t.box.top + "px";
}

function endDrag(drop) {
  const d = drag;
  drag = null;
  cancelAnimationFrame(d.raf);
  window.removeEventListener("pointermove", onMove);
  window.removeEventListener("pointerup", onUp);
  window.removeEventListener("pointercancel", onCancel);
  window.removeEventListener("keydown", onDragKey, true);
  d.clean();
  document.body.classList.remove("mp-is-dragging");
  const go = drop && d.moved ? d.drop() : null;
  if (go) { change(go); }
}

/* ------------------------------------------------------------ resizing by a corner */
const sizeOf = (span) => SIZES.find((s) => s.span === span);
const STEP = 20;     // px: heights move in steps this big…
const STICKY = 14;   // …except this close to a "good" height, which it jumps to

// How tall a module's content wants to be, ignoring a height you set and how tall its row is.
// (A photo has no size of its own, so it answers 0.)
function contentHeight(m) {
  if (m.photo) { return 0; }
  const n = modEl(m.id), list = n.querySelector(".mp-tl-scroll"), was = list ? list.scrollTop : 0;
  n.classList.remove("has-height");
  n.style.height = "";
  n.style.alignSelf = "start";
  const h = n.offsetHeight;
  n.style.alignSelf = "";
  n.classList.toggle("has-height", !!m.h);
  n.style.height = m.h ? m.h + "px" : "";
  if (list) { list.scrollTop = was; }
  return h;
}

function startResize(e, id, side) {
  if (drag) { return; }
  e.preventDefault();
  e.stopPropagation();
  const home = state.data.home, { m, row } = findModule(home, id), n = modEl(id), g = pageBox(grid()), narrow = stacked();
  const space = parseFloat(getComputedStyle(grid()).columnGap) || 0, unit = (g.right - g.left + space) / COLS;
  const px = (span) => span * unit - space;   // a width in units → px
  const w0 = n.offsetWidth, h0 = n.offsetHeight, end = m.start + m.span;

  // Which widths fit between this side and the edge of the page. On phones everything is full width.
  const widths = narrow ? [sizeOf(m.span)] : SIZES.filter((s) => (side === "right" ? m.start + s.span <= COLS : end - s.span >= 0));
  // Heights worth jumping to: the neighbors' heights, and this module's own content.
  const near = narrow ? [] : row.filter((o) => o !== m).map((o) => o.h || contentHeight(o)).filter(Boolean);
  const own = contentHeight(m), natural = Math.max(own, ...near) || 240;   // natural = how tall it is with no set height
  const goodHeights = near.concat(own || []).filter((h) => h !== natural);

  const tag = el("div", "mp-size-tag");
  n.append(tag);
  n.classList.add("is-resizing");
  // Keep the page from getting shorter while you drag. If it did, the browser would scroll up by itself,
  // the pointer would then be higher on the page, and the module would keep shrinking on its own.
  grid().style.minHeight = grid().offsetHeight + "px";
  const next = { span: m.span, start: m.start, h: m.h || null };
  beginDrag(e, {
    follow(x, y) {
      if (!this.moved) { return; }
      const dx = side === "right" ? x - this.x0 : this.x0 - x, dy = y - this.y0;
      next.span = widths.reduce((a, b) => (Math.abs(px(b.span) - w0 - dx) < Math.abs(px(a.span) - w0 - dx) ? b : a)).span;
      next.start = side === "right" ? m.start : end - next.span;
      // A mostly sideways drag shouldn't change the height by accident.
      if (Math.abs(dy) < STEP / 2) { next.h = m.h || null; }
      else if (Math.abs(h0 + dy - natural) <= STICKY) { next.h = null; }
      else {
        const good = goodHeights.find((h) => Math.abs(h0 + dy - h) <= STICKY);
        next.h = Math.max(minHeight(m), Math.min(MAX_H, good || Math.round((h0 + dy) / STEP) * STEP));
      }
      // Show it at its new size right away. The rows below move along; neighbors wait until you let go.
      if (!narrow) {
        n.style.width = px(next.span) + "px";
        n.style.marginLeft = (next.start - m.start) * unit + "px";
      }
      n.classList.add("has-height");
      n.style.height = (next.h || natural) + "px";
      tag.textContent = (narrow ? "" : sizeOf(next.span).name + (next.span < COLS ? " row" : " row width") + " · ") +
        (next.h ? next.h + " px tall" : m.photo ? "matches its row" : own < natural ? "matches its row" : "fits its content");
    },
    clean() {
      tag.remove();
      grid().style.minHeight = "";
      n.classList.remove("is-resizing");
      n.style.width = n.style.marginLeft = "";
      n.classList.toggle("has-height", !!m.h);
      n.style.height = m.h ? m.h + "px" : "";
    },
    drop() { return () => resizeModule(state.data.home, id, next); }
  });
}

// Double-click a corner (or Enter on it): back to being as tall as the content.
function fitHeight(id) {
  const { m } = findModule(state.data.home, id);
  change(() => resizeModule(state.data.home, id, { span: m.span, start: m.start, h: null }));
}

function cornerKey(e, id) {
  const { m } = findModule(state.data.home, id), i = SIZES.indexOf(sizeOf(m.span));
  const to = { span: m.span, start: m.start, h: m.h || null };
  if (e.key === "ArrowRight" && SIZES[i + 1]) { to.span = SIZES[i + 1].span; }
  else if (e.key === "ArrowLeft" && SIZES[i - 1]) { to.span = SIZES[i - 1].span; }
  else if (e.key === "ArrowDown") { to.h = modEl(id).offsetHeight + STEP; }
  else if (e.key === "ArrowUp") { to.h = modEl(id).offsetHeight - STEP; }
  else if (e.key === "Enter") { to.h = null; }
  else { return; }
  e.preventDefault();
  change(() => resizeModule(state.data.home, id, to));
}

/* ------------------------------------------------------------ wiring */
export function wireHomeEdit(onLayout) {
  afterLayout = onLayout;
  $("mp-home-edit").addEventListener("click", () => setEditing(!editing));
  $("mp-home-done").addEventListener("click", () => { setEditing(false); $("mp-home-edit").focus({ preventScroll: true }); });
  $("mp-home-undo").addEventListener("click", undoLast);
  $("mp-home-reset").addEventListener("click", reset);
  $("mp-home-photo").addEventListener("click", () => pickPhoto(null));
  $("mp-photo-input").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) { gotPhoto(f); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && editing && !e.defaultPrevented && !photoEditorOpen()) { setEditing(false); } });
  // Borders can use theme colors, so redraw them when the theme changes.
  document.addEventListener("mp:theme", () => { if (state.view === "home") { renderHomeLayout(); } });
  wirePhotoEditor();
}
