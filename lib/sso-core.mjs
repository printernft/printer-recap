// Printer one login: the shared session store (D1 `printer-sso`), used by the hub (id.printerlaunch.com) and by
// every Printer site that joins. Each site keeps its own cookie; this store says "this browser already proved this
// account" and lets a site sign out everywhere. Keep this file identical in the hub and in every site (a test checks).
//
// A hub session is only created right after a site has checked a real proof (today a wallet signature; X and email
// later use the same table with another `method`). Codes are random, stored hashed, single use, 60 seconds, bound to
// one site, and only work together with a state cookie the same browser set before leaving.

export const HUB_HOST = "id.printerlaunch.com";
export const HUB = "https://" + HUB_HOST;
export const SITES = ["printerlaunch.com", "printer.world", "printer.fyi"];
export const SESSION_MS = 90 * 864e5; // stay signed in 90 days, renewed whenever used
export const TOUCH_MS = 864e5; // renew at most once a day (keeps D1 writes rare)
export const CODE_MS = 60e3;
export const STATE_COOKIE = "printer_sso_state";
export const CHECKED_COOKIE = "printer_sso_checked";
export const CHECK_EVERY_S = 6 * 3600; // a signed-out browser asks the hub at most every 6 hours (Sign in always asks)

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const rand = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(String(s))));
const TOKEN = /^[a-f0-9]{64}$/;
export const isToken = (s) => typeof s === "string" && TOKEN.test(s);
export const isSid = (s) => typeof s === "string" && /^[a-f0-9]{32}$/.test(s);

export function cookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// a return path on one of the Printer sites: same-site path only, never another host
export function safePath(value) {
  const v = String(value || "/");
  if (v.length > 1500 || !v.startsWith("/") || v.startsWith("//") || /[\\\u0000- \u007f]/.test(v)) return "/";
  try { const u = new URL(v, "https://x.invalid"); return u.host === "x.invalid" ? u.pathname + u.search + u.hash : "/"; } catch { return "/"; }
}

// ----- sessions -----
export async function createSession(db, { wallet = null, profileId = null, method, source, now = Date.now() }) {
  const sid = rand(16);
  await db.prepare("INSERT INTO sso_sessions (sid, token_hash, wallet, profile_id, method, source, created_at, seen_at, expires_at, revoked_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL)")
    .bind(sid, wallet, profileId, method, source, now, now, now + SESSION_MS).run();
  return { sid, expiresAt: now + SESSION_MS };
}
export async function live(db, sid, now = Date.now()) {
  if (!isSid(sid)) return null;
  return (await db.prepare("SELECT * FROM sso_sessions WHERE sid = ? AND revoked_at IS NULL AND expires_at > ?").bind(sid, now).first()) || null;
}
export async function byToken(db, token, now = Date.now()) {
  if (!isToken(token)) return null;
  return (await db.prepare("SELECT * FROM sso_sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?").bind(await sha(token), now).first()) || null;
}
export async function touch(db, row, now = Date.now()) {
  if (!row || now - Number(row.seen_at) < TOUCH_MS) return row;
  await db.prepare("UPDATE sso_sessions SET seen_at = ?, expires_at = ? WHERE sid = ? AND revoked_at IS NULL").bind(now, now + SESSION_MS, row.sid).run();
  return { ...row, seen_at: now, expires_at: now + SESSION_MS };
}
export async function revoke(db, sid, now = Date.now()) {
  if (!isSid(sid)) return;
  await db.prepare("UPDATE sso_sessions SET revoked_at = ? WHERE sid = ? AND revoked_at IS NULL").bind(now, sid).run();
}

// ----- one-time codes -----
// kind "register": a site just checked a proof and sends the browser to the hub to remember it.
// kind "login": the hub vouches to one site that this browser is signed in.
export async function mintCode(db, { sid, kind, audience, stateHash = null, now = Date.now() }) {
  const code = rand(32);
  await db.batch([
    db.prepare("DELETE FROM sso_codes WHERE expires_at < ?").bind(now),
    db.prepare("INSERT INTO sso_codes (code_hash, sid, kind, audience, state_hash, hub_token_hash, prev_sid, expires_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)").bind(await sha(code), sid, kind, audience, stateHash, now + CODE_MS),
  ]);
  return code;
}
// the hub notes which hub token a register code will bind, without using the code up (the site confirms it)
export async function stageRegister(db, { code, hubTokenHash, prevSid = null, now = Date.now() }) {
  if (!isToken(code)) return null;
  return (await db.prepare("UPDATE sso_codes SET hub_token_hash = ?, prev_sid = ? WHERE code_hash = ? AND kind = 'register' AND hub_token_hash IS NULL AND expires_at > ? RETURNING sid, audience")
    .bind(hubTokenHash, prevSid, await sha(code), now).first()) || null;
}
// a site uses a code up: right kind, right site, not expired, and the browser's state cookie matches
export async function takeCode(db, { code, kind, audience, state, now = Date.now() }) {
  if (!isToken(code) || !isToken(state)) return null;
  const row = await db.prepare("DELETE FROM sso_codes WHERE code_hash = ? RETURNING *").bind(await sha(code)).first();
  if (!row || row.kind !== kind || row.audience !== audience || !(Number(row.expires_at) > now) || row.state_hash !== await sha(state)) return null;
  const session = await live(db, row.sid, now);
  if (!session) return null;
  if (kind === "register") {
    if (!isToken(row.hub_token_hash)) return null;
    await db.prepare("UPDATE sso_sessions SET token_hash = ? WHERE sid = ? AND revoked_at IS NULL").bind(row.hub_token_hash, row.sid).run();
    // a different account signing in on this browser replaces the previous one everywhere
    if (row.prev_sid && row.prev_sid !== row.sid) {
      const prev = await live(db, row.prev_sid, now);
      if (prev && (prev.wallet !== session.wallet || prev.profile_id !== session.profile_id)) await revoke(db, row.prev_sid, now);
    }
  }
  return session;
}

// a site's cookie helper for the two short sign-in cookies
export const siteCookie = (name, value, maxAge) => `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

// a top-level page visit from a person's browser (not a bot, not a fetch): the only time a site may bounce to the hub
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|slack|discord|telegram|whatsapp|twitter|linkedin|skype|curl|wget|python|go-http|headless|lighthouse|pagespeed/i;
export function canBounce(request) {
  if (request.method !== "GET") return false;
  const h = request.headers;
  if (h.get("sec-fetch-mode") !== "navigate" || (h.get("sec-fetch-dest") && h.get("sec-fetch-dest") !== "document")) return false;
  if (!(h.get("accept") || "").includes("text/html")) return false;
  if (BOT.test(h.get("user-agent") || "")) return false;
  if (h.get("purpose") === "prefetch" || h.get("sec-purpose")) return false;
  return true;
}
