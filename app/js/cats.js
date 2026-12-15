/* =====================================================================
   cats.js — ONE list of categories, shared by Home's to-dos, board
   cards and calendar events.

   Where the list comes from: the "My own" to-do categories on Home
   (both the Today and This Week tabs). Board cards and calendar events
   don't have their own list; they just remember a category's NAME
   (card.cat / event.cat). So:
     - make a category on Home    → you can pick it on a card or event
     - make one from a card/event → it also appears on Home (Today tab)
     - rename it on Home          → cards and events follow the new name
     - delete it on Home          → cards and events lose it (if no
                                    category with that name is left)
   A category's color is the color you gave it on Home.

   (Sticky-note categories on Home — General, Home, Planning… — are a
   separate thing and aren't part of this list.)
   ===================================================================== */
import { uid } from "./utils.js";
import { state, MAX_BOXES } from "./store.js";

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Every category name once (A–Z), with its color: [{ name, color }].
export function allCategories() {
  const out = [];
  state.data.todos.boxes.forEach((b) => {
    if (b.kind === "card" || !b.title) { return; }
    const found = out.find((c) => same(c.name, b.title));
    if (!found) { out.push({ name: b.title, color: b.color || "" }); }
    else if (!found.color && b.color) { found.color = b.color; }
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// The color for a category name ("" if it has none, or doesn't exist).
export function catColor(name) {
  if (!name) { return ""; }
  const c = allCategories().find((x) => same(x.name, name));
  return c ? c.color : "";
}

// Makes sure a category with this name exists on Home (adds it to the Today tab if not).
// Returns the name as it's spelled on Home, or "" if there's no room for another category.
export function ensureCategory(name, color) {
  name = (name || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!name) { return ""; }
  const existing = allCategories().find((c) => same(c.name, name));
  if (existing) { return existing.name; }
  if (state.data.todos.boxes.length >= MAX_BOXES) { return ""; }
  state.data.todos.boxes.push({ id: "b_" + uid(), list: "daily", kind: "custom", title: name, color: color || "", collapsed: false });
  document.dispatchEvent(new CustomEvent("mp:todos"));   // Home redraws its to-do list
  return name;
}

// Home renamed a category: cards and events that used the old name follow,
// unless another category still has the old name (then they keep it).
export function renameCategory(oldName, newName) {
  if (!oldName || same(oldName, newName)) { return; }
  if (allCategories().some((c) => same(c.name, oldName))) { return; }
  state.data.board.cards.forEach((c) => { if (c.cat && same(c.cat, oldName)) { c.cat = newName; } });
  state.data.events.forEach((e) => { if (e.cat && same(e.cat, oldName)) { e.cat = newName; } });
}

// Home deleted a category: if that name is gone everywhere, cards and events drop it.
export function forgetCategory(name) {
  if (!name || allCategories().some((c) => same(c.name, name))) { return; }
  state.data.board.cards.forEach((c) => { if (c.cat && same(c.cat, name)) { c.cat = ""; } });
  state.data.events.forEach((e) => { if (e.cat && same(e.cat, name)) { e.cat = ""; } });
}

// Fills a <select> with "No category", every category, and "+ New category…" at the end.
// "+ New category…" has the value "__new__": the screen using the select watches for it
// and asks for a name (see the card editor and the event editor).
export function fillCategorySelect(select, current) {
  select.textContent = "";
  const add = (value, label) => { const o = document.createElement("option"); o.value = value; o.textContent = label; select.appendChild(o); };
  add("", "No category");
  const cats = allCategories();
  cats.forEach((c) => add(c.name, c.name));
  // A name that's no longer on Home (e.g. from another device) still shows, so it isn't lost by accident.
  if (current && !cats.some((c) => same(c.name, current))) { add(current, current); }
  add("__new__", "+ New category…");
  select.value = current || "";
}

// Hooks up a category <select> plus its little "new category" box (an input + Add button,
// hidden until "+ New category…" is picked). Used by the card editor and the event editor.
//   select  = the <select>             newRow = the wrapper around input + button
//   input   = the new-name text box    addBtn = the Add button
export function wireCategoryPicker(select, newRow, input, addBtn) {
  let previous = select.value;
  select.addEventListener("focus", () => { previous = select.value; });
  select.addEventListener("change", () => {
    if (select.value !== "__new__") { previous = select.value; newRow.hidden = true; return; }
    select.value = previous;     // don't leave "+ New category…" selected
    newRow.hidden = false;
    input.value = "";
    input.focus();
  });
  const add = () => {
    const name = ensureCategory(input.value);
    if (!name) { input.classList.add("is-invalid"); setTimeout(() => input.classList.remove("is-invalid"), 400); input.focus(); return; }
    fillCategorySelect(select, name);
    previous = name;
    newRow.hidden = true;
    select.dispatchEvent(new Event("mp:picked"));   // lets the event editor pick up the category's color
    select.focus();
  };
  addBtn.addEventListener("click", add);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); add(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); newRow.hidden = true; select.focus(); }
  });
}
