/* =====================================================================
   todos.js — the To-Dos card on Home.

   Two tabs: Today (state.data.todos.daily) and This Week (.weekly).
   Each tab has a "running list" plus any number of CATEGORIES:
     - "My own" categories: just a named, colored group.
     - "From a board card" categories: linked to a card on your board.
       Its to-dos act as that card's checklist (the card shows "2/5"),
       and the category's title follows the card's title.
       If the card moves to a Done bucket or is deleted, the category
       greys out and can't take new to-dos (you can remove it).

   A to-do can be RECURRING: tick "Recurring task" while editing it and pick
   how often. It un-checks itself at 12 AM on those days (rules in repeat.js).

   You can: add, check off (confetti!), edit (click its text or ⋮⋮ › Edit),
   add details, delete, drag to reorder/move (or ⋮⋮ › Move to on a phone),
   collapse/color/rename/reorder/delete categories, and clear completed.

   How drawing works: renderTodos() throws away the list's HTML and
   rebuilds it from state.data every time something changes. That's
   simple and reliable. To keep it pleasant, it remembers what you were
   typing and where your cursor was (matched by each element's data-key).
   ===================================================================== */
import { app, $, el, uid, sel, clamp, popButton, colorRow, placeUnder, inkFor, strongFor, toast, dayKey, todayKey, fmtDay } from "./utils.js";
import { state, save, MAX_BOXES } from "./store.js";
import { renderStats, confetti } from "./home.js";
import { findCard, isCardDone } from "./board.js";
import { isDarkTheme } from "./themes.js";
import { renameCategory, forgetCategory } from "./cats.js";
import { FREQS, EVERY, DAY_LETTERS, DAY_NAMES, newRepeat, withStart, sameRepeat, nextReset, describeRepeat, ordinal, setDone, resetIfDue } from "./repeat.js";

const BOX_TITLE_MAX = 120;
let tdrag = null;     // what's being dragged right now: { kind: "item" | "box", id, list }
let editing = null;   // id of the to-do being edited inline (or null)
let draft = null;     // what's typed/picked in that edit form so far: { text, desc, on, repeat }
let commitOpenEdit = null;   // saves the open edit form (wireTodos calls it when you click somewhere else)
// The one shared pop-over for "new category", "category options" and "to-do options".
let tpop = { mode: null, ctx: null, trigger: null, key: null, form: null, confirm: false };

/* ------------------------------------------------------------ little lookups */
function boxesFor(list) { return state.data.todos.boxes.filter((b) => b.list === list); }
function boxById(id) { return id ? state.data.todos.boxes.find((b) => b.id === id) || null : null; }
function itemsIn(list, boxId) { return state.data.todos[list].filter((t) => (t.box || "") === boxId); }
function todoById(list, id) { return state.data.todos[list].find((t) => t.id === id) || null; }
export function isCardBox(b) { return !!b && b.kind === "card"; }

// Why a card category is greyed out (or null if it's fine).
function cardStatus(b) {
  if (!isCardBox(b)) { return null; }
  const card = findCard(b.card);
  if (!card) { return "Card was deleted"; }
  return isCardDone(card) ? "Card is done" : null;
}

// All to-dos (both tabs) that sit in a category linked to this card. Used for the card's "2/5" chip.
export function cardTodos(cardId) {
  const boxIds = state.data.todos.boxes.filter((b) => isCardBox(b) && b.card === cardId).map((b) => b.id);
  const out = [];
  ["daily", "weekly"].forEach((l) => state.data.todos[l].forEach((t) => { if (boxIds.indexOf(t.box) >= 0) { out.push(t); } }));
  return out;
}

export function cardBoxIn(list, cardId) { return boxesFor(list).find((b) => isCardBox(b) && b.card === cardId) || null; }

// Makes a category for a card (used by the card editor's "Add checklist" buttons). Returns the category.
export function addCardBox(cardId, list) {
  const card = findCard(cardId);
  if (!card) { return null; }
  const existing = cardBoxIn(list, cardId);
  if (existing) { return existing; }
  if (state.data.todos.boxes.length >= MAX_BOXES) { return null; }
  const box = { id: "b_" + uid(), list, kind: "card", card: cardId, title: card.title.slice(0, BOX_TITLE_MAX), color: "", collapsed: false };
  state.data.todos.boxes.push(box);
  save();
  renderTodos();
  return box;
}

// Card categories show the card's current title. Call after a card is renamed.
export function syncBoxTitles() {
  let changed = false;
  state.data.todos.boxes.forEach((b) => {
    const card = isCardBox(b) && findCard(b.card);
    if (card && card.title.slice(0, BOX_TITLE_MAX) !== b.title) { b.title = card.title.slice(0, BOX_TITLE_MAX); changed = true; }
  });
  if (changed) { save(); }
  return changed;
}

// Board cards that could get a category in this tab (not done, not already used).
function openCards(list) {
  const taken = {};
  boxesFor(list).forEach((b) => { if (isCardBox(b)) { taken[b.card] = true; } });
  return state.data.board.cards.filter((c) => !taken[c.id] && !isCardDone(c)).sort((a, b) => a.title.localeCompare(b.title));
}

/* ------------------------------------------------------------ drawing */
export function renderTodos(focusKey) {
  const body = $("mp-todo-body");
  // 1) Remember typed-but-not-submitted text and which field had focus.
  const drafts = {}, active = document.activeElement;
  let keep = null;
  body.querySelectorAll("input[data-key]:not([type=checkbox]), textarea[data-key]").forEach((f) => {
    if (f.value) { drafts[f.getAttribute("data-key")] = f.value; }
  });
  if (active && body.contains(active) && active.getAttribute("data-key")) {
    keep = { key: active.getAttribute("data-key"), s: active.selectionStart, e: active.selectionEnd };
  }
  const scroll = body.scrollTop;

  // 2) Rebuild the running list and the categories.
  const list = state.list;
  const boxes = boxesFor(list);
  const ul = $("mp-todo-list");
  ul.textContent = "";
  const loose = itemsIn(list, "");
  $("mp-todo-unsorted").hidden = !boxes.length;
  if (!loose.length) {
    ul.appendChild(el("li", "mp-empty" + (boxes.length ? " mp-empty-sm" : ""), boxes.length
      ? "Nothing unsorted. Drag a to-do here to take it out of a category."
      : list === "daily" ? "Nothing on today's list yet. Add your first to-do!" : "Nothing planned for this week yet."));
  }
  loose.forEach((t) => ul.appendChild(todoRow(t)));
  const host = $("mp-boxes");
  host.textContent = "";
  boxes.forEach((b) => host.appendChild(boxEl(b)));

  // 3) Progress bar (counts every to-do in the tab, categories included).
  const all = state.data.todos[list];
  const done = all.filter((t) => t.done).length;
  const pct = all.length ? Math.round((done / all.length) * 100) : 0;
  $("mp-progress-bar").style.width = pct + "%";
  $("mp-progress-label").textContent = all.length
    ? done + " of " + all.length + " done" + (pct === 100 ? " — level complete! ★" : "") : "";
  $("mp-todo-input").placeholder = list === "daily" ? "Add a to-do for today…" : "Add a to-do for this week…";
  $("mp-box-new").disabled = state.data.todos.boxes.length >= MAX_BOXES;
  $("mp-box-new").title = $("mp-box-new").disabled ? "You've reached " + MAX_BOXES + " categories." : "Add a category";

  // 4) Put the drafts, scroll position and focus back.
  Object.keys(drafts).forEach((k) => {
    const f = body.querySelector(sel(k));
    if (f && !f.value) { f.value = drafts[k]; if (f.hidden) { f.hidden = false; } }
  });
  body.scrollTop = scroll;
  const target = body.querySelector(sel(focusKey || (keep && keep.key) || "\u0000"));
  if (target && !target.disabled) {
    target.focus({ preventScroll: true });
    if (!focusKey && keep && typeof keep.s === "number" && target.setSelectionRange) {
      try { target.setSelectionRange(keep.s, keep.e); } catch (e) { /* not a text field */ }
    }
  }
  // 5) If a pop-over is open, close it if its thing is gone, otherwise move it next to its (re-drawn) button.
  if (!$("mp-todo-pop").hidden) {
    if ((tpop.mode === "item" && state.data.todos[list].indexOf(tpop.ctx) < 0) ||
        (tpop.mode === "box" && state.data.todos.boxes.indexOf(tpop.ctx) < 0)) {
      closeTodoPop(false);
    } else {
      tpop.trigger = (tpop.key && app.querySelector(sel(tpop.key))) || tpop.trigger;
      placeUnder($("mp-todo-pop"), tpop.trigger);
    }
  }
}

function boxEl(b) {
  const status = cardStatus(b);
  const linked = isCardBox(b);
  const items = itemsIn(state.list, b.id);
  const done = items.filter((t) => t.done).length;
  const sec = el("section", "mp-box" + (b.collapsed ? " is-collapsed" : "") + (status ? " is-stale" : "") + (b.color ? " has-color" : ""));
  sec.setAttribute("data-box", b.id);
  sec.setAttribute("data-kind", b.kind);
  sec.setAttribute("aria-label", (linked ? "Card category: " : "Category: ") + b.title);
  if (b.color) {
    // CSS uses these to tint the rows, checkboxes and Add button in the category's color.
    const dark = isDarkTheme();
    const strong = strongFor(b.color, dark);
    sec.style.setProperty("--box-c", b.color);
    sec.style.setProperty("--box-ink", inkFor(b.color));
    sec.style.setProperty("--box-strong", strong);
    sec.style.setProperty("--box-strong-ink", inkFor(strong));
  }

  // --- header: grip, title (click to collapse), "CARD" badge, done count, ⋯ menu
  const head = el("div", "mp-box-head");
  head.draggable = true;
  head.title = "Drag to reorder";
  const grip = el("button", "mp-box-grip", "⋮⋮");
  grip.type = "button";
  grip.setAttribute("data-key", "boxgrip:" + b.id);
  grip.setAttribute("aria-label", "Reorder category " + b.title + ". Use the up and down arrow keys.");
  grip.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") { return; }
    e.preventDefault();
    if (moveBoxBy(b, e.key === "ArrowUp" ? -1 : 1)) { renderTodos("boxgrip:" + b.id); save(); }
  });
  head.appendChild(grip);

  const toggle = el("button", "mp-box-toggle");
  toggle.type = "button";
  toggle.setAttribute("data-key", "boxtoggle:" + b.id);
  toggle.setAttribute("aria-expanded", b.collapsed ? "false" : "true");
  toggle.appendChild(el("span", "mp-box-chev", "▾"));
  toggle.appendChild(el("span", "mp-box-title", b.title));
  toggle.title = b.title;
  toggle.addEventListener("click", () => { b.collapsed = !b.collapsed; renderTodos("boxtoggle:" + b.id); save(); });
  head.appendChild(toggle);
  if (linked) {
    // Tapping the CARD badge opens the card itself.
    const kind = popButton("CARD", "mp-box-kind mp-box-kind-btn", () => {
      if (findCard(b.card)) { document.dispatchEvent(new CustomEvent("mp:open-card", { detail: b.card })); }
    });
    kind.title = "These to-dos are the checklist for a board card. Tap to open the card.";
    head.appendChild(kind);
  }
  const count = el("span", "mp-box-count", done + "/" + items.length);
  count.setAttribute("aria-label", done + " of " + items.length + " done");
  head.appendChild(count);
  const menu = el("button", "mp-box-menu", "⋯");
  menu.type = "button";
  menu.setAttribute("data-key", "boxmenu:" + b.id);
  menu.setAttribute("aria-label", "Options for " + b.title);
  menu.setAttribute("aria-haspopup", "dialog");
  menu.setAttribute("aria-expanded", tpop.mode === "box" && tpop.ctx === b ? "true" : "false");
  menu.title = "Rename, color or remove";
  menu.addEventListener("click", () => openTodoPop("box", b, menu));
  head.appendChild(menu);
  head.addEventListener("dragstart", (e) => {
    tdrag = { kind: "box", id: b.id };
    e.dataTransfer.setData("text/x-mp-box", b.id);   // a private type so the board ignores it
    e.dataTransfer.effectAllowed = "move";
    sec.classList.add("is-dragging");
  });
  head.addEventListener("dragend", () => { sec.classList.remove("is-dragging"); clearDropMarks(); tdrag = null; });
  sec.appendChild(head);

  if (status) {
    const note = el("div", "mp-box-stale");
    note.appendChild(el("span", null, status + ". You can't add to it anymore."));
    const rm = popButton("Remove category", "mp-link-btn", () => openTodoPop("box", b, rm, true));
    rm.setAttribute("data-key", "boxstale:" + b.id);
    note.appendChild(rm);
    sec.appendChild(note);
  }

  // --- body: the to-dos and the "add" form
  const body = el("div", "mp-box-body");
  body.hidden = !!b.collapsed;
  const ul = el("ul", "mp-list mp-box-list");
  ul.setAttribute("data-box", b.id);
  if (!items.length) {
    ul.appendChild(el("li", "mp-empty mp-empty-sm", linked ? "No checklist items yet. Add the steps for this card here." : "Empty. Add a to-do or drag one in."));
  }
  items.forEach((t) => ul.appendChild(todoRow(t)));
  body.appendChild(ul);
  if (!status) { body.appendChild(boxAddForm(b)); }
  sec.appendChild(body);
  wireDropZone(sec, b.id);
  return sec;
}

function boxAddForm(b) {
  const form = el("form", "mp-box-add");
  form.autocomplete = "off";
  form.noValidate = true;
  const row = el("div", "mp-box-add-row");
  const input = el("input", "mp-input mp-input-sm");
  input.maxLength = 500;
  input.placeholder = isCardBox(b) ? "Add a step…" : "Add a to-do…";
  input.setAttribute("aria-label", "New to-do in " + b.title);
  input.setAttribute("data-key", "boxadd:" + b.id);
  row.appendChild(input);
  // "+ Details" shows a box for an optional longer description.
  const desc = el("textarea", "mp-input mp-input-sm mp-box-desc");
  desc.hidden = true;
  desc.rows = 2;
  desc.maxLength = 2000;
  desc.placeholder = "Details (optional)";
  desc.setAttribute("aria-label", "Details for the new to-do");
  desc.setAttribute("data-key", "boxdesc:" + b.id);
  const more = popButton("+ Details", "mp-link-btn mp-box-more", () => {
    desc.hidden = !desc.hidden;
    more.setAttribute("aria-expanded", desc.hidden ? "false" : "true");
    if (!desc.hidden) { desc.focus(); }
  });
  more.setAttribute("aria-expanded", "false");
  row.appendChild(more);
  const add = el("button", "mp-btn mp-btn-sm mp-btn-primary", "Add");
  add.type = "submit";
  row.appendChild(add);
  form.appendChild(row);
  form.appendChild(desc);
  desc.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : add.click(); }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    state.data.todos[state.list].push({ id: uid(), text, done: false, box: b.id, desc: desc.value.trim() });
    input.value = "";
    desc.value = "";
    desc.hidden = true;
    changed("boxadd:" + b.id);
  });
  return form;
}

function todoRow(t) {
  const li = el("li", "mp-item" + (t.done ? " is-done" : ""));
  li.setAttribute("data-id", t.id);
  li.draggable = editing !== t.id;

  // ⋮⋮ grip: drag handle on a computer, and tap for "Edit / Move to" on a phone.
  const grip = el("button", "mp-grip", "⋮⋮");
  grip.type = "button";
  grip.setAttribute("data-key", "grip:" + t.id);
  grip.setAttribute("aria-label", "Edit or move “" + t.text + "”");
  grip.setAttribute("aria-haspopup", "dialog");
  grip.title = "Drag to move, or click for options";
  grip.addEventListener("click", () => openTodoPop("item", t, grip));

  const cb = el("input", "mp-check");
  cb.type = "checkbox";
  cb.checked = !!t.done;
  cb.setAttribute("data-key", "check:" + t.id);
  cb.setAttribute("aria-label", "Done: " + t.text);
  cb.addEventListener("change", () => {
    if (cb.checked) { confetti(cb); }
    setDone(t, cb.checked);
    changed("check:" + t.id);
  });

  const main = el("div", "mp-item-main");
  if (editing === t.id) {
    main.appendChild(editForm(t));
  } else {
    const text = el("span", "mp-item-text", t.text);
    text.title = "Click to edit";
    text.addEventListener("click", () => startEdit(t));
    main.appendChild(text);
    if (t.repeat) {
      // "↻ Mon, Wed, Fri", plus when it comes back if it's checked off.
      const next = t.done ? nextReset(t.repeat) : null;
      main.appendChild(el("span", "mp-repeat-tag", "↻ " + describeRepeat(t.repeat) + (next ? " · back " + dayLabel(next) : "")));
    }
    if (t.desc) {
      // A small "▸ Details" toggle. _open is screen-only (the "_" means it isn't saved).
      const tog = el("button", "mp-desc-toggle");
      tog.type = "button";
      tog.setAttribute("data-key", "desc:" + t.id);
      tog.setAttribute("aria-expanded", t._open ? "true" : "false");
      tog.appendChild(el("span", "mp-desc-chev", "▸"));
      tog.appendChild(el("span", null, "Details"));
      tog.addEventListener("click", () => { t._open = !t._open; renderTodos("desc:" + t.id); });
      main.appendChild(tog);
      if (t._open) { main.appendChild(el("div", "mp-item-desc", t.desc)); }
    }
  }

  const x = el("button", "mp-x", "×");
  x.type = "button";
  x.setAttribute("data-key", "x:" + t.id);
  x.setAttribute("aria-label", "Delete: " + t.text);
  x.title = "Delete";
  x.addEventListener("click", () => {
    const arr = state.data.todos[state.list];
    arr.splice(arr.indexOf(t), 1);
    changed();
  });

  li.appendChild(grip);
  li.appendChild(cb);
  li.appendChild(main);
  li.appendChild(x);
  li.addEventListener("dragstart", (e) => {
    tdrag = { kind: "item", id: t.id, list: state.list };
    e.dataTransfer.setData("text/x-mp-todo", t.id);
    e.dataTransfer.effectAllowed = "move";
    li.classList.add("is-dragging");
  });
  li.addEventListener("dragend", () => { li.classList.remove("is-dragging"); clearDropMarks(); tdrag = null; });
  return li;
}

// "tomorrow", or "Mon, Dec 28".
function dayLabel(d) {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return dayKey(d) === dayKey(tomorrow) ? "tomorrow" : fmtDay(d, true);
}

// The "Recurring task" part of the edit form: a checkbox, and (when it's ticked) how often.
// Every pick is kept in draft.repeat and only this part is redrawn, so what you typed stays put.
// focusOn = the data-key of the button/list to put the keyboard focus back on.
function drawRepeat(host, focusOn) {
  host.textContent = "";
  const r = draft.repeat;
  const label = el("label", "mp-check-label");
  const cb = el("input", "mp-check");
  cb.type = "checkbox";
  cb.checked = draft.on;
  cb.setAttribute("data-key", "rep-on");
  cb.addEventListener("change", () => { draft.on = cb.checked; drawRepeat(host, "rep-on"); });
  label.appendChild(cb);
  label.appendChild(el("span", null, "Recurring task"));
  host.appendChild(label);

  if (draft.on) {
    // Changes one or more parts of the schedule, then redraws.
    const pick = (part, key) => { Object.assign(r, part); drawRepeat(host, key); };

    // 1) Daily / Weekly / Certain days / Monthly
    const seg = el("div", "mp-seg mp-repeat-seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Frequency");
    FREQS.forEach((o) => {
      const b = popButton(o[1], "mp-seg-btn", () => {
        // "Weekly" has one day, so keep just the first when coming from "Certain days".
        // "Every" goes back to 1 because each kind has its own list of choices.
        if (r.freq !== o[0]) { pick({ freq: o[0], every: 1, days: o[0] === "weekly" ? r.days.slice(0, 1) : r.days }, "rep-" + o[0]); }
      });
      b.setAttribute("data-key", "rep-" + o[0]);
      b.setAttribute("aria-pressed", r.freq === o[0] ? "true" : "false");
      seg.appendChild(b);
    });
    host.appendChild(seg);

    // 2) Every / every other / every 3… and, for monthly, which date
    const row = el("div", "mp-repeat-row");
    row.appendChild(select("rep-every", "How often", EVERY[r.freq], r.every, (v) => pick({ every: v }, "rep-every")));
    if (r.freq === "monthly") {
      const on = el("span", "mp-repeat-on", "on the ");   // one piece, so a narrow phone doesn't split it
      const dates = Array.from({ length: 31 }, (x, i) => [i + 1, ordinal(i + 1)]);
      on.appendChild(select("rep-date", "Day of the month", dates, r.date, (v) => pick({ date: v }, "rep-date")));
      row.appendChild(on);
    }
    host.appendChild(row);

    // 3) The S M T W Th F Sa circles. Weekly = pick one. Certain days = pick as many as you like.
    if (r.freq === "weekly" || r.freq === "days") {
      const circles = el("div", "mp-days");
      circles.setAttribute("role", "group");
      circles.setAttribute("aria-label", r.freq === "weekly" ? "Resets on" : "Days");
      DAY_LETTERS.forEach((letter, n) => {
        const on = r.days.indexOf(n) >= 0;
        const b = popButton(letter, "mp-day", () => {
          let days = [n];
          if (r.freq === "days") {
            days = on ? r.days.filter((d) => d !== n) : r.days.concat(n).sort();
            if (!days.length) { return; }   // it needs at least one day
          }
          pick({ days }, "rep-day" + n);
        });
        b.setAttribute("data-key", "rep-day" + n);
        b.setAttribute("aria-label", DAY_NAMES[n]);
        b.title = DAY_NAMES[n];
        b.setAttribute("aria-pressed", on ? "true" : "false");
        circles.appendChild(b);
      });
      host.appendChild(circles);
    }

    // 4) Say in words when it'll reset next. An unchanged schedule keeps its old start day.
    const real = sameRepeat(r, draft.was) ? draft.was : withStart(r);
    host.appendChild(el("p", "mp-repeat-hint", "Un-checks itself at 12 AM. Next reset: " + dayLabel(nextReset(real)) + "."));
  }
  // The form just got taller or shorter: keep all of it (and the Save button) in view.
  if (focusOn) { host.parentNode.scrollIntoView({ block: "nearest" }); }
  const back = focusOn && host.querySelector(sel(focusOn));
  if (back) { back.focus({ preventScroll: true }); }
}

// A small drop-down list. options = [[number, "words"], …]; onPick gets the number.
function select(key, name, options, value, onPick) {
  const s = el("select", "mp-input mp-input-sm");
  s.setAttribute("data-key", key);
  s.setAttribute("aria-label", name);
  options.forEach((o) => { const opt = el("option", null, o[1]); opt.value = o[0]; s.appendChild(opt); });
  s.value = value;
  s.addEventListener("change", () => onPick(Number(s.value)));
  return s;
}

// Inline edit: title, details, recurring. Enter saves, Esc cancels, clicking away saves.
function editForm(t) {
  const f = el("form", "mp-edit");
  f.noValidate = true;
  const input = el("input", "mp-input mp-input-sm");
  input.value = draft.text;
  input.addEventListener("input", () => { draft.text = input.value; });
  input.maxLength = 500;
  input.setAttribute("aria-label", "Edit to-do");
  input.setAttribute("data-key", "edit:" + t.id);
  f.appendChild(input);
  const desc = el("textarea", "mp-input mp-input-sm mp-box-desc");
  desc.value = draft.desc;
  desc.addEventListener("input", () => { draft.desc = desc.value; });
  desc.rows = 2;
  desc.maxLength = 2000;
  desc.placeholder = "Details (optional)";
  desc.setAttribute("aria-label", "Edit details");
  desc.setAttribute("data-key", "editdesc:" + t.id);
  f.appendChild(desc);
  const rep = el("div", "mp-repeat");
  drawRepeat(rep);
  f.appendChild(rep);
  const row = el("div", "mp-edit-actions");
  row.appendChild(el("span", null, "Enter saves · Esc cancels"));
  const btns = el("span", "mp-edit-btns");
  btns.appendChild(popButton("Cancel", "mp-link-btn", () => cancelEdit(t)));
  const ok = el("button", "mp-btn mp-btn-sm mp-btn-primary", "Save");
  ok.type = "submit";
  btns.appendChild(ok);
  row.appendChild(btns);
  f.appendChild(row);
  let finished = false;
  const commit = () => { if (!finished) { finished = true; commitEdit(t); } };
  f.addEventListener("submit", (e) => { e.preventDefault(); commit(); });
  f.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finished = true; cancelEdit(t); }
    if (e.key === "Enter" && e.target === desc && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); }
  });
  // Leaving the form saves. Two ways to leave: tabbing out with the keyboard (relatedTarget = where the
  // focus went), or clicking elsewhere (wireTodos). We can't use focus alone for clicks, because Safari
  // doesn't move focus to a clicked button, so picking a day circle would look like leaving.
  f.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !f.contains(e.relatedTarget)) { setTimeout(() => { if (document.body.contains(f)) { commit(); } }, 0); }
  });
  commitOpenEdit = (target) => { if (document.body.contains(f) && !f.contains(target)) { setTimeout(commit, 0); } };
  return f;
}

/* ------------------------------------------------------------ actions */
// After any change: redraw, update the stat chips and the board's "2/5" chips, then save.
function changed(focusKey) {
  renderTodos(focusKey);
  renderStats();
  document.dispatchEvent(new CustomEvent("mp:todos"));   // board.js listens, to refresh checklist counts
  save();
}

function startEdit(t) {
  editing = t.id;
  // Copies, so Cancel leaves the to-do untouched. `was` = the schedule it has now.
  draft = { text: t.text, desc: t.desc || "", on: !!t.repeat, was: t.repeat,
    repeat: t.repeat ? Object.assign({}, t.repeat, { days: t.repeat.days.slice() }) : newRepeat() };
  renderTodos("edit:" + t.id);
  const f = $("mp-todo-body").querySelector(sel("edit:" + t.id));
  if (f) { f.select(); }
}

function endEdit() { editing = null; draft = null; commitOpenEdit = null; }

function cancelEdit(t) { endEdit(); renderTodos("check:" + t.id); }

function commitEdit(t) {
  if (!draft) { return; }
  const text = draft.text.trim() || t.text;   // an emptied title keeps the old one
  const desc = draft.desc.trim();
  let repeat = draft.on ? draft.repeat : null;
  const newSchedule = !sameRepeat(repeat, t.repeat);
  endEdit();
  if (text === t.text && desc === (t.desc || "") && !newSchedule) { renderTodos("check:" + t.id); return; }
  t.text = text;
  t.desc = desc;
  if (newSchedule) {
    t.repeat = repeat ? withStart(repeat) : null;
    // Already checked off? Count it as done today, so it resets on the next reset day.
    if (t.done) { t.doneOn = todayKey(); }
  }
  changed("check:" + t.id);
}

// Moves a to-do into category toBox ("" = running list), just before the to-do with id beforeId (or at the end).
function moveTodo(t, toBox, beforeId) {
  const arr = state.data.todos[state.list];
  const to = boxById(toBox);
  if (arr.indexOf(t) < 0 || beforeId === t.id) { return; }
  if (to && to.id !== t.box && cardStatus(to)) { return; }
  arr.splice(arr.indexOf(t), 1);
  t.box = toBox;
  let at = -1;
  if (beforeId) { at = arr.findIndex((o) => o.id === beforeId); }
  if (at < 0) {
    arr.forEach((o, i) => { if ((o.box || "") === toBox) { at = i + 1; } });
    if (at < 0) { at = arr.length; }
  }
  arr.splice(at, 0, t);
  changed("grip:" + t.id);
}

function moveBoxBy(b, dir) {
  const all = state.data.todos.boxes;
  const mine = boxesFor(b.list);
  const other = mine[mine.indexOf(b) + dir];
  if (!other) { return false; }
  const i = all.indexOf(b), j = all.indexOf(other);
  all[i] = other;
  all[j] = b;
  return true;
}

function moveBoxBefore(id, beforeId) {
  const all = state.data.todos.boxes, b = boxById(id);
  if (!b || id === beforeId) { return; }
  all.splice(all.indexOf(b), 1);
  const before = boxById(beforeId);
  all.splice(before ? all.indexOf(before) : all.length, 0, b);
  renderTodos("boxgrip:" + id);
  save();
}

// Deleting a category keeps its to-dos: they move to the running list.
// Moves a whole category, with all its to-dos, to the other tab (Today ⇄ This Week).
// If that tab already has a category with the same name (or the same board card), the
// to-dos join that one instead, so you never end up with two of the same.
function moveBoxToOtherTab(b) {
  const from = b.list, to = from === "daily" ? "weekly" : "daily";
  const twin = boxesFor(to).find((o) => isCardBox(b) ? (isCardBox(o) && o.card === b.card)
    : (!isCardBox(o) && o.title.toLowerCase() === b.title.toLowerCase()));
  // Take this category's to-dos out of this tab's list (keeping their order)…
  const moving = itemsIn(from, b.id);
  state.data.todos[from] = state.data.todos[from].filter((t) => (t.box || "") !== b.id);
  if (twin) {
    // …and add them to the matching category over there; this one goes away.
    moving.forEach((t) => { t.box = twin.id; });
    state.data.todos.boxes.splice(state.data.todos.boxes.indexOf(b), 1);
  } else {
    // …and move the category itself, to the bottom of the other tab's categories.
    const boxes = state.data.todos.boxes;
    boxes.splice(boxes.indexOf(b), 1);
    b.list = to;
    boxes.push(b);
  }
  state.data.todos[to] = state.data.todos[to].concat(moving);
  toast("Moved “" + b.title + "” to " + (to === "weekly" ? "This Week" : "Today") + (twin ? " (joined the one already there)" : "") + ".");
  changed();
}

function deleteBox(b) {
  state.data.todos.boxes = state.data.todos.boxes.filter((o) => o !== b);
  state.data.todos[b.list].forEach((t) => { if (t.box === b.id) { t.box = ""; } });
  if (!isCardBox(b)) { forgetCategory(b.title); }   // cards/events drop it if no category has that name now
  closeTodoPop(false);
  changed();
  $("mp-box-new").focus();
}

/* ------------------------------------------------------------ drag and drop (mouse / trackpad) */
function clearDropMarks() {
  app.querySelectorAll("#mp-todo-body .is-drop-before, #mp-todo-body .is-drop-end, #mp-todo-body .is-over")
    .forEach((n) => n.classList.remove("is-drop-before", "is-drop-end", "is-over"));
}

// The first row whose middle is below the pointer: the drop goes just above it.
export function nextBelow(nodes, y) {
  for (let i = 0; i < nodes.length; i++) {
    const r = nodes[i].getBoundingClientRect();
    if (r.height && y < r.top + r.height / 2) { return nodes[i]; }
  }
  return null;
}

function wireDropZone(zone, boxId) {
  const accepts = () => {
    if (!tdrag || tdrag.kind !== "item" || tdrag.list !== state.list) { return false; }
    const t = todoById(state.list, tdrag.id), b = boxById(boxId);
    return !!t && !(b && t.box !== boxId && cardStatus(b));
  };
  zone.addEventListener("dragover", (e) => {
    if (!accepts()) { return; }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const ul = zone.matches("ul") ? zone : zone.querySelector(".mp-box-list");
    const next = nextBelow([...ul.querySelectorAll(".mp-item:not(.is-dragging)")], e.clientY);
    clearDropMarks();
    zone.classList.add("is-over");
    if (next) { next.classList.add("is-drop-before"); } else { ul.classList.add("is-drop-end"); }
    zone._before = next ? next.getAttribute("data-id") : null;
  });
  zone.addEventListener("dragleave", (e) => { if (!zone.contains(e.relatedTarget)) { zone.classList.remove("is-over"); clearDropMarks(); } });
  zone.addEventListener("drop", (e) => {
    if (!accepts()) { return; }
    e.preventDefault();
    e.stopPropagation();
    const t = todoById(state.list, tdrag.id), before = zone._before;
    clearDropMarks();
    tdrag = null;
    if (t) { moveTodo(t, boxId, before); }
  });
}

function wireBoxReorder() {
  const host = $("mp-boxes");
  host.addEventListener("dragover", (e) => {
    if (!tdrag || tdrag.kind !== "box") { return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const next = nextBelow([...host.querySelectorAll(".mp-box:not(.is-dragging)")], e.clientY);
    clearDropMarks();
    if (next) { next.classList.add("is-drop-before"); } else { host.classList.add("is-drop-end"); }
    host._before = next ? next.getAttribute("data-box") : null;
  });
  host.addEventListener("dragleave", (e) => { if (!host.contains(e.relatedTarget)) { clearDropMarks(); } });
  host.addEventListener("drop", (e) => {
    if (!tdrag || tdrag.kind !== "box") { return; }
    e.preventDefault();
    const id = tdrag.id, before = host._before;
    clearDropMarks();
    tdrag = null;
    moveBoxBefore(id, before);
  });
}

/* ------------------------------------------------------------ the pop-over (add category / category options / to-do options) */
function openTodoPop(mode, ctx, trigger, confirm) {
  const p = $("mp-todo-pop");
  if (!p.hidden && tpop.mode === mode && tpop.ctx === ctx && !confirm) { closeTodoPop(true); return; }   // 2nd click closes it
  closeTodoPop(false);
  tpop = { mode, ctx, trigger, key: trigger.getAttribute("data-key"), form: null, confirm: !!confirm };
  if (mode === "add") { tpop.form = { kind: "custom", card: "", title: "", color: "" }; }
  trigger.setAttribute("aria-expanded", "true");
  p.hidden = false;
  renderTodoPop();
  const first = p.querySelector(confirm ? ".mp-pop-confirm button" : "select, input:not([type=color]), .mp-menu-item, button");
  if (first) { first.focus(); }
}

function closeTodoPop(restore) {
  const p = $("mp-todo-pop");
  if (p.hidden) { return; }
  const t = tpop.trigger;
  p.hidden = true;
  p.textContent = "";
  tpop = { mode: null, ctx: null, trigger: null, key: null, form: null, confirm: false };
  if (t) { t.setAttribute("aria-expanded", "false"); }
  if (restore && t && document.body.contains(t)) { t.focus(); }
}

function renderTodoPop() {
  const p = $("mp-todo-pop");
  p.textContent = "";
  if (tpop.mode === "add") { renderAddBoxPop(p); } else if (tpop.mode === "box") { renderBoxPop(p, tpop.ctx); } else { renderItemPop(p, tpop.ctx); }
  placeUnder(p, tpop.trigger);
}
function focusTodoPop(s) { const e = $("mp-todo-pop").querySelector(s); if (e) { e.focus(); } }

function renderAddBoxPop(p) {
  const f = tpop.form;
  p.setAttribute("aria-label", "Add a category");
  p.appendChild(el("div", "mp-pop-title", "New category"));
  const seg = el("div", "mp-seg");
  [["custom", "My own"], ["card", "From a board card"]].forEach((o) => {
    const b = popButton(o[1], "", () => { f.kind = o[0]; renderTodoPop(); focusTodoPop(".mp-seg [aria-pressed=true]"); });
    b.setAttribute("aria-pressed", f.kind === o[0] ? "true" : "false");
    seg.appendChild(b);
  });
  p.appendChild(seg);

  const form = el("form", "mp-cat-form mp-box-form");
  form.noValidate = true;
  let field;
  const msg = el("div", "mp-pop-msg");
  msg.setAttribute("aria-live", "polite");
  if (f.kind === "card") {
    const cards = openCards(state.list);
    field = el("select", "mp-input");
    field.setAttribute("aria-label", "Board card");
    const ph = el("option", null, cards.length ? "Choose a card…" : "No cards left to add");
    ph.value = "";
    field.appendChild(ph);
    cards.forEach((c) => { const o = el("option", null, c.title); o.value = c.id; field.appendChild(o); });
    field.value = f.card;
    field.disabled = !cards.length;
    field.addEventListener("change", () => { f.card = field.value; msg.textContent = ""; });
    form.appendChild(field);
    form.appendChild(el("p", "mp-pop-hint", "To-dos you add here become the card's checklist. The card shows how many are done."));
  } else {
    field = el("input", "mp-input");
    field.maxLength = BOX_TITLE_MAX;
    field.placeholder = "Category name (e.g. Groceries)";
    field.value = f.title;
    field.setAttribute("aria-label", "Category name");
    field.addEventListener("input", () => { f.title = field.value; msg.textContent = ""; });
    form.appendChild(field);
  }
  form.appendChild(el("div", "mp-pop-label", "Color"));
  form.appendChild(colorRow(f.color, (c) => { f.color = c; renderTodoPop(); }));
  form.appendChild(msg);
  const actions = el("div", "mp-pop-actions");
  actions.appendChild(popButton("Cancel", "mp-link-btn", () => closeTodoPop(true)));
  const submit = el("button", "mp-btn mp-btn-sm mp-btn-primary", "Add category");
  submit.type = "submit";
  actions.appendChild(submit);
  form.appendChild(actions);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const box = { id: "b_" + uid(), list: state.list, kind: f.kind, title: "", color: f.color, collapsed: false };
    if (f.kind === "card") {
      const c = findCard(f.card);
      if (!c) { msg.textContent = "Pick a card."; field.focus(); return; }
      box.card = c.id;
      box.title = c.title.slice(0, BOX_TITLE_MAX);
    } else {
      box.title = f.title.trim();
      const clash = boxesFor(state.list).some((b) => b.title.toLowerCase() === box.title.toLowerCase());
      if (!box.title || clash) { msg.textContent = box.title ? "You already have a category called that." : "Give it a name."; field.focus(); return; }
    }
    state.data.todos.boxes.push(box);
    closeTodoPop(false);
    changed("boxadd:" + box.id);
  });
  p.appendChild(form);
}

function renderBoxPop(p, b) {
  const linked = isCardBox(b);
  p.setAttribute("aria-label", "Category options");
  p.appendChild(el("div", "mp-pop-title", b.title));
  if (tpop.form) {   // the "Rename" form
    const form = el("form", "mp-cat-form");
    form.noValidate = true;
    const input = el("input", "mp-input");
    input.maxLength = BOX_TITLE_MAX;
    input.value = tpop.form.title;
    input.setAttribute("aria-label", "Category name");
    const msg = el("div", "mp-pop-msg");
    msg.setAttribute("aria-live", "polite");
    input.addEventListener("input", () => { tpop.form.title = input.value; msg.textContent = ""; });
    form.appendChild(input);
    form.appendChild(msg);
    const actions = el("div", "mp-pop-actions");
    actions.appendChild(popButton("Cancel", "mp-link-btn", () => { tpop.form = null; renderTodoPop(); focusTodoPop(".mp-menu-item"); }));
    const ok = el("button", "mp-btn mp-btn-sm mp-btn-primary", "Save");
    ok.type = "submit";
    actions.appendChild(ok);
    form.appendChild(actions);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const n = tpop.form.title.trim();
      const clash = boxesFor(b.list).some((o) => o !== b && o.title.toLowerCase() === n.toLowerCase());
      if (!n || clash) { msg.textContent = n ? "You already have a category called that." : "Give it a name."; input.focus(); return; }
      const oldName = b.title;
      b.title = n;
      renameCategory(oldName, n);   // board cards + calendar events using the old name follow along
      document.dispatchEvent(new CustomEvent("mp:board"));
      tpop.form = null;
      renderTodos();
      renderTodoPop();
      focusTodoPop(".mp-menu-item");
      save();
    });
    p.appendChild(form);
    return;
  }
  if (linked) {
    if (findCard(b.card)) {
      p.appendChild(popButton("↗  Open the card", "mp-menu-item", () => {
        closeTodoPop(false);
        document.dispatchEvent(new CustomEvent("mp:open-card", { detail: b.card }));
      }));
    }
  } else {
    p.appendChild(popButton("✎  Rename", "mp-menu-item", () => {
      tpop.form = { title: b.title }; tpop.confirm = false; renderTodoPop(); focusTodoPop(".mp-cat-form input");
    }));
  }
  // Send the whole category (with its to-dos) to the other tab.
  const otherTab = b.list === "daily" ? "weekly" : "daily";
  p.appendChild(popButton(otherTab === "weekly" ? "→  Move category to This Week" : "→  Move category to Today", "mp-menu-item", () => {
    closeTodoPop(false);
    moveBoxToOtherTab(b);
  }));
  p.appendChild(el("div", "mp-pop-label", "Color"));
  p.appendChild(colorRow(b.color, (c) => { b.color = c; renderTodos(); renderTodoPop(); save(); }));
  if (tpop.confirm) {
    const n = itemsIn(b.list, b.id).length;
    const conf = el("div", "mp-pop-confirm");
    conf.appendChild(el("div", null, (linked ? "Remove this category? " : "Delete “" + b.title + "”? ") +
      (n ? "Its " + n + " to-do" + (n === 1 ? "" : "s") + " move to the running list." : "")));
    const row = el("div", "mp-pop-row");
    row.appendChild(popButton(linked ? "Remove" : "Delete", "mp-btn mp-btn-sm mp-btn-danger", () => deleteBox(b)));
    row.appendChild(popButton("Cancel", "mp-btn mp-btn-sm", () => { tpop.confirm = false; renderTodoPop(); focusTodoPop(".mp-pop-del"); }));
    conf.appendChild(row);
    p.appendChild(conf);
  } else {
    p.appendChild(popButton(linked ? "Remove category…" : "Delete category…", "mp-link-btn mp-pop-del", () => {
      tpop.confirm = true; tpop.form = null; renderTodoPop(); focusTodoPop(".mp-pop-confirm button");
    }));
  }
}

// ⋮⋮ on a to-do: Edit, Move to (another category), or move to the other tab.
function renderItemPop(p, t) {
  p.setAttribute("aria-label", "To-do options");
  p.appendChild(el("div", "mp-pop-title mp-pop-title-sm", t.text));
  p.appendChild(popButton("✎  Edit", "mp-menu-item", () => { closeTodoPop(false); startEdit(t); }));
  const targets = [{ id: "", title: "Running list", color: "" }].concat(boxesFor(state.list).filter((b) => !cardStatus(b)))
    .filter((b) => b.id !== (t.box || ""));
  if (targets.length) {
    p.appendChild(el("div", "mp-menu-group", "Move to"));
    targets.forEach((b) => {
      const item = popButton("", "mp-menu-item", () => { closeTodoPop(false); moveTodo(t, b.id, null); });
      const dot = el("span", "mp-menu-dot");
      dot.style.background = b.color || "transparent";
      item.appendChild(dot);
      item.appendChild(el("span", "mp-cat-name", b.title));
      if (isCardBox(b)) { item.appendChild(el("span", "mp-box-kind", "CARD")); }
      p.appendChild(item);
    });
  }
  // Send it to the other tab's running list.
  const other = state.list === "daily" ? "weekly" : "daily";
  p.appendChild(el("div", "mp-menu-group", "Other tab"));
  p.appendChild(popButton(other === "weekly" ? "→  Move to This Week" : "→  Move to Today", "mp-menu-item", () => {
    closeTodoPop(false);
    const arr = state.data.todos[state.list];
    arr.splice(arr.indexOf(t), 1);
    t.box = "";
    state.data.todos[other].push(t);
    changed();
  }));
}

/* ------------------------------------------------------------ wiring (runs once at start-up) */
export function setList(list) {
  state.list = list;
  endEdit();
  closeTodoPop(false);
  app.querySelectorAll(".mp-tab[data-list]").forEach((o) => {
    const on = o.getAttribute("data-list") === list;
    o.classList.toggle("is-active", on);
    o.setAttribute("aria-selected", on ? "true" : "false");
  });
  renderTodos();
}

export function wireTodos() {
  app.querySelectorAll(".mp-tab[data-list]").forEach((tab) => {
    tab.addEventListener("click", () => setList(tab.getAttribute("data-list")));
  });
  $("mp-todo-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("mp-todo-input");
    const text = input.value.trim();
    if (!text) { return; }
    state.data.todos[state.list].push({ id: uid(), text, done: false, box: "", desc: "" });
    input.value = "";
    changed();
  });
  $("mp-todo-clear").addEventListener("click", () => {
    const arr = state.data.todos[state.list];
    // Recurring to-dos stay (deleting them would stop them coming back). Use × to delete one for good.
    const keep = arr.filter((t) => !t.done || t.repeat);
    if (keep.length === arr.length) {
      if (arr.some((t) => t.done)) { toast("Recurring to-dos stay on the list and reset by themselves. Use × to delete one."); }
      return;
    }
    state.data.todos[state.list] = keep;
    if (editing && !todoById(state.list, editing)) { endEdit(); }
    changed();
  });
  $("mp-box-new").addEventListener("click", () => openTodoPop("add", null, $("mp-box-new")));
  wireDropZone($("mp-todo-list"), "");
  wireBoxReorder();
  // Clicking anywhere outside an open edit form saves it.
  document.addEventListener("pointerdown", (e) => { if (commitOpenEdit) { commitOpenEdit(e.target); } });
  // Clicking outside the pop-over closes it; so does Escape.
  document.addEventListener("pointerdown", (e) => {
    const p = $("mp-todo-pop");
    if (!p.hidden && !p.contains(e.target) && !(tpop.trigger && tpop.trigger.contains(e.target))) { closeTodoPop(false); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("mp-todo-pop").hidden) { closeTodoPop(true); } });
  window.addEventListener("resize", () => placeUnder($("mp-todo-pop"), tpop.trigger));
  document.addEventListener("mp:theme", () => renderTodos());
}

// Used by the card editor: check/uncheck a checklist to-do from inside the card.
export function toggleTodoById(id, done) {
  ["daily", "weekly"].forEach((l) => {
    const t = todoById(l, id);
    if (t) { setDone(t, done); }
  });
  changed();
}

// main.js calls this just after midnight (and when you come back to the app on a new day).
// Un-checks the recurring to-dos whose reset day has come. It doesn't save, on purpose: see normTodos in store.js.
export function resetRecurring() {
  ["daily", "weekly"].forEach((l) => state.data.todos[l].forEach(resetIfDue));
}

// True while a to-do is being edited. sync.js waits, so a change from another device can't close the form.
export function todoBusy() { return editing !== null; }

// Used when a card is deleted (nothing to do: its categories grey out) or renamed (titles follow).
export function afterCardsChanged() {
  syncBoxTitles();
  renderTodos();
}
