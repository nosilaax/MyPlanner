/* =====================================================================
   main.js — the starting point. index.html loads only this file;
   it pulls in the others with `import`.

   It does 6 things:
     1. load your saved data and apply your theme
     2. "wire up" every screen (attach the click/typing handlers)
     3. switch screens when the address ends in #home / #board / #calendar
        (so the phone's Back button works, and a refresh stays put)
     4. register the service worker, which makes the app installable
        and lets it open without internet
     5. put up the login screen (login.js) — nobody gets in without signing in
     6. start cloud sync + sign-in (sync.js), which tells the login screen when you're in
   ===================================================================== */
import { app, $, toast, todayKey } from "./utils.js";
import { state, load, save, flush, hasPendingSave, askPersistentStorage, LS_DATA, LS_THEME, normalize, fileRefs } from "./store.js";
import { sweepOrphans } from "./files.js";
import { applyTheme, wireThemeMenu, sprinkleStars, DEFAULT_THEME } from "./themes.js";
import { initLogin } from "./login.js";
import { wireEvents, renderTimeline, closeEvent } from "./events.js";
import { wireHomeEdit, renderHomeLayout, stopHomeEdit } from "./homeedit.js";
import { greet, renderSubline, renderStats } from "./home.js";
import { renderTodos, wireTodos, syncBoxTitles, resetRecurring } from "./todos.js";
import { renderNotes, layoutNotes, wireReminders, primeReminderAlerts } from "./notes.js";
import { renderBoard, wireBoard } from "./board.js";
import { wireEditor, closeEditor } from "./editor.js";
import { renderCalendar, wireCalendar, hideCalendarExtras } from "./calendar.js";
import { wireSettings } from "./settings.js";
import { initSync } from "./sync.js";
import { initWorld, startWorld, goHome } from "./world.js";
import { miniRect, miniOnView, miniLand, miniRefresh } from "./minime.js";
import { renderMind, wireMind, hideMind } from "./mindmap.js";
import { wireGcal } from "./gcal.js";
import { wireCleanup } from "./cleanup.js";

const VIEWS = ["home", "board", "calendar", "mind"];

/* ------------------------------------------------------------ screens */
function showView(view) {
  if (VIEWS.indexOf(view) < 0) { view = "home"; }
  const miniFrom = miniRect();   // where the little you is now, so it can jump to the new screen
  state.view = view;
  app.setAttribute("data-view", view);
  VIEWS.forEach((v) => { $("mp-view-" + v).hidden = v !== view; });
  // Highlight the matching tab in both the top nav and the phone's bottom bar.
  app.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.getAttribute("data-nav") === view;
    a.classList.toggle("is-active", on);
    if (on) { a.setAttribute("aria-current", "page"); } else { a.removeAttribute("aria-current"); }
  });
  if (view !== "home") { stopHomeEdit(); }
  // Each screen is drawn when it's shown (hidden screens can't measure themselves).
  if (view === "home") { renderHomeLayout(); renderTodos(); renderNotes(); renderTimeline(); }
  if (view === "board") { renderBoard(); }
  if (view === "calendar") { renderCalendar(); } else { hideCalendarExtras(); }   // the double-click mini pop-up goes away when you leave
  if (view === "mind") { renderMind(); } else { hideMind(); }
  document.title = "MyPlanner · " + (view === "mind" ? "Mind Map" : view.charAt(0).toUpperCase() + view.slice(1));
  miniOnView(view, miniFrom);
}

function route() {
  closeEditor(false);
  closeEvent(false);
  const view = (location.hash || "#home").slice(1);
  showView(view === "todos" ? "home" : view);
  window.scrollTo(0, 0);
}

// Redraws everything from state.data (after a restore, or a change made in another tab).
function renderAll() {
  if (state.data.theme) { applyTheme(state.data.theme); }
  greet();
  renderStats();
  showView(state.view);
}

/* ------------------------------------------------------------ start-up */
function boot() {
  // Theme first (from its own quick key), so the page doesn't flash pink before your theme loads.
  let savedTheme = null;
  try { savedTheme = localStorage.getItem(LS_THEME); } catch (e) { savedTheme = null; }
  applyTheme(savedTheme || DEFAULT_THEME);

  const returning = load();
  if (state.data.theme) { applyTheme(state.data.theme); } else { state.data.theme = app.getAttribute("data-theme"); }
  syncBoxTitles();

  sprinkleStars();
  wireThemeMenu();
  wireTodos();
  wireReminders();
  wireBoard();
  wireEditor();
  wireCalendar();
  wireEvents();
  wireMind();
  // Arranging the Home page (the pencil on the Welcome box). Sticky notes measure their board, so they're re-laid out after.
  wireHomeEdit(layoutNotes);
  // Google Calendar import: after an import, redraw the screens that show events.
  wireGcal(() => { renderTimeline(); if (state.view === "calendar") { renderCalendar(); } });
  wireCleanup(["mp-cal-clean", "mp-set-clean"]);
  wireSettings(() => { greet(); miniRefresh(); }, miniRefresh);
  // Your pixel world (character creator + home). afterWorld runs when you walk into the planner.
  initWorld(afterWorld);
  $("mp-home-btn").addEventListener("click", goHome);

  // Stat chips jump to their screen.
  app.querySelectorAll(".mp-stat[data-goto]").forEach((b) => b.addEventListener("click", () => {
    const to = b.getAttribute("data-goto");
    if (to === "todos") { $("mp-todos-card").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    location.hash = "#" + to;
  }));

  greet();
  renderSubline();
  window.addEventListener("hashchange", route);
  route();
  renderStats();

  // Tidy up attachment files that nothing points to (e.g. if the app closed mid-upload).
  // (The list is made when it runs, so a photo added in the first 3 seconds isn't mistaken for a leftover.)
  setTimeout(() => sweepOrphans(fileRefs().map((f) => f.id)), 3000);

  askPersistentStorage();

  // The login screen goes up first (it starts on "LOADING…"). enterPlanner runs once you're in.
  initLogin((isNew) => enterPlanner(returning, isNew));

  // Cloud sync + sign-in (Supabase). It checks whether you're already signed in and tells
  // the login screen. When another device's changes arrive, everything is redrawn.
  initSync(() => { syncBoxTitles(); renderAll(); });

  // The greeting ("Good morning") and due-date highlights change over the day.
  setInterval(() => { renderSubline(); renderStats(); if (state.view === "board") { renderBoard(); } }, 5 * 60 * 1000);

  watchForNewDay();
}

/* ------------------------------------------------------------ midnight */
// At 12 AM: un-check the recurring to-dos that are due and redraw for the new date.
// Phones and laptops pause timers while asleep, so we also check whenever you come back to the app.
function watchForNewDay() {
  let day = todayKey(), timer = null;
  const check = () => {
    if (todayKey() !== day) {
      day = todayKey();
      resetRecurring();
      renderSubline();
      renderStats();
      if (state.view === "home") { renderTodos(); renderNotes(); renderTimeline(); }
      if (state.view === "board") { renderBoard(); }
      if (state.view === "calendar") { renderCalendar(); }
    }
    // Wake up again one second after the next midnight.
    const now = new Date();
    clearTimeout(timer);
    timer = setTimeout(check, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1) - now);
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { check(); } });
  window.addEventListener("focus", check);
  check();
}

/* ------------------------------------------------------------ once you're signed in */
const LS_THEME_INTRO = "myplanner.themeIntro";   // "1" once this device has switched to Primary Pop
let welcomed = false;

function enterPlanner(returning, isNew) {
  // One time per device: switch to the new default theme, Primary Pop (added 2026-12-15).
  // After that, whatever you pick in the Theme menu sticks.
  let introDone = true;
  try { introDone = localStorage.getItem(LS_THEME_INTRO) === "1"; localStorage.setItem(LS_THEME_INTRO, "1"); } catch (e) { /* fine */ }
  if (!introDone && state.data.theme !== DEFAULT_THEME) {
    state.data.theme = DEFAULT_THEME;
    applyTheme(DEFAULT_THEME);
    save();
    document.dispatchEvent(new CustomEvent("mp:theme"));
  }

  greet();
  renderAll();
  firstVisit = !returning && !welcomed;
  welcomed = true;
  // Next: your pixel world (the character creator for a brand-new account, then your home), unless
  // you turned "Start at my pixel home" off. It calls afterWorld when you head into the planner.
  startWorld(isNew);
}

let firstVisit = false;

// You're in the planner now. dropIn = you walked in from your pixel home (the little you drops
// into the header); false = the world was skipped or closed some other way.
function afterWorld(dropIn) {
  greet();   // replay the "Welcome, Ali" typing now that you can see it
  if (dropIn) { miniLand(); } else { miniRefresh(); }
  // Pop up today's reminders (only now, so they never show on top of the login screen or your home).
  primeReminderAlerts();
  if (firstVisit) {
    toast("Welcome to your planner! Set your name in ⚙ Settings, and add the app to your home screen from your browser's menu.");
    firstVisit = false;
  }
}

/* ------------------------------------------------------------ never lose a change */
// Phones can close a backgrounded app without warning, so save the moment it's hidden.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && hasPendingSave()) { flush(); } });
window.addEventListener("pagehide", () => { if (hasPendingSave()) { flush(); } });

// If the planner is open in two tabs, a change in one shows up in the other.
window.addEventListener("storage", (e) => {
  if (e.key !== LS_DATA || !e.newValue) { return; }
  try { state.data = normalize(JSON.parse(e.newValue)); } catch (err) { return; }
  renderAll();
});

// Re-lay out the sticky notes when the window changes size (e.g. phone rotated).
window.addEventListener("orientationchange", () => setTimeout(layoutNotes, 300));

/* ------------------------------------------------------------ service worker (PWA) */
// Only works over https:// or on http://localhost. If the app is opened some other way it just runs without it.
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      // When a new version of the app has been downloaded in the background, offer to switch to it.
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) { return; }
        w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) {
            toast("A new version of MyPlanner is ready. Close and reopen the app (or refresh) to use it.");
          }
        });
      });
    }).catch(() => { /* not fatal: the app still works, it just can't be installed/offline */ });
  });
}

boot();
