// Build the KOL roster from public pages: Kolscan's embedded KOL directory (data/roster/kolscan-kols.json)
// plus pump.fun's public leaderboards and callout boards, then each wallet's public pump.fun profile
// and callout stats. pump.fun is read through curl (it refuses Node's fetch). Gentle: one call at a time.
// node data/roster.mjs        writes data/roster/roster.json
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const DIR = path.join(HERE, "roster");
const CACHE = path.join(DIR, "pump-cache");
fs.mkdirSync(CACHE, { recursive: true });
const B = "https://frontend-api-v3.pump.fun";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let GAP = 2500; // pump.fun rate-limits hard (Cloudflare 1015): go slow, back off further when told to
let backoff = 0;

async function pump(p, { maxAgeH = 12 } = {}) {
  const f = path.join(CACHE, p.replace(/[^a-z0-9]+/gi, "_").slice(0, 180) + ".json");
  if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < maxAgeH * 3600e3) return JSON.parse(fs.readFileSync(f, "utf8"));
  await sleep(GAP);
  let body = "";
  try {
    body = execFileSync("curl", ["-s", "-m", "20", "-A", "Mozilla/5.0", "-w", "\n%{http_code}", `${B}/${p}`], { encoding: "utf8", maxBuffer: 64 << 20 });
  } catch { return null; }
  const code = body.slice(body.lastIndexOf("\n") + 1);
  const text = body.slice(0, body.lastIndexOf("\n"));
  if (code === "429" || text.includes("error code: 1015")) {
    backoff = Math.min(backoff + 1, 4);
    const wait = 120_000 * 2 ** (backoff - 1);
    console.log(`  rate limited, waiting ${wait / 60000} min`);
    await sleep(wait);
    if (backoff >= 4) return null;
    return pump(p, { maxAgeH });
  }
  backoff = Math.max(0, backoff - 1);
  if (code !== "200") return null;
  const j = JSON.parse(text);
  fs.writeFileSync(f, JSON.stringify(j));
  return j;
}

const wallets = new Map(); // address -> { sources: Set, ... }
const add = (addr, src, extra = {}) => {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr || "")) return;
  const w = wallets.get(addr) || { wallet: addr, sources: new Set() };
  w.sources.add(src);
  Object.assign(w, extra);
  wallets.set(addr, w);
};

// 1. Kolscan's KOL directory
for (const k of JSON.parse(fs.readFileSync(path.join(DIR, "kolscan-kols.json"), "utf8"))) add(k.wallet, "kolscan", { kolscanName: k.name, kolscanPfp: k.pfp, twitter: k.twitter, telegram: k.telegram });
console.log("kolscan", wallets.size);
const csFile = path.join(DIR, "cabalspy-kol-sol-20261210.txt");
if (fs.existsSync(csFile)) for (const line of fs.readFileSync(csFile, "utf8").split(String.fromCharCode(10)).map((l) => l.trim())) {
  const parts = line.split(" ; ");
  const wallet = parts.find((x) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x));
  if (wallet) add(wallet, "cabalspy", { cabalspyName: parts[0], cabalspyX: parts.at(-1) !== wallet ? parts.at(-1) : null });
}
console.log("with cabalspy", wallets.size);

// 2. pump.fun leaderboards: 3 periods x 3 categories x 3 sorts, 100 each
for (const period of ["daily", "weekly", "monthly"])
  for (const category of ["whole_wallet", "perps", "predictions"])
    for (const sort of ["combined", "realized", "unrealized"]) {
      const j = await pump(`pnl-leaderboard?period=${period}&sort=${sort}&limit=100&category=${category}`);
      for (const e of j?.entries || []) add(e.walletAddress, `pump-lb-${period}-${category}`);
    }
for (const period of ["daily", "weekly"]) {
  const j = await pump(`pnl-leaderboard/positions?period=${period}&limit=100`);
  for (const e of j?.entries || []) add(e.walletAddress, "pump-callout-board");
}
const fs1 = await pump("pnl-leaderboard/follow-suggestions?limit=100");
for (const e of fs1?.entries || []) add(e.walletAddress, "pump-follow-suggestions");
console.log("with pump.fun boards", wallets.size);

// a KOL: named on Kolscan or CabalSpy, or a pump.fun profile with 1,000+ followers, or 5+ callouts
function isKol(w) { return w.sources.has("kolscan") || w.sources.has("cabalspy") || (w.followers ?? 0) >= 1000 || Object.values(w.callouts || {}).some((c) => c.calls >= 5); }

// 3. every wallet's public pump.fun profile and callout stats
let n = 0;
const order = [...wallets.values()].sort((a, b) => (b.sources.has("kolscan") + b.sources.has("cabalspy")) - (a.sources.has("kolscan") + a.sources.has("cabalspy")));
const save = () => fs.writeFileSync(path.join(DIR, "roster.json"), JSON.stringify([...wallets.values()].map((w) => ({ ...w, sources: [...w.sources], kol: isKol(w), name: w.kolscanName || w.cabalspyName || w.username || null })), null, 1));
for (const w of order) {
  const u = await pump(`users/${w.wallet}`, { maxAgeH: 48 });
  if (u) Object.assign(w, { userId: u.userId || null, username: u.username || null, x: u.x_username || null, followers: u.followers ?? null, pumpPfp: u.profile_image || null, isPumpUser: !!u.is_pump_user, badge: u.resolved_avatar_decoration || null });
  if (u?.userId && ((u.followers ?? 0) >= 100 || w.sources.has("kolscan") || w.sources.has("cabalspy"))) {
    const cs = await pump(`users/${w.wallet}/callout-stats`, { maxAgeH: 12 });
    if (cs) w.callouts = Object.fromEntries(Object.entries(cs).filter(([, v]) => v && typeof v === "object").map(([k, v]) => [k, { calls: v.totalCallouts ?? 0, twoX: v.twoXPercent ?? null, tailBuyers: v.tailUniqueBuyers ?? null, tailPnl1h: v.tailPnl1hUsd ?? null, tailPnl24h: v.tailPnl24hUsd ?? null, tailVolume: v.tailVolumeUsd ?? null }]));
  }
  if (++n % 25 === 0) { console.log(`  profiles ${n}/${wallets.size}`); save(); }
}

const roster = [...wallets.values()].map((w) => ({ ...w, sources: [...w.sources], kol: isKol(w), name: w.kolscanName || w.cabalspyName || w.username || null }));
fs.writeFileSync(path.join(DIR, "roster.json"), JSON.stringify(roster, null, 1));
const kols = roster.filter((w) => w.kol);
console.log(`wallets ${roster.length}, KOLs ${kols.length}, with X ${kols.filter((k) => k.x || k.twitter).length}, with callouts ${kols.filter((k) => Object.values(k.callouts || {}).some((c) => c.calls > 0)).length}`);
