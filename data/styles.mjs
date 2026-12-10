// Trading style and KOL twin for every scanned KOL, from the trades the hidden-wallet scan already cached.
// Style: coins per day, typical trade size, trades per hour, fastest flip, share of quick flips, typical
// hold time, buy/sell balance. Each feature is ranked across all KOLs (0..1), then the twin is the nearest
// KOL by distance. Writes site/data/styles.json.
import fs from "node:fs";
import path from "node:path";
import { cacheFile } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const SITE = path.join(HERE, "..", "site", "data");
const read = (u) => { const f = cacheFile(u); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).json : null; };
function trades(addr) {
  const base = `/onchain/networks/solana/wallets/${addr}/trades`;
  const out = [];
  let url = base;
  for (let i = 0; i < 30; i++) {
    const j = read(url);
    if (!j) break;
    out.push(...(j.data || []).map((t) => t.attributes).filter((t) => !t.is_anomalous));
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = base + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

const hidden = JSON.parse(fs.readFileSync(path.join(SITE, "hidden.json"), "utf8")).kols;
const rows = [];
for (const k of hidden) {
  const t = trades(k.address).sort((a, b) => a.block_timestamp.localeCompare(b.block_timestamp));
  if (t.length < 20) continue;
  const hours = Math.max(1, (Date.parse(t.at(-1).block_timestamp) - Date.parse(t[0].block_timestamp)) / 3.6e6);
  const coins = new Set();
  const open = new Map();
  const holds = [];
  let buys = 0, sells = 0;
  for (const x of t) {
    const buy = x.kind === "buy";
    const token = buy ? x.to_token_address : x.from_token_address;
    coins.add(token);
    if (buy) { buys++; if (!open.has(token)) open.set(token, Date.parse(x.block_timestamp)); }
    else { sells++; if (open.has(token)) { holds.push((Date.parse(x.block_timestamp) - open.get(token)) / 1000); open.delete(token); } }
  }
  rows.push({
    name: k.name, address: k.address,
    raw: {
      coinsPerDay: (coins.size / hours) * 24,
      tradeUsd: median(t.map((x) => Number(x.volume_in_usd) || 0).filter((v) => v > 0)),
      tradesPerHour: t.length / hours,
      fastest: holds.length ? Math.min(...holds) : 86400,
      quickShare: holds.length ? holds.filter((h) => h <= 300).length / holds.length : 0,
      holdMedian: median(holds) || 86400,
      buyShare: buys / Math.max(1, buys + sells),
    },
  });
}
// rank-normalise each feature across all KOLs, so no single scale dominates
const keys = Object.keys(rows[0]?.raw || {});
for (const key of keys) {
  const sorted = rows.map((r) => r.raw[key]).sort((a, b) => a - b);
  for (const r of rows) (r.v ||= {})[key] = sorted.length > 1 ? sorted.indexOf(r.raw[key]) / (sorted.length - 1) : 0.5;
}
const dist = (a, b) => Math.sqrt(keys.reduce((s, k) => s + (a.v[k] - b.v[k]) ** 2, 0) / keys.length);
for (const r of rows) {
  let best = null;
  for (const o of rows) if (o !== r) { const d = dist(r, o); if (!best || d < best.d) best = { d, o }; }
  if (best) r.twin = { name: best.o.name, address: best.o.address, score: Math.round((1 - best.d) * 100) };
}
fs.writeFileSync(path.join(SITE, "styles.json"), JSON.stringify({ builtAt: new Date().toISOString(), kols: rows.map(({ name, address, raw, twin }) => ({ name, address, raw, twin })) }));
console.log(`styles ${rows.length}`);
for (const r of rows.slice(0, 8)) console.log(`  ${r.name.padEnd(14)} twin ${r.twin?.name} ${r.twin?.score}%`);
