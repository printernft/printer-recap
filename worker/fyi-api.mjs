// printer.fyi's read-only reward API, carried over from the Dec 9 printer-fyi-domain Worker unchanged in behavior:
//   /api/overview, /api/top-wallet, /api/wallet/<address>
// Data: printerlaunch.com's public /api/reward-status and /api/reward-prices (cached 60 s at the edge); if those
// do not answer, the Dec 9 copy in recorded.json, labelled "recorded".
import RECORDED from "./recorded.json";

const SITE = "https://printerlaunch.com";
const PRINTER_MINT = "3e6to4qrHByU19Sij9DVKPB4AQD5RuyhH2Sj2ESLpump";
const OTC_MINT = "MukLDtJ8Cx9DxLbeyLRSWPSposTMWuwHANbuaudpump";
const OPS_WALLETS = new Set(["9PgeXzGiX3Tz5GzaBFcaeCFf9FULjP41SDiP1754FBcA", "8GD42uhcsNKjFHueswYKHxvirnBRiKQfK5zWJHvGWaBF"]);
const UA = { "user-agent": "printer.fyi (read-only)", accept: "application/json" };
const units = (v, d = 6) => Number(BigInt(v || 0)) / 10 ** d;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function isAddress(a) {
  if (typeof a !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
  let n = 0n; for (const c of a) n = n * 58n + BigInt(B58.indexOf(c));
  let len = 0; while (n > 0n) { n /= 256n; len++; }
  for (const c of a) { if (c === "1") len++; else break; }
  return len === 32;
}
const json = (body, status = 200, maxAge = 60) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": status === 200 ? `public, max-age=${maxAge}` : "no-store" } });

async function siteJson(path) {
  const r = await fetch(SITE + path, { headers: UA, cf: { cacheTtl: 60, cacheEverything: true }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Error("printerlaunch.com " + r.status);
  if (!(r.headers.get("content-type") || "").includes("json")) throw Error("printerlaunch.com not json");
  return r.json();
}
async function rewardData() {
  try {
    const [rs, rp] = await Promise.all([siteJson("/api/reward-status"), siteJson("/api/reward-prices").catch(() => null)]);
    return { source: "live", rs, price: rp?.prices?.printer || RECORDED.price, via: rp?.source || RECORDED.priceSource };
  } catch {
    return { source: "recorded", rs: { statistics: RECORDED.statistics, health: RECORDED.health, serverNow: RECORDED.recordedAt }, price: RECORDED.price, via: RECORDED.priceSource };
  }
}
async function overview() {
  const d = await rewardData();
  const s = d.rs.statistics || {}, h = d.rs.health || {}, totals = s.assetTotals || {};
  return {
    source: d.source, checkedAt: s.basketCheckedAt || d.rs.serverNow,
    rewards: {
      printerPaid: units(totals[PRINTER_MINT]),
      solPaid: units(totals["native:SOL"] || 0, 9),
      tokensPaidIn: Object.entries(totals).filter(([m, v]) => m !== OTC_MINT && BigInt(v) > 0n).length,
      transfers: s.rewardTransferCount ?? null, wallets: s.rewardWalletCount ?? null, lastPaymentAt: s.latestRewardPaymentAt ?? null,
      solSpent: units(s.totals?.solSpentLamports || 0, 9), solSpentThrough: s.evidenceThrough ?? null,
    },
    snapshot: h.snapshot || null,
    price: { usd: Number(d.price?.priceUsd) || null, sol: d.price?.priceSol ?? null, at: d.price?.checkedAt || null, source: d.source, via: d.via || "DEX Screener" },
    sites: [],
  };
}
async function wallet(addr) {
  const d = await rewardData();
  const lb = d.rs.leaderboard || {};
  const row = (lb.wallets || []).find((w) => w.wallet === addr);
  return {
    wallet: addr,
    rewards: lb.wallets ? (row ? { printer: units(row.printer), transfers: row.transferCount, through: lb.verifiedThrough, source: d.source } : { printer: 0, transfers: 0, through: lb.verifiedThrough, source: d.source, none: true })
      : { printer: 0, transfers: 0, through: null, source: "unavailable", none: true },
  };
}

export const FYI_API = /^\/api\/(overview|top-wallet|wallet\/[^/]+)$/;
export async function fyiApi(request, path) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Read-only." }, 405);
  try {
    if (path === "/api/overview") return json(await overview());
    if (path === "/api/top-wallet") {
      const d = await rewardData();
      const top = [...(d.rs.leaderboard?.wallets || [])].filter((w) => !OPS_WALLETS.has(w.wallet) && w.wallet !== d.rs.health?.wallet?.address)
        .sort((a, b) => (BigInt(b.printer || 0) > BigInt(a.printer || 0) ? 1 : -1))[0];
      return json({ wallet: top?.wallet || null }, 200, 300);
    }
    const addr = path.slice(12);
    if (!isAddress(addr)) return json({ error: "That is not a Solana wallet address." }, 400);
    return json(await wallet(addr), 200, 30);
  } catch {
    return json({ error: "A public source did not answer. Try again in a minute." }, 502);
  }
}
