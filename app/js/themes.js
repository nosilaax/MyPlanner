/* =====================================================================
   themes.js — the Theme menu, and the twinkling background stars.

   A theme is just a set of CSS colors. style.css defines each theme as
   #mp-app[data-theme="pixel-pink"] { --accent: ...; ... }, and switching
   themes only changes that one data-theme attribute.

   TO ADD A THEME: (1) add its colors in style.css, (2) add it to THEMES
   below. If it's a DARK theme, also add it to the dark-theme lists in
   style.css (search for "arcade-night" to find them) and to DARK_THEMES.
   ===================================================================== */
import { app, $, el, icon } from "./utils.js";
import { state, save, LS_THEME } from "./store.js";
import { setRoamers } from "./roamers.js";

// sw = the 4 colors shown in the little preview square in the menu.
export const THEMES = [
  // Primary Pop: red, blue, yellow + green, like an old game console. The default theme,
  // and the login screen always uses it (see login.js).
  { id: "primary-pop",   name: "Primary Pop",   group: "Fun",   sw: ["#d62839", "#1d4ed8", "#ffc93c", "#2a9d4b"], bar: "#1d4ed8" },
  // Primary Pop Dark: the same four colors on a navy night sky (added 2026-12-15).
  { id: "primary-pop-dark", name: "Primary Pop Dark", group: "Fun", sw: ["#ff4d5e", "#6f9bff", "#ffd24a", "#0f1430"], bar: "#0f1430" },
  { id: "pixel-pink",    name: "Pixel Pink",    group: "Fun",   sw: ["#ff4fa3", "#ffc9e3", "#c2185b", "#fff8fc"], bar: "#ff4fa3" },
  { id: "arcade-night",  name: "Arcade Night",  group: "Fun",   sw: ["#ff5ccf", "#4de8ff", "#ffe066", "#1a1033"], bar: "#1a1033" },
  { id: "mint-arcade",   name: "Mint Arcade",   group: "Fun",   sw: ["#14b386", "#c4f0e0", "#0b6e53", "#ffd166"], bar: "#14b386" },
  { id: "sunset-8bit",   name: "Sunset 8-Bit",  group: "Fun",   sw: ["#ff7a59", "#ffb347", "#7b3fa0", "#fffaf6"], bar: "#ff7a59" },
  { id: "ocean-quest",   name: "Ocean Quest",   group: "Fun",   sw: ["#2f80ed", "#56ccf2", "#1b4f9c", "#fbfdff"], bar: "#2f80ed" },
  { id: "classic-light", name: "Classic Light", group: "Basic", sw: ["#2563eb", "#f4f6f8", "#1f2937", "#ffffff"], bar: "#f4f6f8" },
  { id: "classic-dark",  name: "Classic Dark",  group: "Basic", sw: ["#60a5fa", "#0f172a", "#1e293b", "#e5e7eb"], bar: "#0f172a" },
  { id: "slate",         name: "Slate",         group: "Basic", sw: ["#475569", "#e9edf2", "#1e293b", "#ffffff"], bar: "#e9edf2" },
  // ---- Character themes: colors + little pixel characters roaming the screen (roamers.js).
  // Four Elements: an elemental, lantern-lit world with original wandering characters.
  // People use avatar.js option numbers in `look` (e.g. hair 8 = Bun, outfit 2 = Jacket,
  // accessory 10 = Straw hat). `prop` = something they carry, `fx` = their element effect,
  // `kind` "fox" / "crane" = little creatures drawn in roamers.js. dur = seconds per trip.
  // decor "elements" = paper lanterns, far mountains, scroll headings and the element emblem.
  { id: "four-elements", name: "Four Elements", group: "Character", sw: ["#d9481e", "#1f7f8c", "#4f8a3a", "#b8d8e8"], bar: "#d9481e",
    decor: "elements",
    roamers: [
      { name: "Lantern keeper", fx: "fire",  prop: "lantern", dur: 52, look: { skin: 4, build: 0, hair: 8, hairColor: 0, eyes: 5, eyeColor: 3, brows: 3, browColor: 0, nose: 1, mouth: 0, facial: 0, makeup: 1, accessory: 0, outfit: 2, topColor: 0, bottomColor: 1 } },
      { name: "Tide dancer",    fx: "water", dur: 40, look: { skin: 5, build: 1, hair: 9, hairColor: 1, eyes: 2, eyeColor: 1, brows: 1, browColor: 1, nose: 1, mouth: 1, facial: 0, makeup: 0, accessory: 7, outfit: 1, topColor: 7, bottomColor: 0 } },
      { name: "Frost weaver",   fx: "ice",   dur: 60, look: { skin: 0, build: 1, hair: 6, hairColor: 5, eyes: 3, eyeColor: 1, brows: 1, browColor: 5, nose: 0, mouth: 3, facial: 0, makeup: 3, accessory: 0, outfit: 6, topColor: 8, bottomColor: 3 } },
      { name: "Stone gardener", fx: "earth", dur: 66, look: { skin: 3, build: 4, hair: 2, hairColor: 2, eyes: 4, eyeColor: 2, brows: 2, browColor: 2, nose: 3, mouth: 0, facial: 4, makeup: 0, accessory: 10, outfit: 3, topColor: 3, bottomColor: 2 } },
      { name: "Kite flyer",     fx: "air",   prop: "kite", dur: 34, look: { skin: 1, build: 5, hair: 10, hairColor: 6, eyes: 1, eyeColor: 0, brows: 1, browColor: 6, nose: 4, mouth: 5, facial: 0, makeup: 5, accessory: 0, outfit: 0, topColor: 2, bottomColor: 4 } },
      { name: "Spirit fox",     fx: "fire",  kind: "fox", dur: 28 },
      { name: "Paper crane",    fx: "air",   kind: "crane", dur: 45 }
    ] }
];
export const DEFAULT_THEME = "primary-pop";
// The login screen's look. It's always this theme, whoever last used the device.
export const LOGIN_THEME = "primary-pop";
export const DARK_THEMES = ["arcade-night", "classic-dark", "primary-pop-dark"];

export function themeById(id) { return THEMES.find((t) => t.id === id); }
export function isDarkTheme() { return DARK_THEMES.indexOf(app.getAttribute("data-theme")) >= 0; }

// `remember` = false shows a theme WITHOUT saving it as this device's choice
// (the login screen uses that to put on Primary Pop without changing your theme).
export function applyTheme(id, remember = true) {
  if (!themeById(id)) { id = DEFAULT_THEME; }
  // While the login screen is up it wears Primary Pop: just remember your theme for later.
  // (login.js puts your theme back on when you sign in.)
  if (remember && app.classList.contains("is-locked")) {
    try { localStorage.setItem(LS_THEME, id); } catch (e) { /* fine */ }
    return;
  }
  app.setAttribute("data-theme", id);
  if (remember) {
    try { localStorage.setItem(LS_THEME, id); } catch (e) { /* storage blocked: fine, it just won't stick */ }
  }
  // The phone's status bar color follows the theme.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) { meta.setAttribute("content", themeById(id).bar); }
  // Character themes bring their wandering characters (unless switched off in Settings) and
  // scenery; every other theme clears them.
  setRoamers(id, themeById(id), state.data.themeSprites !== false);
  renderThemeMenu();
}

function renderThemeMenu() {
  const menu = $("mp-theme-menu");
  const current = app.getAttribute("data-theme");
  menu.textContent = "";
  [["Fun", "Fun ✦ pixel"], ["Character", "Character themes"], ["Basic", "Basic"]].forEach(([group, label]) => {
    menu.appendChild(el("div", "mp-theme-group", label));
    const grid = el("div", "mp-theme-grid");
    THEMES.filter((t) => t.group === group).forEach((t) => {
      const b = el("button", "mp-theme-opt" + (t.id === current ? " is-on" : ""));
      b.type = "button";
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", t.id === current ? "true" : "false");
      const sw = el("span", "mp-theme-sw");
      t.sw.forEach((c) => { const i = el("i"); i.style.background = c; sw.appendChild(i); });
      b.appendChild(sw);
      b.appendChild(el("span", null, t.name));
      b.addEventListener("click", () => {
        applyTheme(t.id);
        state.data.theme = t.id;
        save();
        // Category colors are worked out per theme (light vs dark), so redraw anything that uses them.
        document.dispatchEvent(new CustomEvent("mp:theme"));
      });
      grid.appendChild(b);
    });
    menu.appendChild(grid);
  });
}

// Settings › "Show character theme characters" was changed: redraw with the new choice.
export function refreshThemeExtras() {
  const id = app.getAttribute("data-theme");
  setRoamers(id, themeById(id), state.data.themeSprites !== false);
}

export function wireThemeMenu() {
  const btn = $("mp-theme-btn");
  const menu = $("mp-theme-menu");
  const close = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    btn.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
  });
  menu.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { close(); } });
}

// Scatters pixel stars over the background. CSS hides them on the Basic themes.
export function sprinkleStars() {
  const host = app.querySelector(".mp-stars");
  const spots = [[3, 6], [12, 30], [96, 4], [88, 22], [52, 2], [70, 38], [6, 58], [97, 52],
                 [30, 64], [80, 70], [2, 88], [60, 86], [93, 92], [40, 97]];
  spots.forEach((p, i) => {
    const s = icon("px-star");
    const size = [10, 14, 8, 18, 12][i % 5];
    s.style.left = p[0] + "%";
    s.style.top = p[1] + "%";
    s.style.width = size + "px";
    s.style.height = size + "px";
    s.style.color = "var(--star-" + ((i % 3) + 1) + ")";
    s.style.animationDelay = (i * 0.37 % 2.4).toFixed(2) + "s";
    host.appendChild(s);
  });
}
