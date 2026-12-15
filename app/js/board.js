/* =====================================================================
   board.js — the kanban Board screen.

   This replaces the work version's Azure DevOps board. Instead of
   columns coming from ADO, YOU make the columns ("buckets"):
     + Bucket          add one (name, color, "Done bucket" switch)
     ⋯ on a bucket     rename, recolor, WIP limit, Done switch,
                       move left/right, delete (its cards move next door)

   Cards:
     + New card        opens the card editor (editor.js)
     red + on a bucket opens the card editor for a new card in that bucket
     Filters           search titles, plus category / tag / created date / due date
     drag & drop       move between buckets or reorder (mouse/trackpad)
     ◀ ▶ buttons       move to the bucket on the left/right (great on a phone)
     click / Enter     open the card editor

   A card shows: priority stripe, title, due date (lights up like sticky
   notes do), priority chip, tags, checklist count (2/5) from its linked
   to-do category, a 📎 count for attachments, and its category (colored
   like the category on Home; see cats.js).

   A "Done" bucket means: cards in it are finished. Their due dates stop
   warning you, they don't count as "in progress", and their linked to-do
   categories grey out.
   ===================================================================== */
import { $, el, icon, uid, popButton, colorRow, placeUnder, parseDay, fmtDay, dueStatus, toast, dayKey, todayKey, inkFor } from "./utils.js";
import { state, save, MAX_BUCKETS, MAX_CARDS, PRIORITIES } from "./store.js";
import { renderStats } from "./home.js";
import { cardTodos, nextBelow, afterCardsChanged } from "./todos.js";
import { openEditor } from "./editor.js";
import { allCategories, catColor } from "./cats.js";

let cdrag = null;   // the card being dragged: { id }
let bpop = { mode: null, bucket: null, trigger: null, confirm: false, form: null };   // the bucket pop-over
// The board filters. Empty = "don't filter by this".
//   text           part of a card's title (typed in the search box)
//   cat            a category name, or "__none__" for cards with no category
//   tag            a tag (exact, ignoring capitals)
//   createdFrom/To "YYYY-MM-DD": the day the card was made is between these (either can be empty)
//   due            "overdue" | "today" | "week" (next 7 days) | "none" (no due date) | "range" (dueFrom/To)
const flt = { text: "", cat: "", tag: "", createdFrom: "", createdTo: "", due: "", dueFrom: "", dueTo: "" };

/* ------------------------------------------------------------ lookups (other files use these too) */
export function findCard(id) { return state.data.board.cards.find((c) => c.id === id) || null; }
export function bucketById(id) { return state.data.board.buckets.find((k) => k.id === id) || null; }
export function isCardDone(card) { const k = bucketById(card.bucket); return !!k && k.done; }
export function priorityName(p) { return (PRIORITIES.find((x) => x.value === p) || PRIORITIES[0]).name; }

// What the rest of the app should do after the board changes.
export function boardChanged() {
  renderBoard();
  renderStats();
  afterCardsChanged();                                      // to-do categories follow card titles / done-ness
  document.dispatchEvent(new CustomEvent("mp:board"));     // the calendar listens for this
  save();
}

// Makes a new card and puts it at the bottom of a bucket. Returns it (or null if the board is full).
export function createCard(fields) {
  const b = state.data.board;
  if (b.cards.length >= MAX_CARDS) { toast("Your board is full (" + MAX_CARDS + " cards). Delete a few first.", "error"); return null; }
  const now = Date.now();
  const card = Object.assign({ id: "c_" + uid(), title: "", bucket: b.buckets[0].id, priority: 0, due: "", tags: [],
    desc: "", notes: "", files: [], created: now, updated: now }, fields);
  b.cards.push(card);
  return card;
}

/* ------------------------------------------------------------ drawing */
// How many filters are switched on (the title search counts as one). 0 = showing everything.
function activeFilters() {
  return ["text", "cat", "tag", "due"].filter((k) => flt[k]).length + (flt.createdFrom || flt.createdTo ? 1 : 0);
}

function matchesFilter(c) {
  if (flt.text && c.title.toLowerCase().indexOf(flt.text.toLowerCase()) < 0) { return false; }
  if (flt.cat === "__none__" && c.cat) { return false; }
  if (flt.cat && flt.cat !== "__none__" && (c.cat || "").toLowerCase() !== flt.cat.toLowerCase()) { return false; }
  if (flt.tag && !c.tags.some((t) => t.toLowerCase() === flt.tag.toLowerCase())) { return false; }
  // Created date: compare "YYYY-MM-DD" text, which sorts the same way as the dates do.
  const made = dayKey(new Date(c.created));
  if (flt.createdFrom && made < flt.createdFrom) { return false; }
  if (flt.createdTo && made > flt.createdTo) { return false; }
  if (flt.due) {
    const today = todayKey();
    const week = dayKey(new Date(Date.now() + 7 * 86400000));
    if (flt.due === "none") { return !c.due; }
    if (!c.due) { return false; }
    if (flt.due === "overdue" && !(c.due < today && !isCardDone(c))) { return false; }
    if (flt.due === "today" && c.due !== today) { return false; }
    if (flt.due === "week" && (c.due < today || c.due > week)) { return false; }
    if (flt.due === "range" && ((flt.dueFrom && c.due < flt.dueFrom) || (flt.dueTo && c.due > flt.dueTo))) { return false; }
  }
  return true;
}

export function renderBoard(focusKey) {
  const host = $("mp-board");
  const { buckets, cards } = state.data.board;
  const shown = cards.filter(matchesFilter);
  host.textContent = "";

  // Which bucket is the "to do" one: the first bucket that isn't a Done bucket.
  // Every other non-Done bucket counts as "doing" (in progress). This only picks the
  // little square + badge colors in the header (To Do yellow ✎, Doing blue ▶, Done green ✓).
  const firstOpen = buckets.findIndex((b) => !b.done);

  buckets.forEach((k, idx) => {
    const stage = k.done ? "done" : idx === firstOpen ? "todo" : "doing";
    const col = el("div", "mp-col is-" + stage + "-col" + (k.color ? " has-color" : ""));
    col.setAttribute("data-bucket", k.id);
    if (k.color) { col.style.setProperty("--col-c", k.color); }
    const items = shown.filter((c) => c.bucket === k.id);
    const total = cards.filter((c) => c.bucket === k.id).length;

    // --- bucket header: dot, name, ✓ if Done, count (n or n/limit), ⋯ menu
    const head = el("div", "mp-col-head");
    const name = el("div", "mp-col-name");
    name.appendChild(el("span", "mp-col-dot"));
    name.appendChild(el("span", "mp-col-title", k.name));
    // The little badge after the name: ✎ for the to-do bucket, ▶ for in-progress ones, ✓ for Done buckets.
    const badge = {
      todo:  ["✎", "To-do bucket: new cards start here"],
      doing: ["▶", "In progress"],
      done:  ["✓", "Done bucket: cards here count as finished"]
    }[stage];
    const d = el("span", "mp-col-badge is-" + stage, badge[0]);
    d.title = badge[1];
    d.setAttribute("aria-label", badge[1]);
    name.appendChild(d);
    head.appendChild(name);
    const count = el("span", "mp-col-count", k.wip ? total + "/" + k.wip : String(total));
    if (k.wip && total > k.wip) { count.classList.add("is-over"); count.title = "Over your limit of " + k.wip; }
    else if (k.wip) { count.title = "Limit: " + k.wip; }
    head.appendChild(count);
    // Red "+" on the header line: a new card in THIS bucket (opens the card editor).
    const plus = el("button", "mp-col-plus", "+");
    plus.type = "button";
    plus.setAttribute("data-key", "colplus:" + k.id);
    plus.setAttribute("aria-label", "Add a card to " + k.name);
    plus.title = "Add a card to " + k.name;
    // If the board is filtered to one category, the new card starts in it.
    plus.addEventListener("click", () => openEditor(null, { bucket: k.id, cat: flt.cat && flt.cat !== "__none__" ? flt.cat : "" }));
    head.appendChild(plus);
    const menu = el("button", "mp-col-menu", "⋯");
    menu.type = "button";
    menu.setAttribute("data-key", "colmenu:" + k.id);
    menu.setAttribute("aria-label", "Options for bucket " + k.name);
    menu.setAttribute("aria-haspopup", "dialog");
    menu.setAttribute("aria-expanded", bpop.mode === "edit" && bpop.bucket === k ? "true" : "false");
    menu.title = "Rename, color, limit, move or delete";
    menu.addEventListener("click", () => openBucketPop("edit", k, menu));
    head.appendChild(menu);
    col.appendChild(head);

    // --- the cards
    const body = el("div", "mp-col-body");
    if (!items.length) { body.appendChild(el("div", "mp-col-empty", activeFilters() && total ? "No matches here" : "Drop a card here")); }
    items.forEach((c) => body.appendChild(cardEl(c, idx)));
    col.appendChild(body);

    wireColumnDrop(col, k.id, body);
    host.appendChild(col);
  });

  cards.forEach((c) => { delete c._moved; });
  const n = cards.length, m = shown.length;
  $("mp-board-meta").textContent = (activeFilters() ? m + " of " + n : n) + " card" + (n === 1 ? "" : "s");
  renderFilterButton();
  $("mp-bucket-new").disabled = buckets.length >= MAX_BUCKETS;
  if (focusKey) { const f = host.querySelector('[data-key="' + focusKey + '"]'); if (f) { f.focus(); } }
  if (!$("mp-bucket-pop").hidden) {
    if (bpop.mode === "edit" && buckets.indexOf(bpop.bucket) < 0) { closeBucketPop(false); }
    else {
      bpop.trigger = (bpop.mode === "edit" && host.querySelector('[data-key="colmenu:' + bpop.bucket.id + '"]')) || bpop.trigger;
      placeUnder($("mp-bucket-pop"), bpop.trigger);
    }
  }
}

function cardEl(c, idx) {
  const buckets = state.data.board.buckets;
  const done = isCardDone(c);
  const k = el("article", "mp-kcard" + (c._moved ? " is-moved" : "") + (done ? " is-done" : ""));
  k.draggable = true;
  k.tabIndex = 0;
  k.setAttribute("data-card", c.id);
  k.setAttribute("data-pri", String(c.priority));
  const st = done ? null : dueStatus(c.due, new Date());
  if (st) { k.classList.add("is-" + st.level); }

  // Category label above the title, in the category's color (from Home).
  if (c.cat) {
    const color = catColor(c.cat);
    const cat = el("span", "mp-kcat", c.cat);
    if (color) { cat.style.background = color; cat.style.color = inkFor(color); cat.style.borderColor = "transparent"; }
    cat.title = "Category: " + c.cat;
    k.appendChild(cat);
  }
  k.appendChild(el("div", "mp-ktitle", c.title));

  const meta = el("div", "mp-kmeta");
  const d = parseDay(c.due);
  if (d) {
    const due = el("span", "mp-chip mp-chip-due" + (st ? " is-" + st.level : ""));
    due.appendChild(icon("px-cal"));
    due.appendChild(document.createTextNode(st ? st.label + " · " + fmtDay(d) : fmtDay(d, true)));
    due.title = "Due " + fmtDay(d, true);
    meta.appendChild(due);
  }
  if (c.priority === 1) { meta.appendChild(el("span", "mp-chip mp-chip-p1", "High")); }
  else if (c.priority) { meta.appendChild(el("span", "mp-chip", priorityName(c.priority))); }
  c.tags.slice(0, 3).forEach((t) => meta.appendChild(el("span", "mp-chip mp-chip-tag", t)));
  if (c.tags.length > 3) { meta.appendChild(el("span", "mp-chip mp-chip-tag", "+" + (c.tags.length - 3))); }
  const todos = cardTodos(c.id);
  if (todos.length) {
    const doneN = todos.filter((t) => t.done).length;
    const chk = el("span", "mp-chip mp-chip-check" + (doneN === todos.length ? " is-all" : ""));
    chk.appendChild(icon("px-check"));
    chk.appendChild(document.createTextNode(doneN + "/" + todos.length));
    chk.title = doneN + " of " + todos.length + " checklist to-dos done";
    meta.appendChild(chk);
  }
  if (c.files.length) {
    const clip = el("span", "mp-chip mp-chip-clip");
    clip.appendChild(icon("px-clip"));
    clip.appendChild(document.createTextNode(String(c.files.length)));
    clip.title = c.files.length + " attachment" + (c.files.length === 1 ? "" : "s");
    meta.appendChild(clip);
  }
  if (meta.childNodes.length) { k.appendChild(meta); }

  // ◀ ▶ buttons move the card one bucket over.
  const arrows = el("div", "mp-karrows");
  [[-1, "◀"], [1, "▶"]].forEach(([dir, label]) => {
    const target = buckets[idx + dir];
    const b = el("button", "mp-arrow", label);
    b.type = "button";
    if (!target) { b.disabled = true; } else {
      b.setAttribute("aria-label", "Move “" + c.title + "” to " + target.name);
      b.title = "Move to " + target.name;
      b.addEventListener("click", () => moveCard(c.id, target.id, null, true));
    }
    arrows.appendChild(b);
  });
  k.appendChild(arrows);

  k.setAttribute("aria-label", c.title + ", in " + bucketById(c.bucket).name + (d ? ", due " + fmtDay(d, true) : "") +
    (c.priority ? ", " + priorityName(c.priority) + " priority" : "") + (c.cat ? ", category " + c.cat : ""));
  k.title = "Click to open";
  k.addEventListener("dragstart", (e) => {
    cdrag = { id: c.id };
    e.dataTransfer.setData("text/x-mp-card", c.id);
    e.dataTransfer.effectAllowed = "move";
    k.classList.add("is-dragging");
  });
  k.addEventListener("dragend", () => { k.classList.remove("is-dragging"); clearCardDropMarks(); cdrag = null; });
  k.addEventListener("click", (e) => { if (!e.target.closest("button")) { openEditor(c.id); } });
  k.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === k) { e.preventDefault(); openEditor(c.id); } });
  return k;
}

/* ------------------------------------------------------------ moving cards */
// Moves a card into bucket `bucketId`, just above card `beforeId` (or to the bottom).
export function moveCard(id, bucketId, beforeId, keepFocus) {
  const cards = state.data.board.cards;
  const c = findCard(id), k = bucketById(bucketId);
  if (!c || !k || beforeId === id) { return; }
  const fromDone = isCardDone(c);
  cards.splice(cards.indexOf(c), 1);
  c.bucket = bucketId;
  c.updated = Date.now();
  let at = beforeId ? cards.findIndex((o) => o.id === beforeId) : -1;
  if (at < 0) {
    cards.forEach((o, i) => { if (o.bucket === bucketId) { at = i + 1; } });
    if (at < 0) { at = cards.length; }
  }
  cards.splice(at, 0, c);
  c._moved = true;
  boardChanged();
  if (!fromDone && k.done) { toast("“" + c.title + "” is done ★"); }
  if (keepFocus) {
    const again = $("mp-board").querySelector('[data-card="' + id + '"]');
    if (again) { again.focus(); }
  }
}

function clearCardDropMarks() {
  $("mp-board").querySelectorAll(".is-over, .is-drop-before, .is-drop-end").forEach((n) => n.classList.remove("is-over", "is-drop-before", "is-drop-end"));
}

function wireColumnDrop(col, bucketId, body) {
  col.addEventListener("dragover", (e) => {
    if (!cdrag) { return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const next = nextBelow([...body.querySelectorAll(".mp-kcard:not(.is-dragging)")], e.clientY);
    clearCardDropMarks();
    col.classList.add("is-over");
    if (next) { next.classList.add("is-drop-before"); } else { body.classList.add("is-drop-end"); }
    col._before = next ? next.getAttribute("data-card") : null;
  });
  col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) { clearCardDropMarks(); } });
  col.addEventListener("drop", (e) => {
    if (!cdrag) { return; }
    e.preventDefault();
    const id = cdrag.id, before = col._before;
    clearCardDropMarks();
    cdrag = null;
    moveCard(id, bucketId, before);
  });
}

/* ------------------------------------------------------------ bucket pop-over (new bucket / bucket options) */
function openBucketPop(mode, bucket, trigger) {
  const p = $("mp-bucket-pop");
  if (!p.hidden && bpop.mode === mode && bpop.bucket === bucket) { closeBucketPop(true); return; }
  closeBucketPop(false);
  bpop = { mode, bucket, trigger, confirm: false,
    form: mode === "new" ? { name: "", color: "", done: false } : { name: bucket.name } };
  trigger.setAttribute("aria-expanded", "true");
  p.hidden = false;
  renderBucketPop();
  const first = p.querySelector("input:not([type=color]), button");
  if (first) { first.focus(); }
}

function closeBucketPop(restore) {
  const p = $("mp-bucket-pop");
  if (p.hidden) { return; }
  const t = bpop.trigger;
  p.hidden = true;
  p.textContent = "";
  bpop = { mode: null, bucket: null, trigger: null, confirm: false, form: null };
  if (t) { t.setAttribute("aria-expanded", "false"); }
  if (restore && t && document.body.contains(t)) { t.focus(); }
}

function nameClash(name, except) {
  return state.data.board.buckets.some((k) => k !== except && k.name.toLowerCase() === name.toLowerCase());
}

function renderBucketPop() {
  const p = $("mp-bucket-pop");
  p.textContent = "";
  const isNew = bpop.mode === "new";
  const k = bpop.bucket, f = bpop.form;
  p.setAttribute("aria-label", isNew ? "New bucket" : "Bucket options");
  p.appendChild(el("div", "mp-pop-title", isNew ? "New bucket" : k.name));

  // Name (+ Save for an existing bucket)
  const form = el("form", "mp-cat-form mp-bucket-form");
  form.noValidate = true;
  const name = el("input", "mp-input");
  name.maxLength = 40;
  name.placeholder = "Bucket name (e.g. Waiting on)";
  name.value = f.name;
  name.setAttribute("aria-label", "Bucket name");
  const msg = el("div", "mp-pop-msg");
  msg.setAttribute("aria-live", "polite");
  name.addEventListener("input", () => { f.name = name.value; msg.textContent = ""; });
  const nameRow = el("div", "mp-add");
  nameRow.appendChild(name);
  if (!isNew) { const ok = el("button", "mp-btn mp-btn-sm mp-btn-primary", "Rename"); ok.type = "submit"; nameRow.appendChild(ok); }
  form.appendChild(nameRow);
  form.appendChild(msg);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = f.name.replace(/\s+/g, " ").trim();
    if (!n || nameClash(n, k)) { msg.textContent = n ? "You already have a bucket called that." : "Give it a name."; name.focus(); return; }
    if (isNew) {
      const nb = { id: "k_" + uid(), name: n, color: f.color, wip: 0, done: f.done };
      state.data.board.buckets.push(nb);
      closeBucketPop(false);
      boardChanged();
      $("mp-board").scrollLeft = $("mp-board").scrollWidth;   // show the new bucket
      toast("Added the “" + n + "” bucket ✓");
    } else {
      k.name = n;
      boardChanged();
      renderBucketPop();
    }
  });
  p.appendChild(form);

  // Color
  p.appendChild(el("div", "mp-pop-label", "Color"));
  p.appendChild(colorRow(isNew ? f.color : k.color, (c) => {
    if (isNew) { f.color = c; } else { k.color = c; boardChanged(); }
    renderBucketPop();
  }));

  // "Done bucket" switch
  const doneLabel = el("label", "mp-check-label mp-pop-check");
  const doneBox = el("input");
  doneBox.type = "checkbox";
  doneBox.checked = isNew ? f.done : k.done;
  doneBox.addEventListener("change", () => {
    if (isNew) { f.done = doneBox.checked; } else { k.done = doneBox.checked; boardChanged(); }
  });
  doneLabel.appendChild(doneBox);
  doneLabel.appendChild(document.createTextNode(" Done bucket (cards here count as finished)"));
  p.appendChild(doneLabel);

  if (isNew) {
    const actions = el("div", "mp-pop-actions");
    actions.appendChild(popButton("Cancel", "mp-link-btn", () => closeBucketPop(true)));
    const add = popButton("Add bucket", "mp-btn mp-btn-sm mp-btn-primary", () => form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit")));
    actions.appendChild(add);
    p.appendChild(actions);
    placeUnder(p, bpop.trigger);
    return;
  }

  // WIP limit ("work in progress": warns you when a bucket has too many cards)
  const wipRow = el("label", "mp-pop-inline");
  wipRow.appendChild(el("span", null, "Card limit"));
  const wip = el("input", "mp-input mp-input-sm mp-wip-input");
  wip.type = "number";
  wip.min = "0";
  wip.max = "99";
  wip.placeholder = "none";
  wip.value = k.wip ? String(k.wip) : "";
  wip.setAttribute("aria-label", "Card limit for this bucket (empty for none)");
  wip.addEventListener("change", () => {
    const v = parseInt(wip.value, 10);
    k.wip = v > 0 ? Math.min(v, 99) : 0;
    boardChanged();
  });
  wipRow.appendChild(wip);
  p.appendChild(wipRow);

  // Move left / right
  const buckets = state.data.board.buckets, i = buckets.indexOf(k);
  const moveRow = el("div", "mp-pop-row");
  const left = popButton("◀ Move left", "mp-btn mp-btn-sm", () => swapBucket(k, -1));
  left.disabled = i === 0;
  const right = popButton("Move right ▶", "mp-btn mp-btn-sm", () => swapBucket(k, 1));
  right.disabled = i === buckets.length - 1;
  moveRow.appendChild(left);
  moveRow.appendChild(right);
  p.appendChild(moveRow);

  // Delete (asks first)
  const n = state.data.board.cards.filter((c) => c.bucket === k.id).length;
  const neighbor = buckets[i - 1] || buckets[i + 1];
  if (!neighbor) {
    p.appendChild(el("p", "mp-pop-hint", "This is your only bucket, so it can't be deleted."));
  } else if (bpop.confirm) {
    const conf = el("div", "mp-pop-confirm");
    conf.appendChild(el("div", null, "Delete “" + k.name + "”?" + (n ? " Its " + n + " card" + (n === 1 ? "" : "s") + " move to “" + neighbor.name + "”." : "")));
    const row = el("div", "mp-pop-row");
    row.appendChild(popButton("Delete", "mp-btn mp-btn-sm mp-btn-danger", () => {
      state.data.board.cards.forEach((c) => { if (c.bucket === k.id) { c.bucket = neighbor.id; } });
      state.data.board.buckets = buckets.filter((o) => o !== k);
      closeBucketPop(false);
      boardChanged();
      toast("Deleted the “" + k.name + "” bucket.");
    }));
    row.appendChild(popButton("Cancel", "mp-btn mp-btn-sm", () => { bpop.confirm = false; renderBucketPop(); }));
    conf.appendChild(row);
    p.appendChild(conf);
  } else {
    p.appendChild(popButton("Delete bucket…", "mp-link-btn mp-pop-del", () => {
      bpop.confirm = true;
      renderBucketPop();
      const b = p.querySelector(".mp-pop-confirm button");
      if (b) { b.focus(); }
    }));
  }
  placeUnder(p, bpop.trigger);
}

function swapBucket(k, dir) {
  const buckets = state.data.board.buckets, i = buckets.indexOf(k), j = i + dir;
  if (j < 0 || j >= buckets.length) { return; }
  buckets[i] = buckets[j];
  buckets[j] = k;
  boardChanged();
  renderBucketPop();
}

/* ------------------------------------------------------------ filters */
// "Filters (2)" shows how many are on; the panel underneath holds the choices.
function renderFilterButton() {
  const n = activeFilters();
  $("mp-board-filter-btn").textContent = "Filters" + (n ? " (" + n + ")" : "") + " ▾";
  $("mp-board-filter-btn").classList.toggle("is-on", n > 0);
  $("mp-flt-clear").hidden = !n;
}

// Fills the Category and Tag lists from what exists right now, keeping the current choice.
function fillFilterLists() {
  const cat = $("mp-flt-cat"), tag = $("mp-flt-tag");
  const opt = (sel, value, label) => { const o = document.createElement("option"); o.value = value; o.textContent = label; sel.appendChild(o); };
  cat.textContent = "";
  opt(cat, "", "Any category");
  opt(cat, "__none__", "No category");
  const names = allCategories().map((c) => c.name);
  state.data.board.cards.forEach((c) => { if (c.cat && !names.some((n) => n.toLowerCase() === c.cat.toLowerCase())) { names.push(c.cat); } });
  names.forEach((n) => opt(cat, n, n));
  cat.value = flt.cat;
  tag.textContent = "";
  opt(tag, "", "Any tag");
  const tags = [];
  state.data.board.cards.forEach((c) => c.tags.forEach((t) => { if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) { tags.push(t); } }));
  tags.sort((a, b) => a.localeCompare(b)).forEach((t) => opt(tag, t, t));
  tag.value = flt.tag;
}

function wireFilters() {
  const panel = $("mp-board-filters");
  $("mp-board-filter-btn").addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    $("mp-board-filter-btn").setAttribute("aria-expanded", panel.hidden ? "false" : "true");
    if (!panel.hidden) { fillFilterLists(); $("mp-flt-cat").focus(); }
  });
  // Every box in the panel writes straight into `flt`, then the board redraws.
  const bind = (id, key) => $(id).addEventListener(id === "mp-board-search" ? "input" : "change", (e) => {
    flt[key] = e.target.value.trim();
    if (key === "due") { $("mp-flt-due-range").hidden = flt.due !== "range"; }
    renderBoard();
  });
  bind("mp-board-search", "text");
  bind("mp-flt-cat", "cat");
  bind("mp-flt-tag", "tag");
  bind("mp-flt-created-from", "createdFrom");
  bind("mp-flt-created-to", "createdTo");
  bind("mp-flt-due", "due");
  bind("mp-flt-due-from", "dueFrom");
  bind("mp-flt-due-to", "dueTo");
  $("mp-flt-clear").addEventListener("click", () => {
    Object.keys(flt).forEach((k) => { flt[k] = ""; });
    ["mp-board-search", "mp-flt-created-from", "mp-flt-created-to", "mp-flt-due", "mp-flt-due-from", "mp-flt-due-to"].forEach((id) => { $(id).value = ""; });
    $("mp-flt-due-range").hidden = true;
    fillFilterLists();
    renderBoard();
  });
}

/* ------------------------------------------------------------ wiring */
export function wireBoard() {
  $("mp-board-new").addEventListener("click", () => openEditor(null));
  $("mp-bucket-new").addEventListener("click", () => openBucketPop("new", null, $("mp-bucket-new")));
  wireFilters();
  document.addEventListener("pointerdown", (e) => {
    const p = $("mp-bucket-pop");
    if (!p.hidden && !p.contains(e.target) && !(bpop.trigger && bpop.trigger.contains(e.target))) { closeBucketPop(false); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("mp-bucket-pop").hidden) { closeBucketPop(true); } });
  window.addEventListener("resize", () => placeUnder($("mp-bucket-pop"), bpop.trigger));
  // Checking off a card's checklist to-do updates its "2/5" chip.
  document.addEventListener("mp:todos", () => renderBoard());
  // "Open the card" from a to-do category.
  document.addEventListener("mp:open-card", (e) => openEditor(e.detail));
}

