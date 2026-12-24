/* =====================================================================
   mindmap.js — the MIND MAP screen: your character's floating head in
   the middle, with thought bubbles tied to it like balloons.

   WHAT YOU CAN DO
     + Main thought  → a big bubble (you pick its color), tied to your head
     Tap a bubble    → a bar at the bottom: Edit, + Side thought, Connect, Delete
     + Side thought  → a smaller bubble tied to that main thought
     Connect         → then tap another bubble: draws a dashed line between
                       them (do it again on the same two to remove the line)
     Drag a bubble   → it follows your finger; the bubbles tied to it swing
                       along behind it, and its string tugs on its parent.
                       Let go and it floats there from now on.
     Drag the empty background → moves the whole map around. "Center" puts it back.
     Arrow keys      → nudge the selected bubble.

   SAVED DATA (state.data.mindmap, cleaned by normMind in store.js)
     nodes: [{ id, text, color, kind: "main" | "side", parent: "head" | <main id>, ax, ay }]
       ax, ay = where the bubble likes to float, measured from its parent
       (in px at normal size). So moving a main thought takes its side
       thoughts with it.
     links: [{ id, a, b }]  = the dashed "these go together" lines.
   The live positions/speeds of the physics are NOT saved (they'd change
   60 times a second); only ax/ay change, when you let go of a bubble.

   THE PHYSICS (tick, about 60 times a second, only while this screen shows)
     Each bubble is pulled toward its "home" (parent + ax/ay, plus a slow
     floaty wobble) by a spring, slowed by damping (air), and pushed away
     from bubbles it overlaps. If its string is stretched past its length
     it's yanked back, and the parent gets a little yank too (not the head).
     All numbers are in the PHYS object below if you want to tweak the feel.

   TWO SUB TABS: "Bubbles" is this file. "Draw" (stylus / finger drawing) is
   draw.js; showTab() below switches between them and remembers your choice
   on this device.
   ===================================================================== */
import { $, el, uid, toast, inkFor } from "./utils.js";
import { state, save } from "./store.js";
import { avatarSVG, defaultAvatar } from "./avatar.js";
import { renderDraw, hideDraw, wireDraw } from "./draw.js";

export const MIND_COLORS = ["#d62839", "#1d4ed8", "#ffc93c", "#2a9d4b", "#ff7ac8", "#8e5cd9", "#ff8a3d", "#2fb4c4", "#f4f1e8", "#2b2b33"];
const MAX_NODES = 200;

// How the balloons feel. Bigger spring = snappier; bigger damping = less swinging.
const PHYS = {
  spring: 18,        // pull toward home (main thoughts)
  sideSpring: 11,    // side thoughts are looser, so they swing more
  damping: 4.2,      // air resistance
  stretch: 1.25,     // a string can stretch to 125% of its length before it yanks
  yank: 40,          // how hard a stretched string pulls back
  push: 260,         // how hard overlapping bubbles push apart
  wobble: 7,         // how far bubbles drift while floating (px)
  bob: 8             // how far the head bobs up and down (px)
};

/* ------------------------------------------------------------ live state (not saved) */
const live = {};         // id → { x, y, vx, vy, w, h, el, phase }
let stage = null, world = null, lines = null, headEl = null, bar = null;
let view = { px: 0, py: 0, s: 1 };    // pan (px) and zoom (s) of the map
let head = { x: 0, y: 0 };            // the head's center right now (it bobs)
let selected = null;                  // id of the selected bubble
let connectFrom = null;               // id while picking the second bubble to connect
let drag = null;                      // { id | "pan", ... } while a finger/mouse is down
let raf = 0, last = 0, t0 = performance.now();
let shown = false;

const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const mind = () => state.data.mindmap;
const nodeById = (id) => mind().nodes.find((n) => n.id === id) || null;
const kids = (id) => mind().nodes.filter((n) => n.parent === id);

// A small number from an id, so each bubble wobbles a little differently.
function hashOf(id) { let h = 0; for (let i = 0; i < id.length; i++) { h = (h * 31 + id.charCodeAt(i)) | 0; } return Math.abs(h % 1000) / 1000; }

// A lighter mix of a color with white (side thoughts use their main thought's color, lightened).
function lighten(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.round(c + (255 - c) * amt);
  return "#" + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((c) => c.toString(16).padStart(2, "0")).join("");
}
// The color a bubble is drawn in.
function colorOf(n) {
  if (n.kind === "main") { return n.color || MIND_COLORS[0]; }
  if (n.color) { return n.color; }
  const p = nodeById(n.parent);
  return lighten(p ? colorOf(p) : MIND_COLORS[0], .45);
}

/* ------------------------------------------------------------ positions */
// Where a bubble's parent is right now (the head, or a main thought).
function parentPos(n) {
  if (n.parent === "head") { return head; }
  const p = live[n.parent];
  return p ? p : head;
}
// Where a bubble wants to float right now.
function homeOf(n, now) {
  const pp = parentPos(n), L = live[n.id];
  const w = reduced() ? 0 : PHYS.wobble;
  const ph = (L ? L.phase : 0) * Math.PI * 2;
  return { x: pp.x + n.ax + Math.sin(now / 1700 + ph) * w, y: pp.y + n.ay + Math.cos(now / 1300 + ph) * w * .8 };
}

// Screen point (from a pointer event) → map coordinates.
function toWorld(e) {
  const r = stage.getBoundingClientRect();
  return { x: (e.clientX - r.left - r.width / 2 - view.px) / view.s, y: (e.clientY - r.top - r.height / 2 - view.py) / view.s };
}

/* ------------------------------------------------------------ drawing */
// Builds (or rebuilds) the screen from state.data.mindmap. Called when the tab is shown and
// after a change arrives from another device. Live positions are kept, so nothing jumps.
export function renderMind() {
  showTab();
  stage = $("mp-mind-stage");
  if (!stage) { return; }
  world = $("mp-mind-world");
  lines = $("mp-mind-lines");
  bar = $("mp-mind-bar");
  shown = !$("mp-view-mind").hidden && tab === "bubbles";
  drawHead();

  // Bubbles: reuse the ones that are still there, add new ones, remove deleted ones.
  const ids = {};
  mind().nodes.forEach((n) => {
    ids[n.id] = true;
    let L = live[n.id];
    if (!L) {
      const pp = parentPos(n);
      L = live[n.id] = { x: pp.x + n.ax * .4, y: pp.y + n.ay * .4, vx: 0, vy: 0, w: 80, h: 40, el: null, phase: hashOf(n.id) };
    }
    if (!L.el || !world.contains(L.el)) {
      L.el = el("button", "mp-thought");
      L.el.type = "button";
      L.el.setAttribute("data-id", n.id);
      L.el.addEventListener("pointerdown", (e) => startDrag(e, n.id));
      L.el.addEventListener("keydown", (e) => nudge(e, n.id));
      world.appendChild(L.el);
    }
    const c = colorOf(n);
    L.el.className = "mp-thought is-" + n.kind + (selected === n.id ? " is-selected" : "") + (connectFrom === n.id ? " is-connecting" : "");
    L.el.style.setProperty("--b", c);
    L.el.style.setProperty("--b-ink", inkFor(c));
    L.el.textContent = n.text;
    L.el.setAttribute("aria-label", (n.kind === "main" ? "Main thought: " : "Side thought: ") + n.text);
    L.el.setAttribute("aria-pressed", selected === n.id ? "true" : "false");
  });
  Object.keys(live).forEach((id) => { if (!ids[id]) { if (live[id].el) { live[id].el.remove(); } delete live[id]; } });
  if (selected && !ids[selected]) { selected = null; }
  if (connectFrom && !ids[connectFrom]) { connectFrom = null; }

  // Measure the bubbles (their size depends on the text).
  Object.keys(live).forEach((id) => { const L = live[id]; L.w = L.el.offsetWidth || 80; L.h = L.el.offsetHeight || 40; });
  fitZoom();

  $("mp-mind-empty").hidden = mind().nodes.length > 0;
  renderBar();
  place(performance.now());
  if (shown) { start(); } else { stop(); }
}

// Zooms out just enough that every bubble fits on the stage (never zooms in past 100%).
// Uses where the bubbles LIKE to float (their saved spots), plus room for their size.
function fitZoom() {
  const w = stage.clientWidth || 800, h = stage.clientHeight || 600;
  let maxX = 120, maxY = 110;                       // the head itself
  mind().nodes.forEach((n) => {
    const p = n.parent === "head" ? { ax: 0, ay: 0 } : (nodeById(n.parent) || { ax: 0, ay: 0 });
    const L = live[n.id];
    maxX = Math.max(maxX, Math.abs(p.ax + n.ax) + (L ? L.w / 2 : 90) + 16);
    maxY = Math.max(maxY, Math.abs(p.ay + n.ay) + (L ? L.h / 2 : 30) + 30);
  });
  view.s = Math.max(.4, Math.min(1, (w / 2) / maxX * .94, (h / 2) / maxY * .94));   // .94 = a little margin
}

// Your character's head (the top of the pixel character, cut off at the chin).
function drawHead() {
  headEl = $("mp-mind-head");
  headEl.replaceChildren(headSVG());
}
function headSVG() {
  const svg = avatarSVG(state.data.avatar || defaultAvatar());
  svg.setAttribute("viewBox", "-1 -1 26 21.8");   // the big chibi head is y 0-21 of the character (the shirt starts at 21)
  return svg;
}

// A still copy of the map for behind the Draw tab: the head, every bubble at its saved spot, and
// the strings and lines. Returns the box it takes up, { x0, y0, x1, y1 }, measured from the head.
export function fillBackdrop(into) {
  const NS = "http://www.w3.org/2000/svg", at = {}, box = { x0: -90, y0: -80, x1: 90, y1: 80 };
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "mp-mind-lines");
  const headBox = el("div", "mp-mind-head");
  headBox.style.transform = "translate(-50%, -50%)";
  headBox.append(headSVG());
  into.replaceChildren(svg, headBox);
  const line = (d, cls, ink, width) => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    if (cls) { p.setAttribute("class", cls); } else { p.setAttribute("stroke", ink); p.setAttribute("stroke-width", width); p.setAttribute("fill", "none"); }
    svg.append(p);
  };
  // Main thoughts first, because side thoughts are placed from their main thought.
  mind().nodes.slice().sort((a, b) => (a.kind === "side") - (b.kind === "side")).forEach((n) => {
    const P = at[n.parent] || { x: 0, y: 0, h: 80 }, c = colorOf(n);
    const b = el("div", "mp-thought is-" + n.kind, n.text);
    b.style.setProperty("--b", c); b.style.setProperty("--b-ink", inkFor(c));
    into.append(b);
    const N = at[n.id] = { x: P.x + n.ax, y: P.y + n.ay, w: b.offsetWidth, h: b.offsetHeight };
    b.style.transform = "translate(" + (N.x - N.w / 2) + "px," + (N.y - N.h / 2) + "px)";
    const sy = P.y + P.h / 2, ey = N.y + N.h / 2 + 6;
    line("M" + P.x + " " + sy + " Q" + (P.x + N.x) / 2 + " " + ((sy + ey) / 2 + 10) + " " + N.x + " " + ey, "", n.kind === "main" ? "var(--text)" : "var(--muted)", n.kind === "main" ? 2.5 : 1.8);
    box.x0 = Math.min(box.x0, N.x - N.w / 2); box.x1 = Math.max(box.x1, N.x + N.w / 2);
    box.y0 = Math.min(box.y0, N.y - N.h / 2); box.y1 = Math.max(box.y1, N.y + N.h / 2 + 10);
  });
  mind().links.forEach((k) => { const A = at[k.a], B = at[k.b]; if (A && B) { line("M" + A.x + " " + A.y + " L" + B.x + " " + B.y, "mp-mind-link"); } });
  return box;
}

/* ------------------------------------------------------------ the Bubbles / Draw sub tabs */
const LS_TAB = "myplanner.mindTab";
let tab = "bubbles";
try { if (localStorage.getItem(LS_TAB) === "draw") { tab = "draw"; } } catch (e) { /* fine */ }

function showTab() {
  const drawing = tab === "draw", open = !$("mp-view-mind").hidden;
  $("mp-mind-stage").hidden = drawing;
  $("mp-mind-actions").hidden = drawing;
  $("mp-draw").hidden = !drawing;
  document.querySelectorAll("[data-mindtab]").forEach((b) => {
    const on = b.getAttribute("data-mindtab") === tab;
    b.classList.toggle("is-active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  if (drawing && open) { renderDraw(); } else { hideDraw(); }
}
function pickTab(next) {
  tab = next;
  try { localStorage.setItem(LS_TAB, tab); } catch (e) { /* fine */ }
  renderMind();
}

// Moves everything to where the physics says it is (one frame).
function place(now) {
  if (!world) { return; }
  world.style.transform = "translate(" + view.px + "px," + view.py + "px) scale(" + view.s + ")";
  const bob = reduced() ? 0 : Math.sin((now - t0) / 650) * PHYS.bob;
  head.x = 0; head.y = bob;
  headEl.style.transform = "translate(-50%, -50%) translateY(" + bob + "px)";

  let svg = "";
  // Strings: from the parent to the knot under each bubble. They sag when slack.
  mind().nodes.forEach((n) => {
    const L = live[n.id]; if (!L) { return; }
    L.el.style.transform = "translate(" + (L.x - L.w / 2) + "px," + (L.y - L.h / 2) + "px)";
    const pp = parentPos(n);
    const sx = pp.x, sy = n.parent === "head" ? pp.y + 40 : pp.y + live[n.parent].h / 2 + 6;   // head: from the chin; bubble: from its knot
    const ex = L.x, ey = L.y + L.h / 2 + 6;
    const len = Math.hypot(n.ax, n.ay) || 1;
    const dist = Math.hypot(ex - sx, ey - sy);
    const slack = Math.max(0, len - dist) * .5 + 10;
    const mx = (sx + ex) / 2 - L.vx * .04, my = (sy + ey) / 2 + slack;
    const ink = n.kind === "main" ? "var(--text)" : "var(--muted)";
    svg += '<path d="M' + r1(sx) + " " + r1(sy) + " Q" + r1(mx) + " " + r1(my) + " " + r1(ex) + " " + r1(ey) + '" stroke="' + ink + '" stroke-width="' + (n.kind === "main" ? 2.5 : 1.8) + '" fill="none" stroke-linecap="round"/>';
  });
  // Connections: dashed, gently curved lines between bubble centers.
  mind().links.forEach((k) => {
    const A = live[k.a], B = live[k.b]; if (!A || !B) { return; }
    const mx = (A.x + B.x) / 2 + (B.y - A.y) * .12, my = (A.y + B.y) / 2 - (B.x - A.x) * .12;
    svg += '<path class="mp-mind-link" d="M' + r1(A.x) + " " + r1(A.y) + " Q" + r1(mx) + " " + r1(my) + " " + r1(B.x) + " " + r1(B.y) + '"/>';
  });
  lines.innerHTML = svg;
}
const r1 = (v) => Math.round(v * 10) / 10;

/* ------------------------------------------------------------ the physics */
function tick(now) {
  raf = 0;
  if (!shown || document.hidden) { return; }
  const dt = Math.min(.033, (now - last) / 1000 || .016);
  last = now;
  const nodes = mind().nodes;

  nodes.forEach((n) => {
    const L = live[n.id]; if (!L) { return; }
    if (drag && drag.id === n.id) { return; }   // the one you're holding just follows you
    const home = homeOf(n, now);
    const k = n.kind === "main" ? PHYS.spring : PHYS.sideSpring;
    let fx = (home.x - L.x) * k, fy = (home.y - L.y) * k;

    // String too stretched → yank back toward the parent, and tug the parent (not the head).
    const pp = parentPos(n);
    const len = Math.hypot(n.ax, n.ay) || 1, dx = L.x - pp.x, dy = L.y - pp.y, d = Math.hypot(dx, dy) || 1;
    if (d > len * PHYS.stretch) {
      const over = d - len * PHYS.stretch;
      fx -= dx / d * over * PHYS.yank; fy -= dy / d * over * PHYS.yank;
      const P = n.parent !== "head" ? live[n.parent] : null;
      if (P && !(drag && drag.id === n.parent)) { P.vx += dx / d * over * PHYS.yank * .25 * dt; P.vy += dy / d * over * PHYS.yank * .25 * dt; }
    }
    L.vx += fx * dt; L.vy += fy * dt;
    const damp = Math.exp(-PHYS.damping * dt);
    L.vx *= damp; L.vy *= damp;
  });

  // Overlapping bubbles (and the head) push each other apart.
  const all = nodes.map((n) => live[n.id]).filter(Boolean);
  for (let i = 0; i < all.length; i++) {
    const A = all[i];
    for (let j = i + 1; j < all.length; j++) { pushApart(A, all[j], dt); }
    pushApart(A, { x: head.x, y: head.y, w: 150, h: 130, fixed: true }, dt);
  }

  all.forEach((L) => { if (!(drag && live[drag.id] === L)) { L.x += L.vx * dt; L.y += L.vy * dt; } });
  place(now);
  raf = requestAnimationFrame(tick);
}

// Pushes two bubbles apart if their boxes overlap (treated as ellipses, roughly).
function pushApart(A, B, dt) {
  const dx = B.x - A.x, dy = B.y - A.y;
  const minX = (A.w + B.w) / 2 + 8, minY = (A.h + B.h) / 2 + 8;
  const ox = minX - Math.abs(dx), oy = minY - Math.abs(dy);
  if (ox <= 0 || oy <= 0) { return; }
  // Push along whichever way is the shorter way out.
  const held = (L) => drag && live[drag.id] === L;
  let px = 0, py = 0;
  if (ox / minX < oy / minY) { px = (dx < 0 ? -1 : 1) * ox; } else { py = (dy < 0 ? -1 : 1) * oy; }
  const f = PHYS.push * dt;
  if (!B.fixed && !held(B)) { B.vx += px * f; B.vy += py * f; }
  if (!held(A)) { A.vx -= px * f * (B.fixed ? 2 : 1); A.vy -= py * f * (B.fixed ? 2 : 1); }
}

function start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

/* ------------------------------------------------------------ dragging */
function startDrag(e, id) {
  if (e.button !== undefined && e.button !== 0) { return; }
  e.preventDefault(); e.stopPropagation();
  const p = toWorld(e), L = live[id];
  drag = { id, ox: p.x - L.x, oy: p.y - L.y, sx: e.clientX, sy: e.clientY, moved: false, lx: p.x, ly: p.y, lt: performance.now() };
  stage.setPointerCapture && stage.setPointerCapture(e.pointerId);
  stage.classList.add("is-dragging");
  L.el.focus({ preventScroll: true });
}

function startPan(e) {
  if (e.target !== stage && e.target !== world && e.target !== lines && !e.target.closest("#mp-mind-head")) { return; }
  if (e.button !== undefined && e.button !== 0) { return; }
  drag = { id: "pan", sx: e.clientX, sy: e.clientY, px: view.px, py: view.py, moved: false };
  stage.setPointerCapture && stage.setPointerCapture(e.pointerId);
  stage.classList.add("is-panning");
}

function moveDrag(e) {
  if (!drag) { return; }
  if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) { drag.moved = true; }
  if (drag.id === "pan") { view.px = drag.px + e.clientX - drag.sx; view.py = drag.py + e.clientY - drag.sy; place(performance.now()); return; }
  const L = live[drag.id]; if (!L) { return; }
  const p = toWorld(e), now = performance.now(), dt = Math.max(.008, (now - drag.lt) / 1000);
  // Remember how fast you were moving it, so letting go mid-swing throws it a little.
  L.vx = (p.x - drag.lx) / dt * .6; L.vy = (p.y - drag.ly) / dt * .6;
  drag.lx = p.x; drag.ly = p.y; drag.lt = now;
  L.x = p.x - drag.ox; L.y = p.y - drag.oy;
}

function endDrag() {
  if (!drag) { return; }
  const d = drag; drag = null;
  stage.classList.remove("is-dragging", "is-panning");
  if (d.id === "pan") { if (!d.moved) { select(null); } return; }
  if (!d.moved) { tapped(d.id); return; }
  // Let go: this is where it floats from now on (string length kept sensible).
  const n = nodeById(d.id), L = live[d.id]; if (!n || !L) { return; }
  const pp = parentPos(n);
  let ax = L.x - pp.x, ay = L.y - pp.y;
  const len = Math.hypot(ax, ay) || 1, min = n.kind === "main" ? 150 : 90, max = n.kind === "main" ? 520 : 300;
  const want = Math.max(min, Math.min(max, len));
  n.ax = Math.round(ax / len * want); n.ay = Math.round(ay / len * want);
  save();
}

// Arrow keys move the selected bubble 20 px (Shift = 60 px).
function nudge(e, id) {
  const step = e.shiftKey ? 60 : 20;
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!dir) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tapped(id); } return; }
  e.preventDefault();
  const n = nodeById(id); if (!n) { return; }
  n.ax += dir[0] * step; n.ay += dir[1] * step;
  save();
}

/* ------------------------------------------------------------ selecting + the bottom bar */
function tapped(id) {
  if (connectFrom) {
    if (id !== connectFrom) { toggleLink(connectFrom, id); }
    connectFrom = null;
    select(id);
    return;
  }
  select(selected === id ? null : id);
}

function select(id) { selected = id; confirmDelete = false; renderMind(); }

let confirmDelete = false;
function renderBar() {
  if (!bar) { return; }
  const n = selected ? nodeById(selected) : null;
  bar.hidden = !n && !connectFrom;
  bar.replaceChildren();
  if (connectFrom) {
    bar.append(el("span", "mp-mind-bar-text", "Tap another bubble to connect it (or the same pair again to remove the line)."));
    bar.append(btn("Cancel", () => { connectFrom = null; renderMind(); }));
    return;
  }
  if (!n) { return; }
  if (confirmDelete) {
    const sides = n.kind === "main" ? kids(n.id).length : 0;
    bar.append(el("span", "mp-mind-bar-text", "Delete “" + n.text + "”" + (sides ? " and its " + sides + " side thought" + (sides > 1 ? "s" : "") : "") + "?"));
    bar.append(btn("Delete", () => removeNode(n.id), "mp-btn-primary"));
    bar.append(btn("Keep it", () => { confirmDelete = false; renderBar(); }));
    return;
  }
  bar.append(el("span", "mp-mind-bar-text", "“" + n.text + "”"));
  bar.append(btn("✎ Edit", () => openPop("edit", n)));
  if (n.kind === "main") { bar.append(btn("+ Side thought", () => openPop("side", n))); }
  bar.append(btn("🔗 Connect", () => { connectFrom = n.id; renderMind(); }));
  bar.append(btn("🗑 Delete", () => { confirmDelete = true; renderBar(); }));
  bar.append(btn("✕", () => select(null), "", "Close"));
}

function btn(text, fn, cls, label) {
  const b = el("button", "mp-btn" + (cls ? " " + cls : ""), text);
  b.type = "button";
  if (label) { b.setAttribute("aria-label", label); }
  b.addEventListener("click", fn);
  return b;
}

/* ------------------------------------------------------------ changes */
function toggleLink(a, b) {
  const links = mind().links;
  const i = links.findIndex((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a));
  if (i >= 0) { links.splice(i, 1); toast("Line removed."); } else { links.push({ id: uid(), a, b }); toast("Connected!"); }
  save();
}

function removeNode(id) {
  const gone = {};
  gone[id] = true;
  kids(id).forEach((k) => { gone[k.id] = true; });
  const m = mind();
  m.nodes = m.nodes.filter((n) => !gone[n.id]);
  m.links = m.links.filter((k) => !gone[k.a] && !gone[k.b]);
  selected = null; confirmDelete = false;
  save();
  renderMind();
}

// Picks a free-ish direction for a new bubble: spread around the parent, away from the head.
function newSpot(parentId) {
  if (parentId === "head") {
    const count = mind().nodes.filter((n) => n.kind === "main").length;
    // Fill around the head: up-left, up-right, left, right, down-left, down-right, then again further out.
    const angles = [-130, -50, 180, 0, 140, 40, -90, 90];
    const a = angles[count % angles.length] * Math.PI / 180, r = 230 + Math.floor(count / angles.length) * 90;
    // On a tall, narrow screen (phones) spread up and down more than sideways.
    const narrow = stage && stage.clientWidth < 520;
    return { ax: Math.round(Math.cos(a) * r * (narrow ? .55 : 1)), ay: Math.round(Math.sin(a) * r * (narrow ? 1.25 : .8)) };
  }
  const p = nodeById(parentId);
  const out = Math.atan2(p.ay, p.ax);                // keep going away from the head
  const i = kids(parentId).length;
  const a = out + (i % 2 ? 1 : -1) * (0.45 + Math.floor(i / 2) * .45) * (i ? 1 : 0);
  const narrow = stage && stage.clientWidth < 520;
  return { ax: Math.round(Math.cos(a) * (narrow ? 90 : 130)), ay: Math.round(Math.sin(a) * (narrow ? 120 : 110)) };
}

/* ------------------------------------------------------------ add / edit pop-up */
const pop = { mode: null, node: null, color: MIND_COLORS[0] };

function openPop(mode, node) {
  if (mind().nodes.length >= MAX_NODES && mode !== "edit") { toast("That's a lot of thoughts! (" + MAX_NODES + " is the limit.)", "warn"); return; }
  pop.mode = mode; pop.node = node || null;
  const editing = mode === "edit";
  const isMain = mode === "main" || (editing && node.kind === "main");
  $("mp-mind-pop-title").textContent = editing ? "Edit thought" : isMain ? "New main thought" : "New side thought";
  $("mp-mind-text").value = editing ? node.text : "";
  $("mp-mind-text").placeholder = isMain ? "e.g. Business ideas" : "e.g. Etsy shop";
  // Main thoughts pick a color; side thoughts can keep their main thought's (lighter) color.
  pop.color = editing ? (node.color || "") : isMain ? MIND_COLORS[mind().nodes.filter((n) => n.kind === "main").length % MIND_COLORS.length] : "";
  drawSwatches(isMain);
  $("mp-mind-pop").hidden = false;
  setTimeout(() => $("mp-mind-text").focus(), 30);
}

function drawSwatches(isMain) {
  const row = $("mp-mind-colors");
  row.replaceChildren();
  if (!isMain) {
    const same = btn("Same as main", () => { pop.color = ""; drawSwatches(false); }, "mp-mind-same");
    same.setAttribute("aria-pressed", pop.color ? "false" : "true");
    row.append(same);
  }
  MIND_COLORS.forEach((hex) => {
    const b = el("button", "mp-swatch");
    b.type = "button";
    b.style.background = hex;
    b.setAttribute("aria-label", "Color " + hex);
    b.setAttribute("aria-pressed", (pop.color || (isMain ? MIND_COLORS[0] : "")) === hex ? "true" : "false");
    b.addEventListener("click", () => { pop.color = hex; drawSwatches(isMain); });
    row.append(b);
  });
}

function closePop() { $("mp-mind-pop").hidden = true; pop.mode = null; }

function savePop() {
  const text = $("mp-mind-text").value.trim().slice(0, 80);
  if (!text) { $("mp-mind-text").focus(); return; }
  if (pop.mode === "edit") {
    pop.node.text = text;
    pop.node.color = pop.node.kind === "main" ? (pop.color || MIND_COLORS[0]) : pop.color;
  } else {
    const parent = pop.mode === "main" ? "head" : pop.node.id;
    const spot = newSpot(parent);
    const n = { id: uid(), text, color: pop.mode === "main" ? (pop.color || MIND_COLORS[0]) : pop.color,
      kind: pop.mode === "main" ? "main" : "side", parent, ax: spot.ax, ay: spot.ay };
    mind().nodes.push(n);
    selected = n.id;
  }
  closePop();
  save();
  renderMind();
}

/* ------------------------------------------------------------ wiring (once, at start-up) */
export function wireMind() {
  wireDraw();
  document.querySelectorAll("[data-mindtab]").forEach((b) => b.addEventListener("click", () => pickTab(b.getAttribute("data-mindtab"))));
  stage = $("mp-mind-stage");
  $("mp-mind-add").addEventListener("click", () => openPop("main"));
  $("mp-mind-center").addEventListener("click", () => { view.px = 0; view.py = 0; place(performance.now()); });
  $("mp-mind-pop-save").addEventListener("click", savePop);
  $("mp-mind-pop-cancel").addEventListener("click", closePop);
  $("mp-mind-text").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); savePop(); } if (e.key === "Escape") { closePop(); } });
  $("mp-mind-pop").addEventListener("pointerdown", (e) => { if (e.target === $("mp-mind-pop")) { closePop(); } });
  stage.addEventListener("pointerdown", startPan);
  stage.addEventListener("pointermove", moveDrag);
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  // Pause the animation while the app is in the background; resize = refit.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && shown) { start(); } });
  window.addEventListener("resize", () => { if (shown) { fitZoom(); place(performance.now()); } });
  // Your head changes when you edit your character.
  document.addEventListener("mp:avatar", () => { if (shown) { drawHead(); } });
}

// Called when you leave the Mind Map screen.
export function hideMind() { shown = false; stop(); closePop(); hideDraw(); }

// True while you're holding a bubble or typing a thought (sync waits before redrawing).
export function mindBusy() { return !!drag || (pop.mode !== null); }
