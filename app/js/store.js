/* =====================================================================
   store.js — where your data lives, and how it's saved.

   Everything you make in the app (to-dos, sticky notes, buckets, cards,
   your name, your theme) is ONE JavaScript object: state.data.
   save() writes it to the browser's localStorage as JSON text.

   This file is the "seam" for cloud sync: localStorage is always the
   first place data is saved (so the app works with no internet), and
   sync.js copies it to/from Supabase. It hears about every save through
   onSaved() below, and puts cloud data in with replaceData().
   The rest of the app just edits state.data and calls save().

   Attachments (files) are too big for localStorage, so they live in
   IndexedDB instead. See files.js.

   THE DATA SHAPE (version 1):
   {
     version: 1,
     name: "Ali",                 greeting name ("" = "friend")
     theme: "pixel-pink",
     todos: {
       daily:  [to-do, ...],      the Today tab
       weekly: [to-do, ...],      the This Week tab
       boxes:  [category, ...]   categories for both tabs (each says which tab it's in)
     },
       to-do      = { id, text, done, box, desc, repeat, doneOn }        box "" = running list
                    repeat = null, or when a recurring to-do resets (see repeat.js)
                    doneOn = "YYYY-MM-DD" it was checked off ("" = not done)
       category  = { id, list:"daily"|"weekly", kind:"custom"|"card", title, color, collapsed, card? }
                    a "card" category is linked to a board card (card = the card's id)
     categories: [{ id, name, color }],                 YOUR sticky-note categories (built-ins aren't stored)
     reminders:  [{ id, text, body, created, due, cat, x, y }]   sticky notes
                    due = "YYYY-MM-DD" or "", x = 0..1 across the board, y = pixels down
     board: {
       buckets: [{ id, name, color, wip, done }],       columns, in order. done = "finished" bucket
       cards:   [{ id, title, bucket, priority, due, tags, cat, desc, notes, files, created, updated }]
                    cat = the NAME of a to-do category from Home ("" = none). See cats.js.
                    priority 0 none, 1 high, 2 medium, 3 low. desc/notes are (cleaned) HTML.
                    files = [{ id, name, size, type, date }]  (the bytes are in IndexedDB)
     },
     events: [{ id, title, desc, start, end, allDay, time, endTime, location, cat, color, created, updated }]
     mindmap: { nodes: [{ id, text, color, kind "main"|"side", parent "head"|main id, ax, ay }], links: [{ id, a, b }] }  (mindmap.js)
                    calendar events (events.js). start/end = "YYYY-MM-DD" (end >= start, so an
                    event can span days). time/endTime = "HH:MM" ("" when allDay). cat = category
                    name like cards. color = "#rrggbb" or "" (then the category's color is used).
     drawing: { strokes: [{ id, t, c, w, d }] }   the Mind Map's Draw tab: your hand-drawn lines (see ink.js)
     calDetails: false            calendar bubbles show more than the title (time, place) when true
     calHide: []                  calendar category filter: the category names (lowercase) you've
                                  UNticked, plus "__none__" for "No category". Empty = show all.
                                  (Stored as the hidden ones so a brand-new category shows up by itself.)
     avatar: null                 your pixel character: { hair: 3, skin: 1, ... } (numbers that pick
                                  options in avatar.js). null = not made yet (the creator opens).
     homeStart: true              open on your pixel home (world.js) each time; false = straight to the planner
     miniMe: true                 show the little walking you in the planner (minime.js)
     themeSprites: true           character themes show their wandering characters (false = scenery only)
     home: { rows: [[module, ...], ...] }   how the Home page is arranged, incl. your photos (see layout.js;
                                  the photo files themselves are in IndexedDB like attachments)
     updated: 1765700000000       when it was last saved (ms since 1970)
   }
   ===================================================================== */
import { normalizeAvatar } from "./avatar.js";
import { normRepeat, resetIfDue } from "./repeat.js";
import { normDrawing } from "./ink.js";
import { defaultHome, normHome, photoFiles } from "./layout.js";
import { $, uid, parseDay, toast } from "./utils.js";

export const LS_DATA = "myplanner.data";     // localStorage key for everything
export const LS_THEME = "myplanner.theme";   // theme is also kept on its own so it applies before data loads
export const DATA_VERSION = 1;

// Limits keep a runaway bug (or paste) from filling the device's storage.
export const MAX_BOXES = 50;
export const MAX_NOTES = 300;
export const MAX_CATS = 30;
export const MAX_BUCKETS = 20;
export const MAX_CARDS = 2000;
export const MAX_EVENTS = 3000;

// Sticky-note categories that always exist. Yours are added in state.data.categories.
export const BUILTIN_CATS = [
  { id: "general",  name: "General",  color: "#fff1a8" },
  { id: "home",     name: "Home",     color: "#cfe6ff" },
  { id: "planning", name: "Planning", color: "#cdf3d6" }
];

// Card priorities. 0 = none. The number is what's saved; the name is what you see.
export const PRIORITIES = [
  { value: 0, name: "None" },
  { value: 1, name: "High" },
  { value: 2, name: "Medium" },
  { value: 3, name: "Low" }
];

// The buckets a brand-new board starts with. You can rename, recolor, reorder or delete them.
function starterBuckets() {
  return [
    { id: "k_" + uid(), name: "To Do", color: "", wip: 0, done: false },
    { id: "k_" + uid(), name: "Doing", color: "", wip: 0, done: false },
    { id: "k_" + uid(), name: "Done",  color: "", wip: 0, done: true }
  ];
}

/* ------------------------------------------------------------ app state
   state.data is saved. Everything else in `state` is just "what the screen is doing right now". */
export const state = {
  data: emptyData(),
  list: "daily",      // which to-do tab is showing
  notified: {},       // reminders we've already popped a toast for this session
  view: "home",       // which screen is showing: home, board or calendar
  savedAt: 0,         // when the data on this device was last changed (ms). Sync uses it to pick the newer copy.
  loaded: false
};

export function emptyData() {
  return {
    version: DATA_VERSION, name: "", theme: null,
    todos: { daily: [], weekly: [], boxes: [] },
    categories: [], reminders: [],
    board: { buckets: starterBuckets(), cards: [] },
    events: [], calDetails: false, calHide: [],
    avatar: null, homeStart: true, miniMe: true, themeSprites: true,
    mindmap: { nodes: [], links: [] },
    drawing: { strokes: [] },
    gcalSeen: [], gcalLast: null,
    home: defaultHome()
  };
}

/* ------------------------------------------------------------ normalize
   normalize() takes whatever came out of storage (or a backup file) and returns clean data:
   missing pieces are filled in, broken pieces are dropped. It means the rest of the app can
   trust the data shape and never crash on an old or hand-edited save. */
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || "");
const str = (v, max) => (typeof v === "string" ? v : "").slice(0, max);

export function normalize(d) {
  const out = emptyData();
  if (!d || typeof d !== "object") { return out; }
  out.name = str(d.name, 40).trim();
  out.theme = typeof d.theme === "string" ? d.theme : null;

  // Categories: drop any that clash with a built-in or each other.
  const seen = {};
  BUILTIN_CATS.forEach((c) => { seen[c.id] = true; });
  out.categories = (Array.isArray(d.categories) ? d.categories : []).filter((c) => {
    const ok = c && typeof c.id === "string" && !seen[c.id] && typeof c.name === "string" && c.name.trim() && isHex(c.color);
    if (ok) { seen[c.id] = true; }
    return ok;
  }).slice(0, MAX_CATS).map((c) => ({ id: c.id, name: c.name.trim().slice(0, 40), color: c.color.toLowerCase() }));

  out.reminders = (Array.isArray(d.reminders) ? d.reminders : []).map((r) => normNote(r, seen)).filter(Boolean).slice(0, MAX_NOTES);
  out.board = normBoard(d.board);
  out.todos = normTodos(d.todos, out.board);
  out.events = normEvents(d.events);
  out.calDetails = !!d.calDetails;
  // Calendar category filter: a list of short lowercase names (anything else is dropped).
  out.calHide = (Array.isArray(d.calHide) ? d.calHide : [])
    .filter((n) => typeof n === "string" && n.trim()).map((n) => n.trim().toLowerCase().slice(0, 120)).slice(0, 300);
  out.avatar = normalizeAvatar(d.avatar);          // checks every number points at a real option
  out.homeStart = d.homeStart !== false;           // missing (older saves) = true
  out.miniMe = d.miniMe !== false;                 // the little you walking in the planner's header
  out.themeSprites = d.themeSprites !== false;     // character themes' wandering characters (roamers.js)
  out.mindmap = normMind(d.mindmap);
  out.drawing = normDrawing(d.drawing);
  // Google import (gcal.js): ids of every Google event ever imported (so "Import again" skips them),
  // and when the last import was.
  out.gcalSeen = (Array.isArray(d.gcalSeen) ? d.gcalSeen : []).filter((g) => typeof g === "string" && g).slice(-10000);
  out.gcalLast = d.gcalLast && typeof d.gcalLast.at === "number" ? { at: d.gcalLast.at, added: Number(d.gcalLast.added) || 0 } : null;
  out.home = normHome(d.home);                     // how Home is arranged (missing = the original layout)
  return out;
}

// Every stored file your planner points to: card attachments + Home page photos.
// Sync, backups and the clean-up of unused files all use this ONE list. A file that isn't
// on it gets deleted as "unused", so anything new that stores files must be added here.
export function fileRefs(data = state.data) {
  return data.board.cards.flatMap((c) => c.files).concat(photoFiles(data.home));
}

function normNote(r, cats) {
  if (!r || typeof r !== "object") { return null; }
  const due = typeof r.due === "string" ? r.due.slice(0, 10) : "";
  const note = {
    id: typeof r.id === "string" && r.id ? r.id : uid(),
    text: str(r.text, 120),
    body: str(r.body, 2000),
    created: typeof r.created === "number" && r.created > 0 ? r.created : Date.now(),
    due: parseDay(due) ? due : "",
    cat: cats[r.cat] ? r.cat : "general",
    x: typeof r.x === "number" && isFinite(r.x) ? r.x : null,   // null = "find it a free spot"
    y: typeof r.y === "number" && isFinite(r.y) ? r.y : null
  };
  return note.text.trim() || note.body.trim() ? note : null;   // empty notes are dropped
}

function normBoard(b) {
  b = b && typeof b === "object" ? b : {};
  const buckets = [], byId = {};
  (Array.isArray(b.buckets) ? b.buckets : []).forEach((k) => {
    if (!k || typeof k.id !== "string" || !k.id || byId[k.id] || buckets.length >= MAX_BUCKETS) { return; }
    const name = str(k.name, 40).trim();
    if (!name) { return; }
    const bucket = { id: k.id, name, color: isHex(k.color) ? k.color.toLowerCase() : "",
      wip: Number.isInteger(k.wip) && k.wip > 0 ? Math.min(k.wip, 99) : 0, done: !!k.done };
    byId[k.id] = bucket;
    buckets.push(bucket);
  });
  if (!buckets.length) { starterBuckets().forEach((k) => { byId[k.id] = k; buckets.push(k); }); }

  const cards = [], cardIds = {};
  (Array.isArray(b.cards) ? b.cards : []).forEach((c) => {
    if (!c || typeof c.id !== "string" || !c.id || cardIds[c.id] || cards.length >= MAX_CARDS) { return; }
    const title = str(c.title, 255).trim();
    if (!title) { return; }
    const due = typeof c.due === "string" ? c.due.slice(0, 10) : "";
    cardIds[c.id] = true;
    cards.push({
      id: c.id,
      title,
      bucket: byId[c.bucket] ? c.bucket : buckets[0].id,     // a card whose bucket vanished goes to the first one
      priority: [0, 1, 2, 3].indexOf(c.priority) >= 0 ? c.priority : 0,
      due: parseDay(due) ? due : "",
      tags: (Array.isArray(c.tags) ? c.tags : []).filter((t) => typeof t === "string" && t.trim()).map((t) => t.trim().slice(0, 100)).slice(0, 30),
      cat: str(c.cat, 120).trim(),
      desc: str(c.desc, 50000),
      notes: str(c.notes, 50000),
      files: (Array.isArray(c.files) ? c.files : []).filter((f) => f && typeof f.id === "string" && typeof f.name === "string")
        .map((f) => ({ id: f.id, name: f.name.slice(0, 255), size: typeof f.size === "number" ? f.size : 0,
          type: str(f.type, 100), date: typeof f.date === "number" ? f.date : Date.now() })),
      created: typeof c.created === "number" ? c.created : Date.now(),
      updated: typeof c.updated === "number" ? c.updated : Date.now()
    });
  });
  return { buckets, cards };
}

// The Mind Map (mindmap.js). Bubbles need text; side thoughts need a main thought that still
// exists (else they're dropped); lines need both ends. Numbers are kept within the map.
function normMind(m) {
  m = m && typeof m === "object" ? m : {};
  const nodes = [], byId = {};
  const num = (v, lim) => (typeof v === "number" && isFinite(v) ? Math.max(-lim, Math.min(lim, Math.round(v))) : 0);
  (Array.isArray(m.nodes) ? m.nodes : []).forEach((n) => {
    if (!n || typeof n.id !== "string" || !n.id || byId[n.id] || nodes.length >= 200) { return; }
    const text = str(n.text, 80).trim();
    if (!text) { return; }
    const node = { id: n.id, text, color: isHex(n.color) ? n.color.toLowerCase() : "", kind: n.kind === "side" ? "side" : "main",
      parent: typeof n.parent === "string" ? n.parent : "head", ax: num(n.ax, 2000), ay: num(n.ay, 2000) };
    if (node.kind === "main") { node.parent = "head"; }
    if (!node.ax && !node.ay) { node.ax = 200; }
    nodes.push(node); byId[node.id] = node;
  });
  const kept = nodes.filter((n) => n.kind === "main" || (byId[n.parent] && byId[n.parent].kind === "main"));
  const ok = {}; kept.forEach((n) => { ok[n.id] = true; });
  const seen = {};
  const links = (Array.isArray(m.links) ? m.links : []).filter((k) => {
    if (!k || !ok[k.a] || !ok[k.b] || k.a === k.b) { return false; }
    const key = [k.a, k.b].sort().join("|");
    if (seen[key]) { return false; }
    seen[key] = true; return true;
  }).slice(0, 400).map((k) => ({ id: typeof k.id === "string" && k.id ? k.id : uid(), a: k.a, b: k.b }));
  return { nodes: kept, links };
}

// Calendar events. Anything broken is dropped; a missing end date = same day as the start.
const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || "");
function normEvents(list) {
  const out = [], seen = {};
  (Array.isArray(list) ? list : []).forEach((e) => {
    if (!e || typeof e.id !== "string" || !e.id || seen[e.id] || out.length >= MAX_EVENTS) { return; }
    const title = str(e.title, 200).trim();
    const start = typeof e.start === "string" && parseDay(e.start) ? e.start.slice(0, 10) : "";
    if (!title || !start) { return; }
    let end = typeof e.end === "string" && parseDay(e.end) ? e.end.slice(0, 10) : start;
    if (end < start) { end = start; }   // "YYYY-MM-DD" text sorts the same as the dates
    const allDay = e.allDay !== false && !isTime(e.time) ? true : !!e.allDay;
    seen[e.id] = true;
    out.push({
      id: e.id, title, desc: str(e.desc, 5000), start, end,
      allDay,
      time: allDay ? "" : (isTime(e.time) ? e.time : ""),
      endTime: allDay ? "" : (isTime(e.endTime) ? e.endTime : ""),
      location: str(e.location, 200).trim(),
      cat: str(e.cat, 120).trim(),
      color: isHex(e.color) ? e.color.toLowerCase() : "",
      gid: str(e.gid, 300),   // Google Calendar id if it was imported from Google (gcal.js), else ""
      created: typeof e.created === "number" ? e.created : Date.now(),
      updated: typeof e.updated === "number" ? e.updated : Date.now()
    });
  });
  return out;
}

// Same rules as the work version's to-dos, minus the Azure DevOps bits.
function normTodos(t, board) {
  t = t && typeof t === "object" ? t : {};
  const out = { daily: [], weekly: [], boxes: [] }, byId = {}, cardBoxes = {};
  (Array.isArray(t.boxes) ? t.boxes : []).forEach((b) => {
    if (!b || typeof b.id !== "string" || !b.id || byId[b.id] || (b.list !== "daily" && b.list !== "weekly") ||
        (b.kind !== "card" && b.kind !== "custom") || out.boxes.length >= MAX_BOXES) { return; }
    const box = { id: b.id, list: b.list, kind: b.kind, title: str(b.title, 120).trim(),
      color: isHex(b.color) ? b.color.toLowerCase() : "", collapsed: !!b.collapsed };
    if (b.kind === "card") {
      // One category per card per tab. (A deleted card's category is kept, greyed out, so its to-dos aren't lost.)
      if (typeof b.card !== "string" || !b.card || cardBoxes[b.list + ":" + b.card]) { return; }
      cardBoxes[b.list + ":" + b.card] = true;
      box.card = b.card;
      const card = board.cards.find((c) => c.id === b.card);
      if (card) { box.title = card.title.slice(0, 120); }
    }
    if (!box.title) { return; }
    byId[b.id] = box;
    out.boxes.push(box);
  });
  ["daily", "weekly"].forEach((list) => {
    (Array.isArray(t[list]) ? t[list] : []).forEach((i) => {
      if (!i || typeof i.text !== "string" || !i.text.trim()) { return; }
      const b = byId[i.box] && byId[i.box].list === list ? byId[i.box] : null;
      const todo = { id: typeof i.id === "string" && i.id ? i.id : uid(), text: i.text.slice(0, 500), done: !!i.done,
        box: b ? b.id : "", desc: str(i.desc, 2000), repeat: normRepeat(i.repeat),
        doneOn: i.done && parseDay(i.doneOn) ? i.doneOn : "" };
      // A recurring to-do that was checked off before its latest reset day comes back un-checked.
      // This runs on everything that's loaded (this device, the cloud, a backup). It does NOT save:
      // a save would make this device's copy look "newest" and could beat real changes from your phone.
      resetIfDue(todo);
      out[list].push(todo);
    });
  });
  return out;
}

/* ------------------------------------------------------------ save + load */
function setSaveLabel(text) { $("mp-save").textContent = text; }

// Copy of state.data without "UI only" fields. Any key starting with "_" (like a to-do's "_open")
// is screen state, not something to keep, so it's left out of the saved JSON.
export function persistable() {
  return JSON.parse(JSON.stringify(state.data, (k, v) => (k.charAt(0) === "_" ? undefined : v)));
}

let saveTimer = null;
let warnedFull = false;

// sync.js registers a function here so it hears about every successful save.
// (A "hook" instead of an import, so store.js works fine with sync switched off.)
let afterSave = null;
export function onSaved(fn) { afterSave = fn; }

// Call save() after ANY change to state.data. It waits 300 ms so a burst of changes
// (like typing in a sticky note) is written once, not on every key press.
export function save() {
  setSaveLabel("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}

// Writes right now. Also called when the app is hidden/closed, so nothing is lost on a phone.
export function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    const doc = persistable();
    doc.updated = Date.now();
    localStorage.setItem(LS_DATA, JSON.stringify(doc));
    state.savedAt = doc.updated;
    setSaveLabel("Saved ✓");
    warnedFull = false;
    if (afterSave) { afterSave(); }   // tells sync.js "there's something new to upload"
  } catch (e) {
    // Usually "storage is full" (localStorage holds ~5 MB) or private browsing.
    setSaveLabel("Not saved!");
    if (!warnedFull) {
      toast("Couldn't save (" + (e && e.name === "QuotaExceededError" ? "this device's storage for the app is full" : e.message) +
        "). Download a backup from Settings.", "error");
      warnedFull = true;
    }
  }
}

export function hasPendingSave() { return saveTimer !== null; }

// Reads the saved data (or starts fresh) into state.data.
export function load() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(LS_DATA) || "null"); } catch (e) { raw = null; }
  state.data = normalize(raw);
  state.savedAt = raw && typeof raw.updated === "number" ? raw.updated : 0;
  state.loaded = true;
  return !!raw;   // false = first time using the app
}

// Puts data that came from somewhere else (the cloud) on this device.
// Unlike flush(), it does NOT call the sync hook, because this data is
// already in the cloud; uploading it straight back would be pointless.
// `raw` is a saved document (it has an `updated` time from the device that made it).
export function replaceData(raw) {
  state.data = normalize(raw);
  const doc = persistable();
  doc.updated = raw && typeof raw.updated === "number" ? raw.updated : Date.now();
  localStorage.setItem(LS_DATA, JSON.stringify(doc));
  state.savedAt = doc.updated;
}

// The saved document exactly as it is in localStorage (what sync uploads).
export function savedDoc() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_DATA) || "null");
    if (raw) { return raw; }
  } catch (e) { /* fall through */ }
  const doc = persistable();
  doc.updated = state.savedAt || Date.now();
  return doc;
}

// Ask the browser not to clear our storage when the device runs low on space.
// (Browsers may wipe "best effort" storage for sites you haven't visited in a while.
// Installed PWAs usually get this automatically; asking doesn't hurt.)
export function askPersistentStorage() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((yes) => { if (!yes) { navigator.storage.persist(); } }).catch(() => {});
  }
}
