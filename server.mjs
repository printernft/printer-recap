// Local server: serves site/ and GET /api/recap/<wallet> (live CoinGecko data, cached in data/raw).
// Key stays here. CG_BASE + COINGECKO_API_KEY switch from the Builder Kit proxy to the pro API.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { cacheFile } from "./data/pull.mjs";
import { buildRecap } from "./lib/stats.mjs";
import { profile } from "./data/profiles.mjs";
import { attachLogos } from "./lib/logos.mjs";
import { community } from "./lib/community.mjs";

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const SITE = path.join(ROOT, "site");
const PORT = +(process.env.PORT || 20910);
const BASE = process.env.CG_BASE || "https://faint-thicket-5vqq.here.now/api/cg";
const KEY = process.env.COINGECKO_API_KEY || "";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };

async function cg(url) {
  const f = cacheFile(url);
  if (fs.existsSync(f)) {
    const c = JSON.parse(fs.readFileSync(f, "utf8"));
    if (Date.now() - Date.parse(c.at) < 30 * 60e3 || !url.includes("/trades")) return c.json;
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

const communityApi = community(ROOT);
http
  .createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await communityApi(req, res, u)) return;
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
    if (/^\/api\/(overview|top-wallet|wallet\/[^/]+)$/.test(u.pathname)) {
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
    const page = u.pathname === "/" || /^\/(recap|coin|w|kol)\//.test(u.pathname) || /^\/(t\/printer|log|status|recap|kols|top-kols|coins|map|ecosystem|shillrr)\/?$/i.test(u.pathname);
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
