/* =====================================================================
   login.js — the pixel login screen (#mp-login in index.html).

   Nobody gets into the planner without signing in. This file only does
   the SCREEN: showing the right pane, the tabs, the animations, and
   passing what you type to sync.js, which does the actual signing in
   with Supabase.

   sync.js tells us what to show through onAuth(state):
     "loading" → the LOADING bar (checking if you're already signed in)
     "connect" → type in the Supabase URL + key (only if js/config.js is missing)
     "out"     → the SIGN IN / NEW PLAYER form
     "in"      → you're signed in: "LEVEL UP!", then the screen wipes away

   While the login screen is showing:
     - the app behind it is "inert" (can't be clicked or tabbed into)
     - the colors are always Primary Pop (your own theme comes back after)
   ===================================================================== */
import { app, $, el } from "./utils.js";
import { state, LS_THEME } from "./store.js";
import { applyTheme, LOGIN_THEME, DEFAULT_THEME } from "./themes.js";
import { onAuth, signIn, signUp, saveConnection, hasTypedConnection, forgetConnection } from "./sync.js";

let mode = "in";           // which tab: "in" = SIGN IN, "up" = NEW PLAYER
let showing = true;        // is the login screen up right now?
let userWasTyping = false; // true once the sign-in form was shown (so we play LEVEL UP, not just vanish)
let onEnter = () => {};    // main.js: what to do once you're in (welcome toast, reminder alerts)

/* ------------------------------------------------------------ show / hide */

// Every direct child of #mp-app except the login screen and the toasts gets "inert"
// while locked, so a keyboard or screen reader can't wander into the planner behind it.
function setLocked(locked) {
  app.classList.toggle("is-locked", locked);
  Array.from(app.children).forEach((child) => {
    if (child.id === "mp-login" || child.id === "mp-toasts" || child.tagName === "svg") { return; }
    child.inert = locked;
  });
  document.body.classList.toggle("mp-noscroll", locked);
}

function show() {
  const box = $("mp-login");
  box.classList.remove("is-leaving");
  box.hidden = false;
  if (!showing) { $("mp-buddy").classList.remove("is-happy"); }
  showing = true;
  // Clear any pop-up messages from the planner (they could show your stuff to the next person).
  $("mp-toasts").textContent = "";
  // Put on the login look WITHOUT saving it as your theme (applyTheme's 2nd argument).
  applyTheme(LOGIN_THEME, false);
  setLocked(true);
}

function hide(animate) {
  if (!showing) { return; }
  showing = false;
  setLocked(false);
  // Let go of the login form's focus, so nothing thinks you're still typing in it.
  if (document.activeElement && document.activeElement.closest("#mp-login")) { document.activeElement.blur(); }
  // Back to YOUR theme: the planner's saved one, else this device's, else the default.
  let deviceTheme = null;
  try { deviceTheme = localStorage.getItem(LS_THEME); } catch (e) { deviceTheme = null; }
  applyTheme(state.data.theme || deviceTheme || DEFAULT_THEME);
  const box = $("mp-login");
  if (!animate) { box.hidden = true; return; }
  // The "iris wipe" (style.css .is-leaving) takes 0.7 s; then hide it for real.
  // (The timer also covers "reduced motion", where the animation is switched off.)
  box.classList.add("is-leaving");
  setTimeout(() => { if (!showing) { box.hidden = true; } }, 750);
}

// Shows one of the 4 panes and hides the rest.
function pane(name) {
  $("mp-login-loading").hidden = name !== "loading";
  $("mp-login-connect").hidden = name !== "connect";
  $("mp-login-auth").hidden = name !== "auth";
  $("mp-login-win").hidden = name !== "win";
  $("mp-login-wintitle").textContent =
    { loading: "loading.exe", connect: "connect.exe", auth: mode === "up" ? "new_player.exe" : "login.exe", win: "yay.exe" }[name];
}

/* ------------------------------------------------------------ what sync.js tells us */
function onAuthChange(next, message) {
  if (next === "loading") { show(); pane("loading"); return; }
  if (next === "connect") {
    show(); pane("connect");
    setMsg("mp-login-connect-msg", message, true);
    return;
  }
  if (next === "out") {
    // Coming back to the form after being in (e.g. signed out): start on SIGN IN.
    if (!showing || $("mp-login-auth").hidden) { setMode("in"); }
    show(); pane("auth");
    userWasTyping = true;
    $("mp-login-change").hidden = !hasTypedConnection();
    // Remember the "Stay signed in" box from last time on this device.
    try { $("mp-login-stay").checked = localStorage.getItem("myplanner.stay") === "1"; } catch (e) { /* fine */ }
    if (message) { setMsg("mp-login-msg", message, true); }
    return;
  }
  if (next === "in") {
    if (!showing) { return; }   // already in (e.g. the sign-in was just refreshed)
    if (userWasTyping) {
      // You just signed in: celebrate for a second, then wipe the screen away.
      pane("win");
      $("mp-buddy").classList.add("is-happy");
      confetti();
      // (mode "up" = they just made a NEW account: main.js shows the character creator for those.)
      const isNew = mode === "up";
      setTimeout(() => { hide(true); onEnter(isNew); }, 1100);
    } else {
      // Already signed in from last time: straight in.
      hide(false);
      onEnter(false);
    }
    userWasTyping = false;
    $("mp-login-pass").value = "";
    $("mp-login-pass2").value = "";
    setMsg("mp-login-msg", "");
  }
}

/* ------------------------------------------------------------ the form */
function setMsg(id, text, isError) {
  const m = $(id);
  m.textContent = text || "";
  m.classList.toggle("is-error", !!(text && isError));
  m.classList.toggle("is-ok", !!(text && !isError));
}

// Error feedback: the window shakes and the buddy looks sad for a moment.
function oops(text) {
  setMsg("mp-login-msg", text, true);
  const win = $("mp-login-win-box"), buddy = $("mp-buddy");
  win.classList.remove("is-shaking"); buddy.classList.remove("is-sad");
  void win.offsetWidth;   // restarts the animation if it's already played once
  win.classList.add("is-shaking"); buddy.classList.add("is-sad");
  setTimeout(() => { win.classList.remove("is-shaking"); buddy.classList.remove("is-sad"); }, 700);
}

// Switches between the SIGN IN and NEW PLAYER tabs.
function setMode(next) {
  mode = next;
  const up = next === "up";
  $("mp-login-tab-in").setAttribute("aria-selected", up ? "false" : "true");
  $("mp-login-tab-up").setAttribute("aria-selected", up ? "true" : "false");
  $("mp-login-pass2-row").hidden = !up;
  $("mp-login-pass2").required = up;
  // Tells password managers whether to fill in a saved password or suggest a new one.
  $("mp-login-pass").setAttribute("autocomplete", up ? "new-password" : "current-password");
  $("mp-login-go-text").textContent = up ? "CREATE ACCOUNT" : "START";
  $("mp-login-wintitle").textContent = up ? "new_player.exe" : "login.exe";
  setMsg("mp-login-msg", "");
}

async function submit(e) {
  e.preventDefault();
  const email = $("mp-login-email").value.trim();
  const pass = $("mp-login-pass").value;
  const stay = $("mp-login-stay").checked;
  if (!email || !pass) { oops("Type your email and password."); return; }
  const go = $("mp-login-go");

  if (mode === "up") {
    if (pass.length < 8) { oops("Pick a password with at least 8 characters."); return; }
    if (pass !== $("mp-login-pass2").value) { oops("The two passwords don't match."); return; }
    go.disabled = true;
    setMsg("mp-login-msg", "Creating your account…");
    const res = await signUp(email, pass, stay);
    go.disabled = false;
    if (res.error) { oops(res.error); return; }
    if (res.confirm) {
      // Supabase sent a confirmation email. Clicking its link opens the app signed in.
      setMode("in");
      $("mp-login-pass").value = "";
      setMsg("mp-login-msg", "Account made! ★ Check your email and click the link to confirm it, then sign in here.");
    }
    // (No confirmation needed: you're signed in, and onAuthChange("in") takes it from here.)
    return;
  }

  go.disabled = true;
  setMsg("mp-login-msg", "Signing in…");
  const err = await signIn(email, pass, stay);
  go.disabled = false;
  if (err) { oops(err); }
}

/* ------------------------------------------------------------ decorations */
// Scatters twinkling stars and floating hearts over the sky. Pure decoration.
function decorate() {
  const sky = $("mp-login-sky");
  const svgNS = "http://www.w3.org/2000/svg";
  const colors = ["#d62839", "#ffc93c", "#2a9d4b", "#1d4ed8", "#ffffff"];
  const make = (symbol, cls, x, y, size, color, delay) => {
    const s = document.createElementNS(svgNS, "svg");
    s.setAttribute("class", cls);
    const u = document.createElementNS(svgNS, "use");
    u.setAttribute("href", "#" + symbol);
    s.appendChild(u);
    s.style.cssText = "left:" + x + "%;top:" + y + "%;width:" + size + "px;height:" + size + "px;fill:" + color + ";animation-delay:" + delay + "s";
    sky.appendChild(s);
  };
  // [left %, top %] spots, picked to stay mostly around the edges of the window.
  [[5, 8], [18, 40], [90, 12], [82, 34], [50, 4], [8, 70], [94, 60], [26, 88], [70, 82], [60, 18]].forEach((p, i) =>
    make("px-star", "tw", p[0], p[1], [10, 14, 8, 18, 12][i % 5], colors[i % colors.length], (i * 0.37) % 2.4));
  [[12, 92], [88, 95], [35, 97], [66, 93]].forEach((p, i) =>
    make("px-heart", "fl", p[0], p[1], 14, colors[i % 4], i * 1.7));
}

// A burst of little colored squares when you sign in.
function confetti() {
  const box = $("mp-login-win-box");
  const colors = ["#d62839", "#ffc93c", "#2a9d4b", "#1d4ed8"];
  for (let i = 0; i < 20; i++) {
    const bit = el("i", "mp-login-bit");
    const angle = (i / 20) * Math.PI * 2;
    const dist = 70 + (i % 4) * 25;
    bit.style.background = colors[i % 4];
    // --dx / --dy = where this square flies to (used by @keyframes mp-burst)
    bit.style.setProperty("--dx", Math.round(Math.cos(angle) * dist) + "px");
    bit.style.setProperty("--dy", Math.round(Math.sin(angle) * dist) + "px");
    box.appendChild(bit);
    setTimeout(() => bit.remove(), 900);
  }
}

/* ------------------------------------------------------------ start-up */
// Called by main.js BEFORE sync starts, so the login screen is up from the very first frame.
// `enter` runs every time someone gets into the planner.
export function initLogin(enter) {
  onEnter = enter || onEnter;
  decorate();
  show();
  pane("loading");

  $("mp-login-tab-in").addEventListener("click", () => setMode("in"));
  $("mp-login-tab-up").addEventListener("click", () => setMode("up"));
  $("mp-login-form").addEventListener("submit", submit);

  $("mp-login-connect").addEventListener("submit", async (e) => {
    e.preventDefault();
    setMsg("mp-login-connect-msg", "Connecting…");
    const err = await saveConnection($("mp-login-url").value, $("mp-login-key").value);
    $("mp-login-key").value = "";
    if (err) { setMsg("mp-login-connect-msg", err, true); }
    // On success sync.js moves us on to the sign-in form by itself.
  });
  $("mp-login-change").addEventListener("click", () => forgetConnection());

  onAuth(onAuthChange);
}
