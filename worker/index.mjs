// Printer Recap on Cloudflare Workers: the static site plus a small API.
//   /api/recap/<wallet>  live wallet recap from CoinGecko (key is the COINGECKO_API_KEY secret)
//   /api/img?u=          logo and profile-picture proxy, allowlisted hosts only, so cards can bake images in
//   /api/overview ...    printer.fyi's public reward numbers (read-only)
//   /api/community/*     read-only in this deploy: threads open when the shared Printer sign-in ships
// Page routes (/, /kols, /kol/<handle>, /coin/<mint>, /recap/<wallet> ...) serve index.html.
import { buildRecap } from "../lib/stats.mjs";
import { attachLogos } from "../lib/logos.mjs";
import { handle as commune, SCHEMA, gate, needFor, RANK } from "../lib/commune.mjs";

const PRO = "https://pro-api.coingecko.com/api/v3";
const IMG_HOSTS = ["assets.geckoterminal.com", "coin-images.coingecko.com", "assets.coingecko.com", "kolscan-images.pump.fun", "socialimages.pump.fun", "images.pump.fun"];
const PAGE = /^\/($|printer$|recap$|kols$|top-kols$|coins$|map$|ecosystem$|shillrr$|t\/printer$|log$|status$|(recap|coin|kol|w)\/[^/]+$)/i;
let schemaReady = false;
const PRINTER_MINT = "3e6to4qrHByU19Sij9DVKPB4AQD5RuyhH2Sj2ESLpump";
function communeCtx(env, ctx) {
  return {
    db: { all: async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [], run: async (sql, ...a) => env.DB.prepare(sql).bind(...a).run() },
    secret: env.SESSION_SECRET,
    owners: new Set(String(env.OWNER_WALLETS || "").split(",").map((s) => s.trim()).filter(Boolean)),
    holderMin: Number(env.HOLDER_MIN || 1e6),
    whaleMin: Number(env.WHALE_MIN || 1e7),
    profile: async (w) => { const p = await pumpProfile(w); return p && { name: p.username, x: p.x, pfp: p.pfp }; },
    // live $Printer balance from CoinGecko (cached 10 minutes)
    balance: async (w) => { if (!env.COINGECKO_API_KEY) return null; const b = await cg(env, ctx, `/onchain/wallets/${w}/balances?networks=solana`); if (!b) return null; const row = (b.data?.attributes?.balances || []).find((x) => x.address === PRINTER_MINT); return row ? Number(row.balance) || 0 : 0; },
  };
}
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

async function cg(env, ctx, url) {
  const cache = caches.default;
  const key = new Request("https://cg-cache.local" + url);
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const res = await fetch(PRO + url, { headers: { "x-cg-pro-api-key": env.COINGECKO_API_KEY } });
  if (res.status === 429) throw Object.assign(new Error("Lil Printer is out of paper for a minute (rate limit). Try again soon."), { status: 429 });
  if (!res.ok) return null;
  const body = await res.json();
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "public, max-age=600" } })));
  return body;
}
async function pages(env, ctx, base, n) {
  const out = [];
  let url = base;
  for (let i = 0; i < n; i++) {
    const j = await cg(env, ctx, url);
    if (!j) break;
    out.push(j);
    const next = j.meta?.next_cursor;
    if (!next) break;
    url = base + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}
async function pumpProfile(addr) {
  try {
    const r = await fetch(`https://frontend-api-v3.pump.fun/users/${addr}`, { headers: { "user-agent": "Mozilla/5.0", accept: "*/*" } });
    if (!r.ok) return null;
    const u = await r.json();
    return { pfp: u.profile_image ? `/api/img?u=${encodeURIComponent(u.profile_image)}` : null, x: u.x_username || null, followers: u.followers ?? null, username: u.username || null };
  } catch { return null; }
}

async function recap(req, env, ctx, addr) {
  if (!env.COINGECKO_API_KEY) return json({ error: "The live recap is not switched on in this deploy." }, 503);
  const kolsRes = await env.ASSETS.fetch(new URL("/data/kols.json", req.url));
  const kols = (await kolsRes.json()).recaps.map((r) => ({ name: r.summary.name, address: r.summary.address, style: r.summary.style }));
  const get = (u) => cg(env, ctx, u);
  try {
    const [pnl, bal] = await Promise.all([get(`/onchain/wallets/${addr}/pnl?networks=solana`), get(`/onchain/wallets/${addr}/balances?networks=solana`)]);
    if (!pnl?.data) return json({ error: "No trading history found for this wallet." }, 404);
    const [tradePages, transferPages] = await Promise.all([
      pages(env, ctx, `/onchain/networks/solana/wallets/${addr}/trades`, 3),
      pages(env, ctx, `/onchain/networks/solana/wallets/${addr}/transfers`, 2),
    ]);
    const r = buildRecap({ name: "", address: addr, pnl, bal, tradePages, transferPages, kols });
    await attachLogos(r, get);
    const p = await pumpProfile(addr);
    if (r && p) Object.assign(r.summary, p);
    return json(r);
  } catch (e) {
    return json({ error: e.message }, e.status || 500);
  }
}

async function img(u) {
  let src;
  try { src = new URL(u.searchParams.get("u") || ""); } catch { return new Response("bad image", { status: 400 }); }
  if (src.protocol !== "https:" || !IMG_HOSTS.includes(src.host)) return new Response("bad image", { status: 400 });
  const r = await fetch(src, { cf: { cacheTtl: 86400, cacheEverything: true } }).catch(() => null);
  if (!r?.ok) return new Response("no image", { status: 404 });
  return new Response(r.body, { headers: { "content-type": r.headers.get("content-type") || "image/png", "cache-control": "public, max-age=86400" } });
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    const m = u.pathname.match(/^\/api\/recap\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (m) return recap(req, env, ctx, m[1]);
    if (u.pathname === "/api/img") return img(u);
    if (/^\/api\/(overview|top-wallet|wallet\/[^/]+)$/.test(u.pathname)) {
      const r = await fetch("https://printer.fyi" + u.pathname).catch(() => null);
      return r ? new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "public, max-age=60" } }) : json({ error: "printer.fyi did not answer" }, 502);
    }
    if (u.pathname.startsWith("/api/community/") || u.pathname.startsWith("/api/auth/")) {
      if (!env.DB || !env.SESSION_SECRET) return json({ me: null, comments: [], readOnly: true });
      if (!schemaReady) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); schemaReady = true; }
      if (!schemaReady) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); schemaReady = true; }
      const r = await commune(req, communeCtx(env, ctx));
      if (r) return r;
    }
    // the juicy files: holders and whales only (checked against the signed-in wallet's live $Printer balance)
    const need = needFor(u.pathname);
    if (need) {
      const tier = env.DB && env.SESSION_SECRET ? await (async () => { if (!schemaReady) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); schemaReady = true; } return gate(req, communeCtx(env, ctx)); })() : "free";
      if (RANK[tier] < RANK[need]) return json({ locked: need, tier, need: need === "whale" ? communeCtx(env, ctx).whaleMin : communeCtx(env, ctx).holderMin }, 403);
      const res = await env.ASSETS.fetch(req);
      return new Response(res.body, { status: res.status, headers: { "content-type": "application/json", "cache-control": "private, no-store" } });
    }
    if (PAGE.test(u.pathname)) return env.ASSETS.fetch(new URL("/index.html", req.url));
    return env.ASSETS.fetch(req);
  },
};
