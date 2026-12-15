/* =====================================================================
   cleanup.js — "CLEAN UP CALENDAR": find events that look like duplicates,
   tick the ones you don't want, and delete them all at once.
   Opened from the Calendar's "🧹 Clean up" button and Settings › Connections.

   TWO LISTS
   • Possible duplicates: events grouped by the same NAME + DESCRIPTION
     (ignoring capitals, extra spaces and punctuation).
       - Exact copies (same name, description, day and time): every copy
         after the first is ticked for you.
       - Same name on different days (e.g. a weekly class): shown, but
         nothing is ticked, since those are usually real.
   • All events: every event, newest day first, with a search box and an
     "Imported from Google only" filter, so you can delete anything you
     don't want.
   Delete asks once more ("Delete 5 events?") before it happens. It only
   deletes from MyPlanner; Google Calendar is never touched.
   ===================================================================== */
import { $, el, parseDay, fmtDay } from "./utils.js";
import { state, save } from "./store.js";
import { fmtTime } from "./events.js";
import { trapFocus } from "./editor.js";

const picked = new Set();        // ids of events ticked for deleting
let tab = "dupes";               // "dupes" | "all"
let query = "";
let googleOnly = false;
let confirming = false;
let returnFocus = null;

// "Team Sync!!" and "team  sync" count as the same name.
const norm = (s) => (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const when = (e) => e.start + " " + (e.allDay ? "" : e.time) + "|" + e.end + " " + (e.allDay ? "" : e.endTime);

// Groups of 2+ events with the same name + description, most copies first.
function findGroups() {
  const byKey = new Map();
  state.data.events.forEach((e) => {
    const k = norm(e.title) + "\u0000" + norm(e.desc);
    if (!byKey.has(k)) { byKey.set(k, []); }
    byKey.get(k).push(e);
  });
  return [...byKey.values()].filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => (a.start + a.time).localeCompare(b.start + b.time) || a.created - b.created))
    .sort((a, b) => b.length - a.length || a[0].title.localeCompare(b[0].title));
}

// Ticks every exact copy after the first one (same day + time), and nothing else.
function preTick(groups) {
  picked.clear();
  groups.forEach((g) => {
    const seen = new Set();
    g.forEach((e) => { const w = when(e); if (seen.has(w)) { picked.add(e.id); } else { seen.add(w); } });
  });
}

function dateLabel(e) {
  const d = parseDay(e.start);
  let s = d ? fmtDay(d, true) : e.start;
  if (e.end !== e.start) { const d2 = parseDay(e.end); s += " – " + (d2 ? fmtDay(d2, true) : e.end); }
  if (!e.allDay && e.time) { s += " · " + fmtTime(e.time) + (e.endTime ? " – " + fmtTime(e.endTime) : ""); }
  if (e.allDay) { s += " · All day"; }
  return s;
}

// One event as a row with a checkbox.
function row(e) {
  const li = el("li", "mp-clean-row" + (picked.has(e.id) ? " is-picked" : ""));
  const label = el("label", "mp-clean-label");
  const box = el("input", "mp-check");
  box.type = "checkbox";
  box.checked = picked.has(e.id);
  box.addEventListener("change", () => { if (box.checked) { picked.add(e.id); } else { picked.delete(e.id); } confirming = false; li.classList.toggle("is-picked", box.checked); renderFoot(); });
  const text = el("span", "mp-clean-text");
  const title = el("span", "mp-clean-title", e.title);
  if (e.color) { title.style.setProperty("--dot", e.color); title.classList.add("has-dot"); }
  text.append(title, el("span", "mp-clean-sub", [dateLabel(e), e.location].filter(Boolean).join(" · ")));
  label.append(box, text);
  if (e.gid) { label.appendChild(el("span", "mp-clean-tag", "Google")); }
  li.appendChild(label);
  return li;
}

function render() {
  const list = $("mp-clean-list");
  list.replaceChildren();
  const groups = findGroups();
  $("mp-clean-tab-dupes").textContent = "Possible duplicates (" + groups.length + ")";
  $("mp-clean-tab-all").textContent = "All events (" + state.data.events.length + ")";
  $("mp-clean-tab-dupes").setAttribute("aria-selected", tab === "dupes" ? "true" : "false");
  $("mp-clean-tab-all").setAttribute("aria-selected", tab === "all" ? "true" : "false");
  $("mp-clean-tools").hidden = tab !== "all";

  if (tab === "dupes") {
    if (!groups.length) { list.appendChild(el("li", "mp-empty mp-empty-sm", "No duplicates found. Your calendar looks tidy! ✨")); }
    groups.forEach((g) => {
      const exact = new Set(g.map(when)).size < g.length;
      const diffDays = new Set(g.map((e) => e.start)).size === g.length;
      const note = exact ? " · exact copies (extras ticked for you)" : diffDays ? " · same name on different days" : " · same name, slightly different times";
      const head = el("li", "mp-clean-group");
      head.append(el("b", null, "“" + g[0].title + "” × " + g.length), el("span", "mp-small mp-muted", note));
      list.appendChild(head);
      g.forEach((e) => list.appendChild(row(e)));
    });
  } else {
    const q = norm(query);
    const all = state.data.events
      .filter((e) => (!googleOnly || e.gid) && (!q || norm(e.title + " " + e.desc + " " + e.location).includes(q)))
      .sort((a, b) => (b.start + b.time).localeCompare(a.start + a.time));
    if (!all.length) { list.appendChild(el("li", "mp-empty mp-empty-sm", state.data.events.length ? "No events match." : "No events yet.")); }
    all.forEach((e) => list.appendChild(row(e)));
  }
  renderFoot();
}

function renderFoot() {
  // Ticked events that no longer exist (deleted elsewhere) don't count.
  const ids = new Set(state.data.events.map((e) => e.id));
  [...picked].forEach((id) => { if (!ids.has(id)) { picked.delete(id); } });
  const n = picked.size;
  const del = $("mp-clean-delete");
  del.disabled = !n;
  del.textContent = confirming ? "Yes, delete " + n + " event" + (n === 1 ? "" : "s") : "Delete selected (" + n + ")";
  del.classList.toggle("is-danger", confirming);
  $("mp-clean-none").hidden = !n;
  $("mp-clean-note").textContent = confirming ? "Sure? This removes them from MyPlanner on all your devices (Google Calendar isn't changed)." : "";
}

function deletePicked() {
  if (!picked.size) { return; }
  if (!confirming) { confirming = true; renderFoot(); return; }
  const n = picked.size;
  state.data.events = state.data.events.filter((e) => !picked.has(e.id));
  picked.clear();
  confirming = false;
  save();
  document.dispatchEvent(new CustomEvent("mp:events"));
  render();
  $("mp-clean-note").textContent = "Deleted " + n + " event" + (n === 1 ? "" : "s") + " ✓";
}

export function openCleanup() {
  returnFocus = document.activeElement;
  tab = findGroups().length ? "dupes" : "all";
  query = ""; googleOnly = false; confirming = false;
  $("mp-clean-search").value = "";
  $("mp-clean-google").checked = false;
  preTick(findGroups());
  render();
  $("mp-clean-modal").hidden = false;
  document.body.classList.add("mp-noscroll");
  $("mp-clean-x").focus();
}

export function closeCleanup() {
  if ($("mp-clean-modal").hidden) { return; }
  $("mp-clean-modal").hidden = true;
  document.body.classList.remove("mp-noscroll");
  picked.clear();
  if (returnFocus && returnFocus.focus) { returnFocus.focus(); }
}

export function wireCleanup(openers) {
  openers.forEach((id) => { const b = $(id); if (b) { b.addEventListener("click", openCleanup); } });
  $("mp-clean-x").addEventListener("click", closeCleanup);
  $("mp-clean-close").addEventListener("click", closeCleanup);
  $("mp-clean-backdrop").addEventListener("click", closeCleanup);
  $("mp-clean-delete").addEventListener("click", deletePicked);
  $("mp-clean-none").addEventListener("click", () => { picked.clear(); confirming = false; render(); });
  $("mp-clean-tab-dupes").addEventListener("click", () => { tab = "dupes"; confirming = false; render(); });
  $("mp-clean-tab-all").addEventListener("click", () => { tab = "all"; confirming = false; render(); });
  $("mp-clean-search").addEventListener("input", (e) => { query = e.target.value; render(); });
  $("mp-clean-google").addEventListener("change", (e) => { googleOnly = e.target.checked; render(); });
  $("mp-clean-modal").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); if (confirming) { confirming = false; renderFoot(); } else { closeCleanup(); } }
    else if (e.key === "Tab") { trapFocus(e, "#mp-clean-modal .mp-modal-box"); }
  });
}
