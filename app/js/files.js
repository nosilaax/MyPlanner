/* =====================================================================
   files.js — stores attachment files (the actual bytes) in IndexedDB.

   Why not localStorage? localStorage only holds text and only ~5 MB.
   IndexedDB is the browser's built-in database: it can hold real files
   ("Blobs") and much more space. A card only keeps a small list of
   { id, name, size, type, date } for each file; the bytes are here,
   looked up by that same id.

   IndexedDB's own API is old-fashioned (callbacks, "requests"), so the
   functions below wrap it in Promises. You use them like:
       await putFile(id, file);
       const blob = await getFile(id);
   ===================================================================== */

const DB_NAME = "myplanner";
const STORE = "files";
let dbPromise = null;

// Opens (and the first time, creates) the database. Re-used after the first call.
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      // Runs only the very first time (or when the version number above goes up).
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

// Runs one action inside a database "transaction" and gives back its result.
function run(mode, action) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Storage was blocked or full."));
  }));
}

export function putFile(id, blob) { return run("readwrite", (s) => s.put(blob, id)); }
export function getFile(id) { return run("readonly", (s) => s.get(id)); }
export function deleteFile(id) { return run("readwrite", (s) => s.delete(id)); }
export function clearFiles() { return run("readwrite", (s) => s.clear()); }
export function allFileIds() { return run("readonly", (s) => s.getAllKeys()); }

// Removes stored files that no card points to any more (e.g. after a crash mid-upload).
export function sweepOrphans(keepIds) {
  const keep = new Set(keepIds);
  return allFileIds().then((ids) => Promise.all(ids.filter((id) => !keep.has(id)).map(deleteFile))).catch(() => {});
}

/* ---- backups: files travel inside the backup JSON as base64 text ---- */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");   // drop the "data:...;base64," prefix
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) { bytes[i] = bin.charCodeAt(i); }
  return new Blob([bytes], { type: type || "application/octet-stream" });
}
