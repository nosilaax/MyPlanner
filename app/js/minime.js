/* =====================================================================
   minime.js — the little you that lives in the planner.

   On Home it strolls back and forth inside the "Welcome, Ali" card, in the
   empty space between the end of the words/stat chips and the card's right
   edge, stopping now and then to emote (♥ ♪ ★ …). On Board and Calendar it
   walks on top of the colored bar under the header (taps go through it, so
   it never blocks the header's buttons). On Home too when the card has no empty space (phones).
   Nothing is resized or moved to make room for it. When you switch tabs it
   JUMPS over (an arc), landing above the tab you picked.
   Tap it and it hops and sends you a heart.

   main.js calls:
     miniRect()          → where the little you is on screen right now (before a tab switch)
     miniOnView(view, r) → move into that screen's lane, jumping from rect r
     miniLand()          → drop in from the top (when you come from your pixel home)
   Settings › "Show my mini character in the planner" turns it off (state.data.miniMe).
   ===================================================================== */

import { $, el } from "./utils.js";
import { state } from "./store.js";
import { avatarSVG } from "./avatar.js";

const EMOTES = ["♥", "♪", "★", "!", "☺", "z", "♥"];
let mini = null;       // the element: <div class="mp-mini"> with the picture + a speech bubble
let lane = null;       // the strip it walks in right now
let view = "home";
let timer = 0;         // the next "decide what to do" moment
let x = 0;             // its left edge inside the lane, in px

const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wanted = () => !!(state.data.avatar && state.data.miniMe);

// Builds the element once.
function make() {
  if (mini) { return mini; }
  mini = el("div", "mp-mini");
  mini.setAttribute("role", "img");
  const art = el("div", "mp-mini-art");
  const bubble = el("span", "mp-mini-bubble");
  mini.append(art, bubble);
  // Tap: a hop and a heart.
  mini.addEventListener("click", () => { hop(); say("♥"); });
  return mini;
}

function dress() {
  if (!mini) { return; }
  const art = mini.querySelector(".mp-mini-art");
  art.textContent = "";
  art.append(avatarSVG(state.data.avatar));
  mini.setAttribute("aria-label", "Your character" + (state.data.name ? ", " + state.data.name : ""));
}

/* ------------------------------------------------------------ the two places it can walk
   "hero" lane: inside the Welcome card, from just right of the words/chips to the right edge.
   "bar" lane: on top of the colored bar under the header (all screens). */
const MIN_ROOM = 90;   // the hero lane needs at least this much empty width, else the bar is used

function makeLane(id, cls, host, first) {
  let l = $(id);
  if (l) { return l; }
  l = el("div", "mp-mini-lane " + cls);
  l.id = id;
  l.setAttribute("aria-hidden", "true");
  if (first) { host.prepend(l); } else { host.append(l); }
  return l;
}

// How far right the Welcome card's words and chips reach (px from the card's left edge).
// The greeting and the "Good morning…" line are full-width blocks, so we measure their TEXT.
function heroContentRight(hero) {
  const box = hero.getBoundingClientRect();
  let right = 0;
  const range = document.createRange();
  ["mp-greeting-text", "mp-subline"].forEach((id) => {
    const n = $(id);
    if (!n) { return; }
    range.selectNodeContents(n);
    right = Math.max(right, range.getBoundingClientRect().right - box.left);
  });
  hero.querySelectorAll(".mp-stat").forEach((chip) => { right = Math.max(right, chip.getBoundingClientRect().right - box.left); });
  return right;
}

// Sets the hero lane's left edge. Returns false when there's not enough empty room.
function fitHeroLane(l) {
  const hero = l.parentElement;
  const left = Math.ceil(heroContentRight(hero)) + 20;
  // 62 = the pencil button in the corner (keep in step with .mp-mini-lane.is-hero in style.css)
  const room = hero.clientWidth - 62 - left;
  l.style.left = left + "px";
  return room >= MIN_ROOM;
}

// Which lane screen `v` uses.
function laneFor(v) {
  if (v === "home") {
    const hero = document.querySelector("#mp-view-home .mp-hero");
    if (hero) {
      const l = makeLane("mp-mini-lane-hero", "is-hero", hero, false);
      if (fitHeroLane(l)) { return l; }
    }
  }
  const header = document.querySelector(".mp-header");
  return header ? makeLane("mp-mini-lane-bar", "is-bar", header, true) : null;
}

function showLanes(on) {
  document.querySelectorAll(".mp-mini-lane").forEach((l) => { l.hidden = !on; });
}

// Where to land on the bar: in the empty stretch of header right next to the tab you just picked
// (left of the tabs for Home/Board, right of them for Calendar), so it doesn't hide behind a button.
function barLanding(v) {
  const nav = $("mp-nav"), btn = document.querySelector('.mp-nav-btn[data-nav="' + v + '"]');
  if (!nav || !btn || nav.offsetParent === null || !lane) { return null; }
  const n = nav.getBoundingClientRect(), l = lane.getBoundingClientRect();
  const w = mini.offsetWidth;
  return v === "calendar" ? n.right - l.left + 24 : n.left - l.left - w - 24;
}

/* ------------------------------------------------------------ strolling */
function laneWidth() { return lane ? lane.clientWidth : 0; }

function setX(px, ms) {
  x = px;
  mini.style.transitionDuration = (ms || 0) + "ms";
  mini.style.left = Math.round(px) + "px";
}

// Every few seconds: walk somewhere (left or right), or stand and emote.
function decide() {
  clearTimeout(timer);
  if (!mini || !lane || !mini.isConnected) { return; }
  const room = Math.max(0, laneWidth() - mini.offsetWidth);
  if (reduced() || room < 20) {
    // No walking: just an emote now and then.
    timer = setTimeout(() => { say(pick()); decide(); }, 7000 + Math.random() * 5000);
    return;
  }
  if (Math.random() < .3) {
    say(pick());
    timer = setTimeout(decide, 2200 + Math.random() * 1500);
    return;
  }
  // Walk to a random spot at least 60 px away, at about 45 px a second.
  let to = Math.random() * room;
  if (Math.abs(to - x) < 60) { to = x > room / 2 ? Math.max(0, x - 80 - Math.random() * 80) : Math.min(room, x + 80 + Math.random() * 80); }
  const ms = Math.abs(to - x) / 45 * 1000;
  mini.classList.toggle("is-left", to < x);
  mini.classList.add("is-walking");
  setX(to, ms);
  timer = setTimeout(() => {
    mini.classList.remove("is-walking");
    timer = setTimeout(decide, 1200 + Math.random() * 2600);
  }, ms);
}

function pick() { return EMOTES[Math.floor(Math.random() * EMOTES.length)]; }

function say(text) {
  if (!mini) { return; }
  const b = mini.querySelector(".mp-mini-bubble");
  b.textContent = text;
  b.classList.remove("is-on");
  void b.offsetWidth;   // restart the pop-in
  b.classList.add("is-on");
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.remove("is-on"), 1600);
}

function hop() {
  if (!mini || reduced() || !mini.animate) { return; }
  mini.animate([{ transform: "translateY(0)" }, { transform: "translateY(-14px)" }, { transform: "translateY(0)" }],
    { duration: 380, easing: "steps(6)" });
}

// Stops walking right where it is (reads the half-finished transition's spot).
function freeze() {
  clearTimeout(timer);
  if (!mini || !mini.isConnected) { return; }
  const now = mini.offsetLeft;
  mini.classList.remove("is-walking");
  setX(now, 0);
}

/* ------------------------------------------------------------ what main.js calls */

// Where it is on screen now (or null when it isn't showing).
export function miniRect() {
  if (!mini || !mini.isConnected || mini.offsetParent === null) { return null; }
  return mini.getBoundingClientRect();
}

// Into the lane of screen `v`, jumping from `from` (a screen rect) if given.
export function miniOnView(v, from) {
  view = v;
  if (!wanted()) { showLanes(false); if (mini) { freeze(); mini.remove(); } return; }
  make();
  dress();
  const next = laneFor(v);
  if (!next) { return; }
  showLanes(true);
  freeze();
  lane = next;
  lane.append(mini);
  // Land above the tab you picked (on the bar), or somewhere near the left of the lane.
  const room = Math.max(0, laneWidth() - mini.offsetWidth);
  const spot = lane.classList.contains("is-bar") ? barLanding(v) : null;
  setX(Math.max(0, Math.min(room, spot !== null ? spot : room * (.1 + Math.random() * .3))), 0);
  if (from) { jumpFrom(from); }
  timer = setTimeout(decide, 1500);
}

// The jump: from the old spot, up in an arc, down onto the new spot (pixel-steppy).
function jumpFrom(from) {
  if (reduced() || !mini.animate) { return; }
  const to = mini.getBoundingClientRect();
  const dx = from.left - to.left, dy = from.top - to.top;
  if (Math.abs(dx) < 2 && Math.abs(dy) < 2) { hop(); return; }
  const peak = Math.min(dy, 0) - 70;   // the top of the arc: above whichever spot is higher
  mini.classList.toggle("is-left", dx > 0);
  mini.classList.add("is-jumping");
  const a = mini.animate([
    { transform: "translate(" + dx + "px," + dy + "px)" },
    { transform: "translate(" + dx * .5 + "px," + (peak) + "px)", offset: .5 },
    { transform: "translate(0,0)" }
  ], { duration: 650, easing: "steps(14)" });
  a.onfinish = () => { mini.classList.remove("is-jumping"); say(pick()); };
}

// Coming in from your pixel home: drop in from above the screen.
export function miniLand() {
  miniOnView(view, { left: window.innerWidth / 2, top: -120 });
}

// Redraws after a change to the character or the setting.
export function miniRefresh() { miniOnView(view, null); }

// The window changed size (or a phone turned): the hero's empty space changed, so re-place it.
let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (mini && mini.isConnected) { miniOnView(view, null); } }, 250);
});

// Pause when the app is in the background (no point walking nobody's watching).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { freeze(); } else if (mini && mini.isConnected) { timer = setTimeout(decide, 800); }
});
document.addEventListener("mp:avatar", () => { if (mini) { dress(); } });
