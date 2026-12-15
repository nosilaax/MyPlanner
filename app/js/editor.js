/* =====================================================================
   editor.js — the card editor pop-up (open a card, or "+ New card").

   Fields: Title, Bucket, Priority, Due date, Tags, Description and
   Notes (both rich text: bold/italic/underline, lists, links), a
   Checklist (to-dos linked to the card) and Attachments.

   How saving works:
     - Title/bucket/priority/date/tags/description/notes are saved when
       you press Save. Closing with unsaved changes asks "Discard?".
     - Attachments and checklist items save instantly (like the work
       version did). On a NEW card, added files wait and are attached
       when you press Create; Cancel throws them away.

   Safety: rich text that's pasted in is cleaned (cleanHtml) so only
   simple formatting survives — no scripts, no tracking images, etc.
   ===================================================================== */
import { $, el, uid, popButton, fileExt, fmtSize, toast } from "./utils.js";
import { state, save, PRIORITIES } from "./store.js";
import { fillCategorySelect, wireCategoryPicker } from "./cats.js";
import { putFile, getFile, deleteFile } from "./files.js";
import { findCard, createCard, boardChanged, isCardDone } from "./board.js";
import { cardTodos, cardBoxIn, addCardBox, toggleTodoById, renderTodos } from "./todos.js";

const MAX_FILE_BYTES = 25 * 1024 * 1024;   // 25 MB per file
const MAX_FILES = 50;                       // per card
const INLINE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "pdf", "txt"];   // these open in a tab; others download

// Everything about the card that's open right now.
const ed = {
  id: null,          // the card's id, or null for a new card
  newId: null,       // a new card gets its id up front (its staged files are stored under it)
  initial: null,     // field values when the editor opened (to spot unsaved changes)
  tags: [],
  desc: null, notes: null,   // the two rich-text boxes (see makeRte)
  staged: [],        // NEW card only: files waiting for "Create"
  asking: null,      // id of the attachment showing "Remove this attachment?"
  confirm: null,     // "discard" or "delete" while the footer is asking a question
  urls: [],          // temporary blob: links we made (cleaned up on close)
  returnFocus: null
};

/* ------------------------------------------------------------ rich text: cleaning + the little editor */
const KEEP_TAGS = /^(B|STRONG|I|EM|U|S|STRIKE|P|DIV|SPAN|BR|UL|OL|LI|A|H[1-6]|BLOCKQUOTE|PRE|CODE|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|HR|SUB|SUP)$/;
const DROP_TAGS = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META|BASE|FORM|FRAME|FRAMESET|SVG|MATH|TEMPLATE|NOSCRIPT|TEXTAREA|INPUT|BUTTON|SELECT|TITLE|HEAD|APPLET|IMG)$/;
const KEEP_ATTRS = /^(href|title|colspan|rowspan)$/;
const SAFE_URL = /^(https?:|mailto:|tel:|#)/i;

// Keeps only "safe" tags and attributes. DOMParser builds an inert copy (nothing in it runs).
// Tags that aren't allowed are unwrapped (their text stays); dangerous ones are removed completely.
export function cleanHtml(html) {
  const doc = new DOMParser().parseFromString("<body>" + (html || "") + "</body>", "text/html");
  (function walk(node) {
    [...node.childNodes].forEach((c) => {
      if (c.nodeType === 3) { return; }              // plain text: keep
      if (c.nodeType !== 1) { c.remove(); return; }  // comments etc.: drop
      const tag = c.nodeName.toUpperCase();
      if (DROP_TAGS.test(tag)) { c.remove(); return; }
      walk(c);
      if (!KEEP_TAGS.test(tag)) {
        while (c.firstChild) { node.insertBefore(c.firstChild, c); }
        c.remove();
        return;
      }
      [...c.attributes].forEach((a) => {
        const name = a.name.toLowerCase(), v = (a.value || "").trim();
        if (!KEEP_ATTRS.test(name) || (name === "href" && !SAFE_URL.test(v))) { c.removeAttribute(a.name); }
      });
      if (tag === "A") { c.setAttribute("target", "_blank"); c.setAttribute("rel", "noopener noreferrer"); }
    });
  })(doc.body);
  return doc.body.innerHTML;
}

function hasContent(html) { return html.replace(/<[^>]*>|&nbsp;|\s/g, "") !== ""; }

// Builds a rich-text box (toolbar + editable area) inside `host`.
// Returns { set(html), get(), dirty() }.
// (document.execCommand is old but still the simplest way to do bold/lists without a library.)
function makeRte(host, labelId, placeholder) {
  let initial = "";
  let saved = null;
  const bar = el("div", "mp-rte-bar");
  const linkRow = el("div", "mp-rte-link");
  linkRow.hidden = true;
  const linkInput = el("input", "mp-input");
  linkInput.type = "url";
  linkInput.placeholder = "https://…";
  linkInput.setAttribute("aria-label", "Link address");
  const linkAdd = popButton("Add link", "mp-btn mp-btn-sm mp-btn-primary", addLink);
  const linkCancel = popButton("Cancel", "mp-btn mp-btn-sm", closeLink);
  linkRow.appendChild(linkInput); linkRow.appendChild(linkAdd); linkRow.appendChild(linkCancel);

  const area = el("div", "mp-rte-area");
  area.contentEditable = "true";
  area.setAttribute("role", "textbox");
  area.setAttribute("aria-multiline", "true");
  area.setAttribute("aria-labelledby", labelId);
  area.setAttribute("data-placeholder", placeholder);

  [["bold", "B", "Bold (Ctrl+B)"], ["italic", "I", "Italic (Ctrl+I)"], ["underline", "U", "Underline (Ctrl+U)"], null,
   ["insertUnorderedList", "• List", "Bulleted list"], ["insertOrderedList", "1. List", "Numbered list"], null,
   ["link", "🔗 Link", "Add link"], ["removeFormat", "Clear", "Clear formatting"]].forEach((b) => {
    if (!b) { bar.appendChild(el("span", "mp-rte-sep")); return; }
    const btn = el("button", "mp-rte-btn", b[1]);
    btn.type = "button";
    btn.title = b[2];
    btn.setAttribute("aria-label", b[2]);
    if (b[0] === "bold") { btn.style.fontWeight = "900"; }
    if (b[0] === "italic") { btn.style.fontStyle = "italic"; }
    if (b[0] === "underline") { btn.style.textDecoration = "underline"; }
    btn.addEventListener("mousedown", (e) => e.preventDefault());   // keep the text selection when clicking a button
    btn.addEventListener("click", () => {
      if (b[0] === "link") {
        const s = window.getSelection();
        saved = s.rangeCount && area.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
        linkRow.hidden = false;
        linkInput.value = "";
        linkInput.focus();
        return;
      }
      area.focus();
      document.execCommand(b[0], false, null);
      if (b[0] === "removeFormat") { document.execCommand("unlink", false, null); }
    });
    bar.appendChild(btn);
  });

  function closeLink() { linkRow.hidden = true; area.focus(); }
  function addLink() {
    const url = linkInput.value.trim();
    if (!/^(https?:\/\/|mailto:)/i.test(url)) { linkInput.classList.add("is-invalid"); return; }
    linkInput.classList.remove("is-invalid");
    area.focus();
    const s = window.getSelection();
    if (saved) { s.removeAllRanges(); s.addRange(saved); }
    if (!saved || saved.collapsed) {
      const a = document.createElement("a");
      a.href = url;
      a.textContent = url;
      document.execCommand("insertHTML", false, a.outerHTML);
    } else {
      document.execCommand("createLink", false, url);
    }
    linkRow.hidden = true;
  }
  linkInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); addLink(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeLink(); }
  });
  // Pasting: clean the HTML first (or paste plain text).
  area.addEventListener("paste", (e) => {
    const cd = e.clipboardData;
    if (!cd) { return; }
    e.preventDefault();
    const html = cd.getData("text/html");
    if (html) { document.execCommand("insertHTML", false, cleanHtml(html)); }
    else { document.execCommand("insertText", false, cd.getData("text/plain")); }
  });
  // Files dropped into the text would become huge inline images; attachments handle files instead.
  area.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { e.preventDefault(); } });

  host.textContent = "";
  host.appendChild(bar); host.appendChild(linkRow); host.appendChild(area);
  return {
    set(html) { area.innerHTML = cleanHtml(html); initial = area.innerHTML; linkRow.hidden = true; },
    dirty() { return area.innerHTML !== initial; },
    get() { const h = cleanHtml(area.innerHTML); return hasContent(h) ? h : ""; }
  };
}

/* ------------------------------------------------------------ footer message */
function edMsg(text, isError) {
  const m = $("mp-ed-msg");
  m.textContent = text || "";
  m.className = "mp-ed-msg" + (isError ? " is-error" : "");
}

/* ------------------------------------------------------------ attachments */
function filesLabel(n) { return n + " attachment" + (n === 1 ? "" : "s"); }
function currentCard() { return ed.id ? findCard(ed.id) : null; }
function fileList() { const c = currentCard(); return c ? c.files : ed.staged; }

// Gives a link the file's bytes when it's clicked (made on demand, so opening the editor stays fast).
function wireFileLink(a, f, download) {
  a.href = "#";
  a.addEventListener("click", (e) => {
    if (a.getAttribute("data-ready")) { return; }   // already has a real link: let the browser follow it
    e.preventDefault();
    getFile(f.id).then((blob) => {
      if (!blob) { toast("Couldn't find " + f.name + " on this device. (Files aren't in old backups made without them.)", "error"); return; }
      const url = URL.createObjectURL(blob);
      ed.urls.push(url);
      a.href = url;
      a.setAttribute("data-ready", "1");
      if (download || INLINE_EXT.indexOf(fileExt(f.name)) < 0) { a.setAttribute("download", f.name); } else { a.target = "_blank"; a.rel = "noopener"; }
      a.click();
    }).catch((err) => toast("Couldn't open " + f.name + ": " + err.message, "error"));
  });
}

function renderFiles() {
  const list = $("mp-ed-files-list");
  list.textContent = "";
  const files = fileList();
  files.forEach((f) => {
    const li = el("li", "mp-file" + (ed.id ? "" : " is-staged"));
    li.setAttribute("data-file", f.id);
    li.appendChild(el("span", "mp-file-ext", fileExt(f.name) || "file"));
    const a = el("a", "mp-file-name", f.name);
    a.title = f.name;
    wireFileLink(a, f, false);
    li.appendChild(a);
    const meta = el("span", "mp-file-meta", fmtSize(f.size));
    if (ed.id) { meta.appendChild(el("span", "mp-file-date", " · " + new Date(f.date).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }))); }
    else { meta.appendChild(document.createTextNode(" · attaches on create")); }
    li.appendChild(meta);
    if (ed.asking === f.id) {
      const ask = el("span", "mp-file-ask", "Remove this attachment?");
      ask.appendChild(popButton("Remove", "mp-btn mp-btn-sm", () => { ed.asking = null; removeFile(f); }));
      ask.appendChild(popButton("Cancel", "mp-btn mp-btn-sm mp-btn-primary", () => { ed.asking = null; renderFiles(); }));
      li.appendChild(ask);
    } else {
      const dl = el("a", "mp-file-dl", "⤓");
      dl.setAttribute("aria-label", "Download " + f.name);
      dl.title = "Download";
      wireFileLink(dl, f, true);
      li.appendChild(dl);
      const x = popButton("×", "mp-x", () => {
        if (!ed.id) { removeFile(f); return; }   // a staged file isn't saved anywhere yet, so no need to ask
        ed.asking = f.id;
        renderFiles();
        const b = list.querySelector(".mp-file-ask .mp-btn-primary");
        if (b) { b.focus(); }
      });
      x.setAttribute("aria-label", "Remove " + f.name);
      x.title = "Remove";
      li.appendChild(x);
    }
    list.appendChild(li);
  });
  $("mp-ed-files-count").textContent = files.length ? "(" + files.length + ")" : "";
}

// Stores the files in IndexedDB right away, then lists them on the card (or stages them on a new card).
function addFiles(fileListIn) {
  let files = [...(fileListIn || [])];
  if (!files.length || !ed.initial) { return; }
  const bad = [];
  files = files.filter((f) => {
    if (!f.size) { bad.push(f.name + " is empty"); return false; }
    if (f.size > MAX_FILE_BYTES) { bad.push(f.name + " is over 25 MB"); return false; }
    return true;
  });
  const room = Math.max(0, MAX_FILES - fileList().length);
  if (files.length > room) { bad.push("A card can hold " + MAX_FILES + " files"); files = files.slice(0, room); }
  if (bad.length) { edMsg(bad.join(". ") + ".", true); }
  const cardId = ed.id, seq = ed.newId;
  files.forEach((file) => {
    const meta = { id: "f_" + uid(), name: file.name || "file", size: file.size, type: file.type || "", date: Date.now() };
    putFile(meta.id, file).then(() => {
      // The editor may have closed or moved on while the file was being stored.
      if (cardId) {
        const c = findCard(cardId);
        if (!c) { deleteFile(meta.id); return; }
        c.files.push(meta);
        c.updated = Date.now();
        save();
        boardChanged();
      } else if (ed.newId === seq && !$("mp-modal").hidden) {
        ed.staged.push(meta);
      } else {
        deleteFile(meta.id);
        return;
      }
      if (!$("mp-modal").hidden && ed.id === cardId) { renderFiles(); }
    }).catch((err) => {
      toast("Couldn't store " + meta.name + " (" + (err && err.message ? err.message : "storage error") + "). The device may be out of space.", "error");
    });
  });
}

function removeFile(f) {
  const c = currentCard();
  if (c) {
    c.files = c.files.filter((x) => x.id !== f.id);
    c.updated = Date.now();
    save();
    boardChanged();
  } else {
    ed.staged = ed.staged.filter((x) => x.id !== f.id);
  }
  deleteFile(f.id).catch(() => {});
  renderFiles();
  $("mp-ed-files").focus();
}

// Pasted screenshots are called "image.png"; give them a name with the date and time instead.
function namePasted(f) {
  if (f.name && !/^image\.[a-z0-9]+$/i.test(f.name)) { return f; }
  const ext = ((f.type || "").split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
  const d = new Date(), p = (n) => (n < 10 ? "0" : "") + n;
  const name = "screenshot-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + "." + ext;
  try { return new File([f], name, { type: f.type }); } catch (e) { return f; }
}

function clipboardFiles(cd) {
  if (!cd) { return []; }
  let out = [];
  [...(cd.items || [])].forEach((item) => { if (item.kind === "file") { const f = item.getAsFile(); if (f) { out.push(f); } } });
  if (!out.length && cd.files) { out = [...cd.files]; }
  return out.map(namePasted);
}

function wireFiles() {
  const modal = $("mp-modal"), box = modal.querySelector(".mp-modal-box"), input = $("mp-ed-files-input");
  let depth = 0;
  $("mp-ed-files-add").addEventListener("click", () => input.click());
  input.addEventListener("change", () => { addFiles(input.files); input.value = ""; });
  const hasFiles = (e) => { const t = e.dataTransfer && e.dataTransfer.types; return !!t && [...t].indexOf("Files") >= 0; };
  const endDrag = () => { depth = 0; box.classList.remove("is-dropping"); };
  // Listening on the whole pop-up means a file dropped on the dark backdrop doesn't open in the tab (and lose your edits).
  modal.addEventListener("dragenter", (e) => { if (!hasFiles(e)) { return; } e.preventDefault(); depth++; box.classList.add("is-dropping"); });
  modal.addEventListener("dragover", (e) => { if (!hasFiles(e)) { return; } e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
  modal.addEventListener("dragleave", (e) => { if (!hasFiles(e)) { return; } depth = Math.max(0, depth - 1); if (!depth) { box.classList.remove("is-dropping"); } });
  modal.addEventListener("drop", (e) => { if (!hasFiles(e)) { return; } e.preventDefault(); endDrag(); addFiles(e.dataTransfer.files); });
  window.addEventListener("dragend", endDrag);
  // Ctrl+V anywhere in the editor (except inside a text box) attaches a copied file or screenshot.
  box.addEventListener("paste", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']")) { return; }
    const files = clipboardFiles(e.clipboardData);
    if (!files.length) { return; }
    e.preventDefault();
    addFiles(files);
  });
}

/* ------------------------------------------------------------ checklist (to-dos linked to the card) */
function renderChecklist() {
  const host = $("mp-ed-todos");
  host.textContent = "";
  if (!ed.id) {
    host.appendChild(el("p", "mp-small mp-muted", "Create the card first, then add checklist steps here."));
    $("mp-ed-todos-count").textContent = "";
    return;
  }
  const todos = cardTodos(ed.id);
  const doneN = todos.filter((t) => t.done).length;
  $("mp-ed-todos-count").textContent = todos.length ? "(" + doneN + "/" + todos.length + ")" : "";
  const ul = el("ul", "mp-ed-todo-list");
  todos.forEach((t) => {
    const li = el("li", "mp-ed-todo" + (t.done ? " is-done" : ""));
    const label = el("label", "mp-check-label");
    const cb = el("input", "mp-check");
    cb.type = "checkbox";
    cb.checked = t.done;
    cb.addEventListener("change", () => { toggleTodoById(t.id, cb.checked); renderChecklist(); });
    label.appendChild(cb);
    label.appendChild(el("span", null, t.text));
    li.appendChild(label);
    ul.appendChild(li);
  });
  if (todos.length) { host.appendChild(ul); }

  if (isCardDone(findCard(ed.id))) {
    host.appendChild(el("p", "mp-small mp-muted", "This card is in a Done bucket, so its checklist is closed."));
    return;
  }
  // Add a step: goes into the card's category on Today (or This Week if that's the only one). Makes one if needed.
  const form = el("form", "mp-add mp-ed-todo-add");
  form.noValidate = true;
  const input = el("input", "mp-input mp-input-sm");
  input.placeholder = "Add a checklist step…";
  input.maxLength = 500;
  input.setAttribute("aria-label", "New checklist step");
  const add = el("button", "mp-btn mp-btn-sm mp-btn-primary", "Add");
  add.type = "submit";
  form.appendChild(input);
  form.appendChild(add);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    const box = cardBoxIn("daily", ed.id) || cardBoxIn("weekly", ed.id) || addCardBox(ed.id, "daily");
    if (!box) { edMsg("You have too many to-do categories. Remove one on Home first.", true); return; }
    state.data.todos[box.list].push({ id: uid(), text, done: false, box: box.id, desc: "" });
    save();
    renderTodos();
    document.dispatchEvent(new CustomEvent("mp:todos"));
    renderChecklist();
    const again = $("mp-ed-todos").querySelector("input.mp-input");
    if (again) { again.focus(); }
  });
  host.appendChild(form);
  host.appendChild(el("p", "mp-small mp-muted", "Steps also show as a to-do category on Home" +
    (cardBoxIn("weekly", ed.id) && !cardBoxIn("daily", ed.id) ? " (This Week)." : " (Today).")));
}

/* ------------------------------------------------------------ fields */
function fillSelect(sel, options, value) {
  sel.textContent = "";
  options.forEach((o) => { const opt = el("option", null, o.label); opt.value = o.value; sel.appendChild(opt); });
  sel.value = value;
}

function renderTags() {
  const box = $("mp-ed-tags"), input = $("mp-ed-tag-input");
  box.querySelectorAll(".mp-tag").forEach((t) => t.remove());
  ed.tags.forEach((t, i) => {
    const chip = el("span", "mp-tag");
    chip.appendChild(el("span", null, t));
    const x = popButton("×", null, () => { ed.tags.splice(i, 1); renderTags(); input.focus(); });
    x.setAttribute("aria-label", "Remove tag " + t);
    chip.appendChild(x);
    box.insertBefore(chip, input);
  });
}

function addTag(raw) {
  const t = (raw || "").replace(/\s+/g, " ").replace(/[;,]/g, "").trim();
  if (!t) { return; }
  if (!ed.tags.some((x) => x.toLowerCase() === t.toLowerCase()) && ed.tags.length < 30) { ed.tags.push(t); renderTags(); }
}

// The simple fields as one object, so "did anything change?" is easy to answer.
function editorValues() {
  return {
    title: $("mp-ed-title").value.replace(/\s+/g, " ").trim(),
    bucket: $("mp-ed-bucket").value,
    priority: $("mp-ed-priority").value,
    due: $("mp-ed-due").value,
    cat: $("mp-ed-cat").value,
    tags: ed.tags.join("\u0001")
  };
}

function editorDirty() {
  if (!ed.initial) { return false; }
  const now = editorValues();
  return Object.keys(now).some((k) => now[k] !== ed.initial[k]) || ed.desc.dirty() || ed.notes.dirty() ||
    ed.staged.length > 0 || !!$("mp-ed-tag-input").value.trim();
}

/* ------------------------------------------------------------ open / close / save / delete */
// id = a card's id, or null for a new card. preset can fill in { due, bucket, title } for a new card.
export function openEditor(id, preset = {}) {
  const card = id ? findCard(id) : null;
  if (id && !card) { toast("That card doesn't exist any more.", "error"); return; }
  if (!$("mp-modal").hidden) { closeEditor(true); }
  ed.id = card ? card.id : null;
  ed.newId = card ? null : "c_" + uid();
  ed.staged = [];
  ed.asking = null;
  ed.confirm = null;
  ed.returnFocus = document.activeElement;
  const b = state.data.board;

  $("mp-ed-heading-text").textContent = card ? "Edit card" : "New card";
  $("mp-ed-save").textContent = card ? "Save" : "Create card";
  $("mp-ed-delete").hidden = !card;
  $("mp-ed-title").value = card ? card.title : (preset.title || "");
  $("mp-ed-title").classList.remove("is-invalid");
  fillSelect($("mp-ed-bucket"), b.buckets.map((k) => ({ value: k.id, label: k.name + (k.done ? " ✓" : "") })),
    card ? card.bucket : (preset.bucket && b.buckets.some((k) => k.id === preset.bucket) ? preset.bucket : b.buckets[0].id));
  fillSelect($("mp-ed-priority"), PRIORITIES.map((p) => ({ value: String(p.value), label: p.name })), String(card ? card.priority : 0));
  $("mp-ed-due").value = card ? card.due : (preset.due || "");
  // Category list = Home's to-do categories (cats.js). A preset lets the board's filter pre-pick one.
  fillCategorySelect($("mp-ed-cat"), card ? card.cat : (preset.cat || ""));
  $("mp-ed-cat-new").hidden = true;
  ed.tags = card ? card.tags.slice() : [];
  renderTags();
  $("mp-ed-tag-input").value = "";
  ed.desc.set(card ? card.desc : "");
  ed.notes.set(card ? card.notes : "");
  ed.initial = editorValues();
  if (!card) { ed.initial.title = ""; ed.initial.due = ""; }   // a preset title/date still counts as "something to save"
  renderFiles();
  renderChecklist();
  edMsg(card ? "Last changed " + new Date(card.updated).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  showConfirm(null);
  $("mp-modal").hidden = false;
  document.body.classList.add("mp-noscroll");
  $("mp-ed-title").focus();
}

function showConfirm(kind) {
  ed.confirm = kind;
  $("mp-ed-confirm").hidden = !kind;
  $("mp-ed-actions").hidden = !!kind;
  $("mp-ed-delete").style.visibility = kind ? "hidden" : "";
  if (kind === "discard") {
    $("mp-ed-confirm-text").textContent = "Discard your changes?";
    $("mp-ed-discard").textContent = "Discard";
    $("mp-ed-discard").classList.remove("mp-btn-danger");
    $("mp-ed-keep").focus();
  } else if (kind === "delete") {
    const c = currentCard();
    const n = c ? c.files.length : 0;
    $("mp-ed-confirm-text").textContent = "Delete this card?" + (n ? " Its " + filesLabel(n) + " go too." : "");
    $("mp-ed-discard").textContent = "Delete";
    $("mp-ed-discard").classList.add("mp-btn-danger");
    $("mp-ed-keep").focus();
  }
}

export function closeEditor(force) {
  if ($("mp-modal").hidden) { return; }
  if (!force && editorDirty()) { showConfirm("discard"); return; }
  // A new card that was never created: throw away the files we stored for it.
  ed.staged.forEach((f) => deleteFile(f.id).catch(() => {}));
  ed.staged = [];
  ed.urls.forEach((u) => URL.revokeObjectURL(u));
  ed.urls = [];
  ed.initial = null;
  ed.newId = null;
  $("mp-modal").hidden = true;
  document.body.classList.remove("mp-noscroll");
  if (ed.returnFocus && document.body.contains(ed.returnFocus)) { ed.returnFocus.focus({ preventScroll: true }); }
}

function saveEditor() {
  if (!ed.initial) { return; }
  addTag($("mp-ed-tag-input").value);     // a tag still being typed counts
  $("mp-ed-tag-input").value = "";
  const v = editorValues();
  if (!v.title) {
    $("mp-ed-title").classList.add("is-invalid");
    $("mp-ed-title").focus();
    edMsg("A title is required.", true);
    return;
  }
  const fields = { title: v.title, bucket: v.bucket, priority: parseInt(v.priority, 10) || 0, due: v.due, cat: v.cat,
    tags: ed.tags.slice(), desc: ed.desc.get(), notes: ed.notes.get() };
  if (ed.id) {
    const c = findCard(ed.id);
    if (!c) { closeEditor(true); return; }
    if (!editorDirty()) { closeEditor(true); toast("No changes to save."); return; }
    const wasDone = isCardDone(c);
    Object.assign(c, fields, { updated: Date.now(), _moved: c.bucket !== fields.bucket });
    closeEditor(true);
    boardChanged();
    toast(!wasDone && isCardDone(c) ? "“" + c.title + "” is done ★" : "Saved ✓");
  } else {
    const card = createCard(Object.assign({ id: ed.newId, files: ed.staged.slice() }, fields));
    if (!card) { return; }
    card._moved = true;
    ed.staged = [];          // they belong to the card now, so closing mustn't delete them
    closeEditor(true);
    boardChanged();
    toast("Added “" + card.title + "” ✓");
  }
}

function deleteCard() {
  const c = currentCard();
  if (!c) { return; }
  c.files.forEach((f) => deleteFile(f.id).catch(() => {}));
  state.data.board.cards = state.data.board.cards.filter((o) => o !== c);
  closeEditor(true);
  boardChanged();
  toast("Deleted “" + c.title + "”.");
}

// Keeps Tab key focus inside the pop-up while it's open (an accessibility must-have for dialogs).
function trapFocus(e, boxSel) {
  const box = document.querySelector(boxSel);
  const nodes = [...box.querySelectorAll("a[href], button:not([disabled]), input, select, [contenteditable='true'], [tabindex='0']")]
    .filter((n) => n.offsetParent !== null);
  if (!nodes.length) { return; }
  const first = nodes[0], last = nodes[nodes.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
export { trapFocus };

export function wireEditor() {
  ed.desc = makeRte($("mp-ed-desc"), "mp-ed-desc-label", "What is this about?");
  ed.notes = makeRte($("mp-ed-notes"), "mp-ed-notes-label", "Links, ideas, anything else…");
  wireFiles();
  $("mp-ed-form").addEventListener("submit", (e) => { e.preventDefault(); saveEditor(); });
  wireCategoryPicker($("mp-ed-cat"), $("mp-ed-cat-new"), $("mp-ed-cat-name"), $("mp-ed-cat-add"));
  $("mp-ed-cancel").addEventListener("click", () => closeEditor(false));
  $("mp-ed-x").addEventListener("click", () => closeEditor(false));
  $("mp-ed-backdrop").addEventListener("click", () => closeEditor(false));
  $("mp-ed-delete").addEventListener("click", () => showConfirm("delete"));
  $("mp-ed-discard").addEventListener("click", () => { if (ed.confirm === "delete") { deleteCard(); } else { closeEditor(true); } });
  $("mp-ed-keep").addEventListener("click", () => { showConfirm(null); $("mp-ed-title").focus(); });
  $("mp-ed-title").addEventListener("input", function () { this.classList.remove("is-invalid"); if ($("mp-ed-msg").classList.contains("is-error")) { edMsg(""); } });
  $("mp-ed-title").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); } });
  const tagInput = $("mp-ed-tag-input");
  tagInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";") { e.preventDefault(); addTag(tagInput.value); tagInput.value = ""; }
    else if (e.key === "Backspace" && !tagInput.value && ed.tags.length) { ed.tags.pop(); renderTags(); }
  });
  // On phones the keyboard may not send Enter/comma as a key press, so also react to a typed comma.
  tagInput.addEventListener("input", () => {
    if (/[,;]/.test(tagInput.value)) { tagInput.value.split(/[,;]/).forEach((t, i, a) => { if (i < a.length - 1) { addTag(t); } }); tagInput.value = tagInput.value.split(/[,;]/).pop(); }
  });
  $("mp-ed-tags").addEventListener("click", function (e) { if (e.target === this) { tagInput.focus(); } });
  $("mp-modal").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (ed.confirm) { showConfirm(null); $("mp-ed-title").focus(); } else { closeEditor(false); }
    } else if (e.key === "Tab") {
      trapFocus(e, "#mp-modal .mp-modal-box");
    }
  });
}

