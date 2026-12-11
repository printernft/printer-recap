// Usage stats for the owner's local dashboard. Sends small events to /api/t (the Worker adds country, device,
// tier and a daily anonymous visitor id). Never sends wallet addresses or anything typed into a form.
const WALLET = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const clean = (s) => String(s ?? "").replace(WALLET, "wallet").slice(0, 80);
const viewOf = (p) => {
  p = (p || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (p === "/") return "home";
  if (p === "/t/printer") return "printer";
  if (/^\/t\/[^/]+$/.test(p)) return "token";
  const m = p.match(/^\/(recap|kol|coin|w)\//);
  if (m) return { recap: "recap-wallet", kol: "kol", coin: "coin", w: "wallet" }[m[1]];
  return p.slice(1).replace(/\//g, "-").slice(0, 20);
};
export function track(e, d = "", n = 0) {
  try {
    const body = JSON.stringify({ e, v: viewOf(location.pathname), d: clean(d), n: Number(n) || 0 });
    if (!navigator.sendBeacon?.("/api/t", new Blob([body], { type: "application/json" }))) fetch("/api/t", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
  } catch {}
}
window.track = track;

// in-app moves between sections (the first page load is logged by the Worker)
let last = location.pathname;
const moved = () => { if (location.pathname !== last) { last = location.pathname; const k = location.pathname.match(/^\/kol\/([^/]+)/i)?.[1]; track("nav", k ? decodeURIComponent(k).toLowerCase() : ""); } };
for (const f of ["pushState", "replaceState"]) { const o = history[f]; history[f] = function (...a) { const r = o.apply(this, a); setTimeout(moved, 0); return r; }; }
addEventListener("popstate", moved);

// clicks out to the Printer apps and socials, and the unlock buttons
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (a) {
    let u; try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin !== location.origin) track("out", u.hostname.replace(/^www\./, "") + (/intent\/(follow|post)/.test(u.pathname) ? " " + u.pathname.split("/").pop() : ""));
  }
  if (e.target.closest?.("[data-signin]")) track("unlock", e.target.closest(".lockbox") ? "lockbox" : e.target.closest(".wchip,.tag") ? "chip" : "button");
}, true);

// page errors (message only)
addEventListener("error", (e) => { if (e.message) track("error", e.message); });
addEventListener("unhandledrejection", (e) => track("error", e.reason?.message || "promise"));
