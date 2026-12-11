// printer.fyi usage stats in Cloudflare Workers Analytics Engine (dataset printer_fyi, binding STATS).
// No personal data: no IP, no wallet addresses. A visitor is a daily hash of IP + user agent + date + a secret,
// so the same person counts once a day and cannot be traced back.
//
// One data point per event:
//   index1 = event   blob1 = event, blob2 = view, blob3 = detail, blob4 = referrer host, blob5 = country,
//   blob6 = device (phone, tablet, desktop, bot), blob7 = tier (free, holder, whale, none), blob8 = visitor hash
//   double1 = 1 (count), double2 = a number that goes with the event (ms, $, count) when there is one
const EVENTS = new Set([
  "load", "nav", "print", "card", "share", "signin", "search", "map", "comment", "out", "unlock", "error", "maker", "lookup", "printer",
]);
const clip = (s, n = 80) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, n);
const deviceOf = (ua = "") => /bot|crawl|spider|preview|facebookexternalhit|slurp|bingpreview|headless|phantomjs|puppeteer|playwright|lighthouse|python|curl|wget|go-http|okhttp|axios|node-fetch|undici|java\/|httpclient|scrapy|monitor|uptime|pingdom|^$/i.test(ua) ? "bot" : /ipad|tablet/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "phone" : "desktop";
const refHost = (r) => { try { const h = new URL(r).hostname.replace(/^www\./, ""); return h.endsWith("printer.fyi") ? "" : h; } catch { return ""; } };
// what kind of page a path is, without the wallet or handle in it (handles go to detail for KOL pages only)
export function viewOfPath(p) {
  p = (p || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (p === "/") return "home";
  if (p === "/t/printer") return "printer";
  if (/^\/t\/[^/]+$/.test(p)) return "token";
  const m = p.match(/^\/(recap|kol|coin|w)\/(.+)$/);
  if (m) return { recap: "recap-wallet", kol: "kol", coin: "coin", w: "wallet" }[m[1]];
  return p.slice(1).replace(/\//g, "-").slice(0, 20);
}
async function visitor(req, secret) {
  const ip = req.headers.get("cf-connecting-ip") || "";
  const ua = req.headers.get("user-agent") || "";
  const day = new Date().toISOString().slice(0, 10);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${ua}|${day}|${secret || "printer.fyi"}`));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function record(env, req, { event, view = "", detail = "", n = 0, tier = "none", referrer = "" }) {
  if (!env.STATS || !EVENTS.has(event)) return;
  const ua = req.headers.get("user-agent") || "";
  try {
    env.STATS.writeDataPoint({
      indexes: [event],
      blobs: [event, clip(view, 24), clip(detail), refHost(referrer), req.cf?.country || "", deviceOf(ua), clip(tier, 8), await visitor(req, env.SESSION_SECRET)],
      doubles: [1, Number.isFinite(+n) ? +n : 0],
    });
  } catch {}
}

// the page load, logged by the Worker itself (works even with ad blockers)
export function recordLoad(env, ctx, req, url) {
  if (req.method !== "GET" || (req.headers.get("sec-fetch-dest") && req.headers.get("sec-fetch-dest") !== "document")) return;
  const view = viewOfPath(url.pathname);
  const kol = url.pathname.match(/^\/kol\/([^/]+)/i)?.[1] || "";
  ctx.waitUntil(record(env, req, { event: "load", view, detail: kol ? decodeURIComponent(kol).toLowerCase() : "", referrer: req.headers.get("referer") || "" }));
}

// POST /api/t  {e, v, d, n}: events from the page (sendBeacon). Tier comes from the session, never from the page.
export async function beacon(env, ctx, req, tierOf) {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  let b = {};
  try { b = JSON.parse((await req.text()).slice(0, 2000) || "{}"); } catch {}
  if (EVENTS.has(b.e) && b.e !== "load") {
    const tier = await tierOf().catch(() => "none");
    ctx.waitUntil(record(env, req, { event: b.e, view: b.v, detail: b.d, n: b.n, tier, referrer: req.headers.get("referer") || "" }));
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
