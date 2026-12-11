// Local server: serves site/ and GET /api/recap/<wallet> (live CoinGecko data, cached in data/raw).
// Key stays here. CG_BASE + COINGECKO_API_KEY switch from the Builder Kit proxy to the pro API.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { cacheFile } from "./data/pull.mjs";
import { buildRecap } from "./lib/stats.mjs";
import { profile } from "./data/profiles.mjs";
import { attachLogos } from "./lib/logos.mjs";
import { buildMissed, teaser } from "./lib/missed.mjs";
import { handle as commune, SCHEMA, MIGRATIONS, gate, needFor, RANK, session, userOf } from "./lib/commune.mjs";
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const SITE = path.join(ROOT, "site");
const PORT = +(process.env.PORT || 20910);
const KEY = process.env.COINGECKO_API_KEY || "";
// with a key, talk to CoinGecko directly: the key never goes to the keyless dev proxy
const BASE = process.env.CG_BASE || (KEY ? "https://pro-api.coingecko.com/api/v3" : "https://faint-thicket-5vqq.here.now/api/cg");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };

async function cg(url) {
  const f = cacheFile(url);
  if (fs.existsSync(f)) {
    const c = JSON.parse(fs.readFileSync(f, "utf8"));
    if (Date.now() - Date.parse(c.at) < 30 * 60e3 || !/\/trades|\/ohlcv\//.test(url)) return c.json;
  }
  const res = await fetch(BASE + url, { headers: KEY ? { "x-cg-pro-api-key": KEY } : {} });
  if (res.status === 429) throw Object.assign(new Error("Lil Printer is out of paper for a minute (rate limit). Try again soon."), { status: 429 });
  if (!res.ok) return null;
  const json = await res.json();
  fs.writeFileSync(f, JSON.stringify({ url, at: new Date().toISOString(), json }));
  return json;
}
async function pages(urlBase, n) {
  const out = [];
  let url = urlBase;
  for (let i = 0; i < n; i++) {
    const j = await cg(url);
    if (!j) break;
    out.push(j);
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = urlBase + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}

async function recap(addr) {
  const kols = JSON.parse(fs.readFileSync(path.join(SITE, "data", "kols.json"), "utf8")).recaps.map((r) => ({ name: r.summary.name, address: r.summary.address, style: r.summary.style }));
  const [pnl, bal] = await Promise.all([cg(`/onchain/wallets/${addr}/pnl?networks=solana`), cg(`/onchain/wallets/${addr}/balances?networks=solana`)]);
  if (!pnl?.data) throw Object.assign(new Error("No trading history found for this wallet."), { status: 404 });
  const [tradePages, transferPages] = await Promise.all([
    pages(`/onchain/networks/solana/wallets/${addr}/trades`, 3),
    pages(`/onchain/networks/solana/wallets/${addr}/transfers`, 2),
  ]);
  const r = buildRecap({ name: "", address: addr, pnl, bal, tradePages, transferPages, kols });
  await attachLogos(r, cg);
  const p = await profile(addr);
  if (r && p) Object.assign(r.summary, { pfp: p.pfp, x: p.x, followers: p.followers, username: p.username });
  return r;
}

// sign-in + comments: the same code as the Worker, on a local SQLite file
fs.mkdirSync(path.join(ROOT, "data", "community"), { recursive: true });
const sqlite = new DatabaseSync(path.join(ROOT, "data", "community", "community.db"));
for (const s of SCHEMA) sqlite.exec(s);
for (const m of MIGRATIONS) { try { sqlite.exec(m); } catch {} }
const SECRET_FILE = path.join(ROOT, "data", "community", ".session-secret");
if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString("hex"));
const communeCtx = {
  db: { all: async (sql, ...a) => sqlite.prepare(sql).all(...a), run: async (sql, ...a) => sqlite.prepare(sql).run(...a) },
  secret: fs.readFileSync(SECRET_FILE, "utf8").trim(),
  owners: new Set((process.env.OWNER_WALLETS || "").split(",").map((s) => s.trim()).filter(Boolean)),
  profile: async (w) => { const p = await profile(w).catch(() => null); return p && { name: p.username, x: p.x, pfp: p.pfp }; },
  holderMin: Number(process.env.HOLDER_MIN || 1e6),
  whaleMin: Number(process.env.WHALE_MIN || 1e7),
  // local: the $Printer snapshot (data/printer.mjs); TEST_PRINTER=<amount> pretends every signed-in wallet holds that much
  balance: async (w) => { if (process.env.TEST_PRINTER) return Number(process.env.TEST_PRINTER); try { const j = JSON.parse(fs.readFileSync(path.join(SITE, "data", "printer.json"), "utf8")); return j.holders.find((h) => h.wallet === w)?.held || 0; } catch { return 0; } },
};
// the juicy files, same rule as the Worker
async function gated(req, res, u) {
  const need = needFor(u.pathname);
  if (!need) return false;
  const request = new Request(`http://${req.headers.host || "localhost"}${u.pathname}`, { headers: req.headers });
  const tier = await gate(request, communeCtx);
  if (RANK[tier] >= RANK[need]) return false;
  res.writeHead(403, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify({ locked: need, tier, need: need === "whale" ? communeCtx.whaleMin : communeCtx.holderMin }));
  return true;
}
async function communityApi(req, res, u) {
  if (!u.pathname.startsWith("/api/auth/") && !u.pathname.startsWith("/api/community/")) return false;
  let body;
  if (req.method === "POST") { let b = ""; for await (const ch of req) { b += ch; if (b.length > 20000) break; } body = b; }
  const host = req.headers.host || "localhost";
  const request = new Request(`http://${host}${u.pathname}${u.search}`, { method: req.method, headers: req.headers, body });
  const r = await commune(request, communeCtx);
  if (!r) return false;
  const headers = Object.fromEntries(r.headers);
  res.writeHead(r.status, headers);
  res.end(await r.text());
  return true;
}
http
  .createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    // usage beacons (site/track.js) are counted by the Worker only; locally they are accepted and dropped
    if (u.pathname === "/api/t") { res.writeHead(204); return res.end(); }
    if (await communityApi(req, res, u)) return;
    if (await gated(req, res, u)) return;
    const m = u.pathname.match(/^\/api\/recap\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (m) {
      try {
        const r = await recap(m[1]);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify(r));
      } catch (e) {
        res.writeHead(e.status || 500, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: e.message }));
      }
    }
    // Missed Brrr: what the wallet's sells would have been worth at the top after each sell
    const mm = u.pathname.match(/^\/api\/missed\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (mm) {
      try {
        const tradePages = await pages(`/onchain/networks/solana/wallets/${mm[1]}/trades`, 5);
        if (!tradePages.length) throw Object.assign(new Error("No trades found for this wallet."), { status: 404 });
        const r = await buildMissed({ address: mm[1], tradePages, get: cg });
        // which coins ran is for $Printer holders, any amount (MISSED_MIN); everyone else gets the totals
        const need = Number(process.env.MISSED_MIN || 1);
        const sw = await session(new Request(`http://${req.headers.host || "localhost"}/`, { headers: req.headers }), communeCtx.secret);
        const who = sw ? await userOf(sw, communeCtx) : null;
        res.writeHead(200, { "content-type": "application/json", "cache-control": "private, no-store" });
        return res.end(JSON.stringify(who && (who.owner || who.printer >= need) ? r : teaser(r, need)));
      } catch (e) {
        res.writeHead(e.status || 500, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: e.message }));
      }
    }
    // Local-only: lets a page we are reading in Chrome hand a public table to a file (data/roster/collected-*.json)
    if (u.pathname === "/api/collect") {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-allow-private-network": "true" };
      if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
      if (req.method === "POST") {
        let body = "";
        for await (const chunk of req) { body += chunk; if (body.length > 20e6) break; }
        const name = (u.searchParams.get("name") || "page").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
        fs.mkdirSync(path.join(ROOT, "data", "roster"), { recursive: true });
        fs.writeFileSync(path.join(ROOT, "data", "roster", `collected-${name}.json`), body);
        res.writeHead(200, { ...cors, "content-type": "application/json" });
        return res.end(JSON.stringify({ ok: true, bytes: body.length }));
      }
    }
    // printer.fyi's own read-only API, forwarded from the live site for local preview
    if (/^\/api\/(overview|top-wallet|wallet\/[^/]+|launches|shillrr|status|holdings\/[^/]+|pump-user\/[^/]+|token-search|token\/[^/]+(\/holders)?)$/.test(u.pathname)) {
      const r = await fetch("https://printer.fyi" + u.pathname).catch(() => null);
      res.writeHead(r?.status || 502, { "content-type": "application/json", "cache-control": "no-store" });
      return res.end(r ? Buffer.from(await r.arrayBuffer()) : JSON.stringify({ error: "printer.fyi did not answer" }));
    }
    // coin logos, same origin so cards can bake them into PNGs; only CoinGecko's image hosts
    if (u.pathname === "/api/img") {
      let src;
      try { src = new URL(u.searchParams.get("u") || ""); } catch { src = null; }
      const ok = src && src.protocol === "https:" && ["assets.geckoterminal.com", "coin-images.coingecko.com", "assets.coingecko.com", "kolscan-images.pump.fun", "socialimages.pump.fun", "images.pump.fun"].includes(src.host);
      if (!ok) { res.writeHead(400); return res.end("bad image"); }
      const r = await fetch(src).catch(() => null);
      if (!r?.ok) { res.writeHead(404); return res.end("no image"); }
      res.writeHead(200, { "content-type": r.headers.get("content-type") || "image/png", "cache-control": "public, max-age=86400" });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    const page = u.pathname === "/" || /^\/(recap|coin|w|kol|t|missed)\//.test(u.pathname) || /^\/(printer|t\/printer|log|status|recap|missed|kols|top-kols|versus|every-kol|coins|map|ecosystem|shillrr)\/?$/i.test(u.pathname);
    let p = page ? "/index.html" : u.pathname;
    const file = path.join(SITE, path.normalize(p).replace(/^([/\\])+/, ""));
    if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end("not found");
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, () => console.log(`Printer Recap on http://localhost:${PORT}`));
