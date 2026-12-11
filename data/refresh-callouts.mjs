// Refresh pump.fun callout stats for every wallet that has callouts, busiest KOLs first.
// Faster than a full roster pass: one call per wallet, nothing else.
// MAX_AGE_H=1 node data/refresh-callouts.mjs   then: node data/crossref.mjs && node data/build.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "roster");
const CACHE = path.join(DIR, "pump-cache");
const B = "https://frontend-api-v3.pump.fun";
const MAX_AGE_H = Number(process.env.MAX_AGE_H || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let gap = 2500, backoff = 0;

async function fetchStats(wallet) {
  const f = path.join(CACHE, `users_${wallet}_callout_stats.json`);
  if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < MAX_AGE_H * 3600e3) return JSON.parse(fs.readFileSync(f, "utf8"));
  await sleep(gap);
  let out = "";
  try { out = execFileSync("curl", ["-s", "-m", "20", "-A", "Mozilla/5.0", "-w", "\n%{http_code}", `${B}/users/${wallet}/callout-stats`], { encoding: "utf8" }); } catch { return null; }
  const code = out.slice(out.lastIndexOf("\n") + 1), text = out.slice(0, out.lastIndexOf("\n"));
  if (code === "429" || text.includes("error code: 1015")) {
    backoff = Math.min(backoff + 1, 4);
    const wait = 120_000 * 2 ** (backoff - 1);
    console.log(`  rate limited, waiting ${wait / 60000} min`);
    await sleep(wait);
    return backoff >= 4 ? null : fetchStats(wallet);
  }
  backoff = Math.max(0, backoff - 1);
  if (code !== "200") return null;
  const j = JSON.parse(text);
  fs.writeFileSync(f, JSON.stringify(j));
  return j;
}
export const shapeCallouts = (cs) => Object.fromEntries(Object.entries(cs).filter(([, v]) => v && typeof v === "object" && "totalCallouts" in v)
  .map(([k, v]) => [k, { calls: v.totalCallouts ?? 0, twoX: v.twoXPercent ?? null, tailBuyers: v.tailUniqueBuyers ?? null, tailPnl1h: v.tailPnl1hUsd ?? null, tailPnl24h: v.tailPnl24hUsd ?? null, tailVolume: v.tailVolumeUsd ?? null }]));

const file = path.join(DIR, "roster.json");
const roster = JSON.parse(fs.readFileSync(file, "utf8"));
const most = (w) => Math.max(0, ...Object.values(w.callouts || {}).map((c) => c?.calls || 0));
const todo = roster.filter((w) => most(w) > 0).sort((a, b) => most(b) - most(a));
console.log(`refreshing ${todo.length} wallets with callouts (older than ${MAX_AGE_H}h)`);
let n = 0;
for (const w of todo) {
  const cs = await fetchStats(w.wallet);
  if (cs) { w.callouts = shapeCallouts(cs); w.calloutsAt = cs.computedAt || new Date().toISOString(); }
  if (++n % 25 === 0) { console.log(`  ${n}/${todo.length}`); fs.writeFileSync(file, JSON.stringify(roster, null, 1)); }
}
fs.writeFileSync(file, JSON.stringify(roster, null, 1));
console.log("done", n);
