// Pull the KOL wallets' 2026 data from CoinGecko into data/raw (cached, resumable).
// Source: CG_BASE (default: the Long Tail Builder Kit's keyless proxy, dev only, rate limited).
// With a key: CG_BASE=https://pro-api.coingecko.com/api/v3 COINGECKO_API_KEY=... node data/pull.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
// the key lives in the project's .env (git-ignored), never in code
const ENV = path.join(HERE, "..", ".env");
if (fs.existsSync(ENV)) for (const line of fs.readFileSync(ENV, "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const RAW = path.join(HERE, "raw");
fs.mkdirSync(RAW, { recursive: true });
const KEY = process.env.COINGECKO_API_KEY || "";
const BASE = process.env.CG_BASE || (KEY ? "https://pro-api.coingecko.com/api/v3" : "https://faint-thicket-5vqq.here.now/api/cg");
export const HAS_KEY = !!KEY;
const TRADE_PAGES = +(process.env.TRADE_PAGES || 3);
const TRANSFER_PAGES = +(process.env.TRANSFER_PAGES || 10);
const GAP_MS = +(process.env.GAP_MS || (KEY ? 0 : 1500));

export const kols = fs
  .readFileSync(path.join(HERE, "kols-kolscan-monthly-20261210.txt"), "utf8")
  .split("\n")
  .filter((l) => /^\d+ /.test(l))
  .map((l) => {
    const [rank, name, address] = l.trim().split(/\s+/);
    return { rank: +rank, name, address };
  });

// The KOL boards: the 18 seed KOLs plus the biggest people in the KOL directory (by pump.fun followers), one wallet
// each (their callout wallet if it is publicly listed, else their best publicly listed wallet). Always includes the
// names in BOARD_ALWAYS. BOARD_N sets the size (default 100).
const BOARD_N = +(process.env.BOARD_N || 150);
const BOARD_ALWAYS = (process.env.BOARD_ALWAYS || "blknoiz06,cupseyy,muststopmurad,frankdegods,orangie,casino616,ga__ke,cented7").split(",");
const LISTED = ["kolscan", "cabalspy", "pump_profile", "self_post", "tracker_report"];
export const boardKols = (() => {
  const out = kols.map((k) => ({ ...k }));
  const have = new Set(out.map((k) => k.address));
  const IDS = path.join(HERE, "..", "site", "data", "identities.json");
  if (!fs.existsSync(IDS)) return out;
  const ids = JSON.parse(fs.readFileSync(IDS, "utf8")).identities;
  const pick = (i) => {
    const listed = i.wallets.filter((w) => w.match >= 60 && w.sources.some((s) => LISTED.includes(s)));
    return listed.find((w) => w.wallet === i.calloutWallet) || listed.sort((a, b) => b.match - a.match)[0] || null;
  };
  const seedPeople = new Set(ids.filter((i) => i.wallets.some((w) => have.has(w.wallet))).map((i) => i.key));
  const ranked = ids.filter((i) => !seedPeople.has(i.key)).sort((a, b) => (BOARD_ALWAYS.includes(b.x) - BOARD_ALWAYS.includes(a.x)) || (b.followers || 0) - (a.followers || 0));
  for (const i of ranked) {
    if (out.length >= BOARD_N && !BOARD_ALWAYS.includes(i.x)) continue;
    const w = pick(i);
    if (!w || have.has(w.wallet)) continue;
    have.add(w.wallet);
    out.push({ rank: 0, name: i.names[0] || i.username || "@" + i.x, address: w.wallet, x: i.x || null, pfp: i.pfp || i.pumpPfp || null, followers: i.followers || null });
  }
  return out;
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const cacheFile = (url) =>
  path.join(RAW, crypto.createHash("sha256").update(url).digest("hex").slice(0, 20) + ".json");

export async function get(url) {
  const file = cacheFile(url);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(GAP_MS);
    const res = await fetch(BASE + url, { headers: KEY ? { "x-cg-pro-api-key": KEY } : {} });
    if (res.status === 429) {
      console.log("  429, waiting 60 s");
      await sleep(60_000);
      continue;
    }
    if (!res.ok) {
      console.log("  ", res.status, url);
      return null;
    }
    const json = await res.json();
    fs.writeFileSync(file, JSON.stringify({ url, at: new Date().toISOString(), json }));
    return { url, json };
  }
  return null;
}

async function pages(urlBase, n) {
  let cursor = "";
  for (let i = 0; i < n; i++) {
    const url = urlBase + (cursor ? (urlBase.includes("?") ? "&" : "?") + "cursor=" + encodeURIComponent(cursor) : "");
    const r = await get(url);
    const next = r?.json?.meta?.next_cursor;
    if (!next) break;
    cursor = next;
  }
}

if (process.argv[1] && process.argv[1].endsWith("pull.mjs")) {
  const only = process.argv[2];
  console.log(`board: ${boardKols.length} KOLs`);
  for (const k of boardKols) {
    if (only && k.name !== only) continue;
    console.log(`#${k.rank} ${k.name}`);
    await get(`/onchain/wallets/${k.address}/pnl?networks=solana`);
    await get(`/onchain/wallets/${k.address}/balances?networks=solana`);
    await pages(`/onchain/networks/solana/wallets/${k.address}/trades`, TRADE_PAGES);
    await pages(`/onchain/networks/solana/wallets/${k.address}/transfers`, TRANSFER_PAGES);
  }
  console.log("done");
}
