// Live data for printer.fyi's sections that used to say "Coming soon". Public sources only, cached at the edge.
//   /api/launches   every confirmed Printer launch (printerlaunch.com's public launch gallery)
//   /api/shillrr    Shillrr campaigns (shillrr.com's public campaigns feed)
//   /api/status     are the Printer apps up, and when the hourly holder snapshot last ran
// Payout timing is not shown here on purpose: how to word the payout backlog is the owner's call.
const UA = { "user-agent": "printer.fyi (read-only)", accept: "application/json" };
const json = (body, maxAge = 60) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${maxAge}` } });
const getJson = async (url, ttl = 60) => {
  const r = await fetch(url, { headers: UA, cf: { cacheTtl: ttl, cacheEverything: true }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Error(url + " " + r.status);
  return r.json();
};
const PL = "https://printerlaunch.com";
const abs = (u) => (!u ? null : u.startsWith("http") ? u : PL + u);
const unescapeHtml = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function launches() {
  const g = await getJson(PL + "/launch/api/launch-gallery");
  const rows = (g.rows || [])
    .filter((r) => r.registryConfirmed && r.printerLaunch && !/\btest\b/i.test(r.name || ""))
    .map((r) => ({
      mint: r.mint, name: unescapeHtml(r.name), symbol: unescapeHtml(r.symbol), image: abs(r.thumb?.["160"] || r.image),
      marketCap: r.marketCapUsd ?? null, holders: r.holders ?? null, rewards: (r.rewardTokens || []).map((t) => unescapeHtml(t.symbol)).filter(Boolean),
      launchedAt: r.finalizedAt ? new Date(r.finalizedAt).toISOString() : null, source: r.source || null,
    }))
    .sort((a, b) => (b.holders || 0) - (a.holders || 0) || (b.marketCap || 0) - (a.marketCap || 0));
  return { checkedAt: g.checkedAt ? new Date(g.checkedAt).toISOString() : new Date().toISOString(), total: rows.length, rows };
}

async function shillrr() {
  const j = await getJson("https://shillrr.com/api/campaigns");
  return { checkedAt: new Date().toISOString(), campaigns: (j.campaigns || []).slice(0, 24) };
}

const APPS = [
  { name: "Printer Launch", url: "https://printerlaunch.com/" },
  { name: "Printer World", url: "https://printer.world/" },
  { name: "Trade", url: "https://trade.printer.fyi/" },
  { name: "Shillrr", url: "https://shillrr.com/" },
];
async function status() {
  const apps = await Promise.all(APPS.map(async (a) => {
    const t = Date.now();
    try {
      const r = await fetch(a.url, { method: "GET", redirect: "follow", headers: { "user-agent": "printer.fyi status (read-only)" }, signal: AbortSignal.timeout(8000) });
      return { ...a, up: r.status < 500, code: r.status, ms: Date.now() - t };
    } catch { return { ...a, up: false, code: null, ms: Date.now() - t }; }
  }));
  apps.unshift({ name: "printer.fyi", url: "https://printer.fyi/", up: true, code: 200, ms: 0 });
  let snapshot = null;
  try {
    const rs = await getJson(PL + "/api/reward-status");
    const s = rs.health?.snapshot;
    if (s) snapshot = { hourAt: s.hourAt, checkedAt: s.checkedAt, holders: s.holders, nfts: s.nfts, saved: !!s.saved };
  } catch {}
  return { checkedAt: new Date().toISOString(), apps, snapshot };
}

export const LIVE_API = /^\/api\/(launches|shillrr|status)$/;
export async function liveApi(path) {
  try {
    if (path === "/api/launches") return json(await launches(), 60);
    if (path === "/api/shillrr") return json(await shillrr(), 60);
    return json(await status(), 30);
  } catch {
    return new Response(JSON.stringify({ error: "A public source did not answer. Try again in a minute." }), { status: 502, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
}
