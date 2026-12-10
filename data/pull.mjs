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
const TRADE_PAGES = +(process.env.TRADE_PAGES || 2);
const TRANSFER_PAGES = +(process.env.TRANSFER_PAGES || 4);
const GAP_MS = +(process.env.GAP_MS || (KEY ? 0 : 1500));

export const kols = fs
  .readFileSync(path.join(HERE, "kols-kolscan-monthly-20261210.txt"), "utf8")
  .split("\n")
  .filter((l) => /^\d+ /.test(l))
  .map((l) => {
    const [rank, name, address] = l.trim().split(/\s+/);
    return { rank: +rank, name, address };
  });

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
  for (const k of kols) {
    if (only && k.name !== only) continue;
    console.log(`#${k.rank} ${k.name}`);
    await get(`/onchain/wallets/${k.address}/pnl?networks=solana`);
    await get(`/onchain/wallets/${k.address}/balances?networks=solana`);
    await pages(`/onchain/networks/solana/wallets/${k.address}/trades`, TRADE_PAGES);
    await pages(`/onchain/networks/solana/wallets/${k.address}/transfers`, TRANSFER_PAGES);
  }
  console.log("done");
}
