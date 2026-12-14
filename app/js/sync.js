/* =====================================================================
   sync.js — keeps your planner the same on your phone and computer,
   using Supabase (a hosted Postgres database + sign-in + file storage).

   THE BIG IDEA
   - This device's storage (localStorage + IndexedDB) is still where every
     change is saved FIRST. So the app works exactly the same offline.
   - When you're signed in and online, this file copies the whole planner
     (state.data, as one JSON document) to ONE row in the Supabase table
     `planner_docs`. Each device downloads that row when it opens, when you
     come back to it, and every minute while it's open.
   - Attachment files go to a private Supabase Storage bucket `attachments`,
     in a folder named after your user id: attachments/<your id>/<file id>.

   WHO CAN SEE IT
   Supabase's "Row Level Security" rules (the SQL in context\supabase-setup.sql)
   only let a signed-in user read or write THEIR OWN row and folder. That's why
   the publishable key is allowed to be in a browser: on its own it can't read
   anything. (The secret / service_role key skips those rules: it must never
   be put in this app.)

   WHERE THE PROJECT URL + KEY COME FROM (first one found wins)
     1. Settings › Sync › "Connect to Supabase" (saved in THIS browser only,
        localStorage key "myplanner.supabase"). Nothing goes in the code.
     2. js/config.js, if you made one from config.example.js (git-ignored).

   HOW TWO DEVICES AVOID OVERWRITING EACH OTHER ("version numbers")
   The cloud row has a `version` number that goes up by 1 on every upload.
   This device remembers the version it last synced with ("base").
   - Upload = "set the data and version base+1, but ONLY IF the cloud is
     still at version base". If another device uploaded in between, nothing
     is changed, and we download theirs first.
   - Cloud changed and this device didn't  → take the cloud copy.
   - Both changed (e.g. both edited offline) → keep whichever was edited most
     recently, and keep the other one so you can download it from Settings
     ("Download the other copy"), then Restore it if you want it back.
   - The very first time a device connects and the cloud already has data,
     you choose which copy to keep (unless this device is empty).

   What's remembered about sync on this device (localStorage "myplanner.sync"):
     { user, base, dirty, files }
       user  = the Supabase user id this device synced as
       base  = cloud version this device last matched (null = never synced)
       dirty = true when there are changes here not uploaded yet
       files = attachment ids already uploaded from here
   ===================================================================== */
import { $, toast } from "./utils.js";
import { state, onSaved, replaceData, savedDoc, persistable, flush, hasPendingSave, DATA_VERSION } from "./store.js";
import { getFile, putFile } from "./files.js";

const LS_CONN = "myplanner.supabase";          // { url, key } typed in Settings
const LS_META = "myplanner.sync";              // see the header above
const LS_OTHER = "myplanner.sync.other";       // the copy that lost a conflict: { saved, from, data }
const TABLE = "planner_docs";
const BUCKET = "attachments";
const PULL_EVERY = 60 * 1000;                  // check the cloud every minute while the app is open
const PUSH_DELAY = 2000;                       // wait 2 s after a change, so typing is uploaded once
const CLEANUP_EVERY = 24 * 60 * 60 * 1000;     // tidy unused cloud files at most once a day

let sb = null;            // the Supabase "client" (null = sync is off)
let user = null;          // who's signed in (null = nobody)
let meta = readMeta();
let saveSeq = 0;          // goes up on every local save, so we know if one happened during an upload
let busy = false;         // a sync is running right now
let again = false;        // something asked for another sync while one was running
let pushTimer = null;
let waitingChoice = null; // the cloud row, when we're waiting for you to pick which copy to keep
let onRemote = () => {};  // main.js gives us a "redraw everything" function
let lastError = "";

/* ------------------------------------------------------------ small helpers */
function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || "null") || fallback; } catch (e) { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
}
function readMeta() {
  const m = readJSON(LS_META, {});
  return { user: m.user || null, base: typeof m.base === "number" ? m.base : null, dirty: !!m.dirty,
    files: Array.isArray(m.files) ? m.files : [], cleaned: m.cleaned || 0, last: m.last || 0 };
}
function saveMeta() { writeJSON(LS_META, meta); }

// The little label in the header ("Saved ✓" / "Synced ✓").
function headerLabel(text) { const el = $("mp-save"); if (el) { el.textContent = text; } }

// "Empty" = nothing you'd mind losing (a brand-new device only has the starter buckets).
function isEmpty(d) {
  return !d.name && !d.reminders.length && !d.categories.length && !d.board.cards.length &&
    !d.todos.daily.length && !d.todos.weekly.length && !d.todos.boxes.length;
}

// True while you're in the middle of something we shouldn't redraw underneath you:
// the card editor is open, or the cursor is in a text box on the main screens.
function userIsEditing() {
  const ed = $("mp-modal");
  if (ed && !ed.hidden) { return true; }
  const a = document.activeElement;
  if (!a || a.closest("#mp-settings")) { return false; }
  return a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable;
}

// Loads the Supabase library (vendor/supabase.js) only when sync is set up, so the
// app stays quick for anyone not using it. It's a copy kept in this folder (not a
// link to another website), so it's cached by the service worker and works offline.
function loadLibrary() {
  if (window.supabase) { return Promise.resolve(window.supabase); }
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "vendor/supabase.js";
    s.onload = () => resolve(window.supabase);
    s.onerror = () => reject(new Error("Couldn't load the sync library."));
    document.head.appendChild(s);
  });
}

// Finds the Project URL + publishable key: Settings first, then js/config.js.
async function findConnection() {
  const typed = readJSON(LS_CONN, null);
  if (typed && typed.url && typed.key) { return typed; }
  try {
    // A missing config.js is normal (it's optional), so a failed import just means "not set".
    const cfg = await import("./config.js");
    if (cfg.SUPABASE_URL && cfg.SUPABASE_KEY) { return { url: cfg.SUPABASE_URL, key: cfg.SUPABASE_KEY, fromFile: true }; }
  } catch (e) { /* no config.js */ }
  return null;
}

// Refuses the one key that must never be in a browser. Supabase's secret keys start
// with "sb_secret_"; the old-style service_role key is a JWT that says role "service_role".
function looksSecret(key) {
  if (/^sb_secret_/i.test(key)) { return true; }
  const parts = key.split(".");
  if (parts.length === 3) {
    try { return /service_role/.test(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch (e) { return false; }
  }
  return false;
}

/* ------------------------------------------------------------ start-up */
// Called once by main.js. `redraw` re-renders every screen after cloud data arrives.
export async function initSync(redraw) {
  onRemote = redraw || onRemote;
  wirePanel();

  // Every local save marks "there's something to upload" and schedules an upload.
  onSaved(() => {
    saveSeq++;
    if (!meta.dirty) { meta.dirty = true; saveMeta(); }
    clearTimeout(pushTimer);
    pushTimer = setTimeout(syncNow, PUSH_DELAY);
  });

  // Check the cloud when you come back to the app, when the internet returns, and every minute.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { syncNow(); } });
  window.addEventListener("online", syncNow);
  window.addEventListener("offline", () => renderPanel());
  setInterval(() => { if (document.visibilityState === "visible") { syncNow(); } }, PULL_EVERY);

  await connect();
}

// Creates the Supabase client from the saved URL + key and restores the sign-in.
async function connect() {
  sb = null; user = null;
  const conn = await findConnection();
  if (!conn) { renderPanel(); return; }
  try {
    const lib = await loadLibrary();
    sb = lib.createClient(conn.url, conn.key, {
      // The sign-in is remembered in this browser (localStorage "myplanner.auth"), so you
      // stay signed in, and it's refreshed automatically before it expires.
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "myplanner.auth" }
    });
    sb.auth.onAuthStateChange((event, session) => {
      // Supabase's advice: don't call Supabase directly inside this callback, so hop out with setTimeout.
      setTimeout(() => setUser(session ? session.user : null), 0);
    });
    const { data } = await sb.auth.getSession();
    setUser(data && data.session ? data.session.user : null);
  } catch (e) {
    lastError = e.message;
    renderPanel();
  }
}

function setUser(u) {
  const changed = (u && u.id) !== (user && user.id);
  user = u;
  if (u && meta.user !== u.id) {
    // A different account than last time (or the first time): start the sync memory fresh.
    meta = { user: u.id, base: null, dirty: false, files: [], cleaned: 0, last: 0 };
    saveMeta();
  }
  renderPanel();
  if (u && changed) { syncNow(); }
}

/* ------------------------------------------------------------ the sync itself */
// Safe to call any time: does nothing when signed out or offline, and never runs twice at once.
export async function syncNow() {
  clearTimeout(pushTimer);
  if (!sb || !user || waitingChoice) { renderPanel(); return; }
  if (!navigator.onLine) { headerLabel("Saved (offline)"); renderPanel(); return; }
  if (busy) { again = true; return; }
  busy = true;
  try {
    let rounds = 0;
    do { again = false; await syncOnce(); rounds++; } while (again && rounds < 5);
    lastError = "";
    meta.last = Date.now();
    saveMeta();
    if (!meta.dirty && !waitingChoice) { headerLabel("Synced ✓"); }
    await syncFiles();
  } catch (e) {
    lastError = (e && e.message) || String(e);
    headerLabel("Saved (not synced)");
  } finally {
    busy = false;
    renderPanel();
  }
}

// One round: look at the cloud row, then download, upload, or (rarely) sort out a conflict.
async function syncOnce() {
  if (hasPendingSave()) { flush(); }   // make sure the latest typing is in localStorage first

  // Row Level Security means this only ever returns OUR row (or nothing).
  const { data: row, error } = await sb.from(TABLE).select("version, data").maybeSingle();
  if (error) { throw error; }

  // 1. Nothing in the cloud yet: this device's planner becomes the cloud copy.
  //    (This is how your existing data gets moved up the first time.)
  if (!row) { await uploadFirst(); return; }

  // 2. Cloud hasn't changed since we last synced: upload ours if we have changes.
  if (row.version === meta.base) { if (meta.dirty) { await upload(); } return; }

  // From here on, the cloud HAS changed since we last synced.
  const neverSynced = meta.base === null;
  const localChanged = meta.dirty || neverSynced;

  // 3. Only the cloud changed (or this device has nothing worth keeping): take the cloud copy.
  if (!localChanged || (neverSynced && isEmpty(state.data))) { takeCloud(row); return; }

  // 4. First time on this device, and both have data: ask which one to keep.
  if (neverSynced) { askWhichCopy(row); return; }

  // 5. Both changed since the last sync: keep the most recently edited one, save the other.
  const cloudAt = (row.data && row.data.updated) || 0;
  if (cloudAt > (state.savedAt || 0)) {
    keepOther(savedDoc(), "this device");
    takeCloud(row);
    toast("Your planner was changed on another device too. Kept the newer copy; the older one is in Settings › Sync.");
  } else {
    keepOther(row.data, "the cloud");
    meta.base = row.version;
    await upload();
    toast("Your planner was changed on another device too. Kept this device's newer copy; the older one is in Settings › Sync.");
  }
}

// Puts the cloud copy on this device (unless you're mid-edit; then it waits for the next check).
function takeCloud(row) {
  if (userIsEditing()) { again = false; return; }
  replaceData(row.data);
  meta.base = row.version;
  meta.dirty = false;
  saveMeta();
  onRemote();
}

// Upload when the cloud is at version `base`. If another device got there first,
// no row is updated, and we go round again (which downloads theirs).
async function upload() {
  const seq = saveSeq;
  const { data, error } = await sb.from(TABLE)
    .update({ data: savedDoc(), version: meta.base + 1 })
    .eq("user_id", user.id)
    .eq("version", meta.base)
    .select("version");
  if (error) { throw error; }
  if (!data || !data.length) { again = true; return; }
  meta.base = data[0].version;
  if (seq === saveSeq) { meta.dirty = false; }   // a save during the upload still needs uploading
  saveMeta();
}

// The very first upload (creates the row).
async function uploadFirst() {
  const seq = saveSeq;
  const { data, error } = await sb.from(TABLE).insert({ user_id: user.id, data: savedDoc(), version: 1 }).select("version");
  if (error) {
    if (error.code === "23505") { again = true; return; }   // "already exists": another device just made it
    throw error;
  }
  meta.base = data[0].version;
  if (seq === saveSeq) { meta.dirty = false; }
  saveMeta();
}

// Keeps the copy that lost, so nothing is ever silently thrown away.
function keepOther(doc, from) {
  if (!writeJSON(LS_OTHER, { saved: Date.now(), from, data: doc })) {
    toast("Couldn't keep the older copy (storage full). Download a backup from Settings.", "error");
  }
}

/* ------------------------------------------------------------ first-time choice */
function askWhichCopy(row) {
  waitingChoice = row;
  renderPanel();
  if ($("mp-settings").hidden) { toast("Sync needs one choice from you: open ⚙ Settings › Sync."); }
}

function chooseCloud() {
  const row = waitingChoice;
  if (!row) { return; }
  keepOther(savedDoc(), "this device");   // this device's copy stays downloadable from Settings
  waitingChoice = null;
  replaceData(row.data);
  meta.base = row.version;
  meta.dirty = false;
  saveMeta();
  onRemote();
  syncNow();
}

function chooseThisDevice() {
  const row = waitingChoice;
  if (!row) { return; }
  keepOther(row.data, "the cloud");
  waitingChoice = null;
  meta.base = row.version;   // "I've seen the cloud copy, now replace it with mine"
  meta.dirty = true;
  saveMeta();
  syncNow();
}

/* ------------------------------------------------------------ attachments */
// For every file a card points to: upload it if only this device has it,
// download it if only the cloud has it. Then (once a day) delete cloud files
// that no card uses any more.
async function syncFiles() {
  if (!sb || !user || meta.dirty || waitingChoice) { return; }   // only when this device matches the cloud
  const refs = [];
  state.data.board.cards.forEach((c) => c.files.forEach((f) => refs.push(f)));
  const uploaded = new Set(meta.files);
  const store = sb.storage.from(BUCKET);

  for (const f of refs) {
    const path = user.id + "/" + f.id;
    const blob = await getFile(f.id).catch(() => null);
    if (blob && !uploaded.has(f.id)) {
      const { error } = await store.upload(path, blob, { upsert: true, contentType: f.type || "application/octet-stream" });
      if (!error) { uploaded.add(f.id); }
    } else if (!blob) {
      const { data, error } = await store.download(path);
      if (!error && data) { await putFile(f.id, data); uploaded.add(f.id); }
    }
  }
  // Forget ids no card uses (keeps the list short).
  const used = new Set(refs.map((f) => f.id));
  meta.files = Array.from(uploaded).filter((id) => used.has(id));
  saveMeta();

  if (Date.now() - (meta.cleaned || 0) > CLEANUP_EVERY) {
    meta.cleaned = Date.now();
    saveMeta();
    const { data: list } = await store.list(user.id, { limit: 1000 });
    // Only files older than a day: a brand-new one might belong to a card another device hasn't uploaded yet.
    const old = (list || []).filter((o) => !used.has(o.name) && o.created_at && Date.now() - Date.parse(o.created_at) > CLEANUP_EVERY);
    if (old.length) { await store.remove(old.map((o) => user.id + "/" + o.name)); }
  }
}

/* ------------------------------------------------------------ Settings › Sync panel */
function msg(text, isError) {
  const m = $("mp-sync-msg");
  m.textContent = text || "";
  m.style.color = isError ? "#e5484d" : "";
}

// Shows the right part of the panel: connect box, sign-in box, or "signed in" buttons.
export function renderPanel() {
  const status = $("mp-sync-status");
  if (!status) { return; }
  const conn = readJSON(LS_CONN, null);
  $("mp-sync-connect").hidden = !!sb;
  $("mp-sync-form").hidden = !sb || !!user;
  $("mp-sync-on").hidden = !user;
  $("mp-sync-forget").hidden = !(conn && conn.url);
  $("mp-sync-choose").hidden = !waitingChoice;
  const other = readJSON(LS_OTHER, null);
  $("mp-sync-other").hidden = !(other && other.data);

  if (!sb) {
    status.textContent = lastError ? "Sync is off: " + lastError : "Sync is off. Your planner is only on this device.";
  } else if (!user) {
    status.textContent = "Connected to Supabase. Sign in to sync this device.";
  } else {
    let t = "Signed in as " + (user.email || "you") + ". ";
    if (waitingChoice) { t += "Waiting for you to choose which copy to keep (below)."; }
    else if (!navigator.onLine) { t += "Offline: changes are saved here and will upload when you're back online."; }
    else if (lastError) { t += "Last sync failed: " + lastError; }
    else if (meta.dirty) { t += "Uploading changes…"; }
    else if (meta.last) { t += "Last synced " + new Date(meta.last).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "."; }
    status.textContent = t;
  }
  if (waitingChoice) {
    const d = waitingChoice.data || {};
    const cloudCards = d.board && Array.isArray(d.board.cards) ? d.board.cards.length : 0;
    $("mp-sync-choose-text").textContent = "The cloud already has a planner (" + cloudCards + " cards, last changed " +
      (d.updated ? new Date(d.updated).toLocaleString() : "some time ago") + "), and this device has its own (" +
      state.data.board.cards.length + " cards). Which one should both devices use? The other one is kept so you can download it.";
  }
}

function wirePanel() {
  // 1. Connect: save the Project URL + publishable key in this browser only.
  $("mp-sync-connect").addEventListener("submit", (e) => {
    e.preventDefault();
    const url = $("mp-sync-url").value.trim().replace(/\/+$/, "");
    const key = $("mp-sync-key").value.trim();
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) {
      msg("That doesn't look like a Supabase Project URL (it looks like https://abcd1234.supabase.co).", true);
      return;
    }
    if (!key) { msg("Paste the publishable key too.", true); return; }
    if (looksSecret(key)) {
      msg("That's the SECRET key. Never put it in the app. Use the publishable (or \"anon public\") key instead, and consider rotating the secret one in Supabase.", true);
      $("mp-sync-key").value = "";
      return;
    }
    writeJSON(LS_CONN, { url, key });
    $("mp-sync-key").value = "";
    msg("Connected. Now sign in (or create your account).");
    connect();
  });

  // 2. Sign in / create account (email + password; works inside an installed phone app).
  const creds = () => ({ email: $("mp-sync-email").value.trim(), password: $("mp-sync-pass").value });
  $("mp-sync-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    msg("Signing in…");
    const { error } = await sb.auth.signInWithPassword(creds());
    if (error) { msg(error.message, true); return; }
    $("mp-sync-pass").value = "";
    msg("Signed in ✓ Syncing…");
  });
  $("mp-sync-signup").addEventListener("click", async () => {
    const c = creds();
    if (!c.email || c.password.length < 8) { msg("Enter your email and a password of at least 8 characters.", true); return; }
    msg("Creating your account…");
    const { data, error } = await sb.auth.signUp({ email: c.email, password: c.password,
      options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) { msg(error.message, true); return; }
    $("mp-sync-pass").value = "";
    msg(data.session ? "Account created and signed in ✓" : "Account created. Check your email and click the confirmation link, then sign in here.");
  });

  // 3. Signed in: sync now, sign out.
  $("mp-sync-now").addEventListener("click", () => { msg(""); syncNow(); });
  $("mp-sync-out").addEventListener("click", async () => {
    if (hasPendingSave()) { flush(); }
    await syncNow();   // last upload before leaving
    await sb.auth.signOut();
    msg("Signed out. Your planner stays on this device; it just won't sync until you sign in again.");
  });
  $("mp-sync-forget").addEventListener("click", async () => {
    if (sb && user) { await sb.auth.signOut(); }
    localStorage.removeItem(LS_CONN);
    sb = null; user = null; lastError = "";
    msg("Removed the Supabase details from this browser.");
    renderPanel();
  });

  // 4. First-time choice, and downloading the copy that lost a conflict.
  $("mp-sync-use-cloud").addEventListener("click", chooseCloud);
  $("mp-sync-use-here").addEventListener("click", chooseThisDevice);
  $("mp-sync-other-dl").addEventListener("click", () => {
    const other = readJSON(LS_OTHER, null);
    if (!other) { return; }
    // Same format as Settings › Download a backup, so Restore can open it. (Attachments stay in the cloud.)
    const doc = { app: "MyPlanner", kind: "backup", version: DATA_VERSION, exported: new Date(other.saved).toISOString(), data: other.data, files: [] };
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "myplanner-other-copy-from-" + other.from.replace(/\s+/g, "-") + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  $("mp-sync-other-clear").addEventListener("click", () => { localStorage.removeItem(LS_OTHER); renderPanel(); });
}

// Not used by the app; handy in the browser console when checking what sync remembers.
export function syncDebug() { return { signedIn: !!user, meta, waiting: !!waitingChoice, lastError, local: persistable() }; }
