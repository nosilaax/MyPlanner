/* =====================================================================
   roamers.js — little pixel characters that wander along the bottom of the
   screen in a "character theme" (the Character themes group of the Theme menu).

   A character theme in themes.js has a `roamers` list. Each roamer is an
   avatar (the same numbers avatar.js uses: hair, outfit, colors…) plus an
   `fx` element effect (fire / water / earth / air), drawn by style.css.
   The walking itself is pure CSS (see "CHARACTER THEMES" in style.css);
   --dur is how long one trip across takes, --delay staggers them.

   TO ADD A CHARACTER THEME: add the theme's colors in style.css, then add it
   to THEMES in themes.js with group "Character" and a roamers list.
   ===================================================================== */
import { app, el } from "./utils.js";
import { avatarSVG } from "./avatar.js";

let shownFor = null;   // which theme's roamers are on screen now

// Puts the theme's roamers on screen (or clears them when `list` is empty).
export function setRoamers(themeId, list) {
  let host = app.querySelector(".mp-roamers");
  if (!list || !list.length) { if (host) { host.hidden = true; host.textContent = ""; } shownFor = null; return; }
  if (shownFor === themeId && host && !host.hidden) { return; }
  if (!host) {
    host = el("div", "mp-roamers");
    host.setAttribute("aria-hidden", "true");
    app.append(host);
  }
  host.textContent = "";
  list.forEach((r, i) => {
    const walker = el("div", "mp-roamer is-" + r.fx);
    walker.style.setProperty("--dur", r.dur + "s");
    // Negative delays start each one partway through its walk, so they're spread out from the start.
    walker.style.setProperty("--delay", (-r.dur * (i * 0.27 + 0.1)).toFixed(1) + "s");
    const body = el("div", "mp-roamer-body");
    body.append(avatarSVG(r.look));
    walker.append(body);
    ["f1", "f2", "f3"].forEach((c) => walker.append(el("span", "mp-fx " + c)));
    host.append(walker);
  });
  host.hidden = false;
  shownFor = themeId;
}
