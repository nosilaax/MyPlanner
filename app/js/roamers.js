/* =====================================================================
   roamers.js — "character themes": little pixel characters wandering along
   the bottom of the screen, plus the theme's scenery.

   A character theme in themes.js has:
     roamers: [{ name, fx, dur, look?, prop?, kind? }]
       look = an avatar (the same numbers avatar.js uses) → drawn by avatarSVG
       kind = "fox" or "crane" → a little creature drawn below instead
       prop = "lantern" or "kite" → something they carry
       fx   = "fire" | "water" | "earth" | "air" | "ice" → their element effect (style.css)
       dur  = seconds for one trip across the screen (they walk there and back)
     decor: "elements" → paper lanterns along the top, far-away mountains, scroll-style
       headings and the four-element emblem in the Welcome card (all in style.css).
   The walking itself is CSS ("CHARACTER THEMES" in style.css). All designs are original.
   ===================================================================== */
import { app, el } from "./utils.js";
import { avatarSVG } from "./avatar.js";

let shownFor = null;   // which theme's characters are on screen now (+ whether the walkers are on)

const R = (x, y, w, h, c) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>';
const svg = (w, h, inner, cls) => '<svg class="' + (cls || "") + '" viewBox="0 0 ' + w + " " + h + '" shape-rendering="crispEdges">' + inner + "</svg>";

/* ------------------------------------------------------------ little creatures (pixel SVG) */
// A small spirit fox: orange coat, cream chest, a big two-tone tail with a glowing tip. 24 x 16.
function foxSVG() {
  const o = "#e8742a", d = "#b8521a", c = "#fff1dc", k = "#2b1d14";
  let s = "";
  s += R(0, 4, 3, 3, o) + R(1, 3, 3, 2, o) + R(2, 2, 4, 3, o) + R(3, 1, 2, 2, "#ffb347") + R(0, 6, 2, 2, "#ffd24a");   // tail (+ glowing tip)
  s += R(5, 6, 12, 5, o) + R(6, 10, 10, 1, d);                       // body
  s += R(14, 8, 3, 3, c);                                            // chest
  s += '<g class="leg-l">' + R(6, 11, 2, 4, d) + R(14, 11, 2, 4, d) + "</g>";
  s += '<g class="leg-r">' + R(9, 11, 2, 4, o) + R(17, 11, 2, 4, o) + "</g>";
  s += R(16, 3, 6, 6, o) + R(20, 6, 3, 2, c) + R(22, 6, 1, 1, k);    // head + snout + nose
  s += R(16, 1, 2, 2, o) + R(20, 1, 2, 2, o) + R(17, 2, 1, 1, "#ffb3a0") + R(21, 2, 1, 1, "#ffb3a0");  // ears
  s += R(19, 4, 1, 2, k);                                            // eye
  return svg(24, 16, s, "mp-fox");
}

// A folded paper crane, two frames (wings up / down) that style.css flips between. 18 x 12.
function craneSVG() {
  const w = "#fffaf0", sh = "#d9cdb4", r = "#d9481e";
  const body = R(4, 6, 10, 2, w) + R(2, 5, 3, 1, w) + R(0, 4, 2, 1, w) + R(14, 5, 3, 1, w) + R(17, 4, 1, 1, r) + R(5, 8, 8, 1, sh);
  const up = R(6, 1, 3, 5, w) + R(7, 0, 1, 1, w) + R(8, 2, 2, 4, sh);
  const down = R(6, 8, 3, 4, w) + R(8, 9, 2, 3, sh);
  return svg(18, 12, body + '<g class="w-up">' + up + '</g><g class="w-down">' + down + "</g>", "mp-crane");
}

// Things people carry
function propEl(prop) {
  if (prop === "lantern") {
    const s = R(3, 0, 1, 3, "#3b2f22") + R(1, 3, 5, 1, "#3b2f22") + R(0, 4, 7, 7, "#e0402a") + R(1, 5, 5, 5, "#ff7a3d") +
      R(2, 6, 3, 3, "#ffd24a") + R(0, 6, 7, 1, "#b8301f") + R(0, 9, 7, 1, "#b8301f") + R(1, 11, 5, 1, "#3b2f22") + R(3, 12, 1, 2, "#e7b43a");
    const e = el("div", "mp-prop is-lantern");
    e.innerHTML = svg(7, 14, s);
    return e;
  }
  if (prop === "kite") {
    // A diamond kite with a tail of bows, on a long string (the dashed line is CSS).
    const s = R(5, 0, 2, 1, "#d9481e") + R(3, 1, 6, 2, "#d9481e") + R(1, 3, 10, 2, "#e7b43a") + R(3, 5, 6, 2, "#1f7f8c") + R(5, 7, 2, 1, "#1f7f8c") +
      R(5, 1, 2, 7, "#3b2f22") + R(5, 8, 1, 2, "#3b2f22") + R(4, 10, 3, 1, "#d9481e") + R(6, 12, 1, 2, "#3b2f22") + R(5, 14, 3, 1, "#e7b43a");
    const e = el("div", "mp-prop is-kite");
    e.innerHTML = svg(12, 15, s) + '<i class="mp-kite-string"></i>';
    return e;
  }
  return null;
}

/* ------------------------------------------------------------ scenery */
function decorEl(kind) {
  if (kind !== "elements") { return null; }
  const d = el("div", "mp-decor is-elements");
  d.setAttribute("aria-hidden", "true");
  // Paper lanterns hanging from the top edge, swaying.
  // (They hang in the empty stretches of the header, either side of the screen tabs.)
  [19, 27, 64, 72].forEach((x, i) => {
    const l = el("div", "mp-lantern l" + (i + 1));
    l.style.left = x + "%";
    l.innerHTML = '<i class="mp-lantern-cord"></i>' + svg(9, 14,
      R(2, 0, 5, 1, "#3b2f22") + R(0, 1, 9, 10, i % 2 ? "#e7b43a" : "#e0402a") + R(1, 2, 7, 8, i % 2 ? "#ffd86b" : "#ff7a3d") +
      R(0, 4, 9, 1, "rgba(0,0,0,.18)") + R(0, 7, 9, 1, "rgba(0,0,0,.18)") + R(2, 11, 5, 1, "#3b2f22") + R(4, 12, 1, 2, "#d9481e"));
    d.append(l);
  });
  // Far-away mountains + mist along the bottom of the page.
  d.append(el("div", "mp-mountains"));
  return d;
}

// The four-element emblem in the corner of the Welcome card (flame, drop, mountain, swirl).
function emblemEl() {
  const e = el("div", "mp-emblem");
  e.setAttribute("aria-hidden", "true");
  const flame = R(3, 0, 1, 1, "#d9481e") + R(2, 1, 3, 2, "#d9481e") + R(1, 3, 5, 3, "#d9481e") + R(2, 4, 3, 2, "#e7b43a") + R(3, 5, 1, 1, "#fff1a8");
  const drop = R(3, 0, 1, 1, "#1f7f8c") + R(2, 1, 3, 2, "#1f7f8c") + R(1, 3, 5, 3, "#1f7f8c") + R(2, 3, 1, 2, "#9fe0e8");
  const peak = R(3, 0, 1, 1, "#4f8a3a") + R(2, 1, 3, 2, "#4f8a3a") + R(1, 3, 5, 2, "#4f8a3a") + R(0, 5, 7, 1, "#4f8a3a") + R(3, 0, 1, 2, "#e8f0e0");
  const swirl = R(1, 1, 5, 1, "#7fb3cc") + R(5, 2, 1, 3, "#7fb3cc") + R(2, 5, 4, 1, "#7fb3cc") + R(2, 3, 1, 2, "#7fb3cc") + R(3, 3, 1, 1, "#7fb3cc");
  [flame, drop, peak, swirl].forEach((s, i) => { const b = el("span", "mp-emblem-" + i); b.innerHTML = svg(7, 6, s); e.append(b); });
  return e;
}

/* ------------------------------------------------------------ on / off */
// Puts the theme's characters and scenery on screen (or clears them for any other theme).
// showWalkers = false keeps the scenery but leaves out the characters (Settings switch).
export function setRoamers(themeId, theme, showWalkers = true) {
  const list = theme && theme.roamers;
  let host = app.querySelector(".mp-roamers");
  if (!list || !list.length) { clearAll(host); return; }
  const key = themeId + (showWalkers ? "+walkers" : "");
  if (shownFor === key) { return; }
  clearAll(host);
  if (!host) {
    host = el("div", "mp-roamers");
    host.setAttribute("aria-hidden", "true");
    app.append(host);
  }
  (showWalkers ? list : []).forEach((r, i) => {
    const walker = el("div", "mp-roamer is-" + r.fx + (r.kind ? " is-" + r.kind : ""));
    walker.title = r.name || "";
    walker.style.setProperty("--dur", r.dur + "s");
    // Negative delays start each one partway through its walk, so they're spread out from the start.
    walker.style.setProperty("--delay", (-r.dur * ((i * 0.31) % 1 + 0.05)).toFixed(1) + "s");
    const body = el("div", "mp-roamer-body");
    if (r.kind === "fox") { body.innerHTML = foxSVG(); }
    else if (r.kind === "crane") { body.innerHTML = craneSVG(); }
    else { body.append(avatarSVG(r.look)); }
    const prop = propEl(r.prop);
    if (prop) { body.append(prop); }
    walker.append(body);
    // 4 effect bits (each element animates them differently, see style.css)
    for (let n = 1; n <= 4; n++) { walker.append(el("span", "mp-fx f" + n)); }
    host.append(walker);
  });
  host.hidden = !showWalkers;
  // Scenery
  const decor = decorEl(theme.decor);
  if (decor) { app.prepend(decor); }
  if (theme.decor === "elements") {
    const hero = app.querySelector("#mp-view-home .mp-hero");
    if (hero) { hero.append(emblemEl()); }
  }
  shownFor = key;
}

function clearAll(host) {
  if (host) { host.hidden = true; host.textContent = ""; }
  app.querySelectorAll(".mp-decor, .mp-emblem").forEach((n) => n.remove());
  shownFor = null;
}
