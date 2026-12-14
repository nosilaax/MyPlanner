/* =====================================================================
   home.js — the greeting card at the top of Home:
   "Welcome, Ali" (typed out), today's date, and the 3 stat chips.
   Also the pixel confetti that bursts when you check off a to-do.
   ===================================================================== */
import { app, $, el, todayKey, parseDay, startOfDay } from "./utils.js";
import { state } from "./store.js";

// Types out "Welcome, <name>" with the pixel typing animation (CSS does the animating).
export function greet() {
  const text = "Welcome, " + (state.data.name || "friend");
  const span = $("mp-greeting-text");
  span.textContent = text;
  span.setAttribute("aria-label", text);
  span.style.setProperty("--chars", String(text.length));
  span.style.setProperty("--type-ms", Math.min(2200, 85 * text.length) + "ms");
  span.classList.remove("is-done", "is-typing");
  void span.offsetWidth;   // forces the browser to notice the class was removed, so the animation restarts
  span.classList.add("is-typing");
  span.addEventListener("animationend", function done(e) {
    if (e.animationName !== "mp-type") { return; }
    span.classList.remove("is-typing");
    span.classList.add("is-done");
    span.removeEventListener("animationend", done);
  });
}

export function renderSubline() {
  const now = new Date();
  const h = now.getHours();
  const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  $("mp-subline").textContent = part + "! It's " + now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) + ".";
}

// The 3 numbers in the greeting card.
//  - cards in progress: cards that aren't in the FIRST bucket (not started) or a Done bucket
//  - to-dos left today: unchecked to-dos on the Today tab
//  - due today: reminders + unfinished cards whose date is today or already passed
export function renderStats() {
  const b = state.data.board;
  const first = b.buckets[0] && b.buckets[0].id;
  const doneIds = new Set(b.buckets.filter((k) => k.done).map((k) => k.id));
  $("mp-stat-active").textContent = b.cards.filter((c) => c.bucket !== first && !doneIds.has(c.bucket)).length;
  $("mp-stat-todos").textContent = state.data.todos.daily.filter((t) => !t.done).length;
  const today = startOfDay(new Date());
  const isDueNow = (due) => { const d = parseDay(due); return !!d && d <= today; };
  const notes = state.data.reminders.filter((r) => isDueNow(r.due)).length;
  const cards = b.cards.filter((c) => !doneIds.has(c.bucket) && isDueNow(c.due)).length;
  $("mp-stat-rem").textContent = notes + cards;
  $("mp-stat-rem").parentNode.title = notes + " reminder" + (notes === 1 ? "" : "s") + " and " + cards + " card" + (cards === 1 ? "" : "s") +
    " due by " + todayKey();
}

// Little squares that fly out from `anchor` (a checkbox). Uses the container's color when it has one.
export function confetti(anchor) {
  const a = anchor.getBoundingClientRect();
  const r = app.getBoundingClientRect();
  let colors = ["var(--accent)", "var(--accent-2)", "var(--accent-3)", "var(--star-2, #fff)"];
  const box = anchor.closest(".mp-box.has-color");
  if (box) {
    const cs = getComputedStyle(box);
    const c = cs.getPropertyValue("--box-c").trim(), s = cs.getPropertyValue("--box-strong").trim();
    if (c && s) { colors = [s, c, s, "var(--star-2, #fff)"]; }
  }
  for (let i = 0; i < 12; i++) {
    const p = el("i", "mp-confetti");
    const ang = (Math.PI * 2 * i) / 12;
    const dist = 28 + Math.random() * 22;
    p.style.left = (a.left - r.left + a.width / 2 - 3) + "px";
    p.style.top = (a.top - r.top + a.height / 2 - 3) + "px";
    p.style.background = colors[i % colors.length];
    p.style.setProperty("--dx", Math.round(Math.cos(ang) * dist) + "px");
    p.style.setProperty("--dy", Math.round(Math.sin(ang) * dist) + "px");
    app.appendChild(p);
    setTimeout(() => p.remove(), 800);
  }
}
