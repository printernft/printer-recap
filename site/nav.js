// One section at a time: printer.fyi/kols, /coins, /map, /printer ... each shows only its own part of the page,
// and the home page stays about Printer (print box, the sections, the ecosystem). Clean addresses, no #.
// Every printer.fyi address opens in the page (pushState): a KOL, a coin, a wallet's recap, a token, /w/, /log.
// Views own the sections (data-in); modules hear "fyi:view" (the view changed) and "fyi:route" (the address changed).
import { identities } from "./access.js?v=3938071f3a";
import { getJSON } from "./data.js?v=3938071f3a";

export const SECTION_PATHS = {
  "/recap": "print",
  "/missed": "missed",
  "/coins": "coins",
  "/map": "map",
  "/printer": "printer",
  "/ecosystem": "ecosystem",
  "/shillrr": "shillrr",
};
const clean = (p) => p.replace(/\/+$/, "") || "/";

// which view a path belongs to ("" = a printer.fyi page such as /log or /w/<wallet>: <main> shows it)
// (index.html has the same rules inline, so the right view is picked before the first paint)
export function viewOf(path) {
  const p = clean(path).toLowerCase();
  if (p === "/" || p === "/ecosystem" || p === "/shillrr") return "home";
  if (p === "/recap" || p.startsWith("/recap/")) return "recap";
  if (p === "/missed" || p.startsWith("/missed/")) return "missed";
  if (p === "/kols" || p === "/top-kols") return "kols";
  if (p === "/versus") return "versus";
  if (p === "/every-kol") return "every";
  if (p.startsWith("/kol/")) return "kol";
  if (p === "/coins" || p.startsWith("/coin/")) return "coins";
  if (p === "/map") return "map";
  if (p === "/printer" || p === "/t/printer") return "printer";
  if (/^\/t\/[1-9a-z]{32,44}$/i.test(p)) return "token";
  return "";
}
// addresses served by index.html that open in the page
const PAGES = /^\/(w\/[^/]+|log|status)$/;
export const routable = (p) => viewOf(p) !== "" || PAGES.test(clean(p));

// sections are set up the first time their view is shown, not at boot
const inits = new Map(), done = new Set();
function runInits(view) { for (const fn of inits.get(view) || []) if (!done.has(fn)) { done.add(fn); queueMicrotask(fn); } }
export function onView(views, fn) {
  for (const v of views.split(" ")) { if (!inits.has(v)) inits.set(v, []); inits.get(v).push(fn); }
  runInits(document.documentElement.dataset.view);
}

export function applyView(path, view = viewOf(path)) {
  const root = document.documentElement, prev = root.dataset.view;
  root.dataset.view = view;
  for (const el of document.querySelectorAll("[data-in]")) el.classList.toggle("view-off", !!view && !el.dataset.in.split(" ").includes(view));
  document.querySelectorAll("[data-tab]").forEach((a) => (a.dataset.tab.split(" ").includes(view) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (prev !== view) dispatchEvent(new CustomEvent("fyi:view", { detail: view }));
  runInits(view);
  return view;
}

// show the page for an address that is already in the bar (a link, Back or Forward)
export function route(path, { pop = false, from = null } = {}) {
  const p = clean(path);
  // Back/Forward onto an open card keeps the section it was opened in
  const view = applyView(p, (pop && history.state?.view) || viewOf(p));
  if (view !== "map") window.mapCollapse?.();
  dispatchEvent(new CustomEvent("fyi:route", { detail: { path: p, view, pop, from } }));
  // missed.js reads its address on popstate: tell it about in-page moves too
  if (!pop && view === "missed") { const ev = new PopStateEvent("popstate", { state: history.state }); ev.fyiSynthetic = true; dispatchEvent(ev); }
  return view;
}

// go somewhere in the page. A move away from an open card replaces the card's history entry, so Back never lands
// in an old card; the card itself closes (it belongs to the section it was opened in).
export function navigate(url, { from = null, replace = false } = {}) {
  const u = new URL(url, location.href);
  const to = u.pathname + u.search;
  const s = history.state;
  window.closePress?.({ keepUrl: true });
  if (replace || (s?.press && !s.landing) || to === location.pathname + location.search) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  const id = SECTION_PATHS[clean(u.pathname)];
  const anchor = (id === "kols" || id === "ecosystem" || id === "shillrr") && id;
  if (!anchor) scrollTo({ top: 0, behavior: "auto" }); // before the new section shows, so the scroll forces no layout of it
  const view = route(u.pathname, { from });
  if (view === "map") window.mapFocus?.(u.searchParams.get("focus"));
  // /top-kols and /ecosystem land on their part of a view
  if (anchor) setTimeout(() => { const el = document.getElementById(anchor); if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 64, behavior: "smooth" }); }, 60);
  return view;
}
window.fyiNavigate = navigate;

const PRESS = /^\/(recap|coin)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/;
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button) return;
  const a = e.target.closest("a[href]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.hasAttribute("data-signin")) return;
  const href = a.getAttribute("href") || "";
  if (href.startsWith("#")) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  const p = clean(url.pathname);
  // a wallet or coin card opens in place, in the section you are in (Back closes it)
  const pm = p.match(PRESS), recap = document.getElementById("recap");
  if (pm && window.openPressLink && document.documentElement.dataset.view && recap && !recap.classList.contains("off")) {
    e.preventDefault(); e.stopPropagation();
    window.openPressLink(pm[1], pm[2], a);
    return;
  }
  if (!routable(p)) return;
  e.preventDefault();
  e.stopPropagation();
  navigate(url.pathname + url.search, { from: a });
}, true);
addEventListener("popstate", (e) => { if (!e.fyiSynthetic) route(location.pathname, { pop: true }); });

// get the next page's data before the click: idle for $Printer, pointer or finger on a link for the rest
const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1200));
addEventListener("load", () => idle(() => getJSON("/data/printer.json"), { timeout: 5000 }), { once: true });
const warm = (e) => {
  const t = e.target;
  if (!t?.closest) return;
  if (t.closest(".rc .kol, .kchip")) { identities(); return; }
  const a = t.closest("a[href]");
  if (!a) return;
  let u;
  try { u = new URL(a.href, location.href); } catch { return; }
  if (u.origin !== location.origin) return;
  const view = viewOf(u.pathname);
  if (view === "kol" || view === "kols" || view === "versus" || view === "every") identities();
  else if (view === "printer") getJSON("/data/printer.json");
};
addEventListener("pointerover", warm, { passive: true });
addEventListener("touchstart", warm, { passive: true });

// an old link with a # still lands in the right place, then the address is tidied
const hashPath = location.hash && Object.keys(SECTION_PATHS).find((k) => SECTION_PATHS[k] === location.hash.slice(1));
if (hashPath) {
  history.replaceState(null, "", hashPath);
  applyView(hashPath);
  const id = SECTION_PATHS[hashPath];
  if (id === "kols" || id === "ecosystem" || id === "shillrr") addEventListener("load", () => { const el = document.getElementById(id); if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 64, behavior: "smooth" }); }, { once: true });
} else applyView(location.pathname);
