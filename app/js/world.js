/* =====================================================================
   world.js — your pixel world, shown between the login screen and the planner.

   Three "scenes" live in <section id="mp-world"> (index.html), one at a time:
     maker  = the character creator. Opens by itself the first time (no character
              saved yet), or from ✎ Character / Settings › Edit my character.
     yard   = outside your house. You walk left and right (arrow keys / A D, the
              ◀ ▶ buttons, or tap the grass). The door takes you inside, the
              "MyPlanner" sign takes you into the planner, and "Homie Hangs" is
              greyed out ("Coming soon!").
     inside = inside your (still empty) house, with a door back outside.

   main.js calls startWorld() each time you get past the login screen, and gives
   initWorld() a function to run when you leave the world for the planner.
   The character itself is drawn by avatar.js; the little one that walks around in
   the planner is minime.js.
   ===================================================================== */

import { app, $, el } from "./utils.js";
import { state, save, flush } from "./store.js";
import { OPTIONS, PARTS, avatarSVG, defaultAvatar, randomAvatar, normalizeAvatar } from "./avatar.js";
import { afterSync } from "./sync.js";

let onLeave = () => {};   // main.js: what to do once you're in the planner
let scene = null;         // "wait" | "maker" | "yard" | "inside" | null (world closed)
let draft = null;         // the character being edited in the creator (a copy until you save)
let makerTab = "Body";    // which tab of the creator is showing
let makerFrom = "first";  // where the creator was opened from: "first" | "yard" | "planner"
let openToken = 0;        // bumps on every open/close, so a slow "wait for the cloud" can't open a stale scene
let drawn = false;        // the yard's art is drawn once, the first time it's needed

/* ------------------------------------------------------------ you, walking around
   x = your left edge in px from the left of the screen. The loop below moves you
   toward `target` (a click) or while an arrow key / ◀ ▶ is held. */
const me = { x: 0, target: null, then: null, held: 0, facing: 1, last: 0, raf: 0, idle: 0 };
const SPEED = 220;   // pixels per second (a run is faster, see walkTo)

/* ------------------------------------------------------------ small helpers */
const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const meEl = () => $("mp-me");
const meWidth = () => meEl().offsetWidth || 96;
const worldWidth = () => $("mp-world").clientWidth || window.innerWidth;

// While the world is open, the planner behind it can't be reached by keyboard or screen reader.
function lockBehind(on) {
  Array.from(app.children).forEach((child) => {
    if (child.id === "mp-world" || child.id === "mp-login" || child.id === "mp-toasts" || child.tagName === "svg") { return; }
    child.inert = on;
  });
  app.classList.toggle("is-in-world", on);
  document.body.classList.toggle("mp-noscroll", on);
}

// Shows one scene (or the plain sky while waiting) and hides the others.
function setScene(name) {
  scene = name;
  const w = $("mp-world");
  w.setAttribute("data-scene", name);
  $("mp-maker").hidden = name !== "maker";
  $("mp-yard").hidden = name !== "yard";
  $("mp-inside").hidden = name !== "inside";
  const walking = name === "yard" || name === "inside";
  meEl().hidden = !walking;
  $("mp-world-hud").hidden = !walking;
  $("mp-world-hint").hidden = !walking;
  $("mp-world-pad").hidden = !walking;
  $("mp-world-where").textContent = name === "inside" ? "INSIDE YOUR HOME" : "HOME SWEET HOME";
  $("mp-world-hint").textContent = name === "inside"
    ? "Arrow keys or tap the floor to walk. The door on the left goes back outside."
    : "Arrow keys or tap the grass to walk. Click the door to go inside!";
  if (walking) { startLoop(); } else { stopLoop(); }
}

function openOverlay() {
  const w = $("mp-world");
  w.classList.remove("is-leaving");
  w.hidden = false;
  lockBehind(true);
}

// Closes the world. animate = the "iris wipe" (same as the login screen's).
function closeWorld(animate) {
  openToken++;
  stopLoop();
  scene = null;
  const w = $("mp-world");
  lockBehind(false);
  if (!animate || reduced()) { w.hidden = true; return; }
  w.classList.add("is-leaving");
  setTimeout(() => { if (scene === null) { w.hidden = true; w.classList.remove("is-leaving"); } }, 750);
}

/* ------------------------------------------------------------ start / leave */

// main.js calls this every time you get past the login screen.
//   isNew = this account was JUST created on the login screen (NEW PLAYER).
//   New account with no character → the creator.
//   Existing account with no character (made before characters existed) → no creator: it
//     quietly gets the starter character, which you can change in Settings › Edit my character.
//   Then: "Start at my pixel home" on → the yard.   Off → straight to the planner.
export async function startWorld(isNew) {
  const token = ++openToken;
  if (!state.data.avatar) {
    // First check the cloud (5 s at most): on a new phone your character may already be there.
    if (isNew || state.data.homeStart) { openOverlay(); setScene("wait"); }
    await afterSync(5000);
    if (token !== openToken) { return; }   // signed out (or something else opened) meanwhile
  }
  if (!state.data.avatar) {
    if (isNew) { openMaker("first"); return; }
    state.data.avatar = defaultAvatar();
    save();
    document.dispatchEvent(new CustomEvent("mp:avatar"));
  }
  if (!state.data.homeStart) { closeWorld(false); onLeave(false); return; }
  goHome();
}

// Opens the yard (also the 🏠 button in the planner's header).
export function goHome() {
  if (!state.data.avatar) { openMaker("first"); return; }
  openToken++;
  openOverlay();
  drawYard();
  dressMe();
  setScene("yard");
  // Start on the path in front of the door, a little to the left of it.
  placeMe(doorX() - meWidth() * 1.2);
  emote("♥", 1400);
}

// Into the planner: you shrink and the world wipes away; minime.js takes over in the header.
function leaveToPlanner() {
  const m = meEl();
  m.classList.add("is-shrinking");
  setTimeout(() => {
    m.classList.remove("is-shrinking");
    closeWorld(true);
    onLeave(true);
  }, reduced() ? 0 : 520);
}

/* ------------------------------------------------------------ the creator */
export function openMaker(from) {
  openToken++;
  makerFrom = from || "first";
  draft = normalizeAvatar(state.data.avatar) || defaultAvatar();
  openOverlay();
  setScene("maker");
  const first = !state.data.avatar;
  $("mp-maker-cancel").hidden = first;   // the very first time you have to make one
  $("mp-maker-save").lastChild.textContent = makerFrom === "planner" ? " SAVE" : " SAVE & GO HOME";
  buildTabs();
  renderMaker();
  $("mp-maker-save").focus({ preventScroll: true });
}

function buildTabs() {
  const tabs = $("mp-maker-tabs");
  tabs.textContent = "";
  const names = [];
  PARTS.forEach((p) => { if (names.indexOf(p.tab) < 0) { names.push(p.tab); } });
  names.forEach((name) => {
    const b = el("button", "mp-maker-tab", name);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(name === makerTab));
    b.classList.toggle("is-active", name === makerTab);
    b.addEventListener("click", () => { makerTab = name; buildTabs(); renderMaker(); });
    tabs.append(b);
  });
}

// Changes one part of the draft by `step` (−1 / +1), wrapping around the list.
function stepPart(key, step) {
  const n = OPTIONS[key].length;
  draft[key] = (draft[key] + step + n) % n;
  renderMaker();
}

// Draws the preview and the rows of choices for the current tab.
function renderMaker() {
  const pv = $("mp-maker-preview");
  pv.textContent = "";
  pv.append(avatarSVG(draft, { cls: "is-idle" }));

  const rows = $("mp-maker-rows");
  rows.textContent = "";
  PARTS.filter((p) => p.tab === makerTab).forEach((part) => {
    const row = el("div", "mp-maker-row");
    row.append(el("span", "mp-maker-label", part.label));
    const list = OPTIONS[part.key];
    if (part.kind === "pick") {
      // ◀  Side part  4/12  ▶
      const prev = el("button", "mp-px-btn mp-maker-arrow", "◀");
      const next = el("button", "mp-px-btn mp-maker-arrow", "▶");
      prev.type = next.type = "button";
      prev.setAttribute("aria-label", "Previous " + part.label.toLowerCase());
      next.setAttribute("aria-label", "Next " + part.label.toLowerCase());
      prev.addEventListener("click", () => { stepPart(part.key, -1); focusRow(part.key, "prev"); });
      next.addEventListener("click", () => { stepPart(part.key, 1); focusRow(part.key, "next"); });
      prev.dataset.part = part.key; prev.dataset.which = "prev";
      next.dataset.part = part.key; next.dataset.which = "next";
      const name = el("span", "mp-maker-value", list[draft[part.key]].name);
      name.setAttribute("aria-live", "polite");
      const count = el("span", "mp-maker-count", (draft[part.key] + 1) + "/" + list.length);
      const pick = el("div", "mp-maker-pick");
      pick.append(prev, name, count, next);
      row.append(pick);
    } else {
      // A row of color squares (like radio buttons).
      const sw = el("div", "mp-maker-swatches");
      sw.setAttribute("role", "radiogroup");
      sw.setAttribute("aria-label", part.label);
      list.forEach((opt, i) => {
        const b = el("button", "mp-maker-swatch");
        b.type = "button";
        b.style.background = opt.color;
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(i === draft[part.key]));
        b.setAttribute("aria-label", part.label + " " + (i + 1));
        b.classList.toggle("is-on", i === draft[part.key]);
        b.dataset.part = part.key; b.dataset.which = String(i);
        b.addEventListener("click", () => { draft[part.key] = i; renderMaker(); focusRow(part.key, String(i)); });
        sw.append(b);
      });
      row.append(sw);
    }
    rows.append(row);
  });
}

// After a redraw, put the keyboard focus back on the button you just pressed.
function focusRow(key, which) {
  const b = $("mp-maker-rows").querySelector('[data-part="' + key + '"][data-which="' + which + '"]');
  if (b) { b.focus({ preventScroll: true }); }
}

function saveMaker() {
  const first = !state.data.avatar;
  state.data.avatar = normalizeAvatar(draft);
  save();
  flush();   // write it now (and it syncs up shortly after)
  document.dispatchEvent(new CustomEvent("mp:avatar"));
  if (makerFrom === "planner") { closeWorld(true); onLeave(false); return; }
  goHome();
  if (first) { emote("★", 1800); }
}

function cancelMaker() {
  if (makerFrom === "planner") { closeWorld(true); onLeave(false); return; }
  goHome();
}

/* ------------------------------------------------------------ drawing the yard
   Pixel art as SVG rects. R(x, y, w, h, color) is a tiny helper that writes one rect. */
const R = (x, y, w, h, c) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>';
const svgWrap = (w, h, inner, cls) => '<svg class="' + (cls || "") + '" viewBox="0 0 ' + w + " " + h + '" shape-rendering="crispEdges" preserveAspectRatio="xMidYMax meet">' + inner + "</svg>";

// The house: 112 x 64. The house itself is x 16-96, with a bush on each side.
// The door is at x 51-61, y 46-64 (the door button in index.html sits exactly on top of it; see style.css).
function houseSVG() {
  let s = "";
  const brick = "#b8352a", mortar = "#7c2218", brickLight = "#d14a3b";
  // Chimney (behind the roof)
  s += R(76, 6, 7, 16, brick) + R(75, 4, 9, 3, mortar);
  for (let y = 8; y < 22; y += 3) { s += R(76, y, 7, 1, mortar); }
  // Roof: rows of red bricks, wider as they go down (a stepped triangle).
  for (let r = 0; r < 11; r++) {
    const y = 4 + r * 3;
    const half = Math.min(38, 5 + r * 3.4);
    const x0 = Math.round(56 - half), x1 = Math.round(56 + half);
    s += R(x0, y, x1 - x0, 3, brick) + R(x0, y + 2, x1 - x0, 1, mortar);
    // the gaps between bricks, shifted every other row like a real brick wall
    for (let x = x0 + (r % 2 ? 2 : 5); x < x1 - 1; x += 6) { s += R(x, y, 1, 2, mortar); }
    s += R(x0, y, 2, 2, brickLight);   // a little light on the left edge
  }
  s += R(14, 37, 84, 2, mortar);       // the roof's bottom edge (eave)
  // Walls: plain tan, a slightly darker band at the bottom.
  s += R(18, 39, 76, 25, "#e9d3a4") + R(18, 39, 76, 1, "#cdb27c") + R(18, 61, 76, 3, "#c9ab72");
  s += R(18, 39, 1, 25, "#d8bd88") + R(93, 39, 1, 25, "#d8bd88");
  // Windows (white frame, blue glass, cross bars)
  [[26, 44], [72, 44]].forEach(([x, y]) => {
    s += R(x - 1, y - 1, 16, 12, "#fffaf0") + R(x, y, 14, 10, "#bfe3ff") + R(x, y, 5, 3, "#e8f5ff");
    s += R(x + 6, y, 2, 10, "#fffaf0") + R(x, y + 4, 14, 2, "#fffaf0") + R(x - 2, y + 10, 18, 2, "#cdb27c");
  });
  // Door (with its frame, a little window and a gold knob)
  s += R(50, 45, 12, 19, "#5e3a17") + R(51, 46, 10, 18, "#8a5a2b") + R(52, 47, 8, 1, "#a8703a");
  s += R(53, 49, 6, 4, "#bfe3ff") + R(55, 49, 1, 4, "#8a5a2b");
  s += R(52, 55, 3, 7, "#7a4c22") + R(57, 55, 3, 7, "#7a4c22") + R(58, 57, 2, 2, "#ffc93c");
  s += R(48, 63, 16, 1, "#9b8a6a");    // door step
  // Bushes on both sides (round-ish green blobs, a darker underside)
  [[0, 50], [96, 50]].forEach(([x, y]) => {
    s += R(x + 3, y, 10, 2, "#3fb55a") + R(x + 1, y + 2, 14, 10, "#2f9e4a") + R(x, y + 4, 16, 8, "#2f9e4a");
    s += R(x + 4, y + 2, 3, 2, "#6ad17f") + R(x + 1, y + 10, 14, 2, "#1f7a3a");
  });
  return svgWrap(112, 64, s, "mp-house-svg");
}

// The empty garden bed: brown soil with furrows and two little stakes. 48 x 12.
function gardenSVG() {
  let s = R(0, 3, 48, 9, "#7a4f2a") + R(1, 2, 46, 1, "#8d5f34");
  for (let y = 5; y < 12; y += 3) { s += R(2, y, 44, 1, "#5b3a1e"); }
  s += R(6, 0, 1, 5, "#c9a66b") + R(41, 0, 1, 5, "#c9a66b");
  return svgWrap(48, 12, s, "");
}

// A pixel sun: a yellow disk with an orange rim, and rays that turn (style.css).
function sunSVG() {
  let rays = "";
  for (let i = 0; i < 8; i++) { rays += '<rect x="15" y="0" width="2" height="6" fill="#ffd54a" transform="rotate(' + (i * 45) + ' 16 16)"/>'; }
  const disk = R(10, 7, 12, 18, "#ffc93c") + R(7, 10, 18, 12, "#ffc93c") + R(9, 9, 14, 14, "#ffc93c") + R(11, 10, 4, 3, "#fff1a8");
  return '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><g class="mp-sun-rays">' + rays + "</g>" + disk + "</svg>";
}

// A bird: two frames (wings up / wings down) that style.css flips between.
function birdHTML(i) {
  const up = R(0, 1, 2, 1, "#1b1f3b") + R(2, 2, 2, 1, "#1b1f3b") + R(4, 1, 2, 1, "#1b1f3b") + R(1, 0, 1, 1, "#1b1f3b") + R(4, 0, 1, 1, "#1b1f3b");
  const down = R(0, 1, 2, 1, "#1b1f3b") + R(2, 2, 2, 1, "#1b1f3b") + R(4, 1, 2, 1, "#1b1f3b") + R(0, 2, 1, 1, "#1b1f3b") + R(5, 2, 1, 1, "#1b1f3b");
  return '<div class="mp-bird b' + i + '"><svg viewBox="0 0 6 4" shape-rendering="crispEdges"><g class="w-up">' + up + '</g><g class="w-down">' + down + "</g></svg></div>";
}

function drawYard() {
  if (drawn) { return; }
  drawn = true;
  $("mp-house-art").innerHTML = houseSVG();
  $("mp-yard-garden").innerHTML = gardenSVG();
  $("mp-yard-sun").innerHTML = sunSVG();
  $("mp-yard-birds").innerHTML = [1, 2, 3].map(birdHTML).join("");
}

// Puts your character's picture into the walking element (after a save, too).
function dressMe() {
  const art = $("mp-me-art");
  art.textContent = "";
  art.append(avatarSVG(state.data.avatar));
}

/* ------------------------------------------------------------ walking */
function placeMe(x) {
  me.x = Math.max(0, Math.min(worldWidth() - meWidth(), x));
  me.target = null; me.then = null;
  meEl().style.left = Math.round(me.x) + "px";
}

// Where the door is (the middle of it, in px from the left of the screen).
function doorX() {
  const id = scene === "inside" ? "mp-inside-exit" : "mp-house-door";
  const r = $(id).getBoundingClientRect();
  const w = $("mp-world").getBoundingClientRect();
  return r.left - w.left + r.width / 2;
}

// Walk so your middle ends up at `centerX`, then run `then` (e.g. go through the door).
function walkTo(centerX, then) {
  me.target = Math.max(0, Math.min(worldWidth() - meWidth(), centerX - meWidth() / 2));
  me.then = then || null;
  me.held = 0;
  if (reduced()) { placeMe(me.target + 0); if (then) { then(); } }
}

function startLoop() {
  if (me.raf) { return; }
  me.last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, (now - me.last) / 1000);
    me.last = now;
    let dir = 0;
    if (me.held) { dir = me.held; me.target = null; me.then = null; }
    else if (me.target !== null) {
      const gap = me.target - me.x;
      if (Math.abs(gap) < 3) {
        me.x = me.target; me.target = null;
        const then = me.then; me.then = null;
        if (then) { then(); }
      } else { dir = Math.sign(gap); }
    }
    if (dir) {
      // Far-away clicks make you run, so a walk never takes more than about a second.
      const far = me.target !== null ? Math.abs(me.target - me.x) : 0;
      const speed = Math.max(SPEED, far * 1.6);
      me.x = Math.max(0, Math.min(worldWidth() - meWidth(), me.x + dir * speed * dt));
      me.facing = dir;
      me.idle = 0;
    } else {
      me.idle += dt;
      // Stand still for a while and your character says something.
      if (me.idle > 9) { me.idle = 0; emote(["♪", "♥", "…", "★"][Math.floor(Math.random() * 4)], 1500); }
    }
    const m = meEl();
    m.style.left = Math.round(me.x) + "px";
    m.classList.toggle("is-walking", !!dir);
    m.classList.toggle("is-left", me.facing < 0);
    me.raf = requestAnimationFrame(tick);
  };
  me.raf = requestAnimationFrame(tick);
}

function stopLoop() {
  cancelAnimationFrame(me.raf);
  me.raf = 0;
  me.held = 0;
  const m = meEl();
  if (m) { m.classList.remove("is-walking"); }
}

// A little speech bubble over your head (♥, ★, ♪ …) for `ms` milliseconds.
function emote(text, ms) {
  const m = meEl();
  let b = m.querySelector(".mp-emote");
  if (!b) { b = el("span", "mp-emote"); m.append(b); }
  b.textContent = text;
  b.classList.remove("is-on");
  void b.offsetWidth;   // restart the pop animation
  b.classList.add("is-on");
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.remove("is-on"), ms || 1500);
}

/* ------------------------------------------------------------ going in and out of the house */
function enterHouse() {
  const m = meEl();
  m.classList.add("is-entering");
  setTimeout(() => {
    m.classList.remove("is-entering");
    setScene("inside");
    placeMe(doorX() + 20);
    emote("!", 1200);
  }, reduced() ? 0 : 380);
}

function exitHouse() {
  setScene("yard");
  placeMe(doorX() - meWidth() / 2);
  emote("♪", 1200);
}

/* ------------------------------------------------------------ wiring (once, at start-up) */
export function initWorld(leave) {
  onLeave = leave || onLeave;

  // Creator buttons
  $("mp-maker-random").addEventListener("click", () => { draft = randomAvatar(); renderMaker(); });
  $("mp-maker-reset").addEventListener("click", () => { draft = normalizeAvatar(state.data.avatar) || defaultAvatar(); renderMaker(); });
  $("mp-maker-save").addEventListener("click", saveMaker);
  $("mp-maker-cancel").addEventListener("click", cancelMaker);

  // The door, the exit, the signs
  $("mp-house-door").addEventListener("click", (e) => { e.stopPropagation(); walkTo(doorX(), enterHouse); });
  $("mp-inside-exit").addEventListener("click", (e) => { e.stopPropagation(); walkTo(doorX(), exitHouse); });
  $("mp-sign-planner").addEventListener("click", (e) => {
    e.stopPropagation();
    const r = $("mp-sign-planner").getBoundingClientRect();
    walkTo(r.left + r.width / 2, leaveToPlanner);
  });
  // "Homie Hangs" isn't built yet: hovering greys it out (CSS). A tap (phones can't hover)
  // does the same for 2 seconds, and your character looks puzzled.
  $("mp-sign-hangs").addEventListener("click", (e) => {
    e.stopPropagation();
    const s = $("mp-sign-hangs");
    s.classList.add("is-soon");
    clearTimeout(s._t);
    s._t = setTimeout(() => s.classList.remove("is-soon"), 2000);
    emote("?", 1400);
  });

  // Top bar: edit your character, or skip straight to the planner.
  $("mp-world-edit").addEventListener("click", () => openMaker("yard"));
  // scene is null once the world is already closing: a second tap during the wipe would
  // otherwise run onLeave twice (and pop up today's reminder toast twice).
  $("mp-world-skip").addEventListener("click", () => { if (scene === null) { return; } closeWorld(true); onLeave(true); });

  // Tap/click the ground to walk there (but not when the tap was on a button).
  ["mp-yard", "mp-inside"].forEach((id) => $(id).addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) { return; }
    const w = $("mp-world").getBoundingClientRect();
    walkTo(e.clientX - w.left);
  }));

  // The ◀ ▶ buttons walk while they're held down.
  [["mp-walk-left", -1], ["mp-walk-right", 1]].forEach(([id, dir]) => {
    const b = $(id);
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); me.held = dir; });
    ["pointerup", "pointerleave", "pointercancel"].forEach((t) => b.addEventListener(t, () => { if (me.held === dir) { me.held = 0; } }));
    b.addEventListener("click", (e) => e.preventDefault());
  });

  // Arrow keys / A and D walk (only while the yard or the inside is showing).
  document.addEventListener("keydown", (e) => {
    if (scene !== "yard" && scene !== "inside") { return; }
    if (e.target.closest && e.target.closest("input, textarea, select")) { return; }
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") { me.held = -1; e.preventDefault(); }
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") { me.held = 1; e.preventDefault(); }
  });
  document.addEventListener("keyup", (e) => {
    if (["ArrowLeft", "a", "A"].indexOf(e.key) >= 0 && me.held === -1) { me.held = 0; }
    if (["ArrowRight", "d", "D"].indexOf(e.key) >= 0 && me.held === 1) { me.held = 0; }
  });
  window.addEventListener("blur", () => { me.held = 0; });

  // Keep you on screen if the window gets narrower (or a phone rotates).
  window.addEventListener("resize", () => { if (scene === "yard" || scene === "inside") { placeMe(me.x); } });

  // Signed out: close the world (the login screen takes over).
  document.addEventListener("mp:signed-out", () => { if (scene !== null) { closeWorld(false); } });
  // A character that arrives from the cloud (another device) shows up here too.
  document.addEventListener("mp:avatar", () => { if (scene === "yard" || scene === "inside") { dressMe(); } });
}

// Is the world showing right now? (main.js and minime.js ask.)
export function worldOpen() { return scene !== null; }
