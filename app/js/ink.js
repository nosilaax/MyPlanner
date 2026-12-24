/* =====================================================================
   ink.js — the rules for one hand-drawn line ("stroke") on the Mind Map's
   Draw tab. Only math and data in here; the screen itself is draw.js.

   SAVED DATA (state.data.drawing, cleaned by normDrawing below)
     { strokes: [{ id, t, c, w, d }] }        oldest first
       t = "pen" or "hi" (highlighter: see-through)
       c = "#rrggbb", or "" = "ink": the theme's text color, so your
           handwriting stays readable on both light and dark themes
       w = how thick the line is (px at normal zoom)
       d = the points, squeezed into short text (see encode)

   WHY TEXT AND NOT A PICTURE
   The whole planner is one small document that's saved after every change
   and copied to your other devices. A picture of a full page would be big
   and blurry when you zoom in. Points are small and stay sharp.
   ===================================================================== */

// The planner has to fit in the browser's ~5 MB, so the drawing gets a share of it.
// 800,000 letters is roughly a thousand handwritten words.
export const MAX_INK = 800000;
export const INK_WIDTHS = [2.5, 5, 10];      // thin, medium, thick (the highlighter uses 4x these)

const Q = 4;              // points are saved in quarter-pixels (sharp enough when zoomed in)
const FAR = 20000;        // nothing can be further than this from the middle
const MAX_POINTS = 20000; // in one stroke

/* ------------------------------------------------------------ points ⇄ text
   A point is { x, y, p }: p = pressure, 0 to 1.
   Saved as "x y p dx dy p dx dy p ...": the first point is a real position,
   and every later one is only the step from the one before (small numbers = short text). */
export function encode(pts) {
  let px = 0, py = 0;
  return pts.map((a) => {
    const x = Math.round(a.x * Q), y = Math.round(a.y * Q);
    const out = (x - px) + " " + (y - py) + " " + Math.round(Math.max(0, Math.min(1, a.p)) * 20);
    px = x; py = y;
    return out;
  }).join(" ");
}

export function decode(d) {
  const n = d.split(" ").map(Number), pts = [];
  let x = 0, y = 0;
  for (let i = 0; i + 2 < n.length; i += 3) {
    x += n[i]; y += n[i + 1];
    pts.push({ x: x / Q, y: y / Q, p: n[i + 2] / 20 });
  }
  return pts;
}

/* ------------------------------------------------------------ fewer points
   A stylus reports up to 240 points a second. Most of them sit on a line between their
   neighbors, so we drop every point that's closer than `tol` px to where the line would go
   anyway (this is the "Ramer-Douglas-Peucker" method). You can't see the difference. */
export function simplify(pts, tol) {
  if (pts.length < 3) { return pts; }
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, len2 = dx * dx + dy * dy;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i];
      const t = len2 ? Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2)) : 0;
      // How far off is it, in position or in pressure (a big pressure change is worth keeping too)?
      const off = Math.max(Math.hypot(P.x - A.x - dx * t, P.y - A.y - dy * t), Math.abs(P.p - A.p - (B.p - A.p) * t) * 2.5);
      if (off > worst) { worst = off; at = i; }
    }
    if (worst > tol) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}

/* ------------------------------------------------------------ the shape to fill in
   Turns points into a filled shape (a Path2D) that gets thicker where you pressed harder.
   The points are first joined with smooth curves, then we walk along them, laying a strip that's
   as wide as the line should be there, with round ends and round corners. */
const radius = (stroke, p) => stroke.w / 2 * (stroke.t === "hi" ? 1 : .45 + 1.1 * p);

// Adds points in between so the line bends smoothly THROUGH every saved point (it never cuts a
// corner off). At a real corner, like in a square or an L, the line stays sharp.
function smooth(pts) {
  pts = pts.filter((p, i) => !i || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > .01);   // no doubles
  if (pts.length < 3) { return pts; }
  const seg = [];                                   // each piece's direction and length
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, l = Math.hypot(dx, dy);
    seg.push({ x: dx / l, y: dy / l, l });
  }
  // Which way the line is heading at point i, seen from piece `mine`. Longer pieces count for
  // more, so a long straight line stays straight right up to the curve it joins.
  const heading = (i, mine) => {
    const a = seg[i - 1], b = seg[i];
    if (!a || !b || a.x * b.x + a.y * b.y < .6) { return mine; }
    const x = a.x * a.l + b.x * b.l, y = a.y * a.l + b.y * b.l, l = Math.hypot(x, y);
    return { x: x / l, y: y / l };
  };
  const out = [pts[0]];
  seg.forEach((g, i) => {
    const A = pts[i], B = pts[i + 1], from = heading(i, g), to = heading(i + 1, g);
    const steps = from === g && to === g ? 1 : Math.max(1, Math.min(16, Math.ceil(g.l / 3)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;  // the standard "Hermite" curve formula
      const a = 2 * t3 - 3 * t2 + 1, b = (t3 - 2 * t2 + t) * g.l, c = 3 * t2 - 2 * t3, d = (t3 - t2) * g.l;
      out.push({ x: a * A.x + b * from.x + c * B.x + d * to.x, y: a * A.y + b * from.y + c * B.y + d * to.y, p: A.p + (B.p - A.p) * t });
    }
  });
  return out;
}

export function strokePath(stroke, points) {
  const pts = smooth(points);
  const path = new Path2D();
  const dot = (a) => { const r = radius(stroke, a.p); path.moveTo(a.x + r, a.y); path.arc(a.x, a.y, r, 0, Math.PI * 2); };
  if (!pts.length) { return path; }
  dot(pts[0]);
  if (pts.length === 1) { return path; }
  dot(pts[pts.length - 1]);

  // The direction of each piece, then the "sideways" direction at every point (between its two pieces).
  const dir = [];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, l = Math.hypot(dx, dy);
    dir.push({ x: dx / l, y: dy / l });
  }
  const side = (i, d) => { const r = radius(stroke, pts[i].p); return { x: -d.y * r, y: d.x * r }; };
  let S = side(0, dir[0]);
  for (let i = 1; i < pts.length; i++) {
    const a = dir[i - 1], b = dir[i] || a;
    const bend = a.x * b.x + a.y * b.y;               // 1 = straight on, 0 = a right angle, -1 = back
    let end, next;
    if (bend > .9) {                                  // gentle bend: both pieces share one edge
      const l = Math.hypot(a.x + b.x, a.y + b.y);
      end = next = side(i, { x: (a.x + b.x) / l, y: (a.y + b.y) / l });
    } else {                                          // sharp corner: a round joint hides the gap
      end = side(i, a); next = side(i, b);
      dot(pts[i]);
    }
    const A = pts[i - 1], B = pts[i];
    // All pieces and dots go round the same way; if they didn't, overlaps would become holes.
    path.moveTo(A.x - S.x, A.y - S.y);
    path.lineTo(B.x - end.x, B.y - end.y);
    path.lineTo(B.x + end.x, B.y + end.y);
    path.lineTo(A.x + S.x, A.y + S.y);
    path.closePath();
    S = next;
  }
  return path;
}

// The box around a stroke, including its thickness.
export function strokeBox(stroke, pts) {
  const r = stroke.w;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  pts.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
  return { x0: x0 - r, y0: y0 - r, x1: x1 + r, y1: y1 + r };
}

// Does a round eraser of size r at (x, y) touch this stroke?
export function strokeHit(stroke, pts, x, y, r) {
  const reach = r + stroke.w / 2;
  for (let i = 0; i < pts.length; i++) {
    const A = pts[Math.max(0, i - 1)], B = pts[i], dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - A.x) * dx + (y - A.y) * dy) / l2)) : 0;
    if (Math.hypot(x - A.x - dx * t, y - A.y - dy * t) <= reach) { return true; }
  }
  return false;
}

/* ------------------------------------------------------------ checking saved data */
export const inkSize = (strokes) => strokes.reduce((n, s) => n + s.d.length + 60, 0);   // 60 = its id, color, etc.

// Drops broken strokes, and anything past the size limit (draw.js stops you before that happens).
export function normDrawing(v) {
  const strokes = [], seen = {};
  let size = 0;
  (v && Array.isArray(v.strokes) ? v.strokes : []).forEach((s) => {
    if (!s || typeof s.id !== "string" || !s.id || seen[s.id]) { return; }
    if (typeof s.d !== "string" || !/^-?\d{1,6} -?\d{1,6} \d{1,2}( -?\d{1,6} -?\d{1,6} \d{1,2})*$/.test(s.d)) { return; }
    size += s.d.length + 60;
    if (size > MAX_INK) { return; }
    seen[s.id] = true;
    strokes.push({
      id: s.id, t: s.t === "hi" ? "hi" : "pen",
      c: /^#[0-9a-f]{6}$/i.test(s.c || "") ? s.c.toLowerCase() : "",
      w: typeof s.w === "number" && s.w > 0 ? Math.min(s.w, 80) : INK_WIDTHS[0],
      d: s.d
    });
  });
  return { strokes };
}

// A finished stroke, ready to save. `scale` = the zoom it was drawn at (zoomed in = keep finer detail).
export function makeStroke(id, tool, color, width, pts, scale) {
  const lim = (v) => Math.max(-FAR, Math.min(FAR, v));
  const kept = simplify(pts.slice(0, MAX_POINTS).map((p) => ({ x: lim(p.x), y: lim(p.y), p: p.p })), .35 / Math.max(.5, scale));
  return { id, t: tool, c: color, w: width, d: encode(kept) };
}
