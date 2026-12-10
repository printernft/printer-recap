// The coin desk: one file per KOL coin with candles, every KOL trade, trades of possible side
// wallets (transfer links and hidden-wallet scores), and the coin's top wallets with labels.
// node data/coindetail.mjs   writes site/data/coin/<address>.json
import fs from "node:fs";
import path from "node:path";
import { kols, get as cg, cacheFile } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const SITE = path.join(HERE, "..", "site", "data");
const OUT = path.join(SITE, "coin");
fs.mkdirSync(OUT, { recursive: true });
const load = (f) => (fs.existsSync(path.join(SITE, f)) ? JSON.parse(fs.readFileSync(path.join(SITE, f), "utf8")) : null);
const coins = load("coins.json")?.coins || [];
const hidden = load("hidden.json")?.kols || [];
const graph = load("graph.json") || { nodes: [], links: [] };
const kolRecaps = load("kols.json")?.recaps || [];
const profiles = fs.existsSync(path.join(HERE, "profiles.json")) ? JSON.parse(fs.readFileSync(path.join(HERE, "profiles.json"), "utf8")) : {};
const readCached = (u) => { const f = cacheFile(u); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).json : null; };
const json = async (u) => readCached(u) || (await cg(u))?.json || null;
function cachedTrades(addr, maxPages = 30) {
  const base = `/onchain/networks/solana/wallets/${addr}/trades`;
  const out = [];
  let url = base;
  for (let i = 0; i < maxPages; i++) {
    const j = readCached(url);
    if (!j) break;
    out.push(...(j.data || []).map((t) => t.attributes));
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = base + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}

// every wallet we can put a name or a link on
const label = new Map(); // address -> { kind, name, of, score, pfp, x }
for (const k of kols) {
  const p = profiles[k.address];
  label.set(k.address, { kind: "kol", name: k.name, pfp: p?.pfp || null, x: p?.x || null });
}
for (const l of graph.links) {
  const kol = kols.find((k) => k.address === l.source);
  if (kol && !label.has(l.target)) label.set(l.target, { kind: "linked", name: "Possible side wallet", of: kol.name, how: `${l.n} SOL/USDC transfers both ways`, score: null });
}
for (const h of hidden) for (const c of h.candidates) {
  if (c.score < 0.5 || c.otherKol) continue;
  const prev = label.get(c.address);
  if (prev?.kind === "kol") continue;
  const how = [c.features.sameBlock ? "buys in the same block" : null, c.directTransfers ? "direct transfers" : c.sharedFunder ? "same funding wallet" : null, `${Math.round(c.features.exclusivity * 100)}% of its coins are ${h.name}'s`].filter(Boolean).join(", ");
  if (!prev || (prev.score ?? 0) < c.score) label.set(c.address, { kind: "hidden", name: "Possible side wallet", of: h.name, score: c.score, how });
}

const SOLISH = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"]);
for (const c of coins) {
  if (!c.pool) continue;
  const candlesJ = await json(`/onchain/networks/solana/pools/${c.pool}/ohlcv/minute?aggregate=5&limit=1000&currency=usd`);
  const candles = [...(candlesJ?.data?.attributes?.ohlcv_list || [])].sort((a, b) => a[0] - b[0]).map(([t, o, h, l, cl, v]) => [t, o, h, l, cl, Math.round(v)]);
  const topJ = await json(`/onchain/networks/solana/tokens/${c.address}/top_traders`);
  // trades on this coin by every labelled wallet whose trades we have
  const marks = [];
  for (const [addr, lab] of label) {
    for (const t of cachedTrades(addr)) {
      const buy = t.kind === "buy";
      const token = buy ? t.to_token_address : t.from_token_address;
      if (token !== c.address || SOLISH.has(token)) continue;
      marks.push({ t: Math.floor(Date.parse(t.block_timestamp) / 1000), side: buy ? "buy" : "sell", usd: Math.round(Number(t.volume_in_usd) || 0), price: Number(buy ? t.price_to_in_usd : t.price_from_in_usd) || 0, tx: t.tx_hash, block: t.block_number, wallet: addr, kind: lab.kind, name: lab.kind === "kol" ? lab.name : `${lab.of}'s possible side wallet`, of: lab.of || null, score: lab.score ?? null });
    }
  }
  marks.sort((a, b) => a.t - b.t);
  // same-block buys between a KOL and anyone else we can see
  const byBlock = new Map();
  for (const m of marks) if (m.side === "buy") (byBlock.get(m.block) || byBlock.set(m.block, []).get(m.block)).push(m);
  const sameBlock = [...byBlock.values()].filter((g) => g.length > 1 && g.some((m) => m.kind === "kol") && new Set(g.map((m) => m.wallet)).size > 1).map((g) => ({ block: g[0].block, t: g[0].t, wallets: [...new Set(g.map((m) => m.wallet))] }));
  const traders = (topJ?.data?.attributes?.traders || []).slice(0, 40).map((t) => {
    const lab = label.get(t.address) || null;
    return {
      address: t.address,
      label: lab ? { kind: lab.kind, name: lab.name, of: lab.of || null, score: lab.score ?? null, how: lab.how || null, pfp: lab.pfp || null, x: lab.x || null } : null,
      pump: profiles[t.address]?.username ? { username: profiles[t.address].username, pfp: profiles[t.address].pfp } : null,
      realized: Math.round(Number(t.realized_pnl_usd) || 0),
      unrealized: Math.round(Number(t.unrealized_pnl_usd) || 0),
      boughtUsd: Math.round(Number(t.total_buy_usd) || 0),
      soldUsd: Math.round(Number(t.total_sell_usd) || 0),
      buys: Number(t.total_buy_count) || 0,
      sells: Number(t.total_sell_count) || 0,
      avgBuy: Number(t.average_buy_price_usd) || 0,
      avgSell: Number(t.average_sell_price_usd) || 0,
      holding: Number(t.token_balance) > 0,
    };
  });
  const detail = {
    address: c.address, symbol: c.symbol, name: c.name, image: c.image, pool: c.pool, price: c.price, peak: c.peak, peakAt: c.peakAt, fromPeak: c.fromPeak,
    liquidity: c.liquidity, fdv: c.fdv, kolCount: c.kolCount, firstIn: c.firstIn, firstOut: c.firstOut, boughtAfterFirstOut: c.boughtAfterFirstOut,
    candles, marks, sameBlock, traders,
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUT, `${c.address}.json`), JSON.stringify(detail));
  console.log(`$${c.symbol.padEnd(10)} candles ${String(candles.length).padStart(4)} marks ${String(marks.length).padStart(3)} (${marks.filter((m) => m.kind !== "kol").length} side) traders ${traders.length} labelled ${traders.filter((t) => t.label).length} same-block groups ${sameBlock.length}`);
}
