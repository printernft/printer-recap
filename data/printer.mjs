// The $Printer page: every holder we can see, with faces, the chart with their trades on it,
// the reward record, and any KOL or caller in the coin.
// node data/printer.mjs            (PUMP=0 skips new pump.fun profile lookups and uses the cache)
// writes site/data/printer.json
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { get, cacheFile } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const SITE = path.join(HERE, "..", "site", "data");
const PUMP_CACHE = path.join(HERE, "roster", "pump-cache");
const MINT = "3e6to4qrHByU19Sij9DVKPB4AQD5RuyhH2Sj2ESLpump";
const NFT_NEED = 25000; // $Printer per original NFT for hourly rewards
// Printer's own wallets (reward payer, operations): shown as Printer, never as holders
const OPS = new Map([["8GD42uhcsNKjFHueswYKHxvirnBRiKQfK5zWJHvGWaBF", "Printer reward wallet"], ["9PgeXzGiX3Tz5GzaBFcaeCFf9FULjP41SDiP1754FBcA", "Printer operations"]]);
const SOLISH = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"]);
const units = (v, d = 6) => Number(BigInt(v || 0)) / 10 ** d;
const read = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : d);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// this page should be current: refetch anything older than MAX_AGE_H hours (default 1)
const MAX_AGE_MS = Number(process.env.MAX_AGE_H || 1) * 3600e3;
const cg = async (u) => {
  const f = cacheFile(u);
  if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs > MAX_AGE_MS) fs.unlinkSync(f);
  return (await get(u))?.json || null;
};

// 1. the coin
const tok = await cg(`/onchain/networks/solana/tokens/${MINT}?include=top_pools`);
const info = (await cg(`/onchain/networks/solana/tokens/${MINT}/info`))?.data?.attributes || {};
const a = tok.data.attributes;
const pool = tok.data.relationships.top_pools.data[0].id.replace("solana_", "");
const poolJ = await cg(`/onchain/networks/solana/pools/${pool}`);
const pa = poolJ?.data?.attributes || {};
const ohlcv = async (tf, q = "") => [...((await cg(`/onchain/networks/solana/pools/${pool}/ohlcv/${tf}?limit=1000&currency=usd&token=base${q}`))?.data?.attributes?.ohlcv_list || [])]
  .sort((x, y) => x[0] - y[0]).map(([t, o, h, l, c, v]) => [t, o, h, l, c, Math.round(v)]);
const day = await ohlcv("day");
const hour = await ohlcv("hour");
const holdersChart = (await cg(`/onchain/networks/solana/tokens/${MINT}/holders_chart?days=30`))?.data?.attributes?.token_holders_list || [];
const ath = day.reduce((m, c) => (c[2] > m.p ? { p: c[2], t: c[0] } : m), { p: 0, t: 0 });

// holder count: Jupiter (what printerlaunch.com uses) next to CoinGecko's
let jupHolders = null;
try { const j = JSON.parse(execFileSync("curl", ["-s", "-m", "20", `https://lite-api.jup.ag/tokens/v2/search?query=${MINT}`], { encoding: "utf8" })); jupHolders = (Array.isArray(j) ? j[0] : j)?.holderCount ?? null; } catch {}

// 2. the reward record (public, from printerlaunch.com, the same data printer.fyi shows)
let rs = null;
try { rs = JSON.parse(execFileSync("curl", ["-s", "-m", "30", "-A", "printer.fyi (read-only)", "https://printerlaunch.com/api/reward-status"], { encoding: "utf8", maxBuffer: 64 << 20 })); } catch {}
const lb = rs?.leaderboard?.wallets || [];
const earned = new Map(lb.map((w) => [w.wallet, { printer: units(w.printer), transfers: w.transferCount }]));
const stats = rs?.statistics || {};

// 3. who: reward earners, top traders, every wallet we can put a name on
const ids = read(path.join(SITE, "identities.json"), { identities: [] });
const people = Array.isArray(ids) ? ids : ids.identities || Object.values(ids);
const idByWallet = new Map();
for (const p of people) for (const w of p.wallets || []) if ((w.pct ?? w.match ?? 0) >= 50) idByWallet.set(w.wallet, { p, pct: w.pct ?? w.match });
const traders = (await cg(`/onchain/networks/solana/tokens/${MINT}/top_traders?traders=max`))?.data?.attributes?.traders || [];
const traderBy = new Map(traders.map((t) => [t.address, t]));
const candidates = new Set([...earned.keys(), ...traderBy.keys(), ...idByWallet.keys()]);
for (const o of OPS.keys()) candidates.delete(o);
console.log(`candidates ${candidates.size} (earners ${earned.size}, traders ${traderBy.size}, named wallets ${idByWallet.size})`);

// 4. what each one holds now (CoinGecko balances)
const held = new Map();
let n = 0;
for (const w of candidates) {
  const b = await cg(`/onchain/wallets/${w}/balances?networks=solana`);
  const row = (b?.data?.attributes?.balances || []).find((x) => x.address === MINT);
  const amt = row ? Number(row.balance) || 0 : 0;
  held.set(w, amt);
  if (++n % 100 === 0) console.log(`  balances ${n}/${candidates.size}`);
}

// 5. their $Printer trades, for the chart dots and "day one" / "diamond hands"
async function printerTrades(w) {
  const base = `/onchain/networks/solana/wallets/${w}/trades`;
  const out = [];
  let url = base;
  for (let i = 0; i < 4; i++) {
    const j = await cg(url);
    if (!j) break;
    for (const t of (j.data || []).map((x) => x.attributes)) {
      const buy = t.kind === "buy";
      const token = buy ? t.to_token_address : t.from_token_address;
      if (token !== MINT || SOLISH.has(token)) continue;
      out.push({ t: Math.floor(Date.parse(t.block_timestamp) / 1000), side: buy ? "buy" : "sell", usd: Math.round(Number(t.volume_in_usd) || 0), price: Number(buy ? t.price_to_in_usd : t.price_from_in_usd) || 0, tx: t.tx_hash });
    }
    const last = j.data?.[j.data.length - 1]?.attributes?.block_timestamp;
    if (!j.meta?.next_cursor || (last && Date.parse(last) < Date.parse("2026-09-20"))) break;
    url = base + "?cursor=" + encodeURIComponent(j.meta.next_cursor);
  }
  return out;
}

// 6. faces: pump.fun profile (picture, username, X), cached with the roster's pump.fun cache
const PUMP = process.env.PUMP !== "0";
async function pumpUser(w) {
  const f = path.join(PUMP_CACHE, `users_${w}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  if (!PUMP) return null;
  await sleep(2600);
  try {
    const out = execFileSync("curl", ["-s", "-m", "20", "-A", "Mozilla/5.0", "-w", "\n%{http_code}", `https://frontend-api-v3.pump.fun/users/${w}`], { encoding: "utf8" });
    const code = out.slice(out.lastIndexOf("\n") + 1);
    const body = out.slice(0, out.lastIndexOf("\n"));
    if (code === "404") { fs.writeFileSync(f, "null"); return null; }
    if (code !== "200") { if (body.includes("1015")) { console.log("  pump.fun rate limit, pausing 2 min"); await sleep(120_000); } return null; }
    const j = JSON.parse(body);
    fs.writeFileSync(f, JSON.stringify(j));
    return j;
  } catch { return null; }
}

const holders = [];
const marks = [];
let m = 0;
for (const w of candidates) {
  const amt = held.get(w) || 0;
  const tr = traderBy.get(w);
  const er = earned.get(w);
  const id = idByWallet.get(w);
  if (amt <= 0 && !tr && !er && !id) continue;
  if (amt <= 0 && !tr && !er) continue; // a named wallet that never touched $Printer
  const trades = await printerTrades(w);
  const u = await pumpUser(w);
  const p = id?.p;
  const firstBuy = trades.filter((t) => t.side === "buy").reduce((x, t) => Math.min(x, t.t), Infinity);
  const sells = trades.filter((t) => t.side === "sell").length + (Number(tr?.total_sell_count) || 0) * 0;
  const h = {
    wallet: w,
    held: Math.round(amt),
    earned: er ? Math.round(er.printer) : 0,
    payouts: er?.transfers || 0,
    bought: Math.round(Number(tr?.total_buy_usd) || trades.filter((t) => t.side === "buy").reduce((s, t) => s + t.usd, 0)),
    sold: Math.round(Number(tr?.total_sell_usd) || trades.filter((t) => t.side === "sell").reduce((s, t) => s + t.usd, 0)),
    realized: Math.round(Number(tr?.realized_pnl_usd) || 0),
    buys: Number(tr?.total_buy_count) || trades.filter((t) => t.side === "buy").length,
    sells: Number(tr?.total_sell_count) || sells,
    firstBuy: Number.isFinite(firstBuy) ? firstBuy : null,
    name: p?.names?.[0] || u?.username || null,
    x: p?.x || u?.x_username || null,
    pfp: p?.pfp || u?.profile_image || null,
    followers: p?.followers ?? u?.followers ?? null,
    kol: p && (p.callouts || (p.wallets || []).some((x) => (x.sources || []).some((s) => s === "kolscan" || s === "cabalspy"))) ? {
      key: p.x || p.key, match: id.pct, calls: p.callouts?.allTime?.calls ?? null, twoX: p.callouts?.allTime?.twoX ?? null,
      tail24h: p.callouts?.allTime?.tailPnl24h ?? null, wallets: (p.wallets || []).length, twin: p.twin?.name || null,
    } : null,
  };
  holders.push(h);
  for (const t of trades) marks.push({ ...t, wallet: w });
  if (++m % 50 === 0) console.log(`  holders ${m}`);
}

// 7. tags: one plain reason to be proud (or not)
const live = holders.filter((h) => h.held > 0).sort((x, y) => y.held - x.held);
const supply = Number(a.normalized_total_supply) || 1e9;
live.forEach((h, i) => { h.rank = i + 1; h.pct = h.held / supply * 100; });
const earliest = [...holders].filter((h) => h.firstBuy).sort((x, y) => x.firstBuy - y.firstBuy).slice(0, 25).map((h) => h.wallet);
for (const h of holders) {
  const t = [];
  if (h.held > 0 && h.sells === 0 && h.buys > 0) t.push("diamond hands");
  if (h.held >= NFT_NEED && h.earned > 0) t.push("earning hourly");
  if (h.earned > 0 && h.held === 0) t.push("sold the rewards");
  if (h.held === 0 && h.buys > 0) t.push("left");
  if (earliest.includes(h.wallet)) t.push("day one");
  if (h.rank && h.rank <= 10) t.push("top 10");
  if (h.kol) t.push("KOL");
  h.tags = t;
}

const out = {
  mint: MINT, pool, builtAt: new Date().toISOString(),
  coin: {
    name: a.name, symbol: a.symbol, image: a.image_url, price: Number(a.price_usd), fdv: Number(a.fdv_usd), liquidity: Number(a.total_reserve_in_usd),
    volume24: Number(a.volume_usd?.h24) || 0, change24: Number(pa.price_change_percentage?.h24) || 0, change7d: null,
    holders: Math.max(jupHolders || 0, info.holders?.count || 0) || null, holdersCg: info.holders?.count ?? null, holdersJup: jupHolders, distribution: info.holders?.distribution_percentage || null,
    launchedAt: day[0] ? new Date(day[0][0] * 1000).toISOString() : null, graduatedAt: a.launchpad_details?.completed_at || null,
    ath: ath.p, athAt: ath.t ? new Date(ath.t * 1000).toISOString() : null,
    tx24: pa.transactions?.h24 || null,
  },
  rewards: {
    printerPaid: units(stats.assetTotals?.[MINT]), wallets: stats.rewardWalletCount ?? lb.length, transfers: stats.rewardTransferCount ?? null,
    tokens: Object.entries(stats.assetTotals || {}).filter(([k, v]) => !k.startsWith("Muk") && BigInt(v) > 0n).length,
    nfts: rs?.health?.snapshot?.nfts ?? null, eligible: rs?.health?.snapshot?.holders ?? null, lastPaymentAt: stats.latestRewardPaymentAt ?? null,
  },
  holdersChart, candles: { day, hour },
  holders: holders.sort((x, y) => y.held - x.held || y.earned - x.earned),
  marks: marks.sort((x, y) => x.t - y.t),
};
fs.writeFileSync(path.join(SITE, "printer.json"), JSON.stringify(out));
console.log(`$Printer: ${live.length} holding of ${holders.length} wallets, ${marks.length} trades, ${holders.filter((h) => h.kol).length} KOLs, ${holders.filter((h) => h.pfp).length} with faces`);
