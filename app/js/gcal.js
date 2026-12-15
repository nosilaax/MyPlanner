/* =====================================================================
   gcal.js — GOOGLE CALENDAR IMPORT (read-only), Settings › Connections.

   HOW IT WORKS
   1. You press "Connect Google Calendar". Google's own sign-in pop-up
      (Google Identity Services, loaded from accounts.google.com) asks you
      to pick your Google account and allow "see your calendars".
   2. Google hands this page a short-lived ACCESS TOKEN (about 1 hour).
      There is no password or secret involved: the app only knows the
      public Client ID from js/google-config.js.
   3. We ask Google's Calendar API for your calendars, then each calendar's
      events from 1 month ago to 6 months ahead, and turn them into the same
      shape as MyPlanner events (with external: true, so they're read-only).
   4. They're kept on THIS DEVICE only (localStorage "myplanner.gcal"), not
      in your synced planner: each device connects to Google by itself.
      Signing out of MyPlanner clears them (sync.js calls gcalForget).
   5. When the app opens (and every 15 minutes) we update them if the hour-long
      token is still good. After that, the Calendar shows "Update" — one tap
      (Google needs a tap to open its pop-up) gets fresh events.

   GOOGLE "TESTING" MODE (fewer than 100 testers): Google asks each person to
   approve again every 7 days. That's Google's rule, not the app's.
   ===================================================================== */
import { $, toast, dayKey } from "./utils.js";

const LS_GCAL = "myplanner.gcal";        // { events, calendars, updated, connected }
const SS_TOKEN = "myplanner.gcal.token"; // { token, expires } — sessionStorage, gone when the app closes
const SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const API = "https://www.googleapis.com/calendar/v3";
const MAX_EVENTS = 3000;

let clientId = "";
let tokenClient = null;
let cache = readCache();
let busy = false;
let onChange = () => {};      // set by wireGcal: redraw calendar + timeline

/* ------------------------------------------------------------ saved stuff */
function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_GCAL) || "null");
    if (c && Array.isArray(c.events)) { return c; }
  } catch (e) { /* broken = start fresh */ }
  return { events: [], calendars: [], updated: 0, connected: false };
}
function writeCache() { try { localStorage.setItem(LS_GCAL, JSON.stringify(cache)); } catch (e) { /* storage full: keep in memory */ } }
function getToken() {
  try { const t = JSON.parse(sessionStorage.getItem(SS_TOKEN) || "null"); if (t && t.expires > Date.now() + 60000) { return t.token; } } catch (e) { /* none */ }
  return "";
}
function setToken(token, seconds) {
  try { sessionStorage.setItem(SS_TOKEN, JSON.stringify({ token, expires: Date.now() + (seconds || 3600) * 1000 })); } catch (e) { /* fine */ }
}

/* ------------------------------------------------------------ for the calendar + timeline */
// Google events that touch a day ("YYYY-MM-DD"), in the same shape as MyPlanner events.
export function gcalEventsOnDay(key) {
  if (!cache.connected) { return []; }
  return cache.events.filter((e) => e.start <= key && e.end >= key);
}
export function isGcalConnected() { return !!cache.connected; }

// Opening a Google event: it's read-only here, so open it in Google Calendar.
export function openGcalEvent(e) {
  if (e.link) { window.open(e.link, "_blank", "noopener"); }
  else { toast("This event comes from Google Calendar. Change it there."); }
}

// Called on sign-out: Google events (and the token) leave this device too.
export function gcalForget() {
  cache = { events: [], calendars: [], updated: 0, connected: false };
  try { localStorage.removeItem(LS_GCAL); sessionStorage.removeItem(SS_TOKEN); } catch (e) { /* ignore */ }
  renderPanel();
}

/* ------------------------------------------------------------ Google sign-in */
// Loads Google's sign-in library once (only when you actually use this feature).
let gisLoading = null;
function loadGis() {
  if (window.google && window.google.accounts && window.google.accounts.oauth2) { return Promise.resolve(); }
  if (gisLoading) { return gisLoading; }
  gisLoading = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisLoading = null; reject(new Error("Couldn't reach Google. Are you online?")); };
    document.head.appendChild(s);
  });
  return gisLoading;
}

async function loadClientId() {
  if (clientId) { return clientId; }
  try { const cfg = await import("./google-config.js"); clientId = (cfg.GOOGLE_CLIENT_ID || "").trim(); } catch (e) { clientId = ""; }
  return clientId;
}

// Opens Google's pop-up and resolves with a token. MUST be called right from a tap/click.
// firstTime = show the "allow access" screen; otherwise Google can skip straight through.
function askGoogle(firstTime) {
  return new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (res) => {
        if (!res || res.error) { reject(new Error(res && res.error === "access_denied" ? "Google access wasn't allowed." : "Google sign-in didn't finish.")); return; }
        if (window.google.accounts.oauth2.hasGrantedAllScopes && !window.google.accounts.oauth2.hasGrantedAllScopes(res, SCOPE)) {
          reject(new Error("Please tick the box that lets MyPlanner see your calendars.")); return;
        }
        setToken(res.access_token, Number(res.expires_in) || 3600);
        resolve(res.access_token);
      },
      error_callback: (err) => reject(new Error(err && err.type === "popup_closed" ? "The Google window was closed." : "Google's window couldn't open (pop-ups blocked?)."))
    });
    tokenClient.requestAccessToken({ prompt: firstTime ? "consent" : "" });
  });
}

/* ------------------------------------------------------------ reading the calendars */
async function api(path, token) {
  const res = await fetch(API + path, { headers: { Authorization: "Bearer " + token } });
  if (res.status === 401) { setToken("", 0); throw new Error("expired"); }
  if (!res.ok) { throw new Error("Google Calendar said no (" + res.status + ")."); }
  return res.json();
}

// One Google event → a MyPlanner-shaped event (read-only).
function convert(g, cal) {
  if (!g || g.status === "cancelled" || !g.start) { return null; }
  const pad = (n) => String(n).padStart(2, "0");
  let start, end, allDay, time = "", endTime = "";
  if (g.start.date) {
    // All-day: Google's end date is the day AFTER the last day.
    allDay = true;
    start = g.start.date;
    const last = new Date(g.end && g.end.date ? g.end.date + "T00:00:00" : g.start.date + "T00:00:00");
    if (g.end && g.end.date) { last.setDate(last.getDate() - 1); }
    end = dayKey(last) < start ? start : dayKey(last);
  } else {
    allDay = false;
    const s = new Date(g.start.dateTime), e = new Date((g.end && g.end.dateTime) || g.start.dateTime);
    start = dayKey(s); end = dayKey(e);
    time = pad(s.getHours()) + ":" + pad(s.getMinutes());
    endTime = pad(e.getHours()) + ":" + pad(e.getMinutes());
    // Ends exactly at midnight → it really ends the day before.
    if (end > start && endTime === "00:00") { const d = new Date(e); d.setDate(d.getDate() - 1); end = dayKey(d); endTime = "23:59"; }
  }
  return {
    id: "g_" + cal.id + "_" + g.id, external: true, source: "google", calendar: cal.name,
    title: (g.summary || "(busy)").slice(0, 200), desc: (g.description || "").slice(0, 2000), location: (g.location || "").slice(0, 200),
    start, end, allDay, time, endTime, cat: "", color: cal.color || "#4285f4", link: g.htmlLink || ""
  };
}

async function fetchAll(token) {
  const list = await api("/users/me/calendarList?minAccessRole=reader&maxResults=250", token);
  const cals = (list.items || []).filter((c) => !c.hidden && !c.deleted)
    .map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || "Calendar", color: c.backgroundColor || "#4285f4", primary: !!c.primary }));
  const from = new Date(); from.setMonth(from.getMonth() - 1); from.setDate(1); from.setHours(0, 0, 0, 0);
  const to = new Date(); to.setMonth(to.getMonth() + 6);
  const events = [];
  for (const cal of cals) {
    let page = "";
    do {
      const q = "?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=" + encodeURIComponent(from.toISOString()) +
        "&timeMax=" + encodeURIComponent(to.toISOString()) + (page ? "&pageToken=" + encodeURIComponent(page) : "");
      const r = await api("/calendars/" + encodeURIComponent(cal.id) + "/events" + q, token);
      (r.items || []).forEach((g) => { const e = convert(g, cal); if (e && events.length < MAX_EVENTS) { events.push(e); } });
      page = r.nextPageToken || "";
    } while (page && events.length < MAX_EVENTS);
  }
  cache = { events, calendars: cals.map((c) => ({ name: c.name, color: c.color })), updated: Date.now(), connected: true };
  writeCache();
  onChange();
  renderPanel();
}

// From a tap: connect (first time) or update. Opens Google's pop-up only if the token ran out.
export async function gcalConnect(firstTime) {
  if (busy) { return; }
  if (!(await loadClientId())) { toast("Google Calendar isn't set up yet: the Client ID goes in js/google-config.js.", "error"); return; }
  busy = true; renderPanel();
  try {
    await loadGis();
    let token = firstTime ? "" : getToken();
    if (!token) { token = await askGoogle(firstTime); }
    try { await fetchAll(token); }
    catch (e) { if (e.message !== "expired") { throw e; } token = await askGoogle(false); await fetchAll(token); }
    toast("Google Calendar updated ✓ (" + cache.events.length + " event" + (cache.events.length === 1 ? "" : "s") + ")");
  } catch (e) {
    toast(e.message || "Couldn't reach Google Calendar.", "error");
  } finally { busy = false; renderPanel(); }
}

// No tap needed: updates only while the hour-long token is still good.
export async function gcalQuietUpdate() {
  if (!cache.connected || busy || !navigator.onLine) { return; }
  const token = getToken();
  if (!token) { renderPanel(); return; }
  busy = true;
  try { await fetchAll(token); } catch (e) { /* the Update button is there */ } finally { busy = false; renderPanel(); }
}

export function gcalDisconnect() {
  const token = getToken();
  if (token && window.google && window.google.accounts && window.google.accounts.oauth2) { try { window.google.accounts.oauth2.revoke(token, () => {}); } catch (e) { /* fine */ } }
  gcalForget();
  onChange();
  toast("Google Calendar disconnected. Its events are gone from this device.");
}

/* ------------------------------------------------------------ Settings › Connections + the Calendar's Update button */
function ago(t) {
  if (!t) { return "never"; }
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) { return "just now"; }
  if (m < 60) { return m + " min ago"; }
  const h = Math.round(m / 60);
  return h < 24 ? h + " h ago" : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function renderPanel() {
  const status = $("mp-gcal-status");
  if (!status) { return; }
  const on = cache.connected;
  $("mp-gcal-connect").hidden = on;
  $("mp-gcal-update").hidden = !on;
  $("mp-gcal-off").hidden = !on;
  $("mp-gcal-connect").disabled = busy;
  $("mp-gcal-update").disabled = busy;
  $("mp-gcal-update").textContent = busy ? "Updating…" : "⟳ Update now";
  status.textContent = on
    ? "Connected on this device · " + cache.events.length + " events from " + cache.calendars.length + " calendar" + (cache.calendars.length === 1 ? "" : "s") + " · updated " + ago(cache.updated) + (getToken() ? "" : " (tap Update for the newest)")
    : "Bring your Google Calendar events into MyPlanner (read-only: MyPlanner can see them, not change them).";
  // The Calendar screen's little "Google ⟳" button.
  const calBtn = $("mp-cal-gcal");
  if (calBtn) {
    calBtn.hidden = !on;
    calBtn.disabled = busy;
    calBtn.textContent = busy ? "Google…" : "⟳ Google";
    calBtn.title = "Google Calendar updated " + ago(cache.updated) + ". Tap to update.";
  }
}

export function wireGcal(redraw) {
  onChange = redraw || onChange;
  $("mp-gcal-connect").addEventListener("click", () => gcalConnect(true));
  $("mp-gcal-update").addEventListener("click", () => gcalConnect(false));
  $("mp-gcal-off").addEventListener("click", gcalDisconnect);
  const calBtn = $("mp-cal-gcal");
  if (calBtn) { calBtn.addEventListener("click", () => gcalConnect(false)); }
  renderPanel();
  // Update when the app opens / comes back, and every 15 minutes (only while the token is good).
  gcalQuietUpdate();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { gcalQuietUpdate(); } });
  setInterval(gcalQuietUpdate, 15 * 60 * 1000);
  setInterval(renderPanel, 60 * 1000);   // keeps "updated 5 min ago" fresh
}
