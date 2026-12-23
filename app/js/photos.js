/* =====================================================================
   photos.js — the PHOTO modules on Home: storing a picture, drawing it in
   its bordered frame, and the "Edit photo" pop-up.
   (Where a photo sits on the page is layout.js + homeedit.js.)

   HOW A BORDER IS DRAWN
   A photo is two boxes, one inside the other:
       .mp-frame      the border: its padding is the thickness, and its
                      background is the color or design
         .mp-photo-in the picture
   So a design like "Floral" is just a small tile repeated behind the photo.
   The SHAPE (scalloped, pixel corners…) is cut out of the frame with a CSS
   mask or clip-path. That's why any shape works with any design.
   ===================================================================== */
import { app, $, el, uid, popButton, clamp, toast, SWATCHES } from "./utils.js";
import { putFile, getFile } from "./files.js";
import { trapFocus } from "./editor.js";
import { normPhoto, FITS, HEIGHTS, STYLES, PATTERNS, THEME_COLORS, THICK_MIN, THICK_MAX } from "./layout.js";

/* ------------------------------------------------------------ storing a picture */
const MAX_SIDE = 1600;                       // px: plenty for a full-width photo
const MAX_PICK = 40 * 1024 * 1024;           // biggest file we'll try to open

// Shrinks a picked picture and stores it on this device (sync.js uploads it like an attachment).
// Phone photos are often 5 MB+; this makes them a few hundred KB. Redrawing it also leaves out
// the hidden info cameras add, like WHERE the photo was taken.
// Gives back the { id, name, size, type, date } that goes in the layout.
export async function storePhoto(file) {
  if (file.size > MAX_PICK) { throw new Error("That photo is over 40 MB."); }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch (e) { throw new Error("This browser can't open that picture. Try a JPG or PNG."); }
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    // JPEG can't be see-through, so pictures that might be (PNG, WebP, GIF…) become WebP.
    const type = /jpe?g|hei[cf]/i.test(file.type) ? "image/jpeg" : "image/webp";
    const blob = await new Promise((done) => canvas.toBlob(done, type, 0.86));
    if (!blob) { throw new Error("Couldn't read that picture."); }
    const id = "h_" + uid();
    await putFile(id, blob);
    return { id, name: file.name || "photo", size: blob.size, type: blob.type, date: Date.now() };
  } finally { URL.revokeObjectURL(url); }
}

/* ------------------------------------------------------------ showing a picture
   The browser needs a temporary "blob:" address to show a stored file. We make one per photo and reuse it. */
const urls = new Map();   // file id → address

async function fillImage(img) {
  const id = img.dataset.file;
  if (!urls.has(id)) {
    const blob = await getFile(id).catch(() => null);
    if (blob && !urls.has(id)) { urls.set(id, URL.createObjectURL(blob)); }
  }
  if (img.dataset.file !== id) { return; }              // it was switched to another photo while we waited
  const url = urls.get(id);
  img.parentNode.classList.toggle("is-missing", !url);  // shows "Photo is on its way…"
  if (url) { img.src = url; }
}

// sync.js just downloaded a file: fill in the photo that was waiting for it.
document.addEventListener("mp:file", (e) => {
  app.querySelectorAll(".mp-photo-in > img").forEach((img) => { if (img.dataset.file === e.detail) { fillImage(img); } });
});

// Frees the addresses of photos that aren't on the page any more.
export function forgetPhotos(keepIds) {
  urls.forEach((url, id) => { if (!keepIds.has(id)) { URL.revokeObjectURL(url); urls.delete(id); } });
}

/* ------------------------------------------------------------ the frame */
// "accent-2" → the theme's actual color right now. "#aabbcc" stays as it is.
function realColor(c) { return c.charAt(0) === "#" ? c : getComputedStyle(app).getPropertyValue("--" + c).trim() || "#888888"; }

// The little drawings used as tiles (24 x 24). a = main color, b = design color.
const TILES = {
  // Five petals around a center, with a small bud where four tiles meet
  floral: (a, b) => [0, 72, 144, 216, 288].map((d) => `<ellipse cx="12" cy="6.6" rx="3.1" ry="4.2" fill="${b}" transform="rotate(${d} 12 12)"/>`).join("") +
    `<circle cx="12" cy="12" r="2.5" fill="${a}"/>` +
    [[0, 0], [24, 0], [0, 24], [24, 24]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="${b}" opacity=".65"/>`).join(""),
  // The same pixel heart and star as the app's icons
  hearts: (a, b) => `<path shape-rendering="crispEdges" transform="translate(5 6) scale(2)" fill="${b}" d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z"/>`,
  stars: (a, b) => `<path shape-rendering="crispEdges" transform="translate(5 5) scale(2)" fill="${b}" d="M3 0h1v2h1v1h2v1H5v1H4v2H3V5H2V4H0V3h2V2h1z"/>`
};

// CSS background for a design. `tile` = how big one repeat is, in px.
function patternCss(pattern, a, b, tile) {
  const t = tile + "px " + tile + "px";
  if (pattern === "stripes") { const w = Math.max(3, Math.round(tile / 3)); return `repeating-linear-gradient(45deg, ${a} 0 ${w}px, ${b} ${w}px ${w * 2}px)`; }
  if (pattern === "dots") { return `radial-gradient(circle, ${b} 30%, transparent 34%) 0 0 / ${t} round, ${a}`; }
  if (pattern === "checks") { return `conic-gradient(${b} 25%, ${a} 0 50%, ${b} 0 75%, ${a} 0) 0 0 / ${t} round`; }
  if (TILES[pattern]) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${TILES[pattern](a, b)}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / ${t} round, ${a}`;
  }
  return a;
}

// Builds (or updates) the frame + picture for a photo's settings.
export function drawPhoto(host, photo) {
  let frame = host.querySelector(".mp-frame");
  if (!frame) {
    frame = el("div", "mp-frame");
    const box = el("div", "mp-photo-in");
    const img = el("img");
    img.alt = "Your photo";
    img.draggable = false;
    box.append(img, el("span", "mp-photo-wait mp-small", "Photo is on its way…"));
    frame.append(box);
    host.append(frame);
  }
  const b = photo.border, none = b.style === "none", size = none ? 0 : b.size;
  // Scallops: each bump is 1.5x the thickness wide, and the design's tile matches it, so a flower sits in every bump.
  const bump = Math.max(8, Math.round(size * 1.5));
  frame.className = "mp-frame is-" + b.style;
  frame.style.setProperty("--size", size + "px");
  frame.style.setProperty("--bump", bump + "px");
  frame.style.setProperty("--line", realColor(b.color2));
  frame.style.setProperty("--main", realColor(b.color));
  frame.style.background = none ? "transparent" : patternCss(b.pattern, realColor(b.color), realColor(b.color2), b.style === "scallop" ? bump : Math.max(10, size));
  const img = frame.querySelector("img");
  img.style.objectFit = photo.fit;
  img.style.objectPosition = photo.x + "% " + photo.y + "%";
  if (img.dataset.file !== photo.file.id) { img.dataset.file = photo.file.id; img.removeAttribute("src"); fillImage(img); }
}

/* ------------------------------------------------------------ the "Edit photo" pop-up
   You edit a copy (draft). Nothing changes on the page until Save. */
const PREVIEW_H = { row: 320, short: 160, medium: 280, tall: 440 };   // about how tall each choice is on the page
let draft = null, opts = null, returnFocus = null;

export function photoEditorOpen() { return !$("mp-photo-modal").hidden; }

// options: { width (px on the page), onSave(photo), onRemove() }
export function openPhotoEditor(photo, options) {
  draft = normPhoto(JSON.parse(JSON.stringify(photo)));
  opts = options;
  returnFocus = document.activeElement;
  $("mp-photo-preview").textContent = "";
  drawFields();
  drawPreview();
  $("mp-photo-modal").hidden = false;
  document.body.classList.add("mp-noscroll");
  $("mp-photo-x").focus();
}

function close() {
  if (!photoEditorOpen()) { return; }
  $("mp-photo-modal").hidden = true;
  document.body.classList.remove("mp-noscroll");
  draft = null;
  if (returnFocus && document.body.contains(returnFocus)) { returnFocus.focus({ preventScroll: true }); }
}

function drawPreview() {
  const host = $("mp-photo-preview");
  host.style.aspectRatio = String(clamp(opts.width / PREVIEW_H[draft.height], .55, 2.6));
  host.classList.toggle("can-drag", draft.fit === "cover");
  $("mp-photo-tip").hidden = draft.fit !== "cover";
  drawPhoto(host, draft);
}

// A labelled row of choices; the picked one is highlighted.
function choices(label, list, current, onPick, decorate) {
  const f = el("div", "mp-field");
  f.append(el("span", "mp-field-label", label));
  const row = el("div", "mp-choices");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  list.forEach(([value, name]) => {
    const b = popButton(name, "mp-choice", () => { onPick(value); drawFields(label + value); drawPreview(); });
    b.dataset.key = label + value;
    b.setAttribute("aria-pressed", value === current ? "true" : "false");
    if (decorate) { b.prepend(decorate(value)); }
    row.append(b);
  });
  f.append(row);
  return f;
}

// Theme colors first, then the usual swatches, then "any color".
function colors(label, current, onPick) {
  const f = el("div", "mp-field");
  f.append(el("span", "mp-field-label", label));
  const row = el("div", "mp-swatches");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  THEME_COLORS.concat(SWATCHES.map((hex) => [hex, "Color " + hex])).forEach(([value, name], i) => {
    if (i === THEME_COLORS.length) { row.append(el("span", "mp-swatch-gap")); }
    const b = popButton("", "mp-swatch", () => { onPick(value); drawFields(label + value); drawPreview(); });
    b.dataset.key = label + value;
    b.style.background = realColor(value);
    b.title = name;
    b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", value === current ? "true" : "false");
    row.append(b);
  });
  const any = el("input", "mp-color-input");
  any.type = "color";
  any.value = /^#[0-9a-f]{6}$/i.test(realColor(current)) ? realColor(current) : "#888888";
  any.title = "Pick any color";
  any.setAttribute("aria-label", label + ": pick any color");
  // "input" fires while you drag around the color picker, so the preview follows along.
  any.addEventListener("input", () => {
    onPick(any.value.toLowerCase());
    row.querySelectorAll(".mp-swatch").forEach((s) => s.setAttribute("aria-pressed", "false"));
    drawPreview();
  });
  row.append(any);
  f.append(row);
  return f;
}

// focusKey: the button you just pressed (this redraws all of them, so we put the focus back on it).
function drawFields(focusKey) {
  const host = $("mp-photo-fields"), b = draft.border;
  host.replaceChildren(
    choices("Photo", FITS, draft.fit, (v) => { draft.fit = v; }),
    choices("Height", HEIGHTS, draft.height, (v) => { draft.height = v; }),
    choices("Border style", STYLES, b.style, (v) => { b.style = v; })
  );
  if (b.style !== "none") {
    const thick = el("label", "mp-field");
    const name = el("span", "mp-field-label", "Thickness: " + b.size);
    const slide = el("input", "mp-photo-range");
    slide.type = "range";
    slide.min = THICK_MIN; slide.max = THICK_MAX; slide.value = b.size;
    slide.addEventListener("input", () => { b.size = Number(slide.value); name.textContent = "Thickness: " + b.size; drawPreview(); });
    thick.append(name, slide);
    host.append(thick,
      choices("Design", PATTERNS, b.pattern, (v) => { b.pattern = v; }, (v) => {
        const chip = el("i", "mp-choice-chip");
        chip.style.background = patternCss(v, realColor(b.color), realColor(b.color2), 11);
        return chip;
      }),
      colors("Border color", b.color, (v) => { b.color = v; }));
    // The second color is only used by the designs and the stitching.
    if (b.pattern !== "solid" || b.style === "stitch") {
      host.append(colors(b.pattern === "solid" ? "Stitch color" : "Design color", b.color2, (v) => { b.color2 = v; }));
    }
  }
  if (focusKey) { const again = [...host.querySelectorAll("[data-key]")].find((n) => n.dataset.key === focusKey); if (again) { again.focus(); } }
}

// Slides a cropped photo around inside its box. dx/dy = how far the picture should move, in px.
function slide(dx, dy) {
  const img = $("mp-photo-preview").querySelector("img");
  if (!img || !img.naturalWidth || draft.fit !== "cover") { return; }
  const scale = Math.max(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
  const extraX = img.naturalWidth * scale - img.clientWidth, extraY = img.naturalHeight * scale - img.clientHeight;   // hidden part
  if (extraX > 1) { draft.x = clamp(draft.x - dx / extraX * 100, 0, 100); }
  if (extraY > 1) { draft.y = clamp(draft.y - dy / extraY * 100, 0, 100); }
  img.style.objectPosition = draft.x + "% " + draft.y + "%";
}

export function wirePhotoEditor() {
  const modal = $("mp-photo-modal"), prev = $("mp-photo-preview"), input = el("input");
  input.type = "file";
  input.accept = "image/*";
  $("mp-photo-x").addEventListener("click", close);
  $("mp-photo-backdrop").addEventListener("click", close);
  $("mp-photo-save").addEventListener("click", () => { const done = normPhoto(draft); const save = opts.onSave; close(); save(done); });
  $("mp-photo-remove").addEventListener("click", () => { const remove = opts.onRemove; close(); remove(); });
  $("mp-photo-swap").addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files[0], editing = draft;
    input.value = "";
    if (!file) { return; }
    try {
      const stored = await storePhoto(file);
      if (draft !== editing) { return; }   // the pop-up was closed meanwhile (the leftover file is tidied at the next start)
      draft.file = stored;
      draft.x = draft.y = 50;
      drawPreview();
    } catch (e) { toast(e.message, "error"); }
  });
  modal.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") { trapFocus(e, "#mp-photo-modal .mp-modal-box"); }
  });
  // Drag the preview (or use the arrow keys on it) to choose which part shows.
  let last = null;
  prev.tabIndex = 0;
  prev.setAttribute("role", "group");
  prev.setAttribute("aria-label", "Photo preview. Arrow keys move the photo inside its box.");
  prev.addEventListener("pointerdown", (e) => { last = e; prev.setPointerCapture(e.pointerId); });
  prev.addEventListener("pointermove", (e) => { if (last) { slide(e.clientX - last.clientX, e.clientY - last.clientY); last = e; } });
  ["pointerup", "pointercancel"].forEach((t) => prev.addEventListener(t, () => { last = null; }));
  prev.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (by) { e.preventDefault(); slide(by[0], by[1]); }
  });
}
