/* =====================================================================
   layout.js — the rules for how the Home page is arranged.

   Home (below the Welcome box) is a grid of ROWS. Each row is 12 small
   units wide. Why 12 and not 4? Because 12 divides evenly into quarters
   (3 units), thirds (4) and halves (6), so every size fits exactly.

     state.data.home = {
       rows: [
         [ { id: "todos", start: 0, span: 6 }, { id: "notes", start: 6, span: 6 } ],
         [ { id: "timeline", start: 0, span: 12 } ],
         [ { id: "p_abc", start: 3, span: 6, photo: { ... } } ]
       ]
     }

     id     "todos", "notes" and "timeline" always exist (once each).
            Anything starting with "p_" is a photo you added.
     start  how many units from the left it begins (0 to 11)
     span   how many units wide it is. Units nobody uses are empty space.
     h      how tall it is in px, if you set that by dragging a corner. Without
            it a module is as tall as its content (or its row, if that's taller).
     photo  only on photos: which file, how it's cropped, and its border
            (photos.js draws it).

   Nothing in this file touches the screen. It only takes the rows, changes
   them, and always leaves them valid (nothing overlaps or sticks out).
   homeedit.js does the drawing and dragging.
   ===================================================================== */

export const COLS = 12;
export const MAX_ROW = 4;       // at most 4 modules side by side (4 columns)
export const MAX_PHOTOS = 24;
export const SIZES = [
  { span: 3, name: "¼", label: "a quarter of the row" },
  { span: 4, name: "⅓", label: "a third of the row" },
  { span: 6, name: "½", label: "half the row" },
  { span: 8, name: "⅔", label: "two thirds of the row" },
  { span: 9, name: "¾", label: "three quarters of the row" },
  { span: 12, name: "Full", label: "the full row" }
];
export const MIN_SPAN = SIZES[0].span;
export const MAX_H = 1600;
export function minHeight(m) { return m.photo ? 100 : 220; }   // px: shorter than this and you couldn't use it
// Photos added before heights could be dragged had one of these names instead (sw v22).
const OLD_HEIGHTS = { short: 160, medium: 280, tall: 440 };
export const BUILTIN = { todos: "To-Dos", notes: "Reminders", timeline: "Today’s Timeline" };

// Every choice the photo editor offers. The first of each is the starting one.
export const FITS = [["cover", "Fill the box"], ["contain", "Show whole photo"]];
export const STYLES = [["normal", "Normal"], ["scallop", "Scalloped"], ["pixel", "Pixel corners"], ["stitch", "Stitched"], ["double", "Double line"], ["none", "No border"]];
export const PATTERNS = [["solid", "Solid"], ["floral", "Floral"], ["stripes", "Stripes"], ["dots", "Dots"], ["checks", "Checks"], ["hearts", "Hearts"], ["stars", "Stars"]];
// Colors saved by NAME instead of as #rrggbb, so they change along with your theme.
export const THEME_COLORS = [["accent", "Theme color 1"], ["accent-2", "Theme color 2"], ["accent-3", "Theme color 3"], ["accent-soft", "Theme soft color"], ["surface", "Theme card color"]];
export const THICK_MIN = 4, THICK_MAX = 48;

/* ------------------------------------------------------------ starting + cleaning */
export function defaultHome() {
  return { rows: [
    [{ id: "todos", start: 0, span: 6 }, { id: "notes", start: 6, span: 6 }],
    [{ id: "timeline", start: 0, span: 12 }]
  ] };
}

const isSpan = (n) => SIZES.some((s) => s.span === n);
const pick = (v, list) => (list.some((o) => o[0] === v) ? v : list[0][0]);
const num = (v, lo, hi, or) => (typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
const isColor = (c) => typeof c === "string" && (/^#[0-9a-f]{6}$/i.test(c) || THEME_COLORS.some((t) => t[0] === c));

// Checks a photo's settings. Returns null when there's no usable file (then the photo is dropped).
export function normPhoto(p) {
  const f = p && typeof p === "object" ? p.file : null;
  if (!f || typeof f.id !== "string" || !f.id) { return null; }
  const b = p.border && typeof p.border === "object" ? p.border : {};
  return {
    file: { id: f.id.slice(0, 60), name: typeof f.name === "string" ? f.name.slice(0, 255) : "photo",
      size: num(f.size, 0, 1e9, 0), type: typeof f.type === "string" ? f.type.slice(0, 100) : "image/jpeg", date: num(f.date, 0, 1e15, 0) },
    fit: pick(p.fit, FITS),
    x: num(p.x, 0, 100, 50), y: num(p.y, 0, 100, 50),     // which part of the photo shows when it's cropped, in %
    border: {
      style: pick(b.style, STYLES),
      pattern: pick(b.pattern, PATTERNS),
      size: num(b.size, THICK_MIN, THICK_MAX, 14),
      color: isColor(b.color) ? b.color.toLowerCase() : "accent",
      color2: isColor(b.color2) ? b.color2.toLowerCase() : "accent-2"
    }
  };
}

// Takes whatever was saved and returns a layout that's safe to draw. Unknown or repeated modules
// are dropped, and a missing built-in one comes back as its own full row, so To-Dos can't get lost.
export function normHome(h) {
  if (!h || !Array.isArray(h.rows)) { return defaultHome(); }
  const seen = {}, rows = [];
  let photos = 0;
  h.rows.forEach((r) => {
    const row = [];
    (Array.isArray(r) ? r : []).forEach((m) => {
      if (!m || typeof m.id !== "string" || seen[m.id] || row.length >= MAX_ROW) { return; }
      const out = { id: m.id, start: num(m.start, 0, COLS - MIN_SPAN, 0), span: isSpan(m.span) ? m.span : 6 };
      if (!Object.hasOwn(BUILTIN, m.id)) {
        const photo = /^p_/.test(m.id) && photos < MAX_PHOTOS ? normPhoto(m.photo) : null;
        if (!photo) { return; }
        out.photo = photo;
        photos++;
      }
      const h = num(m.h, minHeight(out), MAX_H, null) || (out.photo && OLD_HEIGHTS[m.photo.height]);
      if (h) { out.h = h; }
      seen[m.id] = true;
      row.push(out);
    });
    if (row.length) { tidyRow(row); rows.push(row); }
  });
  Object.keys(BUILTIN).forEach((id) => { if (!seen[id]) { rows.push([{ id, start: 0, span: COLS }]); } });
  return { rows };
}

/* ------------------------------------------------------------ helpers */
const used = (row) => row.reduce((n, m) => n + m.span, 0);

// Makes a row valid: left to right, no overlaps, nothing past the right edge. Modules stay where they
// are when they can. If the row is too full, everyone gets an equal share.
// keepOrder: go by the order in the list, even if a module now starts further left than the one before it.
function tidyRow(row, keepOrder) {
  if (!keepOrder) { row.sort((a, b) => a.start - b.start); }
  if (used(row) > COLS) { row.forEach((m) => { m.span = COLS / row.length; }); }   // 12/2=6, 12/3=4, 12/4=3
  let x = 0;
  row.forEach((m) => { m.start = Math.max(m.start, x); x = m.start + m.span; });      // push right past the one before
  let end = COLS;
  for (let i = row.length - 1; i >= 0; i--) {                                         // then pull back inside the edge
    row[i].start = Math.min(row[i].start, end - row[i].span);
    end = row[i].start;
  }
}

export function findModule(home, id) {
  for (let r = 0; r < home.rows.length; r++) {
    const i = home.rows[r].findIndex((m) => m.id === id);
    if (i >= 0) { return { r, i, row: home.rows[r], m: home.rows[r][i] }; }
  }
  return null;
}
export function allModules(home) { return home.rows.flat(); }
export function photoFiles(home) { return allModules(home).filter((m) => m.photo).map((m) => m.photo.file); }

// The empty stretches in a row that are big enough to hold something: [{ start, span }]
export function gapsIn(row) {
  const gaps = [];
  let x = 0;
  row.forEach((m) => { if (m.start - x >= MIN_SPAN) { gaps.push({ start: x, span: m.start - x }); } x = m.start + m.span; });
  if (COLS - x >= MIN_SPAN) { gaps.push({ start: x, span: COLS - x }); }
  return gaps;
}

// The biggest size that fits in `room` units.
export function biggestIn(room) { return SIZES.filter((s) => s.span <= room).pop().span; }

// Where a module lands in a gap when its middle is held over unit `center`. It snaps to the quarter
// lines, the third lines and both ends of the gap. A module wider than the gap shrinks to fit.
export function snapInGap(gap, span, center) {
  const w = span <= gap.span ? span : biggestIn(gap.span);
  const last = gap.start + gap.span - w;
  const spots = [gap.start, last, 0, 3, 4, 6, 8, 9].filter((s) => s >= gap.start && s <= last);
  const want = center - w / 2;
  return { start: spots.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)), span: w };
}

const dropEmptyRows = (home) => { home.rows = home.rows.filter((r) => r.length); };

/* ------------------------------------------------------------ changes (each one edits `home`) */

// A new row just above row `at` (at = number of rows → at the bottom).
export function moveToNewRow(home, id, at) {
  const f = findModule(home, id);
  if (!f) { return; }
  f.row.splice(f.i, 1);
  home.rows.splice(at, 0, [f.m]);   // done before emptied rows are dropped, so `at` still counts correctly
  dropEmptyRows(home);
}

export function moveToGap(home, id, r, spot) {
  const f = findModule(home, id), row = home.rows[r];
  if (!f || !row) { return; }
  f.row.splice(f.i, 1);
  f.m.start = spot.start;
  f.m.span = spot.span;
  row.push(f.m);
  tidyRow(row);
  dropEmptyRows(home);
}

// Two modules trade places (each takes over the other's spot AND size, so no row overflows).
export function swapModules(home, a, b) {
  const x = findModule(home, a), y = findModule(home, b);
  if (!x || !y || x.m === y.m) { return; }
  const spot = { start: x.m.start, span: x.m.span };
  Object.assign(x.m, { start: y.m.start, span: y.m.span });
  Object.assign(y.m, spot);
  x.row[x.i] = y.m;
  y.row[y.i] = x.m;
}

// Can `id` squeeze into row `r`? (Up to 4 modules side by side.)
export function canJoin(home, id, r) { return home.rows[r].filter((m) => m.id !== id).length < MAX_ROW; }

// Drop beside another module. If the row gets too full, everyone in it gets an equal share.
export function moveBeside(home, id, targetId, side) {
  const f = findModule(home, id);
  if (!f || id === targetId) { return; }
  const t = findModule(home, targetId);
  if (!t || !canJoin(home, id, t.r)) { return; }
  f.row.splice(f.i, 1);
  t.row.splice(t.row.indexOf(t.m) + (side === "right" ? 1 : 0), 0, f.m);
  if (used(t.row) > COLS) { t.row.forEach((m) => { m.span = COLS / t.row.length; }); }
  let x = 0;
  t.row.forEach((m) => { m.start = x; x += m.span; });
  dropEmptyRows(home);
}

// ↑ / ↓ buttons. In a shared row: step out into its own row above/below. Alone: trade with the next row.
export function stepModule(home, id, dir) {
  const f = findModule(home, id);
  if (!f) { return; }
  if (f.row.length > 1) { moveToNewRow(home, id, dir < 0 ? f.r : f.r + 1); return; }
  const other = home.rows[f.r + dir];
  if (!other) { return; }
  home.rows[f.r + dir] = f.row;
  home.rows[f.r] = other;
}
export function canStep(home, id, dir) {
  const f = findModule(home, id);
  return !!f && (f.row.length > 1 || !!home.rows[f.r + dir]);
}

// A new size. `start` changes when you drag the left corner. h = height in px, null = as tall as the content.
// If it no longer fits next to its neighbors, the ones that don't fit move to a new row below.
export function resizeModule(home, id, { span, start, h }) {
  const f = findModule(home, id);
  if (!f || !isSpan(span)) { return; }
  f.m.span = span;
  f.m.start = Math.max(0, Math.min(COLS - span, start));
  if (h) { f.m.h = Math.max(minHeight(f.m), Math.min(MAX_H, Math.round(h))); } else { delete f.m.h; }
  const moved = [];
  while (used(f.row) > COLS) {
    // The last neighbor goes first; the resized one always stays.
    const out = f.row[f.row.length - 1] === f.m ? f.row[f.row.length - 2] : f.row[f.row.length - 1];
    f.row.splice(f.row.indexOf(out), 1);
    moved.unshift(out);
  }
  tidyRow(f.row, true);
  if (moved.length) {
    let x = 0;
    moved.forEach((m) => { m.start = x; x += m.span; });
    home.rows.splice(f.r + 1, 0, moved);
  }
}

export function removeModule(home, id) {
  const f = findModule(home, id);
  if (!f || !f.m.photo) { return; }   // only photos can be removed
  f.row.splice(f.i, 1);
  dropEmptyRows(home);
}

// A new photo in an empty space (where = { r, start, span }), or in its own row at the bottom.
export function addPhoto(home, id, photo, where) {
  if (where && home.rows[where.r]) {
    const row = home.rows[where.r];
    row.push({ id, start: where.start, span: biggestIn(where.span), photo });
    tidyRow(row);
  } else {
    home.rows.push([{ id, start: 0, span: 6, photo }]);
  }
}
