// Clean addresses for the sections of the home page: printer.fyi/kols, /coins, /map ... (no # in the URL).
// The server sends index.html for each; here we scroll to the section and keep the address clean.
export const SECTION_PATHS = {
  "/recap": "print",
  "/top-kols": "kols",
  "/kols": "every-kol",
  "/coins": "coins",
  "/map": "map",
  "/ecosystem": "ecosystem",
  "/shillrr": "shillrr",
};
const clean = (p) => p.replace(/\/+$/, "") || "/";

function scrollToPath(path, smooth) {
  const id = SECTION_PATHS[clean(path)];
  if (!id) return false;
  const go = () => {
    const el = document.getElementById(id);
    if (!el) return false;
    const top = el.getBoundingClientRect().top + scrollY - 64;
    scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
    return true;
  };
  // sections fill in after data loads, so try again for a moment
  if (!go()) { let n = 0; const t = setInterval(() => { if (go() || ++n > 30) clearInterval(t); }, 100); }
  else setTimeout(go, 600);
  return true;
}

document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank") return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !SECTION_PATHS[clean(url.pathname)]) return;
  e.preventDefault();
  if (!document.getElementById("recap") || document.getElementById("recap").classList.contains("off")) {
    history.pushState(null, "", url.pathname);
    dispatchEvent(new PopStateEvent("popstate"));
  } else history.pushState(null, "", url.pathname);
  scrollToPath(url.pathname, true);
});
addEventListener("popstate", () => scrollToPath(location.pathname, true));
// an old link with a # still lands in the right place, then the address is tidied
if (location.hash) {
  const id = location.hash.slice(1);
  const path = Object.keys(SECTION_PATHS).find((k) => SECTION_PATHS[k] === id);
  if (path) { history.replaceState(null, "", path); scrollToPath(path, false); }
} else scrollToPath(location.pathname, false);
