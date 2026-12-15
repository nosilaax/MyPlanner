/* =====================================================================
   avatar.js — your pixel character: the list of choices, and the code
   that draws a character as a little SVG picture.

   A character is saved as state.data.avatar, an object of NUMBERS:
   each number picks one option from the lists below. For example
   { hair: 3, hairColor: 1, skin: 2, ... } = "Side part" hair, "Dark brown",
   skin tone #3. (Numbers keep the saved data tiny and easy to check.)

   THE GRID
   The character is drawn on a 24 x 34 "pixel" grid; each pixel is a
   1 x 1 <rect>. The SVG is then scaled up with crisp (not blurry) edges.

   CHIBI LOOK (2026-12-15, Ali: "head bigger than the body")
   The HEAD things (head, face, hair, hats) are still written in the
   small "head grid" below, but they're drawn 1.5x bigger by headPainter()
   (each rect is stretched around the middle and snapped to whole pixels).
   The BODY is short and drawn straight on the real grid.
   Head grid (what the hair/face/accessory numbers below use):
       y 0-5   top of hair / hats         y 6-7   brows   y 8-9 eyes
       y 4-13  head (x 7-16)              y 10    nose    y 11-12 mouth
   Real grid after the 1.5x stretch: head + hair = y 0-21, x about 5-20.
   Body on the real grid:
       y 21-26 shirt + arms (hands at y 26)
       y 24-25 pants waist / belt         y 26-30 legs
       y 31-32 shoes
   Things are drawn back to front: hair that hangs BEHIND the body,
   then body, head, face, front hair, and accessories on top.

   TO ADD AN OPTION: add an entry to the list in OPTIONS (name + what it
   draws) — the creator screen picks it up by itself.
   ===================================================================== */

/* ------------------------------------------------------------ colors */
export const SKIN = ["#ffe3cc", "#f9d0ae", "#efbb8c", "#dca372", "#c68642", "#a8693f", "#87532f", "#613a22", "#45291a"];
export const HAIR_COLORS = ["#1c1a1f", "#3f2a1d", "#6b4226", "#a8703a", "#e2b957", "#f4e6a6", "#c4512b", "#9aa0a8", "#ff7ac8", "#4f8cff", "#8e5cd9", "#2a9d4b"];
export const EYE_COLORS = ["#4a2c17", "#2f6fe4", "#2a9d4b", "#8a6a2c", "#6f7a86", "#7b3fa0"];
export const CLOTHES = ["#d62839", "#1d4ed8", "#ffc93c", "#2a9d4b", "#ff7ac8", "#8e5cd9", "#ff8a3d", "#2fb4c4", "#f4f1e8", "#2b2b33"];
export const PANTS = ["#2f4a8a", "#2b2b33", "#6b4226", "#7a8088", "#c9b28a", "#d62839"];

/* ------------------------------------------------------------ small helpers */
// Makes a color darker (amount 0..1). Used for shading the nose, outlines, etc.
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.min(255, Math.max(0, Math.round(c * (1 - amount))));
  return "#" + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((c) => c.toString(16).padStart(2, "0")).join("");
}

// A "painter": collects rects, then turns them into SVG text.
// p(x, y, w, h, color, cls) adds one rectangle. cls (optional) lets CSS animate a group (legs, arms).
function painter() {
  const parts = [];
  const p = (x, y, w, h, color, cls) => parts.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + color + '"' + (cls ? ' class="' + cls + '"' : "") + "/>");
  p.svg = () => parts.join("");
  return p;
}

// The head painter: same as p(), but takes HEAD-grid numbers and draws them 1.5x bigger.
// x is stretched around the middle (x 12), y from the top (y 0), and every edge is rounded
// to a whole pixel, so the bigger head is still crisp pixel art (like zooming a picture
// with "nearest neighbor"). Rects that round down to nothing are skipped.
const HEAD_ZOOM = 1.5;
function headPainter(p) {
  const X = (x) => Math.round(12 + (x - 12) * HEAD_ZOOM);
  const Y = (y) => Math.round(y * HEAD_ZOOM);
  return (x, y, w, h, color, cls) => {
    const x0 = X(x), x1 = X(x + w), y0 = Y(y), y1 = Y(y + h);
    if (x1 > x0 && y1 > y0) { p(x0, y0, x1 - x0, y1 - y0, color, cls); }
  };
}

// Where the body starts on the real grid (right under the big head's chin).
const BODY_TOP = 21;

/* ------------------------------------------------------------ the body shapes
   Each build says where the torso is (x = left edge, w = width) and how far
   apart the legs are. */
const BUILDS = [
  { name: "Regular", x: 7, w: 10, legs: [8, 13] },
  { name: "Slim",    x: 8, w: 8,  legs: [8, 13] },
  { name: "Broad",   x: 6, w: 12, legs: [7, 14] },
  { name: "Curvy",   x: 7, w: 10, legs: [7, 14], hips: true },
  { name: "Round",   x: 6, w: 12, legs: [8, 13], round: true },
  { name: "Petite",  x: 8, w: 8,  legs: [9, 12], short: true }
];

/* ------------------------------------------------------------ every option
   Each list entry: { name, draw(p, a, c) } where p = painter, a = the
   avatar's numbers, c = the colors worked out from them (see colorsOf). */
export const OPTIONS = {
  hair: [
    { name: "Bald" },
    { name: "Buzz cut", front: (p, c) => { p(7, 3, 10, 2, c.hair); p(7, 5, 1, 2, c.hair); p(16, 5, 1, 2, c.hair); } },
    { name: "Short", front: (p, c) => { p(7, 2, 10, 3, c.hair); p(6, 3, 1, 5, c.hair); p(17, 3, 1, 5, c.hair); p(7, 5, 2, 1, c.hair); p(11, 5, 3, 1, c.hair); p(16, 5, 1, 2, c.hair); } },
    { name: "Spiky", front: (p, c) => { p(7, 2, 10, 3, c.hair); p(8, 1, 1, 1, c.hair); p(11, 0, 1, 2, c.hair); p(14, 1, 1, 1, c.hair); p(6, 3, 1, 4, c.hair); p(17, 3, 1, 4, c.hair); p(7, 5, 1, 1, c.hair); p(9, 5, 2, 1, c.hair); p(13, 5, 2, 1, c.hair); p(16, 5, 1, 1, c.hair); } },
    { name: "Side part", front: (p, c) => { p(7, 2, 10, 3, c.hair); p(6, 3, 1, 5, c.hair); p(17, 3, 1, 5, c.hair); p(7, 5, 6, 1, c.hair); p(7, 6, 3, 1, c.hair); p(16, 5, 1, 2, c.hair); p(13, 2, 1, 1, shade(c.hair, .3)); } },
    { name: "Bob", back: (p, c) => { p(5, 5, 3, 8, c.hair); p(16, 5, 3, 8, c.hair); },
      front: (p, c) => { p(6, 2, 12, 3, c.hair); p(6, 5, 2, 7, c.hair); p(16, 5, 2, 7, c.hair); p(8, 5, 8, 1, c.hair); } },
    { name: "Long", back: (p, c) => { p(5, 5, 3, 15, c.hair); p(16, 5, 3, 15, c.hair); },
      front: (p, c) => { p(6, 2, 12, 3, c.hair); p(6, 5, 2, 9, c.hair); p(16, 5, 2, 9, c.hair); p(8, 5, 3, 1, c.hair); p(13, 5, 3, 1, c.hair); } },
    { name: "Ponytail", back: (p, c) => { p(17, 5, 3, 3, c.hair); p(18, 8, 2, 8, c.hair); p(18, 16, 1, 2, c.hair); },
      front: (p, c) => { p(7, 2, 10, 3, c.hair); p(6, 3, 1, 5, c.hair); p(17, 3, 1, 3, c.hair); p(7, 5, 10, 1, c.hair); p(17, 5, 1, 1, "#d62839"); } },
    { name: "Bun", front: (p, c) => { p(10, 0, 4, 2, c.hair); p(7, 2, 10, 3, c.hair); p(6, 3, 1, 4, c.hair); p(17, 3, 1, 4, c.hair); p(7, 5, 10, 1, c.hair); } },
    { name: "Curly", front: (p, c) => { p(6, 1, 12, 4, c.hair); p(5, 2, 1, 8, c.hair); p(18, 2, 1, 8, c.hair); p(6, 5, 1, 6, c.hair); p(17, 5, 1, 6, c.hair); p(7, 5, 2, 1, c.hair); p(10, 5, 2, 1, c.hair); p(13, 5, 2, 1, c.hair); p(16, 5, 1, 1, c.hair); p(7, 0, 2, 1, c.hair); p(11, 0, 2, 1, c.hair); p(15, 0, 2, 1, c.hair); p(4, 4, 1, 3, c.hair); p(19, 4, 1, 3, c.hair); } },
    { name: "Pigtails", back: (p, c) => { p(3, 6, 3, 8, c.hair); p(18, 6, 3, 8, c.hair); p(4, 14, 2, 2, c.hair); p(18, 14, 2, 2, c.hair); },
      front: (p, c) => { p(7, 2, 10, 3, c.hair); p(6, 3, 1, 4, c.hair); p(17, 3, 1, 4, c.hair); p(7, 5, 10, 1, c.hair); p(5, 6, 1, 1, "#ff7ac8"); p(18, 6, 1, 1, "#ff7ac8"); } },
    { name: "Mohawk", front: (p, c) => { p(10, 0, 4, 5, c.hair); p(11, 5, 2, 1, c.hair); p(7, 4, 3, 1, shade(c.skin, .15)); p(14, 4, 3, 1, shade(c.skin, .15)); } }
  ],
  eyes: [
    { name: "Dots", draw: (p, c) => { p(10, 8, 1, 2, c.dark); p(13, 8, 1, 2, c.dark); } },
    { name: "Round", draw: (p, c) => { p(9, 8, 2, 2, c.dark); p(13, 8, 2, 2, c.dark); p(9, 9, 1, 1, c.eye); p(13, 9, 1, 1, c.eye); p(10, 8, 1, 1, "#fff"); p(14, 8, 1, 1, "#fff"); } },
    { name: "Sparkly", draw: (p, c) => { p(9, 8, 2, 2, c.eye); p(13, 8, 2, 2, c.eye); p(9, 8, 1, 1, "#fff"); p(13, 8, 1, 1, "#fff"); p(9, 7, 2, 1, c.dark); p(13, 7, 2, 1, c.dark); } },
    { name: "Sleepy", draw: (p, c) => { p(9, 9, 2, 1, c.dark); p(13, 9, 2, 1, c.dark); } },
    { name: "Happy", draw: (p, c) => { p(9, 9, 1, 1, c.dark); p(10, 8, 1, 1, c.dark); p(13, 8, 1, 1, c.dark); p(14, 9, 1, 1, c.dark); } },
    { name: "Lashes", draw: (p, c) => { p(9, 8, 2, 2, c.dark); p(13, 8, 2, 2, c.dark); p(9, 9, 1, 1, c.eye); p(14, 9, 1, 1, c.eye); p(8, 7, 1, 1, c.dark); p(15, 7, 1, 1, c.dark); } },
    { name: "Wink", draw: (p, c) => { p(9, 8, 2, 2, c.dark); p(9, 9, 1, 1, c.eye); p(13, 9, 2, 1, c.dark); } },
    { name: "Focused", draw: (p, c) => { p(9, 8, 2, 1, c.dark); p(9, 9, 2, 1, c.eye); p(13, 8, 2, 1, c.dark); p(13, 9, 2, 1, c.eye); } }
  ],
  brows: [
    { name: "None" },
    { name: "Thin", draw: (p, c) => { p(9, 6, 2, 1, c.brow); p(13, 6, 2, 1, c.brow); } },
    { name: "Thick", draw: (p, c) => { p(8, 6, 3, 1, c.brow); p(13, 6, 3, 1, c.brow); p(9, 5, 2, 1, c.brow); p(13, 5, 2, 1, c.brow); } },
    { name: "Arched", draw: (p, c) => { p(8, 7, 1, 1, c.brow); p(9, 6, 2, 1, c.brow); p(13, 6, 2, 1, c.brow); p(15, 7, 1, 1, c.brow); } },
    { name: "Determined", draw: (p, c) => { p(9, 6, 1, 1, c.brow); p(10, 7, 1, 1, c.brow); p(13, 7, 1, 1, c.brow); p(14, 6, 1, 1, c.brow); } },
    { name: "Worried", draw: (p, c) => { p(9, 7, 1, 1, c.brow); p(10, 6, 1, 1, c.brow); p(13, 6, 1, 1, c.brow); p(14, 7, 1, 1, c.brow); } },
    { name: "Raised", draw: (p, c) => { p(9, 5, 2, 1, c.brow); p(13, 5, 2, 1, c.brow); } }
  ],
  nose: [
    { name: "Button", draw: (p, c) => { p(11, 10, 2, 1, c.skinDark); } },
    { name: "Dot", draw: (p, c) => { p(12, 10, 1, 1, c.skinDark); } },
    { name: "Pointed", draw: (p, c) => { p(12, 9, 1, 1, c.skinDark); p(12, 10, 1, 1, c.skinDark); p(11, 10, 1, 1, c.skinShade); } },
    { name: "Wide", draw: (p, c) => { p(10, 10, 4, 1, c.skinShade); p(10, 10, 1, 1, c.skinDark); p(13, 10, 1, 1, c.skinDark); } },
    { name: "Freckled", draw: (p, c) => { p(11, 10, 2, 1, c.skinDark); p(9, 10, 1, 1, c.skinDark); p(14, 10, 1, 1, c.skinDark); p(10, 11, 1, 1, c.skinShade); p(13, 11, 1, 1, c.skinShade); } },
    { name: "None" }
  ],
  mouth: [
    { name: "Smile", draw: (p, c) => { p(10, 11, 1, 1, c.lip); p(11, 12, 2, 1, c.lip); p(13, 11, 1, 1, c.lip); } },
    { name: "Grin", draw: (p, c) => { p(10, 11, 4, 1, "#fff"); p(10, 12, 4, 1, c.lip); p(9, 11, 1, 1, c.lip); p(14, 11, 1, 1, c.lip); } },
    { name: "Open", draw: (p, c) => { p(11, 11, 2, 2, c.dark); p(11, 12, 2, 1, "#ff7a8a"); } },
    { name: "Calm", draw: (p, c) => { p(11, 12, 2, 1, c.lip); } },
    { name: "Smirk", draw: (p, c) => { p(11, 12, 2, 1, c.lip); p(13, 11, 1, 1, c.lip); } },
    { name: "Tongue", draw: (p, c) => { p(10, 11, 1, 1, c.lip); p(11, 12, 2, 1, c.lip); p(13, 11, 1, 1, c.lip); p(12, 13, 1, 1, "#ff7a8a"); } },
    { name: "Kiss", draw: (p, c) => { p(12, 11, 1, 2, c.lip); p(11, 12, 1, 1, shade(c.lip, .2)); } }
  ],
  facial: [
    { name: "None" },
    { name: "Stubble", draw: (p, c) => { [[8, 11], [10, 13], [12, 13], [14, 12], [15, 11], [9, 12], [13, 13], [11, 13]].forEach(([x, y]) => p(x, y, 1, 1, shade(c.skin, .25))); } },
    { name: "Mustache", draw: (p, c) => { p(10, 11, 4, 1, c.brow); p(9, 12, 1, 1, c.brow); p(14, 12, 1, 1, c.brow); } },
    { name: "Goatee", draw: (p, c) => { p(11, 13, 2, 1, c.brow); p(10, 11, 1, 1, c.brow); p(13, 11, 1, 1, c.brow); } },
    { name: "Full beard", draw: (p, c) => { p(7, 9, 1, 4, c.brow); p(16, 9, 1, 4, c.brow); p(8, 11, 2, 3, c.brow); p(14, 11, 2, 3, c.brow); p(10, 13, 4, 2, c.brow); p(10, 11, 4, 1, c.brow); } },
    { name: "Soul patch", draw: (p, c) => { p(12, 13, 1, 1, c.brow); } }
  ],
  makeup: [
    { name: "None" },
    { name: "Blush", draw: (p) => { p(8, 10, 2, 1, "#ff9fb2"); p(14, 10, 2, 1, "#ff9fb2"); } },
    { name: "Lipstick", lip: "#d62839" },
    { name: "Eyeshadow", draw: (p) => { p(9, 7, 2, 1, "#a77be0"); p(13, 7, 2, 1, "#a77be0"); } },
    { name: "Eyeliner", draw: (p, c) => { p(8, 8, 1, 1, c.dark); p(15, 8, 1, 1, c.dark); } },
    { name: "Freckles", draw: (p, c) => { [[8, 10], [10, 10], [14, 10], [15, 10], [9, 11], [14, 11]].forEach(([x, y]) => p(x, y, 1, 1, shade(c.skin, .3))); } },
    { name: "Glam", lip: "#c2185b", draw: (p, c) => { p(8, 10, 2, 1, "#ff9fb2"); p(14, 10, 2, 1, "#ff9fb2"); p(8, 8, 1, 1, c.dark); p(15, 8, 1, 1, c.dark); p(9, 7, 2, 1, "#ff9fd0"); p(13, 7, 2, 1, "#ff9fd0"); } }
  ],
  accessory: [
    { name: "None" },
    { name: "Glasses", draw: (p) => { const f = "#2b2b33"; p(8, 7, 4, 1, f); p(8, 10, 4, 1, f); p(8, 8, 1, 2, f); p(11, 8, 1, 2, f); p(12, 7, 4, 1, f); p(12, 10, 4, 1, f); p(12, 8, 1, 2, f); p(15, 8, 1, 2, f); p(7, 8, 1, 1, f); p(16, 8, 1, 1, f); } },
    { name: "Sunglasses", draw: (p) => { p(8, 7, 8, 1, "#1b1b1f"); p(8, 8, 3, 2, "#1b1b1f"); p(13, 8, 3, 2, "#1b1b1f"); p(9, 8, 1, 1, "#5b6b8a"); p(14, 8, 1, 1, "#5b6b8a"); } },
    { name: "Cap", top: true, draw: (p) => { p(6, 1, 12, 4, "#d62839"); p(11, 1, 2, 1, "#ffc93c"); p(5, 5, 14, 1, "#a81d2c"); } },
    { name: "Beanie", top: true, draw: (p) => { p(6, 1, 12, 4, "#2a9d4b"); p(6, 4, 12, 1, "#1f7a3a"); p(11, 0, 2, 1, "#ffc93c"); p(8, 2, 1, 1, "#9fe0b0"); p(12, 2, 1, 1, "#9fe0b0"); p(16, 2, 1, 1, "#9fe0b0"); } },
    { name: "Bow", draw: (p) => { p(14, 1, 2, 3, "#ff4fa3"); p(18, 1, 2, 3, "#ff4fa3"); p(16, 2, 2, 1, "#c2185b"); } },
    { name: "Headphones", draw: (p) => { p(7, 1, 10, 1, "#2b2b33"); p(6, 2, 1, 5, "#2b2b33"); p(17, 2, 1, 5, "#2b2b33"); p(5, 7, 2, 4, "#1d4ed8"); p(17, 7, 2, 4, "#1d4ed8"); } },
    { name: "Flower", draw: (p) => { p(16, 2, 3, 3, "#ff7ac8"); p(17, 3, 1, 1, "#ffc93c"); p(15, 3, 1, 1, "#ff7ac8"); p(17, 1, 1, 1, "#ff7ac8"); } },
    { name: "Earrings", draw: (p) => { p(6, 10, 1, 2, "#ffc93c"); p(17, 10, 1, 2, "#ffc93c"); } },
    { name: "Crown", top: true, draw: (p) => { p(7, 1, 10, 2, "#ffc93c"); p(7, 0, 1, 1, "#ffc93c"); p(11, 0, 2, 1, "#ffc93c"); p(16, 0, 1, 1, "#ffc93c"); p(11, 1, 2, 1, "#d62839"); } },
    // A wide woven sun hat (pointed top, wide brim). Added 2026-12-15 for the Four Elements theme.
    { name: "Straw hat", top: true, draw: (p) => { p(11, 0, 2, 1, "#c9a14a"); p(9, 1, 6, 1, "#d9b35c"); p(7, 2, 10, 1, "#d9b35c"); p(5, 3, 14, 1, "#e3c272"); p(3, 4, 18, 1, "#c9a14a"); p(10, 1, 1, 1, "#b88a35"); p(8, 2, 1, 1, "#b88a35"); p(6, 3, 1, 1, "#b88a35"); } }
  ],
  outfit: [
    { name: "T-shirt" },
    // Outfit drawings get T = the top row of the shirt on the real grid (see BODY_TOP).
    { name: "Hoodie", draw: (p, c, b, T) => { p(b.x + 2, T, b.w - 4, 1, shade(c.top, .25)); p(b.x + 3, T + 3, b.w - 6, 1, shade(c.top, .15)); p(11, T + 1, 1, 2, "#fff"); p(12, T + 1, 1, 2, "#fff"); }, long: true },
    { name: "Jacket", draw: (p, c, b, T) => { p(11, T, 2, 4, "#f4f1e8"); p(10, T, 1, 4, shade(c.top, .3)); p(13, T, 1, 4, shade(c.top, .3)); }, long: true },
    { name: "Overalls", draw: (p, c, b, T) => { p(b.x + 2, T + 1, b.w - 4, 3, c.bottom); p(b.x + 2, T, 1, 1, c.bottom); p(b.x + b.w - 3, T, 1, 1, c.bottom); p(b.x + 3, T + 1, 1, 1, "#ffc93c"); p(b.x + b.w - 4, T + 1, 1, 1, "#ffc93c"); } },
    { name: "Tank top", tank: true },
    { name: "Dress", dress: true },
    { name: "Sweater", draw: (p, c, b, T) => { p(b.x, T + 3, b.w, 1, shade(c.top, .2)); p(b.x + 1, T + 1, b.w - 2, 1, shade(c.top, -.2)); }, long: true }
  ],
  build: BUILDS,
  skin: SKIN.map((hex, i) => ({ name: "Tone " + (i + 1), color: hex })),
  hairColor: HAIR_COLORS.map((hex) => ({ name: hex, color: hex })),
  browColor: HAIR_COLORS.map((hex) => ({ name: hex, color: hex })),
  eyeColor: EYE_COLORS.map((hex) => ({ name: hex, color: hex })),
  topColor: CLOTHES.map((hex) => ({ name: hex, color: hex })),
  bottomColor: PANTS.map((hex) => ({ name: hex, color: hex }))
};

// The order the creator shows them in, with friendly labels. kind "pick" = ◀ name ▶, "color" = swatches.
export const PARTS = [
  { key: "skin", label: "Skin", kind: "color", tab: "Body" },
  { key: "build", label: "Body build", kind: "pick", tab: "Body" },
  { key: "hair", label: "Hair style", kind: "pick", tab: "Hair" },
  { key: "hairColor", label: "Hair color", kind: "color", tab: "Hair" },
  { key: "eyes", label: "Eyes", kind: "pick", tab: "Face" },
  { key: "eyeColor", label: "Eye color", kind: "color", tab: "Face" },
  { key: "brows", label: "Brows", kind: "pick", tab: "Face" },
  { key: "browColor", label: "Brow color", kind: "color", tab: "Face" },
  { key: "nose", label: "Nose", kind: "pick", tab: "Face" },
  { key: "mouth", label: "Mouth", kind: "pick", tab: "Face" },
  { key: "facial", label: "Facial hair", kind: "pick", tab: "Face" },
  { key: "makeup", label: "Makeup", kind: "pick", tab: "Style" },
  { key: "accessory", label: "Accessory", kind: "pick", tab: "Style" },
  { key: "outfit", label: "Outfit", kind: "pick", tab: "Style" },
  { key: "topColor", label: "Top color", kind: "color", tab: "Style" },
  { key: "bottomColor", label: "Bottom color", kind: "color", tab: "Style" }
];

// A starting character (also what a broken saved one falls back to).
export function defaultAvatar() {
  return { skin: 2, build: 0, hair: 2, hairColor: 1, eyes: 1, eyeColor: 0, brows: 1, browColor: 1, nose: 0, mouth: 0,
    facial: 0, makeup: 0, accessory: 0, outfit: 0, topColor: 0, bottomColor: 0 };
}

// Every part rolled at random (the 🎲 button).
export function randomAvatar() {
  const a = {};
  PARTS.forEach((part) => { a[part.key] = Math.floor(Math.random() * OPTIONS[part.key].length); });
  a.browColor = a.hairColor;           // matching brows look more natural…
  if (Math.random() < .6) { a.facial = 0; }    // …and not everyone gets a beard
  if (Math.random() < .5) { a.makeup = 0; }
  return a;
}

// Cleans a saved character: every number must point at a real option. null stays null ("not made yet").
export function normalizeAvatar(a) {
  if (!a || typeof a !== "object") { return null; }
  const out = defaultAvatar();
  PARTS.forEach((part) => {
    const v = a[part.key];
    if (Number.isInteger(v) && v >= 0 && v < OPTIONS[part.key].length) { out[part.key] = v; }
  });
  return out;
}

/* ------------------------------------------------------------ drawing */
// The colors one character uses.
function colorsOf(a) {
  const skin = SKIN[a.skin];
  const makeup = OPTIONS.makeup[a.makeup];
  return {
    skin, skinShade: shade(skin, .12), skinDark: shade(skin, .3),
    hair: HAIR_COLORS[a.hairColor], brow: HAIR_COLORS[a.browColor], eye: EYE_COLORS[a.eyeColor],
    dark: "#1c1a1f", lip: makeup.lip || shade(skin, .45),
    top: CLOTHES[a.topColor], bottom: PANTS[a.bottomColor]
  };
}

// Returns the inside of the character's <svg> (the rects). avatarSVG() wraps it.
export function avatarParts(a) {
  a = normalizeAvatar(a) || defaultAvatar();
  const c = colorsOf(a);
  const p = painter();
  const b = BUILDS[a.build];
  const outfit = OPTIONS.outfit[a.outfit];
  const hair = OPTIONS.hair[a.hair];
  const acc = OPTIONS.accessory[a.accessory];

  const h = headPainter(p);   // h() = draw in the head grid, 1.5x bigger (see the top of this file)
  const T = BODY_TOP;         // top of the shirt

  // 1. Hair that hangs behind the body (long hair, ponytail, pigtails). Part of the big head.
  if (hair.back) { hair.back(h, c); }

  // 2. Legs (each its own group so CSS can make them walk), shoes. Short legs = chibi.
  const legTop = b.short ? T + 6 : T + 5;
  const legColor = outfit.dress ? c.skin : c.bottom;
  [["leg-l", b.legs[0]], ["leg-r", b.legs[1]]].forEach(([cls, x]) => {
    p(x, legTop, 3, 31 - legTop, legColor, cls);
    p(x - (cls === "leg-l" ? 1 : 0), 31, 4, 2, "#2b2b33", cls);
  });

  // 3. Arms: sleeve in the top color (long sleeves for some outfits), then skin, then the hand.
  const sleeve = outfit.tank ? 0 : outfit.long ? 4 : 2;
  [["arm-l", b.x - 2], ["arm-r", b.x + b.w]].forEach(([cls, x]) => {
    p(x, T, 2, 6, c.skin, cls);
    if (sleeve) { p(x, T, 2, sleeve, c.top, cls); }
    p(x, T + 5, 2, 1, c.skinShade, cls);
  });

  // 4. Torso: top, then bottoms (or a dress), with corners trimmed for the Round build.
  const torsoBottom = b.short ? T + 6 : T + 5;
  p(b.x, T, b.w, torsoBottom - T, c.top);
  if (outfit.tank) { p(b.x, T, 2, 1, c.skin); p(b.x + b.w - 2, T, 2, 1, c.skin); }
  if (outfit.dress) {
    p(b.x - 1, T + 3, b.w + 2, 5, c.top);
    p(b.x - 1, T + 7, b.w + 2, 1, shade(c.top, .2));
    p(b.x, T + 2, b.w, 1, shade(c.top, .25));
  } else {
    p(b.x, torsoBottom - 2, b.w, 2, c.bottom);
    p(b.x, torsoBottom - 2, b.w, 1, shade(c.bottom, .25));   // belt line
  }
  if (b.hips && !outfit.dress) { p(b.x - 1, torsoBottom - 2, b.w + 2, 3, c.bottom); }
  if (b.round) { p(b.x - 1, T + 1, 1, 3, c.top); p(b.x + b.w, T + 1, 1, 3, c.top); }
  if (outfit.draw) { outfit.draw(p, c, b, T); }

  // 5. Head and ears (big: drawn with h). The chin sits right on the shirt, so no neck.
  h(8, 4, 8, 10, c.skin); h(7, 5, 10, 8, c.skin);   // head with the corners cut (looks rounder)
  h(6, 8, 1, 2, c.skin); h(17, 8, 1, 2, c.skin);
  h(7, 12, 1, 2, c.skinShade); h(16, 12, 1, 2, c.skinShade);   // jaw shading

  // 6. Face: makeup under everything, then eyes, brows, nose, mouth, facial hair.
  const mk = OPTIONS.makeup[a.makeup];
  if (mk.draw) { mk.draw(h, c); }
  const eyes = OPTIONS.eyes[a.eyes];
  if (eyes.draw) { eyes.draw(h, c); }
  [OPTIONS.brows[a.brows], OPTIONS.nose[a.nose], OPTIONS.mouth[a.mouth], OPTIONS.facial[a.facial]].forEach((o) => { if (o.draw) { o.draw(h, c); } });

  // 7. Front hair (hats hide most of it), then the accessory.
  if (hair.front && !acc.top) { hair.front(h, c); }
  if (hair.front && acc.top) { h(6, 5, 1, 3, c.hair); h(17, 5, 1, 3, c.hair); }   // a little hair peeking out under a hat
  if (acc.draw) { acc.draw(h, c); }

  return p.svg();
}

// A complete <svg> element for a character. opts.cls adds CSS classes.
export function avatarSVG(a, opts = {}) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 34");
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("class", "mp-avatar" + (opts.cls ? " " + opts.cls : ""));
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = avatarParts(a);
  return svg;
}
