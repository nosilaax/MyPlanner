/* =====================================================================
   gcal.js — IMPORT FROM GOOGLE CALENDAR (Settings › Connections).

   It's a one-time COPY, not a live link (Ali, 2026-12-15):
   1. You press "Import from Google Calendar". Google's own sign-in pop-up
      (Google Identity Services, loaded from accounts.google.com) asks you
      to pick your Google account and allow "see your calendars".
   2. Google hands this page a short-lived access token. No password or
      secret: the app only knows the public Client ID in js/google-config.js.
   3. We read your calendars' events (1 month back to 12 months ahead) and
      show "Found 57 events · 12 already imported" so you can confirm.
   4. "Import" copies them into YOUR planner as normal events: edit them,
      delete them, they sync to your other devices like everything else.
      The token is handed back to Google right away (revoke): nothing
      stays connected.
   5. "Import again" later skips every event that was imported before
      (state.data.gcalSeen remembers their Google ids), even ones you
      deleted, so nothing comes back twice. Deleting here never touches Google.
   ===================================================================== */
import { $, toast, dayKey, uid } from "./utils.js";
import { state, save, MAX_EVENTS } from "./store.js";

const SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const API = "https://www.googleapis.com/calendar/v3";

let clientId = "";
let busy = false;
let found = null;              // the events read from Google, waiting for "Import" (or null)
let onChange = () => {};       // set by wireGcal: redraw the calendar + timeline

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

// Opens Google's pop-up and resolves with a token. Must run right after a tap/click.
function askGoogle() {
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (res) => {
        if (!res || res.error) { reject(new Error(res && res.error === "access_denied" ? "Google access wasn't allowed." : "Google sign-in didn't finish.")); return; }
        if (window.google.accounts.oauth2.hasGrantedAllScopes && !window.google.accounts.oauth2.hasGrantedAllScopes(res, SCOPE)) {
          reject(new Error("Please tick the box that lets MyPlanner see your calendars.")); return;
        }
        resolve(res.access_token);
      },
      error_callback: (err) => reject(new Error(err && err.type === "popup_closed" ? "The Google window was closed." : "Google's window couldn't open (pop-ups blocked?)."))
    });
    client.requestAccessToken();
  });
}

// We're done with Google: hand the token back so nothing stays connected.
function letGo(token) {
  try { if (token && window.google && window.google.accounts.oauth2.revoke) { window.google.accounts.oauth2.revoke(token, () => {}); } } catch (e) { /* fine */ }
}

/* ------------------------------------------------------------ reading the calendars */
async function api(path, token) {
  const res = await fetch(API + path, { headers: { Authorization: "Bearer " + token } });
  if (!res.ok) { throw new Error("Google Calendar said no (" + res.status + ")."); }
  return res.json();
}

// One Google event → a MyPlanner event (or null for cancelled ones).
function convert(g, cal) {
  if (!g || g.status === "cancelled" || !g.start) { return null; }
  const pad = (n) => String(n).padStart(2, "0");
  let start, end, allDay, time = "", endTime = "";
  if (g.start.date) {
    // All-day: Google's end date is the day AFTER the last day.
    allDay = true;
    start = g.start.date;
    const last = new Date((g.end && g.end.date ? g.end.date : g.start.date) + "T00:00:00");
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
    gid: (cal.id + "/" + g.id).slice(0, 300),     // remembered so "Import again" skips it
    title: (g.summary || "(busy)").slice(0, 200), desc: (g.description || "").slice(0, 5000), location: (g.location || "").slice(0, 200),
    start, end, allDay, time, endTime, cat: "", color: (cal.color || "").toLowerCase()
  };
}

async function readGoogle(token) {
  const list = await api("/users/me/calendarList?minAccessRole=reader&maxResults=250", token);
  const cals = (list.items || []).filter((c) => !c.hidden && !c.deleted)
    .map((c) => ({ id: c.id, color: /^#[0-9a-f]{6}$/i.test(c.backgroundColor || "") ? c.backgroundColor : "" }));
  const from = new Date(); from.setMonth(from.getMonth() - 1); from.setDate(1); from.setHours(0, 0, 0, 0);
  const to = new Date(); to.setFullYear(to.getFullYear() + 1);
  const out = [];
  for (const cal of cals) {
    let page = "";
    do {
      const q = "?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=" + encodeURIComponent(from.toISOString()) +
        "&timeMax=" + encodeURIComponent(to.toISOString()) + (page ? "&pageToken=" + encodeURIComponent(page) : "");
      const r = await api("/calendars/" + encodeURIComponent(cal.id) + "/events" + q, token);
      (r.items || []).forEach((g) => { const e = convert(g, cal); if (e) { out.push(e); } });
      page = r.nextPageToken || "";
    } while (page && out.length < MAX_EVENTS);
  }
  return out;
}

/* ------------------------------------------------------------ the import */
// Step 1 (from the button): sign in, read Google, show what was found.
export async function gcalFind() {
  if (busy) { return; }
  if (!(await loadClientId())) { toast("Google import isn't set up yet: the Client ID goes in js/google-config.js.", "error"); return; }
  busy = true; found = null; renderPanel();
  let token = "";
  try {
    await loadGis();
    token = await askGoogle();
    found = await readGoogle(token);
  } catch (e) {
    toast(e.message || "Couldn't reach Google Calendar.", "error");
  } finally { letGo(token); busy = false; renderPanel(); }
}

// Step 2 ("Import"): copy the new ones into your planner.
function importFound() {
  if (!found) { return; }
  const seen = new Set(state.data.gcalSeen);
  const fresh = found.filter((e) => !seen.has(e.gid));
  const room = Math.max(0, MAX_EVENTS - state.data.events.length);
  const now = Date.now();
  const adding = fresh.slice(0, room);
  adding.forEach((e) => {
    state.data.events.push(Object.assign({ id: "e_" + uid(), created: now, updated: now }, e));
    state.data.gcalSeen.push(e.gid);
  });
  state.data.gcalLast = { at: now, added: adding.length };
  found = null;
  save();
  onChange();
  renderPanel();
  toast(adding.length ? "Imported " + adding.length + " event" + (adding.length === 1 ? "" : "s") + " from Google ✓" : "Nothing new to import.");
  if (fresh.length > adding.length) { toast("Some events didn't fit (" + MAX_EVENTS + " events is the most). Delete some old ones and import again.", "error"); }
}

/* ------------------------------------------------------------ Settings › Connections */
export function renderPanel() {
  const status = $("mp-gcal-status");
  if (!status) { return; }
  const last = state.data.gcalLast;
  $("mp-gcal-import").disabled = busy;
  $("mp-gcal-import").textContent = busy ? "Reading Google…" : last ? "Import again" : "Import from Google Calendar";
  if (found) {
    const seen = new Set(state.data.gcalSeen);
    const fresh = found.filter((e) => !seen.has(e.gid)).length;
    $("mp-gcal-confirm-text").textContent = "Found " + found.length + " event" + (found.length === 1 ? "" : "s") +
      (found.length - fresh ? " · " + (found.length - fresh) + " already imported before (skipped)" : "") + ". " +
      (fresh ? "Import " + fresh + " into your planner?" : "Nothing new to import.");
    $("mp-gcal-go").hidden = !fresh;
    $("mp-gcal-go").textContent = "Import " + fresh;
    $("mp-gcal-confirm").hidden = false;
  } else { $("mp-gcal-confirm").hidden = true; }
  status.textContent = last
    ? "Last import " + new Date(last.at).toLocaleDateString([], { month: "short", day: "numeric" }) + ": " + last.added + " event" + (last.added === 1 ? "" : "s") + " added. Imported events are yours now: edit or delete them freely (Google isn't changed). Import again only brings in new ones."
    : "Copy your Google Calendar events into MyPlanner. After that they're normal events you can edit or delete, and nothing stays connected to Google.";
}

export function wireGcal(redraw) {
  onChange = redraw || onChange;
  $("mp-gcal-import").addEventListener("click", gcalFind);
  $("mp-gcal-go").addEventListener("click", importFound);
  $("mp-gcal-cancel").addEventListener("click", () => { found = null; renderPanel(); });
  renderPanel();
}
