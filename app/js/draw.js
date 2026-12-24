/* =====================================================================
   draw.js — the Mind Map's DRAW tab: a page you can write and sketch on
   with an Apple Pencil or another stylus (a finger or mouse works too).

   WHAT YOU CAN DO
     Pen / Highlighter → draw. Press harder with a stylus for a thicker line.
     Eraser            → rub over a line to remove that whole line.
                         (A stylus with an eraser end erases by itself.)
     Move              → drag the page around.
     Two fingers       → move and pinch to zoom, with any tool.
     Finger draws      → on: a finger draws like a pen. Off: a finger moves
                         the page. It switches itself off the first time you use a
                         stylus, so your resting hand doesn't leave marks.
     Bubbles           → show or hide your thought bubbles faintly behind the page.
     Undo / Redo       → also Ctrl+Z / Ctrl+Shift+Z. Clear can be undone too.
     Fit               → zoom so that everything is in view.

   RESTING YOUR HAND ("palm rejection")
     While the stylus is touching, and for a moment after it lifts, new
     touches are ignored. If your hand landed first, whatever it was
     doing is cancelled and put back when the stylus comes down, and any mark
     it made just before (a quick palm tap) is removed too. With "Finger draws"
     on, a finger can only draw again 3 seconds after the stylus was last used.

   HOW IT'S DRAWN
     Two see-through canvases on top of each other: #mp-draw-ink has every
     finished line, #mp-draw-live only the one you're drawing now. That way a
     full page doesn't have to be redrawn while you write.
     Positions are measured from the middle of the map, like the bubbles, so
     your drawing stays lined up with them.

   SAVED: the lines (state.data.drawing, see ink.js) sync like everything
   else. The tool, color, zoom etc. are remembered on this device only.
   ===================================================================== */
import { $, el, uid, toast, clamp } from "./utils.js";
import { state, save } from "./store.js";
import { MAX_INK, INK_WIDTHS, decode, strokePath, strokeBox, strokeHit, makeStroke, inkSize } from "./ink.js";
import { fillBackdrop } from "./mindmap.js";

const LS_DRAW = "myplanner.draw";      // this device's tool choices
const PALM_MS = 800;                   // ignore new touches for this long after the stylus lifts
const PALM_DRAW_MS = 3000;             // ...and don't let a finger DRAW for this long after (or before) the stylus
const ZOOM = { min: .2, max: 5 };
const ERASER = 10;                     // eraser radius, in screen px
const COLORS = ["", "#d62839", "#1d4ed8", "#2a9d4b", "#ff8a3d", "#8e5cd9", "#ff7ac8", "#ffc93c"];   // "" = ink

const prefs = Object.assign({ tool: "pen", color: "", size: 0, finger: true, penSeen: false, bubbles: true }, readPrefs());

// One time per device (2026-12-23): if a stylus is used here, switch "Finger draws" off again, because
// resting hands were leaving marks with it on. You can still turn it back on.
if (!prefs.palmFix) { prefs.palmFix = true; if (prefs.penSeen) { prefs.finger = false; } savePrefs(); }

let stage = null, inkCv = null, liveCv = null, ink = null, liveCtx = null, backdrop = null;
let shown = false;
let view = { x: 0, y: 0, s: 1 };       // where the middle of the map is (px from the stage's middle) + zoom
let size = { w: 0, h: 0, dpr: 1 };
let fitted = false;                    // has the page been zoomed to fit yet (once per visit to the app)?
let cur = null;                        // the line (or erasing) going on now: { pointer, type, tool, pts, ... }
let pan = null;                        // moving the page: { start view + finger positions }
const fingers = new Map();             // fingers that are down: pointerId → { x, y }
let penUpAt = -1e9;                    // when the stylus was last touching (or hovering just above) the page
let fingerLines = [];                  // lines a finger drew in the last few seconds: { id, at }
let frame = 0, dirtyInk = false;
const undos = [], redos = [];          // each: { add: [stroke], del: [{ stroke, at }] }
const cache = new Map();               // stroke id → { d, pts, path, box } so nothing is worked out twice

function readPrefs() { try { return JSON.parse(localStorage.getItem(LS_DRAW) || "{}") || {}; } catch (e) { return {}; } }
function savePrefs() { try { localStorage.setItem(LS_DRAW, JSON.stringify(prefs)); } catch (e) { /* fine, it's only a preference */ } }

const strokes = () => state.data.drawing.strokes;

function shapeOf(s) {
  let c = cache.get(s.id);
  if (!c || c.d !== s.d) {
    const pts = decode(s.d);
    c = { d: s.d, pts, path: strokePath(s, pts), box: strokeBox(s, pts) };
    cache.set(s.id, c);
  }
  return c;
}

/* ------------------------------------------------------------ drawing on the canvases */
// Moves a canvas's (0,0) to the middle of the map, at the current zoom.
function aim(ctx) {
  const k = size.dpr * view.s;
  ctx.setTransform(k, 0, 0, k, size.dpr * (size.w / 2 + view.x), size.dpr * (size.h / 2 + view.y));
}
function wipe(ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); }

let inkColor = "#000";                 // the theme's text color right now (for strokes with color "")
function paint(ctx, s, path) {
  ctx.globalAlpha = s.t === "hi" ? .35 : 1;
  ctx.fillStyle = s.c || inkColor;
  ctx.fill(path);
  ctx.globalAlpha = 1;
}

function drawInk() {
  wipe(ink); aim(ink);
  const L = toMap(0, 0), R = toMap(size.w, size.h);
  strokes().forEach((s) => {
    const c = shapeOf(s), b = c.box;
    if (b.x1 < L.x || b.x0 > R.x || b.y1 < L.y || b.y0 > R.y) { return; }   // off the screen
    paint(ink, s, c.path);
  });
  backdrop.style.transform = "translate(" + view.x + "px," + view.y + "px) scale(" + view.s + ")";
}

// Everything is drawn at most once per screen refresh, however fast the stylus reports.
function refresh(all) {
  dirtyInk = dirtyInk || all;
  if (frame) { return; }
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!shown) { return; }
    if (dirtyInk) { dirtyInk = false; drawInk(); }
    wipe(liveCtx);
    if (cur && cur.tool !== "eraser") {
      aim(liveCtx);
      const s = { t: cur.tool, c: prefs.color, w: cur.width };
      paint(liveCtx, s, strokePath(s, cur.pts));
    }
  });
}

/* ------------------------------------------------------------ positions */
function toMap(x, y) { return { x: (x - size.w / 2 - view.x) / view.s, y: (y - size.h / 2 - view.y) / view.s }; }
function onStage(e) { const r = inkCv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

// Zoom by `k`, keeping the spot at (x, y) on the stage where it is.
function zoomAt(k, x, y) {
  const m = toMap(x, y);
  view.s = clamp(view.s * k, ZOOM.min, ZOOM.max);
  view.x = x - size.w / 2 - m.x * view.s;
  view.y = y - size.h / 2 - m.y * view.s;
  refresh(true);
}

// Zooms and moves so that all the ink (and the bubbles, if they're showing) is in view.
function fit() {
  const box = prefs.bubbles ? fillBackdrop(backdrop) : { x0: -200, y0: -150, x1: 200, y1: 150 };
  strokes().forEach((s) => {
    const b = shapeOf(s).box;
    box.x0 = Math.min(box.x0, b.x0); box.y0 = Math.min(box.y0, b.y0); box.x1 = Math.max(box.x1, b.x1); box.y1 = Math.max(box.y1, b.y1);
  });
  view.s = clamp(Math.min(size.w / (box.x1 - box.x0), size.h / (box.y1 - box.y0)) * .92, ZOOM.min, 1);
  view.x = -(box.x0 + box.x1) / 2 * view.s;
  view.y = -(box.y0 + box.y1) / 2 * view.s;
  refresh(true);
}

/* ------------------------------------------------------------ changing the drawing (all with undo) */
function change(op) {
  apply(op);
  undos.push(op); redos.length = 0;
  if (undos.length > 100) { undos.shift(); }
  save(); drawTools();
}
// Works by id, so it still does the right thing if a sync swapped in new data in between.
function apply(op) {
  const list = strokes(), gone = new Set(op.del.map((d) => d.stroke.id));
  if (gone.size) { state.data.drawing.strokes = list.filter((s) => !gone.has(s.id)); }
  op.add.forEach((s) => { if (!strokes().some((o) => o.id === s.id)) { strokes().push(s); } });
}
function revert(op) {
  const added = new Set(op.add.map((s) => s.id));
  if (added.size) { state.data.drawing.strokes = strokes().filter((s) => !added.has(s.id)); }
  // Put erased lines back in their old place in the pile (lowest first, so the places still fit).
  op.del.slice().sort((a, b) => a.at - b.at).forEach((d) => {
    if (!strokes().some((o) => o.id === d.stroke.id)) { strokes().splice(Math.min(d.at, strokes().length), 0, d.stroke); }
  });
}
function undo() { const op = undos.pop(); if (!op) { return; } revert(op); redos.push(op); save(); drawTools(); refresh(true); }
function redo() { const op = redos.pop(); if (!op) { return; } apply(op); undos.push(op); save(); drawTools(); refresh(true); }

function clearAll() {
  if (!strokes().length) { return; }
  change({ add: [], del: strokes().map((stroke, at) => ({ stroke, at })) });
  refresh(true);
  toast("Page cleared. Tap Undo to bring it back.");
}

// The stylus just came down: lines a "finger" drew right before that were your hand settling on the page.
// They're also taken out of Undo, so undoing never brings a palm mark back.
function dropPalmMarks() {
  const now = performance.now(), ids = new Set(fingerLines.filter((f) => now - f.at < PALM_DRAW_MS).map((f) => f.id));
  fingerLines = [];
  if (!ids.size) { return; }
  state.data.drawing.strokes = strokes().filter((s) => !ids.has(s.id));
  for (let i = undos.length - 1; i >= 0; i--) { if (undos[i].add.some((s) => ids.has(s.id))) { undos.splice(i, 1); } }
  save(); drawTools(); refresh(true);
}

/* ------------------------------------------------------------ one line, from down to up */
function begin(e, tool) {
  if (tool !== "eraser" && inkSize(strokes()) > MAX_INK * .97) { toast("This page is full. Erase something to make room.", "warn"); return; }
  cur = { pointer: e.pointerId, type: e.pointerType, tool, pts: [], width: INK_WIDTHS[prefs.size] * (tool === "hi" ? 4 : 1), erased: [] };
  capture(e);
  follow(e);
}

function follow(e) {
  // A stylus reports several points per screen refresh; "coalesced" events hand over all of them.
  const list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
  (list.length ? list : [e]).forEach((ev) => {
    const at = onStage(ev), m = toMap(at.x, at.y), last = cur.pts[cur.pts.length - 1];
    if (cur.tool === "eraser") { rub(last || m, m); cur.pts = [m]; return; }
    if (last && Math.hypot(m.x - last.x, m.y - last.y) * view.s < .8) { return; }   // hasn't really moved
    // Only a stylus has real pressure. It's evened out a little so the line doesn't look bumpy.
    const p = cur.type === "pen" ? ev.pressure : .5;
    cur.pts.push({ x: m.x, y: m.y, p: last ? last.p * .6 + p * .4 : p });
  });
  refresh(false);
}

// Erases every line touched between two eraser positions.
function rub(a, b) {
  const r = ERASER / view.s, steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / r));
  for (let i = 0; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, y = a.y + (b.y - a.y) * i / steps;
    const hit = strokes().filter((s) => {
      const c = shapeOf(s), q = c.box;
      return x > q.x0 - r && x < q.x1 + r && y > q.y0 - r && y < q.y1 + r && strokeHit(s, c.pts, x, y, r);
    });
    if (!hit.length) { continue; }
    // "at" = its place before this erasing started, so Undo can put it back exactly there.
    if (!cur.before) { cur.before = strokes().map((s) => s.id); }
    hit.forEach((s) => cur.erased.push({ stroke: s, at: cur.before.indexOf(s.id) }));
    state.data.drawing.strokes = strokes().filter((s) => !hit.includes(s));
    refresh(true);
  }
}

function finish() {
  const c = cur; cur = null;
  if (!c) { return; }
  if (c.type === "pen") { penUpAt = performance.now(); }
  if (c.tool === "eraser") { if (c.erased.length) { change({ add: [], del: c.erased }); } return; }
  if (!c.pts.length) { return; }
  const s = makeStroke(uid(), c.tool, prefs.color, c.width, c.pts, view.s);
  if (inkSize(strokes()) + s.d.length + 60 > MAX_INK) { toast("This page is full, so that line wasn't kept. Erase something to make room.", "warn"); refresh(false); return; }
  change({ add: [s], del: [] });
  if (c.type === "touch") { fingerLines = fingerLines.slice(-20).concat({ id: s.id, at: performance.now() }); }
  // Add just this line to the finished ones (no need to redraw the rest).
  if (!dirtyInk) { aim(ink); paint(ink, s, shapeOf(s).path); }
  refresh(false);
}

// Forget the line in progress (it was a palm, or the first finger of a pinch). Erased lines come back.
function cancelLine() {
  const c = cur; cur = null;
  if (c && c.erased.length) { revert({ add: [], del: c.erased }); refresh(true); }
  refresh(false);
}

/* ------------------------------------------------------------ moving + pinching the page */
function startPan() {
  const f = [...fingers.values()].slice(0, 2);
  pan = { from: f.map((p) => ({ x: p.x, y: p.y })), view: { ...view }, first: pan ? pan.first : { ...view }, since: pan ? pan.since : performance.now() };
  stage.classList.add("is-panning");
}
function movePan() {
  const f = [...fingers.values()].slice(0, 2), a = pan.from;
  if (f.length !== a.length) { return; }
  const mid = (l) => (l.length > 1 ? { x: (l[0].x + l[1].x) / 2, y: (l[0].y + l[1].y) / 2 } : l[0]);
  const gap = (l) => (l.length > 1 ? Math.max(10, Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y)) : 1);
  const m0 = mid(a), m1 = mid(f);
  const s = clamp(pan.view.s * gap(f) / gap(a), ZOOM.min, ZOOM.max), k = s / pan.view.s;
  // The spot between your fingers stays between your fingers.
  view.s = s;
  view.x = m1.x - size.w / 2 - (m0.x - size.w / 2 - pan.view.x) * k;
  view.y = m1.y - size.h / 2 - (m0.y - size.h / 2 - pan.view.y) * k;
  refresh(true);
}
function endPan() { pan = null; stage.classList.remove("is-panning"); }

/* ------------------------------------------------------------ stylus, fingers and mouse */
function capture(e) { try { stage.setPointerCapture(e.pointerId); } catch (err) { /* it already lifted */ } }

function down(e) {
  if (e.pointerType === "pen") {
    if (e.button !== 0 && e.button !== 5) { return; }          // 5 = the eraser end of the stylus
    e.preventDefault();
    if (cur) { if (cur.type === "touch") { cancelLine(); } else { finish(); } }
    if (pan) {
      // Your hand landed first and nudged the page: put it back. (Not after a real, longer move.)
      if (performance.now() - pan.since < 1000 || Math.hypot(view.x - pan.first.x, view.y - pan.first.y) < 60) { view = pan.first; refresh(true); }
      endPan();
    }
    fingers.clear();
    dropPalmMarks();
    if (!prefs.penSeen) {
      prefs.penSeen = true; prefs.finger = false; savePrefs(); drawTools();
      toast("Stylus found! Now only the stylus draws, and fingers move the page.");
    }
    if (prefs.tool === "move" && e.button === 0) { fingers.set(e.pointerId, onStage(e)); startPan(); capture(e); return; }
    begin(e, e.button === 5 ? "eraser" : prefs.tool);
    return;
  }
  if (e.pointerType === "touch") {
    e.preventDefault();
    if ((cur && cur.type === "pen") || performance.now() - penUpAt < PALM_MS) { return; }   // a resting hand
    fingers.set(e.pointerId, onStage(e));
    capture(e);
    if (fingers.size > 1) { if (cur) { cancelLine(); } startPan(); return; }                 // two fingers always move/zoom
    if (prefs.finger && prefs.tool !== "move" && performance.now() - penUpAt < PALM_DRAW_MS) { fingers.clear(); return; }
    if (prefs.finger && prefs.tool !== "move") { begin(e, prefs.tool); } else { startPan(); }
    return;
  }
  // Mouse: left button uses the tool, middle button moves the page.
  if (cur || pan || (e.button !== 0 && e.button !== 1)) { return; }
  e.preventDefault();
  if (e.button === 1 || prefs.tool === "move") { fingers.set(e.pointerId, onStage(e)); startPan(); capture(e); return; }
  begin(e, prefs.tool);
}

function move(e) {
  if (e.pointerType === "pen") { penUpAt = performance.now(); }   // some iPads also report the pencil hovering above the page
  if (cur && cur.pointer === e.pointerId) { follow(e); return; }
  if (!fingers.has(e.pointerId)) { return; }
  fingers.set(e.pointerId, onStage(e));
  if (pan) { movePan(); }
}

function up(e) {
  if (cur && cur.pointer === e.pointerId) {
    // The system took the touch away (e.g. it decided it was a palm): don't keep a finger's line.
    if (e.type === "pointercancel" && cur.type === "touch") { cancelLine(); } else { finish(); }
  }
  if (!fingers.delete(e.pointerId) || !pan) { return; }
  if (fingers.size) { startPan(); } else { endPan(); }        // one finger left after a pinch: keep moving from here
}

/* ------------------------------------------------------------ the toolbar */
const TOOLS = [["pen", "✏️", "Pen"], ["hi", "🖍️", "Highlighter"], ["eraser", "🧽", "Eraser"], ["move", "✋", "Move"]];

function toolButton(html, label, pressed, fn, cls) {
  const b = el("button", "mp-draw-btn" + (cls ? " " + cls : ""), html);
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  if (pressed !== null) { b.setAttribute("aria-pressed", pressed ? "true" : "false"); }
  b.addEventListener("click", fn);
  return b;
}
function set(key, value) { prefs[key] = value; savePrefs(); drawTools(); }

function drawTools() {
  const bar = $("mp-draw-tools"), group = (label, ...items) => {
    const g = el("div", "mp-draw-group");
    g.setAttribute("role", "group"); g.setAttribute("aria-label", label);
    g.append(...items); return g;
  };
  // Rebuilding the buttons would drop the keyboard focus, so remember which one had it.
  const had = bar.contains(document.activeElement) ? document.activeElement.getAttribute("aria-label") : null;
  const swiped = bar.scrollLeft;   // on a phone the toolbar swipes sideways: stay where you were
  // Picking a color or thickness while erasing or moving means you want to draw again.
  const pick = (key, v) => { if (prefs.tool === "eraser" || prefs.tool === "move") { prefs.tool = "pen"; } set(key, v); };

  const dots = COLORS.map((c) => {
    const b = toolButton("", c ? "Color " + c : "Ink (black, or white on dark themes)", prefs.color === c, () => pick("color", c), "mp-draw-color");
    b.style.background = c || "var(--text)";
    return b;
  });
  const sizes = INK_WIDTHS.map((w, i) => {
    const b = toolButton("", ["Thin", "Medium", "Thick"][i] + " line", prefs.size === i, () => pick("size", i));
    const d = el("span", "mp-draw-dot"); d.style.width = d.style.height = (4 + w * 1.2) + "px";
    b.append(d); return b;
  });
  const un = toolButton("↶", "Undo", null, undo), re = toolButton("↷", "Redo", null, redo), cl = toolButton("Clear", "Clear the page", null, clearAll, "is-text");
  un.disabled = !undos.length; re.disabled = !redos.length; cl.disabled = !strokes().length;

  bar.replaceChildren(
    group("Tool", ...TOOLS.map(([id, pic, name]) => toolButton(pic, name, prefs.tool === id, () => set("tool", id)))),
    group("Color", ...dots),
    group("Thickness", ...sizes),
    group("Changes", un, re, cl),
    group("Page",
      toolButton("Fit", "Fit everything in view", null, fit, "is-text"),
      toolButton("Finger draws", "Finger draws (off: a finger moves the page)", prefs.finger, () => set("finger", !prefs.finger), "is-text"),
      toolButton("Bubbles", "Show your thought bubbles behind the page", prefs.bubbles, () => { set("bubbles", !prefs.bubbles); showBubbles(); }, "is-text"))
  );
  bar.scrollLeft = swiped;
  if (had) { const b = [...bar.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === had); if (b) { b.focus({ preventScroll: true }); } }
  $("mp-draw-empty").hidden = strokes().length > 0;
  stage.setAttribute("data-tool", prefs.tool);
}

function showBubbles() { backdrop.hidden = !prefs.bubbles; if (prefs.bubbles) { fillBackdrop(backdrop); } }

/* ------------------------------------------------------------ showing, hiding, wiring */
function measure() {
  const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1);
  if (!w || !h || (w === size.w && h === size.h && dpr === size.dpr)) { return; }
  size = { w, h, dpr };
  [inkCv, liveCv].forEach((c) => { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); });
}

// Called when the Draw tab opens, and again after another device's changes arrive.
export function renderDraw() {
  shown = true;
  inkColor = getComputedStyle(stage).getPropertyValue("--text").trim() || "#000";
  const have = new Set(strokes().map((s) => s.id));
  cache.forEach((v, id) => { if (!have.has(id)) { cache.delete(id); } });
  measure();
  showBubbles();
  drawTools();
  if (!fitted && size.w) { fitted = true; fit(); }
  refresh(true);
}

export function hideDraw() {
  if (!shown) { return; }
  finish();                       // keep the line you were in the middle of
  fingers.clear(); endPan();
  shown = false;
}

// Signing out clears the planner, and Undo must not bring one person's drawing back for the next.
export function forgetDraw() { cancelLine(); undos.length = redos.length = 0; cache.clear(); fitted = false; }

// True while you're in the middle of a line (sync waits before swapping in new data).
export function drawBusy() { return !!cur; }

export function wireDraw() {
  stage = $("mp-draw-stage"); inkCv = $("mp-draw-ink"); liveCv = $("mp-draw-live"); backdrop = $("mp-draw-back");
  ink = inkCv.getContext("2d"); liveCtx = liveCv.getContext("2d");
  stage.addEventListener("pointerdown", down);
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);
  stage.addEventListener("contextmenu", (e) => e.preventDefault());   // a long press isn't a right-click here
  // iPad Safari: without this it holds on to quick pencil strokes (thinking they might be
  // scrolling, selecting or Scribble handwriting), and short lines like the dot on an i go missing.
  ["touchstart", "touchmove"].forEach((t) => stage.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  // Computer: Ctrl + wheel, or pinching on a trackpad, zooms.
  stage.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) { return; }
    e.preventDefault();
    const p = onStage(e); zoomAt(Math.exp(-clamp(e.deltaY, -60, 60) / 120), p.x, p.y);
  }, { passive: false });
  document.addEventListener("keydown", (e) => {
    if (!shown || !(e.ctrlKey || e.metaKey) || e.altKey || e.target.closest("input, textarea, [contenteditable], .mp-modal")) { return; }
    const k = e.key.toLowerCase();
    if (k === "z") { e.preventDefault(); if (e.shiftKey) { redo(); } else { undo(); } }
    if (k === "y") { e.preventDefault(); redo(); }
  });
  // Turning the iPad or resizing the window: same zoom, same middle, new size.
  new ResizeObserver(() => { if (shown) { measure(); refresh(true); } }).observe(stage);
  document.addEventListener("mp:theme", () => { if (shown) { renderDraw(); } });
}
