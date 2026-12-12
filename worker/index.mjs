// printer.fyi on Cloudflare Workers: the Printer public record with Printer Recap at the front.
//   /api/recap/<wallet>    live wallet recap from CoinGecko (key is the COINGECKO_API_KEY secret)
//   /api/missed/<wallet>   Missed Brrr: what the wallet's sells would have been worth at the top after each sell
//   /api/img?u=            logo and profile-picture proxy, allowlisted hosts only, so cards can bake images in
//   /api/overview ...      printer.fyi's reward numbers (fyi-api.mjs, carried over from the Dec 9 Worker)
//   /api/auth/*, /api/community/*   Printer wallet sign-in and comments (lib/commune.mjs, D1)
//   /data/<holder files>   gated by the signed-in wallet's $Printer balance
// Pages (/, /recap, /kols, /kol/<handle>, /coins, /coin/<mint>, /map, /printer, /w/<wallet>, /log, /status) serve
// index.html. Any other path forwards to printerlaunch.com, as printer.fyi always has. www, http and
// recap.printer.fyi (when CANONICAL_HOST is set) redirect to https://printer.fyi.
import { buildRecap } from "../lib/stats.mjs";
import { attachLogos } from "../lib/logos.mjs";
import { buildMissed, teaser } from "../lib/missed.mjs";
import { handle as commune, SCHEMA, MIGRATIONS, gate, needFor, RANK, session, sessionOf, sessionCookie, userOf } from "../lib/commune.mjs";
import * as SSO from "../lib/sso-core.mjs";
import { fyiApi, FYI_API } from "./fyi-api.mjs";
import { liveApi, LIVE_API } from "./fyi-live.mjs";
import { beacon, recordLoad } from "./stats.mjs";
import { pumpUser, tokenSearch, tokenBasic, tokenHolders, isToken } from "./token.mjs";
import { versus } from "./versus.mjs";
import { BUILD, VIEW_SCRIPT_HASH } from "./build-id.mjs"; // written by tools/build-id.mjs (the wrangler build step)

const PRO = "https://pro-api.coingecko.com/api/v3";
const IMG_HOSTS = ["assets.geckoterminal.com", "coin-images.coingecko.com", "assets.coingecko.com", "kolscan-images.pump.fun", "socialimages.pump.fun", "images.pump.fun"];
const PAGE = /^\/($|printer\/?$|recap$|missed$|kols$|top-kols$|versus$|every-kol$|coins$|map$|ecosystem$|shillrr$|t\/printer$|log$|status$|(recap|missed|coin|kol|w|t)\/[^/]+$)/i;
let schemaReady = false;
// the KOL directory (full version, server side only) keyed by wallet, for labelling token holders
let idsCache = null;
// Identities files as served: wallets found on other public KOL lists read "public_list" / "a public KOL list" (pump.fun first,
// lists second). Our own scoring keeps its internal source tags.
const NO_NAME = /^\/data\/identities(-public)?\.json$/;
export const unnamed = (text) => text
  .replace(/"cabalspy(Name|X)"/g, (_, k) => `"list${k}"`)
  .replace(/"cabalspy"/g, '"public_list"')
  .replace(/CabalSpy lists/g, "a public KOL list has")
  .replace(/cabal ?spy/gi, "a public KOL list");

async function identitiesByWallet(env, req) {
  if (idsCache) return idsCache;
  const j = await (await env.ASSETS.fetch(new URL("/data/identities.json", req.url))).json();
  const weight = (i) => (i.extracted?.length || 0) + (i.wallets?.length || 0) + (i.callouts ? 1 : 0);
  const m = new Map();
  for (const i of j.identities) for (const w of i.wallets) if (w.wallet) { const cur = m.get(w.wallet); if (!cur || weight(i) > weight(cur)) m.set(w.wallet, i); }
  return (idsCache = m);
}
const PRINTER_MINT = "3e6to4qrHByU19Sij9DVKPB4AQD5RuyhH2Sj2ESLpump";

// ----- the shared Printer login (id.printerlaunch.com, D1 printer-sso, lib/sso-core.mjs) -----
// A wallet signed in on any Printer site opens printer.fyi signed in; signing out anywhere signs out here too.
// Without the SSO binding (local server, or switched off) printer.fyi signs in on its own exactly as before.
const aliveCache = new Map(); // sid -> { row, at }: ended sessions are noticed within a minute
function ssoCtx(env) {
  if (!env.SSO) return null;
  const db = env.SSO;
  return {
    checkedCookie: SSO.siteCookie(SSO.CHECKED_COOKIE, "1", SSO.CHECK_EVERY_S),
    enabledFor: (host) => SSO.SITES.includes(host),
    async start(wallet, host, ret) {
      if (!SSO.SITES.includes(host)) return null;
      const { sid, expiresAt } = await SSO.createSession(db, { wallet, profileId: await profileIdOf(env, wallet), method: "wallet", source: host });
      const state = SSO.rand(32);
      const code = await SSO.mintCode(db, { sid, kind: "register", audience: host, stateHash: await SSO.sha(state) });
      return { sid, expiresAt, next: `${SSO.HUB}/sso/register?${new URLSearchParams({ code, site: host, return: SSO.safePath(ret) })}`, cookie: SSO.siteCookie(SSO.STATE_COOKIE, state, 300) };
    },
    async alive(sid, fresh = false) {
      const hit = aliveCache.get(sid);
      if (!fresh && hit && Date.now() - hit.at < 60e3) return hit.row;
      let row = await SSO.live(db, sid);
      if (row && fresh) row = await SSO.touch(db, row);
      if (aliveCache.size > 5000) aliveCache.clear();
      aliveCache.set(sid, { row, at: Date.now() });
      return row;
    },
    async end(sid) { await SSO.revoke(db, sid); aliveCache.delete(sid); },
  };
}
// the Printer account (printer-community profile) behind a wallet, when it has one
async function profileIdOf(env, wallet) {
  if (!env.PRINTER_PROFILES) return null;
  try {
    const r = await env.PRINTER_PROFILES.prepare("SELECT p.id FROM lounge_members m JOIN lounge_person_links l ON l.member_id = m.id AND l.revoked_at IS NULL JOIN lounge_profiles p ON p.participant_hash = l.participant_hash WHERE m.wallet = ? AND m.blocked = 0 LIMIT 1").bind(wallet).first();
    return r?.id || null;
  } catch { return null; }
}
const ssoOn = (env, u) => !!(env.SSO && env.SESSION_SECRET && SSO.SITES.includes(u.host));
function redirectWith(location, cookies) {
  const h = new Headers({ location, "cache-control": "no-store, private", "referrer-policy": "strict-origin-when-cross-origin" });
  for (const c of cookies) if (c) h.append("set-cookie", c);
  return new Response(null, { status: 302, headers: h });
}
// ask the hub whether this browser is signed in (a top-level redirect: first-party cookies only, no iframes)
async function ssoAsk(u, back) {
  const state = SSO.rand(32);
  return redirectWith(`${SSO.HUB}/sso/check?${new URLSearchParams({ site: u.host, state: await SSO.sha(state), return: SSO.safePath(back) })}`, [SSO.siteCookie(SSO.STATE_COOKIE, state, 120)]);
}
// the hub sends the browser back here with a one-time code (or "none")
async function ssoCallback(req, env, ctx, u) {
  const jar = SSO.cookies(req), back = SSO.safePath(u.searchParams.get("return"));
  const out = [SSO.siteCookie(SSO.STATE_COOKIE, "", 0)], c = communeCtx(env, ctx);
  const checked = SSO.siteCookie(SSO.CHECKED_COOKIE, "1", SSO.CHECK_EVERY_S);
  // no state cookie: this browser keeps no cookies (or took too long); mark the URL so it never bounces in a loop
  if (!SSO.isToken(jar[SSO.STATE_COOKIE])) { const [p, h] = back.split("#"); return redirectWith(p + (p.includes("?") ? "&" : "?") + "_sso=0" + (h ? "#" + h : ""), [...out, checked]); }
  if (u.searchParams.get("none")) return redirectWith(back, [...out, checked]);
  const reg = u.searchParams.get("register");
  const row = await SSO.takeCode(env.SSO, { code: reg || u.searchParams.get("code"), kind: reg ? "register" : "login", audience: u.host, state: jar[SSO.STATE_COOKIE] }).catch(() => null);
  if (!row) return redirectWith(back, [...out, checked]);
  if (reg) return redirectWith(back, out); // our own sign-in: its cookie was set when the signature checked out
  if (!row.wallet) return redirectWith(back, [...out, checked]); // an account with no wallet yet (X or email later)
  aliveCache.set(row.sid, { row, at: Date.now() });
  await ensureSchema(env);
  ctx.waitUntil(userOf(row.wallet, c, true).catch(() => {})); // X, name and $Printer tier for the new session
  return redirectWith(back, [...out, await sessionCookie(c.secret, row.wallet, Number(row.expires_at), row.sid, true)]);
}
// a page visit: signed out here and not asked lately -> ask the hub. Signed in from before the shared login ->
// join it (the cookie proves this browser signed with that wallet here) so the other sites see it too.
async function ssoOnVisit(req, env, ctx, u) {
  if (!ssoOn(env, u) || u.searchParams.has("_sso") || !SSO.canBounce(req)) return null;
  const jar = SSO.cookies(req), c = communeCtx(env, ctx);
  const s = await sessionOf(req, c.secret);
  if (s?.sid && (await c.sso.alive(s.sid))) return null;
  if (s && !s.sid) {
    const shared = await c.sso.start(s.wallet, u.host, u.pathname + u.search).catch(() => null);
    if (!shared) return null;
    return redirectWith(shared.next, [shared.cookie, await sessionCookie(c.secret, s.wallet, shared.expiresAt, shared.sid, true)]);
  }
  if (jar[SSO.CHECKED_COOKIE]) return null;
  return ssoAsk(u, u.pathname + u.search);
}
async function ensureSchema(env) {
  if (schemaReady || !env.DB) return;
  await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
  for (const m of MIGRATIONS) await env.DB.prepare(m).run().catch(() => {});
  schemaReady = true;
}

function communeCtx(env, ctx) {
  return {
    db: { all: async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [], run: async (sql, ...a) => env.DB.prepare(sql).bind(...a).run() },
    secret: env.SESSION_SECRET,
    sso: ssoCtx(env),
    owners: new Set(String(env.OWNER_WALLETS || "").split(",").map((s) => s.trim()).filter(Boolean)),
    holderMin: Number(env.HOLDER_MIN || 1e6),
    whaleMin: Number(env.WHALE_MIN || 1e7),
    // an answer (even "nothing public") replaces the cached identity; a failed lookup throws and keeps it
    profile: async (w) => (await printerProfile(env, w)) || (async () => { const p = await pumpProfile(w, true); return p ? { name: p.username, x: p.x, pfp: p.pfp, source: "pump" } : { name: null, x: null, pfp: null, source: "none" }; })(),
    // which of these wallets still show a Printer-linked X publicly (old comments follow a later opt-out)
    visible: async (wallets) => {
      if (!env.PRINTER_PROFILES || !wallets.length) return null;
      const q = `SELECT m.wallet FROM lounge_members m JOIN lounge_person_links l ON l.member_id = m.id AND l.revoked_at IS NULL JOIN lounge_profiles p ON p.participant_hash = l.participant_hash JOIN lounge_x_accounts x ON x.profile_id = p.id WHERE x.public_visible = 1 AND m.blocked = 0 AND m.wallet IN (${wallets.map(() => "?").join(",")})`;
      const r = await env.PRINTER_PROFILES.prepare(q).bind(...wallets).all();
      return new Set((r.results || []).map((x) => x.wallet));
    },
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
// The X account a wallet linked in its Printer profile (printerlaunch.com and printer.world share it), only when the
// person left "show X publicly" on. Read only. The private Printer alias is never shown. Falls back to pump.fun.
// A database error throws (keep the cached identity); "no public X" returns null (use pump.fun).
const PROFILE_SQL = `SELECT x.username, x.display_name, x.profile_image_url, x.public_visible
  FROM lounge_members m
  JOIN lounge_person_links l ON l.member_id = m.id AND l.revoked_at IS NULL
  JOIN lounge_profiles p ON p.participant_hash = l.participant_hash
  LEFT JOIN lounge_x_accounts x ON x.profile_id = p.id
  WHERE m.wallet = ? AND m.blocked = 0 LIMIT 1`;
async function printerProfile(env, wallet) {
  if (!env.PRINTER_PROFILES) return null;
  const r = await env.PRINTER_PROFILES.prepare(PROFILE_SQL).bind(wallet).first();
  if (r?.username && r.public_visible === 1) return { name: r.display_name || r.username, x: r.username, pfp: r.profile_image_url || null, source: "printer" };
  return null;
}
async function pumpProfile(addr, strict = false) {
  try {
    const r = await fetch(`https://frontend-api-v3.pump.fun/users/${addr}`, { headers: { "user-agent": "Mozilla/5.0", accept: "*/*" } });
    if (r.status === 404) return null;
    if (!r.ok) { if (strict) throw new Error("pump.fun " + r.status); return null; }
    const u = await r.json();
    return { pfp: u.profile_image ? `/api/img?u=${encodeURIComponent(u.profile_image)}` : null, x: u.x_username || null, followers: u.followers ?? null, username: u.username || null };
  } catch (e) { if (strict) throw e; return null; }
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
    if (r) gateProfile(r.summary, await tierOfReq(req, env, ctx));
    return json(r);
  } catch (e) {
    return json({ error: e.message }, e.status || 500);
  }
}

// Missed Brrr (lib/missed.mjs): the last 500 trades, each sell against the coin's peak after it (CoinGecko answers are
// cached 10 minutes). Everyone gets the totals; which coins ran goes only to a signed-in wallet holding MISSED_MIN+
// $Printer (default 1: any holder).
// the signed-in visitor's tier: free, holder (HOLDER_MIN $Printer) or whale (WHALE_MIN); owners count as whales
async function tierOfReq(req, env, ctx) {
  if (!env.DB || !env.SESSION_SECRET) return "free";
  try {
    if (!schemaReady) { await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))); for (const m of MIGRATIONS) await env.DB.prepare(m).run().catch(() => {}); schemaReady = true; }
    const c = communeCtx(env, ctx);
    const w = await session(req, c.secret, c.sso);
    const who = w ? await userOf(w, c) : null;
    if (!who) return "free";
    if (who.owner || who.printer >= Number(env.WHALE_MIN || 1e7)) return "whale";
    return who.printer >= Number(env.HOLDER_MIN || 1e6) ? "holder" : "free";
  } catch { return "free"; }
}
// profile lists by tier: everyone sees the best win and the biggest bag; holders see every win and bag;
// whales see the wallets money moves with (others keep only how many there are)
function gateProfile(s, tier) {
  s.gate = { tier, losses: (s.topLosses || []).length, wins: (s.topWins || []).length, held: (s.held || []).length, linked: (s.linked || []).length };
  if (tier === "free") { s.topWins = (s.topWins || []).slice(0, 1); s.topLosses = (s.topLosses || []).slice(0, 1); s.held = (s.held || []).slice(0, 1); }
  if (tier !== "whale") s.linked = (s.linked || []).map(() => ({ locked: true }));
}

async function missed(req, env, ctx, addr) {
  if (!env.COINGECKO_API_KEY) return json({ error: "Missed Brrr is not switched on in this deploy." }, 503);
  try {
    const tradePages = await pages(env, ctx, `/onchain/networks/solana/wallets/${addr}/trades`, 5);
    if (!tradePages.length) return json({ error: "No trades found for this wallet." }, 404);
    const r = await buildMissed({ address: addr, tradePages, get: (x) => cg(env, ctx, x) });
    const need = Number(env.MISSED_MIN || 1);
    let who = null;
    if (env.DB && env.SESSION_SECRET) {
      if (!schemaReady) { await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))); for (const m of MIGRATIONS) await env.DB.prepare(m).run().catch(() => {}); schemaReady = true; }
      const c = communeCtx(env, ctx);
      const w = await session(req, c.secret, c.sso);
      who = w ? await userOf(w, c) : null;
    }
    return json(who && (who.owner || who.printer >= need) ? r : teaser(r, need));
  } catch (e) { return json({ error: e.message || "CoinGecko did not answer." }, e.status || 502); }
}

// a wallet's tokens right now, biggest first, and its $Printer (CoinGecko balances, cached 10 minutes)
// a wallet's place in the Printer community: Printer profile (public ones only), printer.fyi account, comments
async function member(env, addr) {
  const q = (sql) => env.DB.prepare(sql).bind(addr).first().catch(() => null);
  const [profile, user, said] = await Promise.all([printerProfile(env, addr).catch(() => null), q("SELECT printer FROM users WHERE wallet = ?"), q("SELECT COUNT(*) AS n FROM comments WHERE wallet = ? AND hidden IS NULL")]);
  return new Response(JSON.stringify({ profile: profile ? { name: profile.name, x: profile.x } : null, signedIn: !!user, comments: said?.n || 0, holderMin: Number(env.HOLDER_MIN || 1e6), whaleMin: Number(env.WHALE_MIN || 1e7) }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=60" } });
}

async function holdings(env, ctx, addr) {
  if (!env.COINGECKO_API_KEY) return json({ error: "Holdings are not switched on in this deploy." }, 503);
  try {
    const b = await cg(env, ctx, `/onchain/wallets/${addr}/balances?networks=solana`);
    const list = (b?.data?.attributes?.balances || []).map((x) => ({ address: x.address, symbol: String(x.symbol || "").replace(/^\$+/, ""), name: x.name, amount: Number(x.balance) || 0, usd: Number(x.value_usd) || 0 }));
    const p = list.find((x) => x.address === PRINTER_MINT);
    const top = list.filter((x) => x.usd >= 1).sort((a, c) => c.usd - a.usd).slice(0, 8);
    return new Response(JSON.stringify({ wallet: addr, totalUsd: Number(b?.data?.attributes?.total_value_usd) || list.reduce((s, x) => s + x.usd, 0), count: list.length, printer: p ? p.amount : 0, printerUsd: p ? p.usd : 0, top, checkedAt: new Date().toISOString() }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=120" } });
  } catch (e) { return json({ error: e.message || "CoinGecko did not answer." }, e.status || 502); }
}

async function img(u) {
  let src;
  try { src = new URL(u.searchParams.get("u") || ""); } catch { return new Response("bad image", { status: 400 }); }
  if (src.protocol !== "https:" || !IMG_HOSTS.includes(src.host)) return new Response("bad image", { status: 400 });
  const r = await fetch(src, { cf: { cacheTtl: 86400, cacheEverything: true } }).catch(() => null);
  if (!r?.ok) return new Response("no image", { status: 404 });
  return new Response(r.body, { headers: { "content-type": r.headers.get("content-type") || "image/png", "cache-control": "public, max-age=86400" } });
}

// security headers on every page and file (images may come from the coin and profile hosts)
const CSP = "default-src 'self'; script-src 'self'" + (VIEW_SCRIPT_HASH ? ` '${VIEW_SCRIPT_HASH}'` : "") + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
function harden(res) {
  const h = new Headers(res.headers);
  h.set("x-content-type-options", "nosniff"); h.set("referrer-policy", "strict-origin-when-cross-origin");
  h.set("x-frame-options", "DENY"); h.set("x-printer-domain-role", "record");
  if ((h.get("content-type") || "").includes("text/html")) h.set("content-security-policy", CSP);
  return new Response(res.body, { status: res.status, headers: h });
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    // one address: https://printer.fyi (www, http and, once switched over, recap.printer.fyi redirect here)
    const canon = env.CANONICAL_HOST;
    if (canon && (u.hostname === "www." + canon || (u.hostname.endsWith("." + canon) && u.hostname !== canon) || (u.hostname === canon && u.protocol !== "https:"))) {
      u.protocol = "https:"; u.host = canon; return Response.redirect(u.href, 308);
    }
    // the shared Printer login: the hub's answer comes back here; the Sign in button asks the hub first
    if (u.pathname === "/sso/callback" && req.method === "GET") return ssoOn(env, u) ? ssoCallback(req, env, ctx, u) : Response.redirect(new URL("/", u).href, 302);
    if (u.pathname === "/sso/start" && req.method === "GET") {
      const back = SSO.safePath(u.searchParams.get("return")).split("#")[0] + "#signin";
      return ssoOn(env, u) ? ssoAsk(u, back) : Response.redirect(new URL(back, u).href, 302);
    }
    if (u.pathname === "/api/t") return beacon(env, ctx, req, async () => (env.DB && env.SESSION_SECRET ? gate(req, communeCtx(env, ctx)) : "none"));
    // search and token pages
    const pu = u.pathname.match(/^\/api\/pump-user\/([^/]+)$/);
    if (pu) return pumpUser(decodeURIComponent(pu[1]));
    if (u.pathname === "/api/token-search") return tokenSearch((x) => cg(env, ctx, x), u.searchParams.get("q"));
    // token or wallet? (search and wallet pages ask; the answer is cached for a day either way)
    const kd = u.pathname.match(/^\/api\/kind\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (kd) {
      const key = new Request("https://kind.local/" + kd[1]);
      const hit = await caches.default.match(key);
      if (hit) return new Response(hit.body, { headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" } });
      const body = JSON.stringify(await isToken((x) => cg(env, ctx, x), kd[1]));
      ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { "content-type": "application/json", "cache-control": "public, max-age=86400" } })));
      return new Response(body, { headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" } });
    }
    const tk = u.pathname.match(/^\/api\/token\/([1-9A-HJ-NP-Za-km-z]{32,44})(\/holders)?$/);
    if (tk && !tk[2]) return tokenBasic((x) => cg(env, ctx, x), tk[1]);
    if (tk && tk[2]) {
      const tier = env.DB && env.SESSION_SECRET ? await (async () => { if (!schemaReady) { await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))); schemaReady = true; } return gate(req, communeCtx(env, ctx)); })() : "free";
      return tokenHolders((x) => cg(env, ctx, x), tk[1], await identitiesByWallet(env, req), pumpProfile, "whale"); // the coin analysis is open to everyone (owner, Dec 12)
    }
    if (FYI_API.test(u.pathname)) return fyiApi(req, u.pathname);
    if (LIVE_API.test(u.pathname)) return liveApi(u.pathname);
    if (u.pathname === "/api/versus") return versus(req, env, await tierOfReq(req, env, ctx));
    const mb = u.pathname.match(/^\/api\/member\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (mb) return member(env, mb[1]);
    const hm = u.pathname.match(/^\/api\/holdings\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (hm) return holdings(env, ctx, hm[1]);
    const m = u.pathname.match(/^\/api\/recap\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (m) return recap(req, env, ctx, m[1]);
    const ms = u.pathname.match(/^\/api\/missed\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (ms) return missed(req, env, ctx, ms[1]);
    if (u.pathname === "/api/img") return img(u);
    if (u.pathname.startsWith("/api/community/") || u.pathname.startsWith("/api/auth/")) {
      if (!env.DB || !env.SESSION_SECRET) return json({ me: null, comments: [], readOnly: true });
      if (!schemaReady) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); for (const m of MIGRATIONS) await env.DB.prepare(m).run().catch(() => {}); schemaReady = true; }
      const r = await commune(req, communeCtx(env, ctx));
      if (r) return r;
    }
    // the juicy files: holders and whales only (checked against the signed-in wallet's live $Printer balance)
    const need = needFor(u.pathname);
    if (need) {
      const tier = env.DB && env.SESSION_SECRET ? await (async () => { if (!schemaReady) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); for (const m of MIGRATIONS) await env.DB.prepare(m).run().catch(() => {}); schemaReady = true; } return gate(req, communeCtx(env, ctx)); })() : "free";
      if (RANK[tier] < RANK[need]) return json({ locked: need, tier, need: need === "whale" ? communeCtx(env, ctx).whaleMin : communeCtx(env, ctx).holderMin }, 403);
      const res = await env.ASSETS.fetch(req);
      const body = res.ok && NO_NAME.test(u.pathname) ? unnamed(await res.text()) : res.body;
      return new Response(body, { status: res.status, headers: { "content-type": "application/json", "cache-control": "private, no-store" } });
    }
    if (u.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
    if (u.pathname === "/favicon.ico") return harden(await env.ASSETS.fetch(new URL("/assets/printer-icon.svg", req.url)));
    if (PAGE.test(u.pathname)) {
      const bounce = await ssoOnVisit(req, env, ctx, u).catch((e) => { console.warn("printer login check skipped", e?.message); return null; });
      if (bounce) return bounce;
      recordLoad(env, ctx, req, u);
      const page = harden(await env.ASSETS.fetch(new URL("/index.html", req.url)));
      page.headers.set("cache-control", "no-cache"); // always the newest HTML, which names the newest files
      return page;
    }
    let res = await env.ASSETS.fetch(req);
    if (res.ok && NO_NAME.test(u.pathname)) { const h = new Headers(res.headers); h.delete("content-length"); h.delete("etag"); res = new Response(unnamed(await res.text()), { status: res.status, headers: h }); }
    // anything printer.fyi doesn't serve still goes to the same path on printerlaunch.com, as it always has
    if (res.status === 404 && !/^\/(data|assets)\//.test(u.pathname)) return Response.redirect("https://printerlaunch.com" + u.pathname + u.search, 302);
    const out = harden(res);
    if (res.ok) {
      const cc = cacheFor(u);
      if (cc) out.headers.set("cache-control", cc);
    }
    return out;
  },
};

// Files named with this build's id (?v=, stamped by tools/build-id.mjs) never change: browsers keep them for a year
// and never ask again. An old id (an old page still open after a deploy) is served but not pinned. Data without an
// id is fresh for a minute, then refreshed in the background. Pictures keep a day.
function cacheFor(u) {
  const v = u.searchParams.get("v");
  if (v) return BUILD && v === BUILD ? "public, max-age=31536000, immutable" : "no-cache";
  if (/^\/data\/.+\.json$/.test(u.pathname)) return "public, max-age=60, stale-while-revalidate=600";
  if (u.pathname.startsWith("/assets/")) return "public, max-age=86400, stale-while-revalidate=604800";
  return null;
}
