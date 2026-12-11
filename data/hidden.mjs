// Hidden-wallet finder: wallets that never move money with a KOL but trade like they share a brain.
// For each KOL: take the coins they bought, list each coin's top traders, keep wallets that keep
// showing up, then score them on behaviour (same coins, bought just before the KOL, sold right after,
// same block, funding links) minus a penalty for obvious sniper bots. Output: a link score 0..1 with
// every piece of evidence. An estimate, not proof.
// node data/hidden.mjs [kolName ...]      writes site/data/hidden.json (merges with what is there)
import fs from "node:fs";
import path from "node:path";
import { kols as seedKols, get as cg, cacheFile, HAS_KEY } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const OUT = path.join(HERE, "..", "site", "data", "hidden.json");
const COINS_PER_KOL = +(process.env.COINS_PER_KOL || 15);
const CANDIDATES = +(process.env.CANDIDATES || 10);
const MIN_SHARED = +(process.env.MIN_SHARED || 3);
const SKIP = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB"]);
const json = async (u) => (await cg(u))?.json ?? null;

// Every KOL: each person's best-matched wallet from the Every KOL directory (75%+), plus the seed list.
const IDS = path.join(HERE, "..", "site", "data", "identities.json");
const kols = [...seedKols];
if (fs.existsSync(IDS)) {
  const seen = new Set(kols.map((k) => k.address));
  for (const id of JSON.parse(fs.readFileSync(IDS, "utf8")).identities) {
    // every wallet the person is publicly listed with (their pump.fun profile, Kolscan, CabalSpy), not just the first:
    // a KOL's main trading wallet is often not the one on their profile
    const listed = id.wallets.filter((x) => x.match >= 60 && !x.sources.every((s) => s === "trading_behaviour" || s === "money_link"));
    const base = id.names[0] || id.username || (id.x ? "@" + id.x : null);
    listed.forEach((w, i) => {
      if (seen.has(w.wallet)) return;
      seen.add(w.wallet);
      kols.push({ rank: 0, name: i === 0 && base ? base : `${base || "KOL"} · ${w.wallet.slice(0, 4)}`, address: w.wallet, x: id.x });
    });
  }
}
const ALL_KOL_WALLETS = new Map(kols.map((k) => [k.address, k.name]));
const readCached = (u) => { const f = cacheFile(u); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).json : null; };
async function walletTrades(addr, pages) {
  const base = `/onchain/networks/solana/wallets/${addr}/trades`;
  const out = [];
  let url = base;
  for (let i = 0; i < pages; i++) {
    const j = readCached(url) || (await json(url));
    if (!j) break;
    out.push(...(j.data || []).map((t) => t.attributes).filter((t) => !t.is_anomalous));
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = base + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}
async function walletTransfers(addr, pages) {
  const base = `/onchain/networks/solana/wallets/${addr}/transfers`;
  const out = [];
  let url = base;
  for (let i = 0; i < pages; i++) {
    const j = readCached(url) || (await json(url));
    if (!j) break;
    out.push(...(j.data || []).map((t) => t.attributes));
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = base + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}
// per coin: first buy, first sell, block numbers, sizes
function positions(trades) {
  const m = new Map();
  for (const t of trades) {
    const buy = t.kind === "buy";
    const token = buy ? t.to_token_address : t.from_token_address;
    if (SKIP.has(token)) continue;
    const p = m.get(token) || { token, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0, firstBuy: null, firstBuyBlock: 0, firstBuyTx: null, firstSell: null, firstSellTx: null };
    const usd = Number(t.volume_in_usd) || 0;
    if (buy) {
      p.buys++; p.buyUsd += usd;
      if (!p.firstBuy || t.block_timestamp < p.firstBuy) { p.firstBuy = t.block_timestamp; p.firstBuyBlock = t.block_number; p.firstBuyTx = t.tx_hash; }
    } else {
      p.sells++; p.sellUsd += usd;
      if (!p.firstSell || t.block_timestamp < p.firstSell) { p.firstSell = t.block_timestamp; p.firstSellTx = t.tx_hash; }
    }
    m.set(token, p);
  }
  return m;
}
const sig = (z) => 1 / (1 + Math.exp(-z));
const secs = (a, b) => (Date.parse(a) - Date.parse(b)) / 1000;

async function scanKol(k) {
  console.log(`\n# ${k.name}`);
  const kTrades = await walletTrades(k.address, 10);
  const kPos = positions(kTrades);
  const window = { first: kTrades.at(-1)?.block_timestamp, last: kTrades[0]?.block_timestamp };
  const coins = [...kPos.values()].filter((p) => p.buys > 0).sort((a, b) => b.buyUsd - a.buyUsd).slice(0, COINS_PER_KOL);
  console.log(`  ${kPos.size} coins in window, checking top ${coins.length}`);
  const otherKols = ALL_KOL_WALLETS;
  const seen = new Map(); // wallet -> { coins: Set, pnl }
  for (const c of coins) {
    const j = await json(`/onchain/networks/solana/tokens/${c.token}/top_traders`);
    for (const t of j?.data?.attributes?.traders || []) {
      if (t.address === k.address) continue;
      const s = seen.get(t.address) || { address: t.address, coins: new Set(), realized: 0 };
      s.coins.add(c.token);
      s.realized += Number(t.realized_pnl_usd) || 0;
      seen.set(t.address, s);
    }
  }
  const pool = [...seen.values()].filter((s) => s.coins.size >= MIN_SHARED).sort((a, b) => b.coins.size - a.coins.size || b.realized - a.realized).slice(0, CANDIDATES);
  console.log(`  ${seen.size} traders seen, ${pool.length} keep showing up (${MIN_SHARED}+ of the coins)`);
  // KOL's own money movers (for funding links)
  const kTransfers = await walletTransfers(k.address, 12);
  const kPeers = new Map();
  for (const r of kTransfers) {
    const other = r.direction === "in" ? r.from_address : r.to_address;
    if (!/^(SOL|USDC|WSOL)$/i.test(r.symbol || "")) continue;
    kPeers.set(other, (kPeers.get(other) || 0) + 1);
  }
  const out = [];
  for (const s of pool) {
    const cTrades = await walletTrades(s.address, 2);
    const cPos = positions(cTrades);
    const cTransfers = await walletTransfers(s.address, 1);
    const hours = cTrades.length > 1 ? Math.max(1, secs(cTrades[0].block_timestamp, cTrades.at(-1).block_timestamp) / 3600) : 1;
    // every coin both wallets traded in the window, not only the ones we listed traders for
    const shared = [...cPos.keys()].filter((t) => kPos.has(t)).map((token) => ({ token }));
    let lead = 0, dump = 0, sameBlock = 0, follow = 0;
    const ev = [];
    for (const c of shared) {
      const kp = kPos.get(c.token), cp = cPos.get(c.token);
      if (!cp || !kp.firstBuy) continue;
      const e = { token: c.token, kolBuy: kp.firstBuy, kolBuyTx: kp.firstBuyTx, kolSell: kp.firstSell, kolSellTx: kp.firstSellTx, buy: cp.firstBuy, buyTx: cp.firstBuyTx, sell: cp.firstSell, sellTx: cp.firstSellTx, buyUsd: Math.round(cp.buyUsd), sellUsd: Math.round(cp.sellUsd) };
      if (cp.firstBuy) {
        const d = secs(kp.firstBuy, cp.firstBuy); // > 0: candidate bought first
        e.boughtBeforeSec = Math.round(d);
        if (d >= 0 && d <= 900) lead++;
        if (d < 0 && d >= -120) follow++; // bought within 2 minutes after the KOL: copy-trade bot pattern
        if (cp.firstBuyBlock && Math.abs(cp.firstBuyBlock - kp.firstBuyBlock) <= 1) { sameBlock++; e.sameBlock = true; }
      }
      if (cp.firstSell) {
        const d = secs(cp.firstSell, kp.firstBuy); // sold after the KOL bought (or called)
        e.soldAfterKolBuySec = Math.round(d);
        if (d >= 0 && d <= 1800) dump++;
      }
      ev.push(e);
    }
    const timed = Math.max(1, ev.length);
    const cCoins = [...cPos.keys()];
    const exclusivity = cCoins.length ? cCoins.filter((t) => kPos.has(t)).length / cCoins.length : 0;
    const direct = kPeers.get(s.address) || 0;
    const cFunders = new Set(cTransfers.filter((r) => r.direction === "in" && /^(SOL|USDC|WSOL)$/i.test(r.symbol || "")).map((r) => r.from_address));
    const sharedFunder = [...cFunders].find((f) => kPeers.has(f) && f !== k.address) || null;
    const isKol = otherKols.has(s.address) ? otherKols.get(s.address) : null;
    const bot = cTrades.length / hours > 60 || cCoins.length > 250 ? 1 : 0;
    const f = {
      coverage: s.coins.size / coins.length,
      exclusivity,
      lead: lead / timed,
      dump: dump / timed,
      sameBlock: sameBlock > 0 ? 1 : 0,
      funding: direct ? 1 : sharedFunder ? 0.6 : 0,
      bot,
      follow: follow / timed,
      otherKol: isKol ? 1 : 0,
    };
    const z = -5.2 + 2.6 * f.coverage + 3.4 * f.exclusivity + 2.0 * f.lead + 1.4 * f.dump + 2.2 * f.sameBlock + 3.2 * f.funding - 3.2 * f.bot - 4 * f.otherKol - (f.funding ? 0 : 2.4 * f.follow);
    const score = sig(z);
    out.push({
      address: s.address, score: Math.round(score * 100) / 100, features: Object.fromEntries(Object.entries(f).map(([a, b]) => [a, Math.round(b * 100) / 100])),
      sharedCoins: s.coins.size, coinsChecked: coins.length, candidateCoins: cCoins.length, tradesPerHour: Math.round((cTrades.length / hours) * 10) / 10,
      directTransfers: direct, sharedFunder, otherKol: isKol, realizedOnShared: Math.round(s.realized), evidence: ev,
    });
    console.log(`  ${s.address.slice(0, 6)} score ${(score * 100).toFixed(0)}%  shared ${s.coins.size}/${coins.length} excl ${(exclusivity * 100).toFixed(0)}% shared ${shared.length} lead ${lead} follow ${follow} dump ${dump} block ${sameBlock} fund ${direct ? "direct" : sharedFunder ? "shared" : "-"}${bot ? " BOT" : ""}${isKol ? " KOL:" + isKol : ""}`);
  }
  return { name: k.name, address: k.address, window, coinsChecked: coins.length, candidates: out.sort((a, b) => b.score - a.score) };
}

const want = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const ALL = process.argv.includes("--all");
const POOL = +(process.env.POOL || (HAS_KEY ? 6 : 1));
const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { kols: [] };
const byName = new Map(prev.kols.map((x) => [x.name, x]));
const todo = kols.filter((k) => (ALL ? true : want.length ? want.includes(k.name) : true) && !(ALL && process.argv.includes("--skip-done") && byName.has(k.name)));
console.log(`scanning ${todo.length} KOLs, ${POOL} at a time, ${HAS_KEY ? "CoinGecko pro key" : "keyless proxy"}`);
const write = () => fs.writeFileSync(OUT, JSON.stringify({ meta: { builtAt: new Date().toISOString(), kols: byName.size, method: "top traders of the KOL's coins, scored on shared coins, exclusivity, buying just before, selling right after, same block, funding; minus bots, copy-trade bots and other KOLs" }, kols: [...byName.values()] }, null, 1));
let next = 0, done = 0;
await Promise.all(Array.from({ length: POOL }, async () => {
  while (next < todo.length) {
    const k = todo[next++];
    try { byName.set(k.name, await scanKol(k)); } catch (e) { console.log(`  ${k.name} failed: ${e.message}`); }
    if (++done % 10 === 0) { write(); console.log(`== ${done}/${todo.length}`); }
  }
}));
write();

