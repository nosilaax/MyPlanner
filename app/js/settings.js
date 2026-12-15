/* =====================================================================
   settings.js — the ⚙ Settings pop-up: your name, backups, storage.
   (The Sync section of the pop-up is run by sync.js.)

   BACKUP FILE FORMAT (a .json file you can keep anywhere):
   {
     "app": "MyPlanner", "kind": "backup", "version": 1,
     "exported": "2026-12-14T18:00:00.000Z",
     "data":  { ...everything in state.data... },
     "files": [ { "id", "type", "base64" }, ... ]    the attachment bytes
   }
   Restoring REPLACES everything on this device with the backup.
   ===================================================================== */
import { $, toast } from "./utils.js";
import { state, persistable, normalize, flush, save, DATA_VERSION } from "./store.js";
import { openMaker, goHome } from "./world.js";
import { refreshThemeExtras } from "./themes.js";
import { getFile, putFile, clearFiles, blobToBase64, base64ToBlob } from "./files.js";
import { trapFocus } from "./editor.js";
import { renderPanel as renderSync, syncNow } from "./sync.js";

let pendingImport = null;   // the parsed backup waiting for "Replace everything"
let returnFocus = null;

function msg(text, isError) {
  const m = $("mp-set-msg");
  m.textContent = text || "";
  m.style.color = isError ? "#e5484d" : "";
}

function openSettings() {
  returnFocus = document.activeElement;
  $("mp-set-name").value = state.data.name;
  $("mp-set-homestart").checked = state.data.homeStart;
  $("mp-set-minime").checked = state.data.miniMe;
  $("mp-set-sprites").checked = state.data.themeSprites;
  $("mp-set-import-confirm").hidden = true;
  pendingImport = null;
  msg("");
  renderStorage();
  renderSync();
  $("mp-settings").hidden = false;
  document.body.classList.add("mp-noscroll");
  $("mp-set-name").focus();
}

function closeSettings() {
  $("mp-settings").hidden = true;
  document.body.classList.remove("mp-noscroll");
  if (returnFocus && document.body.contains(returnFocus)) { returnFocus.focus({ preventScroll: true }); }
}

// Shows roughly how much space the app is using, and whether the browser promised to keep it.
function renderStorage() {
  const p = $("mp-set-storage");
  const cards = state.data.board.cards.length, notes = state.data.reminders.length;
  const todos = state.data.todos.daily.length + state.data.todos.weekly.length;
  let text = cards + " cards, " + notes + " sticky notes and " + todos + " to-dos on this device.";
  p.textContent = text;
  if (navigator.storage && navigator.storage.estimate) {
    Promise.all([navigator.storage.estimate(), navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false)])
      .then(([est, kept]) => {
        const mb = (n) => (n / (1024 * 1024)).toFixed(1) + " MB";
        text += " Using about " + mb(est.usage || 0) + (est.quota ? " of " + mb(est.quota) + " allowed" : "") + ". ";
        text += kept ? "The browser has promised to keep it." : "The browser may clear it if the device runs very low on space, so keep a backup.";
        p.textContent = text;
      }).catch(() => {});
  }
}

/* ------------------------------------------------------------ backup */
function exportBackup() {
  msg("Packing up your planner…");
  const data = persistable();
  const ids = [];
  data.board.cards.forEach((c) => c.files.forEach((f) => ids.push({ id: f.id, type: f.type })));
  // Read every attachment and turn it into text, one after another.
  Promise.all(ids.map((f) => getFile(f.id).then((blob) => (blob ? blobToBase64(blob).then((b64) => ({ id: f.id, type: f.type, base64: b64 })) : null))))
    .then((files) => {
      const doc = { app: "MyPlanner", kind: "backup", version: DATA_VERSION, exported: new Date().toISOString(), data, files: files.filter(Boolean) };
      const blob = new Blob([JSON.stringify(doc)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const d = new Date(), p = (n) => (n < 10 ? "0" : "") + n;
      a.href = url;
      a.download = "myplanner-backup-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + ".json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      msg("Backup downloaded ✓ (" + (blob.size / (1024 * 1024)).toFixed(1) + " MB)");
    })
    .catch((e) => msg("Couldn't make the backup: " + e.message, true));
}

function readImport(file) {
  if (!file) { return; }
  const r = new FileReader();
  r.onload = () => {
    let doc = null;
    try { doc = JSON.parse(String(r.result)); } catch (e) { doc = null; }
    if (!doc || doc.app !== "MyPlanner" || doc.kind !== "backup" || !doc.data) {
      msg("That file isn't a MyPlanner backup.", true);
      return;
    }
    pendingImport = doc;
    const d = normalize(doc.data);
    $("mp-set-import-text").textContent = "This backup is from " + new Date(doc.exported).toLocaleString() + " and has " +
      d.board.cards.length + " cards, " + d.reminders.length + " sticky notes and " + (d.todos.daily.length + d.todos.weekly.length) +
      " to-dos. Restoring replaces EVERYTHING on this device. Download a backup of what's here first if you might want it.";
    $("mp-set-import-confirm").hidden = false;
    $("mp-set-import-no").focus();
  };
  r.onerror = () => msg("Couldn't read that file.", true);
  r.readAsText(file);
}

function applyImport() {
  const doc = pendingImport;
  if (!doc) { return; }
  $("mp-set-import-confirm").hidden = true;
  msg("Restoring…");
  clearFiles()
    .then(() => Promise.all((Array.isArray(doc.files) ? doc.files : []).filter((f) => f && f.id && f.base64)
      .map((f) => putFile(f.id, base64ToBlob(f.base64, f.type)))))
    .then(() => {
      state.data = normalize(doc.data);
      flush();
      // Simplest way to redraw every screen from the restored data: reload the page.
      location.reload();
    })
    .catch((e) => msg("Couldn't restore: " + e.message, true));
}

/* ------------------------------------------------------------ refresh */
// Settings › Refresh app: save + sync now, ask the browser for the newest app files, then reload.
// Each step gives up after a few seconds (e.g. offline), so the button never gets stuck.
const within = (promise, ms) => Promise.race([promise, new Promise((done) => setTimeout(done, ms))]);
async function refreshApp() {
  const btn = $("mp-set-refresh");
  btn.disabled = true;
  btn.textContent = "Refreshing…";
  flush();
  try { await within(syncNow(), 6000); } catch (e) { /* reload anyway: the change is saved on this device */ }
  try {
    if ("serviceWorker" in navigator) {
      const reg = await within(navigator.serviceWorker.getRegistration(), 2000);
      if (reg) { await within(reg.update(), 3000); }
    }
  } catch (e) { /* no service worker here: a plain reload still gets the newest files */ }
  location.reload();
}

/* ------------------------------------------------------------ wiring */
export function wireSettings(onNameChange, onMiniChange) {
  // Your character & pixel home
  $("mp-set-avatar").addEventListener("click", () => { closeSettings(); openMaker("planner"); });
  $("mp-set-gohome").addEventListener("click", () => { closeSettings(); goHome(); });
  $("mp-set-homestart").addEventListener("change", (e) => { state.data.homeStart = e.target.checked; save(); });
  $("mp-set-minime").addEventListener("change", (e) => { state.data.miniMe = e.target.checked; save(); onMiniChange(); });
  $("mp-set-sprites").addEventListener("change", (e) => { state.data.themeSprites = e.target.checked; save(); refreshThemeExtras(); });
  $("mp-settings-btn").addEventListener("click", openSettings);
  $("mp-set-refresh").addEventListener("click", refreshApp);
  $("mp-set-x").addEventListener("click", closeSettings);
  // Signing out (Settings › Account & sync) brings up the login screen: close Settings behind it.
  document.addEventListener("mp:signed-out", () => { if (!$("mp-settings").hidden) { closeSettings(); } });
  $("mp-set-backdrop").addEventListener("click", closeSettings);
  $("mp-set-name-form").addEventListener("submit", (e) => {
    e.preventDefault();
    state.data.name = $("mp-set-name").value.replace(/\s+/g, " ").trim().slice(0, 40);
    flush();
    onNameChange();
    toast("Hi, " + (state.data.name || "friend") + "! ★");
  });
  $("mp-set-export").addEventListener("click", exportBackup);
  $("mp-set-import").addEventListener("click", () => $("mp-set-import-file").click());
  $("mp-set-import-file").addEventListener("change", (e) => { readImport(e.target.files[0]); e.target.value = ""; });
  $("mp-set-import-yes").addEventListener("click", applyImport);
  $("mp-set-import-no").addEventListener("click", () => { pendingImport = null; $("mp-set-import-confirm").hidden = true; msg(""); });
  $("mp-settings").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeSettings(); }
    else if (e.key === "Tab") { trapFocus(e, "#mp-settings .mp-modal-box"); }
  });
}
