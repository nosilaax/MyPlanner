/* =====================================================================
   board.js — the kanban Board screen.

   This replaces the work version's Azure DevOps board. Instead of
   columns coming from ADO, YOU make the columns ("buckets"):
     + Bucket          add one (name, color, "Done bucket" switch)
     ⋯ on a bucket     rename, recolor, WIP limit, Done switch,
                       move left/right, delete (its cards move next door)

   Cards:
     + New card        opens the card editor (editor.js)
     + Add a card      quick-add box at the bottom of every bucket
     drag & drop       move between buckets or reorder (mouse/trackpad)
     ◀ ▶ buttons       move to the bucket on the left/right (great on a phone)
     click / Enter     open the card editor

   A card shows: priority stripe, title, due date (lights up like sticky
   notes do), priority chip, tags, checklist count (2/5) from its linked
   to-do container, and a 📎 count for attachments.

   A "Done" bucket means: cards in it are finished. Their due dates stop
   warning you, they don't count as "in progress", and their linked to-do
   containers grey out.
   ===================================================================== */
import { $, el, icon, uid, popButton, colorRow, placeUnder, parseDay, fmtDay, dueStatus, toast } from "./utils.js";
import { state, save, MAX_BUCKETS, MAX_CARDS, PRIORITIES } from "./store.js";
import { renderStats } from "./home.js";
import { cardTodos, nextBelow, afterCardsChanged } from "./todos.js";
import { openEditor } from "./editor.js";

let cdrag = null;   // the card being dragged: { id }
let bpop = { mode: null, bucket: null, trigger: null, confirm: false, form: null };   // the bucket pop-over
let filterText = "";

/* ------------------------------------------------------------ lookups (other files use these too) */
export function findCard(id) { return state.data.board.cards.find((c) => c.id === id) || null; }
export function bucketById(id) { return state.data.board.buckets.find((k) => k.id === id) || null; }
export function isCardDone(card) { const k = bucketById(card.bucket); return !!k && k.done; }
export function priorityName(p) { return (PRIORITIES.find((x) => x.value === p) || PRIORITIES[0]).name; }

// What the rest of the app should do after the board changes.
export function boardChanged() {
  renderBoard();
  renderStats();
  afterCardsChanged();                                      // to-do containers follow card titles / done-ness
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
function matchesFilter(c) {
  if (!filterText) { return true; }
  const q = filterText.toLowerCase();
  return c.title.toLowerCase().indexOf(q) >= 0 || c.tags.some((t) => t.toLowerCase().indexOf(q) >= 0);
}

export function renderBoard(focusKey) {
  const host = $("mp-board");
  const { buckets, cards } = state.data.board;
  const shown = cards.filter(matchesFilter);
  // Remember a half-typed quick-add so a redraw doesn't eat it.
  const drafts = {};
  host.querySelectorAll(".mp-col-add input").forEach((i) => { if (i.value) { drafts[i.getAttribute("data-key")] = i.value; } });
  host.textContent = "";

  buckets.forEach((k, idx) => {
    const col = el("div", "mp-col" + (k.done ? " is-done-col" : "") + (k.color ? " has-color" : ""));
    col.setAttribute("data-bucket", k.id);
    if (k.color) { col.style.setProperty("--col-c", k.color); }
    const items = shown.filter((c) => c.bucket === k.id);
    const total = cards.filter((c) => c.bucket === k.id).length;

    // --- bucket header: dot, name, ✓ if Done, count (n or n/limit), ⋯ menu
    const head = el("div", "mp-col-head");
    const name = el("div", "mp-col-name");
    name.appendChild(el("span", "mp-col-dot"));
    name.appendChild(el("span", "mp-col-title", k.name));
    if (k.done) { const d = el("span", "mp-col-done", "✓"); d.title = "Done bucket: cards here count as finished"; name.appendChild(d); }
    head.appendChild(name);
    const count = el("span", "mp-col-count", k.wip ? total + "/" + k.wip : String(total));
    if (k.wip && total > k.wip) { count.classList.add("is-over"); count.title = "Over your limit of " + k.wip; }
    else if (k.wip) { count.title = "Limit: " + k.wip; }
    head.appendChild(count);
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
    if (!items.length) { body.appendChild(el("div", "mp-col-empty", filterText && total ? "No matches here" : "Drop a card here")); }
    items.forEach((c) => body.appendChild(cardEl(c, idx)));
    col.appendChild(body);

    // --- quick add
    const form = el("form", "mp-col-add");
    form.autocomplete = "off";
    const input = el("input", "mp-input mp-input-sm");
    input.placeholder = "+ Add a card";
    input.maxLength = 255;
    input.setAttribute("aria-label", "New card in " + k.name);
    input.setAttribute("data-key", "coladd:" + k.id);
    if (drafts["coladd:" + k.id]) { input.value = drafts["coladd:" + k.id]; }
    form.appendChild(input);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = input.value.replace(/\s+/g, " ").trim();
      if (!title) { return; }
      input.value = "";
      const card = createCard({ title, bucket: k.id });
      if (!card) { return; }
      card._moved = true;   // little bounce so you see where it landed
      boardChanged();
      const again = $("mp-board").querySelector('[data-key="coladd:' + k.id + '"]');
      if (again) { again.focus(); }
    });
    col.appendChild(form);

    wireColumnDrop(col, k.id, body);
    host.appendChild(col);
  });

  cards.forEach((c) => { delete c._moved; });
  const n = cards.length, m = shown.length;
  $("mp-board-meta").textContent = (filterText ? m + " of " + n : n) + " card" + (n === 1 ? "" : "s");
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
    (c.priority ? ", " + priorityName(c.priority) + " priority" : ""));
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

/* ------------------------------------------------------------ wiring */
export function wireBoard() {
  $("mp-board-new").addEventListener("click", () => openEditor(null));
  $("mp-bucket-new").addEventListener("click", () => openBucketPop("new", null, $("mp-bucket-new")));
  $("mp-board-search").addEventListener("input", (e) => { filterText = e.target.value.trim(); renderBoard(); });
  document.addEventListener("pointerdown", (e) => {
    const p = $("mp-bucket-pop");
    if (!p.hidden && !p.contains(e.target) && !(bpop.trigger && bpop.trigger.contains(e.target))) { closeBucketPop(false); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("mp-bucket-pop").hidden) { closeBucketPop(true); } });
  window.addEventListener("resize", () => placeUnder($("mp-bucket-pop"), bpop.trigger));
  // Checking off a card's checklist to-do updates its "2/5" chip.
  document.addEventListener("mp:todos", () => renderBoard());
  // "Open the card" from a to-do container.
  document.addEventListener("mp:open-card", (e) => openEditor(e.detail));
}

