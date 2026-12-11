// One section at a time: printer.fyi/kols, /coins, /map, /printer ... each shows only its own part of the page,
// and the home page stays about Printer (print box, the sections, the ecosystem). Clean addresses, no #.
export const SECTION_PATHS = {
  "/recap": "print",
  "/top-kols": "kols",
  "/kols": "every-kol",
  "/coins": "coins",
  "/map": "map",
  "/printer": "printer",
  "/ecosystem": "ecosystem",
  "/shillrr": "shillrr",
};
const clean = (p) => p.replace(/\/+$/, "") || "/";

// which view a path belongs to ("" = a printer.fyi page such as /log or /w/<wallet>: leave the page alone)
export function viewOf(path) {
  const p = clean(path).toLowerCase();
  if (p === "/" || p === "/ecosystem" || p === "/shillrr") return "home";
  if (p === "/recap" || p.startsWith("/recap/")) return "recap";
  if (p === "/kols" || p === "/top-kols") return "kols";
  if (p.startsWith("/kol/")) return "kol";
  if (p === "/coins" || p.startsWith("/coin/")) return "coins";
  if (p === "/map") return "map";
  if (p === "/printer" || p === "/t/printer") return "printer";
  if (/^\/t\/[1-9a-z]{32,44}$/i.test(p)) return "token";
  return "";
}

export function applyView(path) {
  const view = viewOf(path);
  document.documentElement.dataset.view = view;
  for (const el of document.querySelectorAll("[data-in]")) el.classList.toggle("view-off", !!view && !el.dataset.in.split(" ").includes(view));
  document.querySelectorAll("[data-tab]").forEach((a) => (a.dataset.tab === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  return view;
}

function go(path, push) {
  if (push) history.pushState(null, "", path);
  const view = applyView(path);
  if (view !== "map") window.mapCollapse?.();
  if (view === "printer") window.showPrinter?.();
  if (view === "map") window.mapFocus?.(new URLSearchParams(location.search).get("focus"));
  const id = SECTION_PATHS[clean(path)];
  // /top-kols and /ecosystem land on their part of a view; everything else starts at the top
  const el = (id === "kols" || id === "ecosystem" || id === "shillrr") && document.getElementById(id);
  if (el) setTimeout(() => scrollTo({ top: el.getBoundingClientRect().top + scrollY - 64, behavior: "smooth" }), 60);
  else scrollTo({ top: 0, behavior: "auto" });
}

document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank") return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !SECTION_PATHS[clean(url.pathname)]) return;
  e.preventDefault();
  e.stopPropagation();
  const recap = document.getElementById("recap");
  history.pushState(null, "", url.pathname + url.search);
  if (!recap || recap.classList.contains("off")) dispatchEvent(new PopStateEvent("popstate"));
  go(url.pathname, false);
}, true);
addEventListener("popstate", () => applyView(location.pathname));

// an old link with a # still lands in the right place, then the address is tidied
if (location.hash) {
  const id = location.hash.slice(1);
  const path = Object.keys(SECTION_PATHS).find((k) => SECTION_PATHS[k] === id);
  if (path) { history.replaceState(null, "", path); go(path, false); }
  else applyView(location.pathname);
} else applyView(location.pathname);
