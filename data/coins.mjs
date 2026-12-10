// Coins the KOLs piled into, and how they ended. From the KOLs' own trades (CoinGecko), plus
// CoinGecko token data (price, liquidity, launchpad) and hourly candles for the peak.
// Writes site/data/coins.json. Facts only: who bought, who sold, when, and where the price is now.
import fs from "node:fs";
import path from "node:path";
import { kols, cacheFile } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const OUT = path.join(HERE, "..", "site", "data", "coins.json");
const BASE = process.env.CG_BASE || "https://faint-thicket-5vqq.here.now/api/cg";
const KEY = process.env.COINGECKO_API_KEY || "";
const MIN_KOLS = +(process.env.MIN_KOLS || 3);
const TOP = +(process.env.TOP || 30);
const SKIP = new Set([
  "So11111111111111111111111111111111111111112", "11111111111111111111111111111111",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (url) => { const f = cacheFile(url); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).json : null; };
async function get(url) {
  const f = cacheFile(url);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8")).json;
  for (let i = 0; i < 5; i++) {
    await sleep(1200);
    const res = await fetch(BASE + url, { headers: KEY ? { "x-cg-pro-api-key": KEY } : {} });
    if (res.status === 429) { console.log("  429, waiting"); await sleep(60_000); continue; }
    if (!res.ok) { console.log("  ", res.status, url.slice(0, 90)); return null; }
    const json = await res.json();
    fs.writeFileSync(f, JSON.stringify({ url, at: new Date().toISOString(), json }));
    return json;
  }
  return null;
}
function tradePages(addr) {
  const base = `/onchain/networks/solana/wallets/${addr}/trades`;
  const out = [];
  let url = base;
  for (let i = 0; i < 30; i++) {
    const j = read(url);
    if (!j) break;
    out.push(...(j.data || []).map((t) => t.attributes));
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = base + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}

// 1. every KOL's position per coin, from their trades
const coins = new Map();
const windows = [];
for (const k of kols) {
  const trades = tradePages(k.address).filter((t) => !t.is_anomalous);
  if (!trades.length) continue;
  windows.push({ name: k.name, first: trades.at(-1).block_timestamp, last: trades[0].block_timestamp, n: trades.length });
  for (const t of trades) {
    const buy = t.kind === "buy";
    const token = buy ? t.to_token_address : t.from_token_address;
    if (SKIP.has(token)) continue;
    const usd = Number(t.volume_in_usd) || 0;
    const price = Number(buy ? t.price_to_in_usd : t.price_from_in_usd) || 0;
    const c = coins.get(token) || { address: token, kols: new Map() };
    const p = c.kols.get(k.address) || { name: k.name, address: k.address, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0, firstBuy: null, firstBuyPrice: 0, firstSell: null, lastSell: null, firstBuyTx: null, firstSellTx: null };
    if (buy) {
      p.buys++; p.buyUsd += usd;
      if (!p.firstBuy || t.block_timestamp < p.firstBuy) { p.firstBuy = t.block_timestamp; p.firstBuyPrice = price; p.firstBuyTx = t.tx_hash; }
    } else {
      p.sells++; p.sellUsd += usd;
      if (!p.firstSell || t.block_timestamp < p.firstSell) { p.firstSell = t.block_timestamp; p.firstSellTx = t.tx_hash; }
      if (!p.lastSell || t.block_timestamp > p.lastSell) p.lastSell = t.block_timestamp;
    }
    c.kols.set(k.address, p);
    coins.set(token, c);
  }
}
const shared = [...coins.values()]
  .map((c) => ({ ...c, buyers: [...c.kols.values()].filter((p) => p.buys > 0) }))
  .filter((c) => c.buyers.length >= MIN_KOLS)
  .sort((a, b) => b.buyers.length - a.buyers.length || b.buyers.reduce((s, p) => s + p.buyUsd, 0) - a.buyers.reduce((s, p) => s + p.buyUsd, 0))
  .slice(0, TOP * 3);
console.log(`coins traded by ${MIN_KOLS}+ KOLs: ${shared.length}`);

// 2. CoinGecko token data, 30 per call (for more candidates than we keep, so big caps can be dropped)
const info = new Map();
for (let i = 0; i < shared.length; i += 30) {
  const ids = shared.slice(i, i + 30).map((c) => c.address).join(",");
  const j = await get(`/onchain/networks/solana/tokens/multi/${ids}`);
  for (const d of j?.data || []) info.set(d.attributes.address, { ...d.attributes, top_pools: (d.relationships?.top_pools?.data || []).map((x) => x.id.replace(/^solana_/, "")) });
}

const BLOCK = new RegExp(["n[i1!]gg", "f[a@]gg?[o0]t", "r[e3]t[a@]rd", "k[i1]ke", "ch[i1]nk", "sp[i1]c", "tr[a@]nn"].join("|"), "i");
// Memecoins only: no tokenized stocks, wrapped majors or anything worth $100M+.
const MAJOR = /^(W?BTC|CBBTC|ZBTC|W?ETH|LTC|XRP|BNB|DOGE|JUP|JTO|PYTH|RAY|JLP|M?SOL|JITOSOL|BSOL|INF|USD.*|EURC|HYPE|ZEC|TRUMP|PENGU|FARTCOIN|BONK|WIF)$/i;
const memes = shared.filter((c) => {
  const a = info.get(c.address);
  if (!a) return false;
  const sym = String(a.symbol || "");
  if (MAJOR.test(sym.replace(/^\$+/, ""))) return false;
  if (/xstock|tokenized|prestock/i.test(a.name || "") || /x$/.test(sym) && /stock/i.test(a.name || "")) return false;
  const fdv = Number(a.fdv_usd) || 0;
  // pump.fun launches only, and never a coin whose name carries a slur (it would be printed on a card)
  if (!a.launchpad_details) return false;
  if (BLOCK.test(`${a.name} ${sym}`)) return false;
  return fdv > 0 && fdv < 100e6;
}).slice(0, TOP);
shared.length = 0;
shared.push(...memes);
console.log(`memecoins kept: ${shared.length}`);

// 3. peak from hourly candles of the token's top pool
for (const c of shared) {
  const a = info.get(c.address) || {};
  const pool = a.top_pools?.[0] || null;
  c.pool = pool;
  let peak = 0, peakAt = null, spark = [];
  if (pool) {
    const j = await get(`/onchain/networks/solana/pools/${pool}/ohlcv/hour?limit=1000&currency=usd`);
    const list = [...(j?.data?.attributes?.ohlcv_list || [])].sort((a, b) => a[0] - b[0]);
    for (const [ts, , high] of list) if (high > peak) { peak = high; peakAt = new Date(ts * 1000).toISOString(); }
    // the price line for the card: from a little before the first KOL buy to now, about 48 points
    const t0 = Date.parse(c.buyers.map((p) => p.firstBuy).sort()[0]) / 1000 - 6 * 3600;
    const tail = list.filter((r) => r[0] >= t0);
    const step = Math.max(1, Math.ceil(tail.length / 48));
    spark = tail.filter((_, i) => i % step === 0 || i === tail.length - 1).map((r) => [r[0], r[4]]);
  }
  c.token = {
    symbol: String(a.symbol || "?").replace(/^\$+/, ""),
    name: a.name || "",
    image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
    price: Number(a.price_usd) || 0,
    fdv: Number(a.fdv_usd) || 0,
    liquidity: Number(a.total_reserve_in_usd) || 0,
    launchpad: a.launchpad_details || null,
    peak,
    peakAt,
    spark,
  };
}

// 4. the facts per coin
const out = shared.map((c) => {
  const t = c.token;
  const buyers = c.buyers.sort((a, b) => a.firstBuy.localeCompare(b.firstBuy));
  // Fair order: only rank KOLs whose trade history already covered the coin's first KOL buy.
  const start = buyers[0].firstBuy;
  const watched = new Set(windows.filter((w) => w.first <= start).map((w) => w.name));
  const ranked = buyers.filter((p) => watched.has(p.name));
  const sellers = [...c.kols.values()].filter((p) => p.sells > 0 && p.buys > 0 && watched.has(p.name)).sort((a, b) => a.firstSell.localeCompare(b.firstSell));
  const firstOut = sellers[0] || null;
  // KOLs who bought after the first KOL had already started selling
  const boughtAfterFirstOut = firstOut ? ranked.filter((p) => p.address !== firstOut.address && p.firstBuy > firstOut.firstSell).map((p) => p.name) : [];
  const fromPeak = t.peak > 0 && t.price > 0 ? t.price / t.peak - 1 : null;
  const dead = t.liquidity < 1000 || (fromPeak !== null && fromPeak <= -0.9);
  return {
    address: c.address,
    ...t,
    fromPeak,
    dead,
    kolCount: buyers.length,
    buyUsd: buyers.reduce((s, p) => s + p.buyUsd, 0),
    sellUsd: sellers.reduce((s, p) => s + p.sellUsd, 0),
    firstIn: ranked[0] ? { name: ranked[0].name, address: ranked[0].address, at: ranked[0].firstBuy, price: ranked[0].firstBuyPrice, tx: ranked[0].firstBuyTx } : null,
    rankedCount: ranked.length,
    pool: c.pool,
    firstOut: firstOut ? { name: firstOut.name, address: firstOut.address, at: firstOut.firstSell, tx: firstOut.firstSellTx } : null,
    boughtAfterFirstOut,
    kols: buyers.map((p) => ({ name: p.name, address: p.address, firstBuy: p.firstBuy, firstBuyPrice: p.firstBuyPrice, buyUsd: Math.round(p.buyUsd), sellUsd: Math.round(p.sellUsd), firstSell: p.firstSell, firstBuyTx: p.firstBuyTx, firstSellTx: p.firstSellTx, net: Math.round(p.sellUsd - p.buyUsd) })),
  };
});

// 5. headline numbers and the "first out" table
const withPeak = out.filter((c) => c.fromPeak !== null);
const down90 = out.filter((c) => c.dead).length;
const firstOutCount = {};
for (const c of out) if (c.firstOut && c.boughtAfterFirstOut.length) firstOutCount[c.firstOut.name] = (firstOutCount[c.firstOut.name] || 0) + 1;
const summary = {
  coins: out.length,
  down90,
  medianFromPeak: withPeak.length ? withPeak.map((c) => c.fromPeak).sort((a, b) => a - b)[Math.floor(withPeak.length / 2)] : null,
  kolBuyUsd: Math.round(out.reduce((s, c) => s + c.buyUsd, 0)),
  kolSellUsd: Math.round(out.reduce((s, c) => s + c.sellUsd, 0)),
  firstOut: Object.entries(firstOutCount).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
  windows,
};
fs.writeFileSync(OUT, JSON.stringify({ meta: { builtAt: new Date().toISOString(), minKols: MIN_KOLS, source: "CoinGecko API: KOL trades, tokens/multi, pool hourly OHLCV" }, summary, coins: out }, null, 1));
console.log(JSON.stringify({ ...summary, windows: undefined }, null, 1));
for (const c of out.slice(0, 15)) console.log(`${String(c.kolCount).padStart(2)} KOLs $${c.symbol.padEnd(10)} now ${c.fromPeak === null ? "?" : Math.round(c.fromPeak * 100) + "%"} from peak, liq $${Math.round(c.liquidity)} first in ${c.firstIn?.name} first out ${c.firstOut?.name} bought after first out: ${c.boughtAfterFirstOut.join(", ")}`);
