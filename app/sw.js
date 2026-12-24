/* =====================================================================
   sw.js — the "service worker". The browser runs this in the background.
   It's what makes MyPlanner installable and lets it open with no internet.

   How it works ("network first"):
     - The first visit saves a copy of every app file in a cache.
     - After that, each file is fetched fresh when you're online (and the
       cache updated); when offline, the cached copy is used instead.

   When you change the app: bump CACHE_VERSION below (v6 → v7). It tidies
   away old cached copies. (Changes show up on the next refresh either way.)

   Your DATA is never stored here — that's in localStorage/IndexedDB.
   Requests to Supabase (another website) are never cached: see "fetch" below.
   js/config.js (the Supabase URL + publishable key) is published with the
   site since v4, so it IS in APP_FILES; the login screen needs it offline too.
   ===================================================================== */
const CACHE_VERSION = "v24";
const CACHE = "myplanner-" + CACHE_VERSION;

// Every file the app needs to run offline.
const APP_FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./css/font-ps2p.css",
  "./js/main.js",
  "./js/mindmap.js",
  "./js/draw.js",
  "./js/ink.js",
  "./js/gcal.js",
  "./js/cleanup.js",
  "./js/google-config.js",
  "./js/utils.js",
  "./js/store.js",
  "./js/files.js",
  "./js/themes.js",
  "./js/home.js",
  "./js/layout.js",
  "./js/homeedit.js",
  "./js/photos.js",
  "./js/todos.js",
  "./js/repeat.js",
  "./js/notes.js",
  "./js/board.js",
  "./js/editor.js",
  "./js/calendar.js",
  "./js/settings.js",
  "./js/sync.js",
  "./js/login.js",
  "./js/cats.js",
  "./js/events.js",
  "./js/avatar.js",
  "./js/world.js",
  "./js/minime.js",
  "./js/roamers.js",
  "./js/config.js",
  "./vendor/supabase.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
];

// Install: download and save all app files.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

// Activate: delete caches from older versions.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("myplanner-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Every request for one of our files: "network first".
// Online: always fetch the newest copy (so a change to the app shows up on the next
// refresh), and save it in the cache. Offline (or the server doesn't answer within
// 3 seconds): use the cached copy. That's what makes the app open with no internet.
// (Version 1 did it the other way round, cache first, which meant every change
// needed two refreshes to show up.)
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) { return; }   // leave anything else alone (e.g. Supabase)
  event.respondWith(
    caches.open(CACHE).then((cache) => {
      const fromCache = () => cache.match(req, { ignoreSearch: true })
        .then((hit) => hit || (req.mode === "navigate" ? cache.match("./index.html") : undefined))
        .then((hit) => hit || Response.error());
      const fromNetwork = fetch(req).then((res) => {
        if (res && res.ok) { cache.put(req, res.clone()); }
        return res;
      });
      // Whichever comes first: the network's answer, or 3 seconds passing (then the cache).
      const slow = new Promise((resolve) => setTimeout(() => resolve("slow"), 3000));
      return Promise.race([fromNetwork, slow])
        .then((res) => (res === "slow" ? fromCache() : res))
        .catch(fromCache);
    })
  );
});
