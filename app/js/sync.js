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
     1. Typed into the login screen's "connect" step (saved in THIS browser
        only, localStorage key "myplanner.supabase"). Used only if 2 is missing
        or you chose "Use a different Supabase project".
     2. js/config.js: Ali's URL + PUBLISHABLE key, published with the site
        (Ali chose this on 2026-12-15 so anyone can just open the site and
        sign in). The publishable key is safe to publish; the privacy rules
        protect the data. NEVER the secret key.

   SIGNING IN (the login screen, js/login.js, uses the functions below)
   - Nobody can use the planner without signing in. login.js listens with
     onAuth() and shows / hides the login screen.
   - "Stay signed in" decides WHERE the sign-in is remembered:
       ticked   → localStorage   (survives closing the browser/app)
       unticked → sessionStorage (forgotten when the browser/app is closed)
     See authStorage below.
   - One planner per account. When you sign out (and everything is uploaded),
     or someone ELSE signs in on this device, the planner on this device is
     cleared, so the next person never sees your stuff. It's all in the cloud,
     so it comes back when you sign in again.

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
import { mindBusy } from "./mindmap.js";
import { drawBusy, forgetDraw } from "./draw.js";
import { homeBusy } from "./homeedit.js";
import { todoBusy } from "./todos.js";
import { $, toast } from "./utils.js";
import { state, fileRefs, onSaved, replaceData, savedDoc, persistable, flush, hasPendingSave, load, DATA_VERSION, LS_DATA } from "./store.js";
import { getFile, putFile, clearFiles } from "./files.js";

const LS_CONN = "myplanner.supabase";          // { url, key } typed on the login screen (optional)
const LS_META = "myplanner.sync";              // see the header above
const LS_OTHER = "myplanner.sync.other";       // the copy that lost a conflict: { saved, from, data }
const LS_STAY = "myplanner.stay";              // "1" = "Stay signed in" was ticked on this device
const AUTH_KEY = "myplanner.auth";             // where Supabase keeps the sign-in (see authStorage)
const TABLE = "planner_docs";
const BUCKET = "attachments";
const PULL_EVERY = 20 * 1000;                  // check the cloud every 20 s while the app is open (a backup for live updates)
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
let authState = "loading";  // what the login screen should show: "loading" | "connect" | "out" | "in"
let authListener = () => {};

/* ------------------------------------------------------------ "stay signed in"
   Supabase normally keeps the sign-in in localStorage (kept forever). We give it
   this little "storage" object instead, which puts it in localStorage only when
   "Stay signed in" is ticked, and otherwise in sessionStorage, which the browser
   throws away when the tab or installed app is closed. */
function staySignedIn() {
  try { return localStorage.getItem(LS_STAY) === "1"; } catch (e) { return false; }
}
const authStorage = {
  getItem(k) {
    try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch (e) { return null; }
  },
  setItem(k, v) {
    try {
      const keep = staySignedIn() ? localStorage : sessionStorage;
      const other = keep === localStorage ? sessionStorage : localStorage;
      keep.setItem(k, v);
      other.removeItem(k);   // so it's only ever in one place
    } catch (e) { /* storage blocked: you'll just have to sign in each time */ }
  },
  removeItem(k) {
    try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* nothing to remove */ }
  }
};
// Devices that were signed in before the login screen existed were already "staying
// signed in" (the sign-in was in localStorage), so keep them that way.
try {
  if (localStorage.getItem(LS_STAY) === null && localStorage.getItem(AUTH_KEY)) { localStorage.setItem(LS_STAY, "1"); }
} catch (e) { /* ignore */ }

// The user saved with the sign-in, read straight from storage. Used when we're offline
// and Supabase can't refresh the sign-in: you can still open your planner.
function storedUser() {
  try { const s = JSON.parse(authStorage.getItem(AUTH_KEY) || "null"); return s && s.user && s.user.id ? s.user : null; }
  catch (e) { return null; }
}

// Tells the login screen what to show.
function setAuthState(next, message) {
  authState = next;
  authListener(next, message || "");
}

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
function freshMeta(userId) { return { user: userId, base: null, dirty: false, files: [], cleaned: 0, last: 0 }; }

// Clears the planner off this device (data, attachments, the "other copy").
// Only ever called when the cloud already has everything, or the planner
// belongs to a different account than the one signing in.
async function wipeLocal() {
  try { localStorage.removeItem(LS_DATA); localStorage.removeItem(LS_OTHER); } catch (e) { /* ignore */ }
  await clearFiles().catch(() => {});
  forgetDraw();  // so Undo can't bring this drawing back for the next person
  load();        // state.data becomes a brand-new empty planner
  onRemote();    // redraw the (now empty) screens behind the login screen
}

// The little label in the header ("Saved ✓" / "Synced ✓").
function headerLabel(text) { const el = $("mp-save"); if (el) { el.textContent = text; } }

// "Empty" = nothing you'd mind losing (a brand-new device only has the starter buckets).
function isEmpty(d) {
  return !d.name && !d.reminders.length && !d.categories.length && !d.board.cards.length &&
    !d.todos.daily.length && !d.todos.weekly.length && !d.todos.boxes.length && !(d.events || []).length &&
    !d.mindmap.nodes.length && !d.drawing.strokes.length;
}

// True while you're in the middle of something we shouldn't redraw underneath you:
// the card editor is open, or the cursor is in a text box on the main screens.
function userIsEditing() {
  const ed = $("mp-modal");
  if (ed && !ed.hidden) { return true; }
  if (mindBusy()) { return true; }   // holding a Mind Map bubble, or typing a thought
  if (drawBusy()) { return true; }   // in the middle of a line on the Draw tab
  if (todoBusy()) { return true; }   // editing a to-do (the focus may be on a button there, not a text box)
  if (homeBusy()) { return true; }   // arranging the Home page
  const a = document.activeElement;
  // (Typing in Settings or on the login screen doesn't count: those aren't your planner.)
  if (!a || a.closest("#mp-settings") || a.closest("#mp-login")) { return false; }
  // (A checkbox keeps the focus after you tick it. That isn't typing, so it mustn't hold sync up.)
  return (a.tagName === "INPUT" && a.type !== "checkbox") || a.tagName === "TEXTAREA" || a.isContentEditable;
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

// Finds the Project URL + publishable key: typed on the login screen first, then js/config.js.
async function findConnection() {
  const typed = readJSON(LS_CONN, null);
  if (typed && typed.url && typed.key) { return typed; }
  try {
    // A missing config.js is normal (it's optional), so a failed import just means "not set".
    const cfg = await import("./config.js");
    if (cfg.SUPABASE_URL && cfg.SUPABASE_KEY) {
      // Safety net: config.js is published, so refuse to use a secret key that was pasted there by mistake.
      if (looksSecret(cfg.SUPABASE_KEY)) { lastError = "js/config.js has the SECRET key in it. Replace it with the publishable key."; return null; }
      return { url: cfg.SUPABASE_URL, key: cfg.SUPABASE_KEY, fromFile: true };
    }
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

  // AUTO SYNC (2026-12-15): your planner stays up to date everywhere you're signed in.
  //  - signing in / opening the app: download right away (setUser → syncNow)
  //  - coming back to the app (switching tabs/apps, unlocking the phone) or the window getting focus: check now
  //  - leaving the app (switching away, closing): upload any change RIGHT AWAY instead of after 2 s,
  //    because a phone may freeze the app the moment it's hidden
  //  - live updates: another device's change shows up within a second or two (startLive below),
  //    with a check every 20 s as a backup
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { syncNow(); startLive(); }
    else if (meta.dirty || hasPendingSave()) { syncNow(); }
  });
  window.addEventListener("focus", () => { if (!busy) { syncNow(); } });
  window.addEventListener("pagehide", () => { if (meta.dirty || hasPendingSave()) { syncNow(); } });
  window.addEventListener("online", () => { syncNow(); startLive(); });
  window.addEventListener("offline", () => renderPanel());
  setInterval(() => { if (document.visibilityState === "visible") { syncNow(); } }, PULL_EVERY);

  // Two tabs, two different accounts (possible when "Stay signed in" is off, since each tab
  // keeps its own sign-in). Both tabs share this device's ONE planner, so when another tab
  // signs in as someone else, this tab locks itself (back to the login screen) instead of
  // ever uploading the other person's planner into this account.
  window.addEventListener("storage", (e) => {
    if (e.key !== LS_META || !user) { return; }
    const now = readMeta();
    if (now.user && now.user !== user.id) {
      meta = now;          // the planner here now belongs to that other account
      stopLive();
      user = null;
      renderPanel();
      setAuthState("out", "Another account signed in on this device (in another tab). Sign in again to keep going.");
    }
  });

  await connect();
}

// login.js calls this to hear "show the loading / connect / sign-in screen, or hide it".
export function onAuth(fn) {
  authListener = fn;
  fn(authState, "");
}

// Creates the Supabase client from the saved URL + key and restores the sign-in.
async function connect() {
  sb = null; user = null;
  setAuthState("loading");
  const conn = await findConnection();
  if (!conn) { renderPanel(); setAuthState("connect", lastError); return; }
  try {
    const lib = await loadLibrary();
    sb = lib.createClient(conn.url, conn.key, {
      // The sign-in is remembered under "myplanner.auth", in localStorage or sessionStorage
      // depending on "Stay signed in" (see authStorage), and refreshed before it expires.
      auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY, storage: authStorage }
    });
    sb.auth.onAuthStateChange((event, session) => {
      // Supabase's advice: don't call Supabase directly inside this callback, so hop out with setTimeout.
      // (Ignore the first INITIAL_SESSION event: getSession below handles start-up, including offline.)
      if (event === "INITIAL_SESSION") { return; }
      setTimeout(() => setUser(session ? session.user : null), 0);
    });
    const { data, error } = await sb.auth.getSession();
    let u = data && data.session ? data.session.user : null;
    // Offline (or Supabase unreachable) with an expired sign-in: Supabase can't refresh it,
    // but you were signed in, so open your planner anyway. Sync catches up once you're online.
    if (!u && (!navigator.onLine || error)) { u = storedUser(); }
    await setUser(u);
  } catch (e) {
    lastError = e.message;
    renderPanel();
    setAuthState("connect", "Couldn't connect: " + e.message);
  }
}

async function setUser(u) {
  const changed = (u && u.id) !== (user && user.id);
  if (u && meta.user !== u.id) {
    // A different account than the one whose planner is on this device (or the first time).
    const someoneElse = !!meta.user;
    meta = freshMeta(u.id);
    saveMeta();
    // The planner here is someone else's: clear it so this account starts from its own cloud copy.
    if (someoneElse) { await wipeLocal(); }
  }
  if (!u && meta.user && !meta.dirty && !hasPendingSave()) {
    // Nobody's signed in, and the planner here is safely in the cloud: clear it off this device.
    meta = freshMeta(null);
    saveMeta();
    await wipeLocal();
  }
  user = u;
  renderPanel();
  setAuthState(u ? "in" : "out");
  if (u && changed) { syncNow(); }
  if (changed) { if (u) { startLive(); } else { stopLive(); } }
}

/* ------------------------------------------------------------ live updates (Supabase Realtime)
   Listens for changes to YOUR planner row. When another device uploads, this device downloads
   it straight away. Our own uploads echo back too; syncNow sees nothing new and does nothing.
   Needs Realtime switched on for the planner_docs table (context\supabase-setup.sql, step 4).
   Without it nothing breaks: the 20-second check still keeps devices in step. */
let live = null;
let liveState = "off";   // "off" | "connecting" | "on" | "unavailable" (shown in Settings › Sync)

function startLive() {
  if (!sb || !user || typeof sb.channel !== "function") { return; }
  if (live && (liveState === "on" || liveState === "connecting")) { return; }
  stopLive();
  try {
    liveState = "connecting";
    live = sb.channel("planner-" + user.id)
      .on("postgres_changes", { event: "*", schema: "public", table: TABLE, filter: "user_id=eq." + user.id }, () => {
        if (busy) { again = true; } else { syncNow(); }
      })
      .subscribe((status) => {
        liveState = status === "SUBSCRIBED" ? "on" : (status === "CHANNEL_ERROR" || status === "TIMED_OUT") ? "unavailable" : liveState;
        if (status === "CLOSED") { liveState = "off"; }
        renderPanel();
      });
  } catch (e) {
    live = null;
    liveState = "unavailable";
  }
}

function stopLive() {
  if (live && sb) { try { sb.removeChannel(live); } catch (e) { /* already gone */ } }
  live = null;
  liveState = "off";
}

/* ------------------------------------------------------------ used by the login screen */

// Turns Supabase's error messages into friendlier ones.
function friendly(error) {
  const m = (error && error.message) || String(error || "");
  if (/invalid login credentials/i.test(m)) { return "That email and password don't match. Try again?"; }
  if (/signups? not allowed|signup is disabled/i.test(m)) { return "New accounts are turned off for this planner right now."; }
  if (/email not confirmed/i.test(m)) { return "Check your email and click the confirmation link first."; }
  if (/already registered|already exists/i.test(m)) { return "That email already has an account. Try SIGN IN."; }
  if (/failed to fetch|network|load failed/i.test(m)) { return "Can't reach the cloud. Check your internet and try again."; }
  if (/rate limit/i.test(m)) { return "Too many tries for now. Wait a few minutes and try again."; }
  return m;
}

// Saves the Project URL + publishable key typed on the login screen. Returns "" or an error.
export async function saveConnection(urlText, keyText) {
  const url = urlText.trim().replace(/\/+$/, "");
  const key = keyText.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) {
    return "That doesn't look like a Supabase Project URL (it looks like https://abcd1234.supabase.co).";
  }
  if (!key) { return "Paste the publishable key too."; }
  if (looksSecret(key)) {
    return "That's the SECRET key. Never put it in the app. Use the publishable key instead, and consider rotating the secret one in Supabase.";
  }
  writeJSON(LS_CONN, { url, key });
  await connect();
  return "";
}

// True when the URL + key were typed in on this device (so there's something to "change").
export function hasTypedConnection() {
  const c = readJSON(LS_CONN, null);
  return !!(c && c.url);
}

// Forgets the typed URL + key and goes back to js/config.js (or the connect step).
export async function forgetConnection() {
  localStorage.removeItem(LS_CONN);
  await connect();
}

// Sign in. `stay` = the "Stay signed in" box. Returns "" or an error message.
export async function signIn(email, password, stay) {
  if (!sb) { return "Not connected yet."; }
  localStorage.setItem(LS_STAY, stay ? "1" : "0");   // must be set BEFORE signing in (see authStorage)
  const { error } = await sb.auth.signInWithPassword({ email, password });
  return error ? friendly(error) : "";
  // (Success: Supabase fires SIGNED_IN, which calls setUser, which hides the login screen.)
}

// Create an account. Returns { error } or { confirm: true } when Supabase wants the
// email confirmed first (Supabase › Authentication › Sign In / Providers › "Confirm email").
export async function signUp(email, password, stay) {
  if (!sb) { return { error: "Not connected yet." }; }
  localStorage.setItem(LS_STAY, stay ? "1" : "0");
  const { data, error } = await sb.auth.signUp({ email, password,
    options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) { return { error: friendly(error) }; }
  // When the email already has an account, Supabase (for privacy) pretends it worked but
  // returns a user with no "identities". Say so plainly instead.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { error: "That email already has an account. Try SIGN IN." };
  }
  return { confirm: !data.session };
}

// Sign out. Uploads first. Returns true if some changes COULDN'T be uploaded (e.g. offline):
// then the planner is kept on this device until you sign back in.
export async function signOut() {
  if (!sb) { return false; }
  if (hasPendingSave()) { flush(); }
  await syncNow();   // last upload before leaving
  const unsynced = meta.dirty || !!waitingChoice;
  waitingChoice = null;
  // scope "local" = sign out on THIS device only, and it works offline too.
  await sb.auth.signOut({ scope: "local" });
  await setUser(null);   // clears the planner off this device if it's all uploaded
  return unsynced;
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
    // Tell anyone waiting in afterSync() that a sync round is over (worked or not).
    syncWaiters.splice(0).forEach((done) => done());
  }
}

// world.js asks "has this device heard from the cloud yet?" before deciding whether to show
// the character creator: on a new phone your character may already be in the cloud copy.
// Resolves after the next sync finishes, or after `ms` at the most (offline, slow internet).
const syncWaiters = [];
export function afterSync(ms) {
  if (!sb || !user || !navigator.onLine || (meta.base !== null && !busy)) { return Promise.resolve(); }
  return new Promise((done) => { syncWaiters.push(done); setTimeout(done, ms); });
}

// One round: look at the cloud row, then download, upload, or (rarely) sort out a conflict.
async function syncOnce() {
  if (hasPendingSave()) { flush(); }   // make sure the latest typing is in localStorage first

  // This check runs every 20 seconds, so first ask for the version NUMBER only. The whole planner
  // (which can be big once there are drawings in it) is downloaded only when it really changed.
  if (meta.base !== null) {
    const { data: head, error: headError } = await sb.from(TABLE).select("version").maybeSingle();
    if (headError) { throw headError; }
    if (head && head.version === meta.base) { if (meta.dirty) { await upload(); } return; }
  }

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
// For every file a card or a Home page photo points to: upload it if only this device has it,
// download it if only the cloud has it. Then (once a day) delete cloud files
// that no card uses any more.
async function syncFiles() {
  if (!sb || !user || meta.dirty || waitingChoice) { return; }   // only when this device matches the cloud
  const refs = fileRefs();   // card attachments + Home page photos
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
      if (!error && data) { await putFile(f.id, data); uploaded.add(f.id); document.dispatchEvent(new CustomEvent("mp:file", { detail: f.id })); }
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
  $("mp-sync-on").hidden = !user;
  $("mp-sync-choose").hidden = !waitingChoice;
  const other = readJSON(LS_OTHER, null);
  $("mp-sync-other").hidden = !(other && other.data);

  if (!sb) {
    status.textContent = lastError ? "Sync is off: " + lastError : "Sync is off. Your planner is only on this device.";
  } else if (!user) {
    status.textContent = "Connected to Supabase. Sign in to sync this device.";
  } else {
    let t = "Signed in as " + (user.email || "you") + (staySignedIn() ? " (staying signed in on this device). " : ". ");
    if (waitingChoice) { t += "Waiting for you to choose which copy to keep (below)."; }
    else if (!navigator.onLine) { t += "Offline: changes are saved here and will upload when you're back online."; }
    else if (lastError) { t += "Last sync failed: " + lastError; }
    else if (meta.dirty) { t += "Uploading changes…"; }
    else if (meta.last) { t += "Last synced " + new Date(meta.last).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "."; }
    // Live updates: on = other devices' changes arrive within seconds; else every 20 s.
    if (liveState === "on") { t += " Auto sync is on (live)."; }
    else if (navigator.onLine) { t += " Auto sync is on (checks every 20 seconds)."; }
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
  // Signed in: sync now, sign out. (Signing in happens on the login screen.)
  $("mp-sync-now").addEventListener("click", () => { msg(""); syncNow(); });
  $("mp-sync-out").addEventListener("click", async () => {
    msg("Saving to the cloud, then signing out…");
    const unsynced = await signOut();
    msg("");
    if (unsynced) {
      toast("Signed out, but some changes couldn't be uploaded yet (offline?). They're kept on this device: sign back in with the same account to upload them.", "error");
    }
    // The login screen appears by itself (setUser → onAuth → login.js). Close Settings behind it.
    document.dispatchEvent(new CustomEvent("mp:signed-out"));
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
