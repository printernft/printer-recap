// Printer sign-in and community comments, shared by the Cloudflare Worker (D1) and the local server (node:sqlite).
// Sign-in is the same as printerlaunch.com: the wallet signs a message that names the site it is on. It costs
// nothing and sends no transaction. Challenges are stateless (HMAC), so signing in writes nothing to the database.
//
// handle(request, ctx) -> Response | null
// ctx: { db: { all(sql, ...args), run(sql, ...args) }, secret, owners: Set<wallet>, profile(wallet) -> {name,x,pfp}|null,
//        balance(wallet) -> $Printer held (number), holderMin, whaleMin }
// Tiers: free (anyone), holder (holderMin+ $Printer), whale (whaleMin+ $Printer). gate(request, ctx) -> tier for data files.

const enc = new TextEncoder();
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) throw new Error("bad base58"); n = n * 58n + BigInt(i); }
  const out = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c === "1") out.unshift(0); else break; }
  return new Uint8Array(out);
}
const b64decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
const same = (a, b) => { if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const isWallet = (w) => typeof w === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w) && (() => { try { return b58decode(w).length === 32; } catch { return false; } })();
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const clean = (s, n) => String(s || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const okTarget = (t) => /^(kol:[a-z0-9_:.-]{1,60}|coin:[1-9A-HJ-NP-Za-km-z]{32,44}|wallet:[1-9A-HJ-NP-Za-km-z]{32,44})$/i.test(t || "");
const DAY = 864e5, SESSION_DAYS = 30, CHALLENGE_MIN = 10;

export const MIGRATIONS = ["ALTER TABLE users ADD COLUMN src TEXT"];
export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, target TEXT NOT NULL, wallet TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL, hidden TEXT, reply TEXT)",
  "CREATE INDEX IF NOT EXISTS comments_target ON comments (target, at)",
  "CREATE INDEX IF NOT EXISTS comments_wallet ON comments (wallet, at)",
  "CREATE TABLE IF NOT EXISTS likes (comment TEXT NOT NULL, wallet TEXT NOT NULL, PRIMARY KEY (comment, wallet))",
  "CREATE TABLE IF NOT EXISTS reports (comment TEXT NOT NULL, wallet TEXT NOT NULL, PRIMARY KEY (comment, wallet))",
  "CREATE TABLE IF NOT EXISTS users (wallet TEXT PRIMARY KEY, name TEXT, x TEXT, pfp TEXT, src TEXT, holder INTEGER, printer REAL, updated TEXT)",
];

// Sign In With Solana (the standard Phantom, Solflare and Backpack check), fields in the standard's order.
const STATEMENT = "Sign in to Printer. This only proves you own this wallet. It costs nothing and sends no transaction.";
function siwsInput(origin, now) {
  return {
    domain: new URL(origin).host,
    statement: STATEMENT,
    uri: origin,
    version: "1",
    chainId: "mainnet",
    nonce: hex(crypto.getRandomValues(new Uint8Array(12))),
    issuedAt: new Date(now).toISOString(),
    expirationTime: new Date(now + CHALLENGE_MIN * 60e3).toISOString(),
  };
}
function siwsText(i, wallet) {
  return `${i.domain} wants you to sign in with your Solana account:\n${wallet}\n\n${i.statement}\n\nURI: ${i.uri}\nVersion: ${i.version}\nChain ID: ${i.chainId}\nNonce: ${i.nonce}\nIssued At: ${i.issuedAt}\nExpiration Time: ${i.expirationTime}`;
}
const field = (text, name) => (text.split("\n").find((l) => l.startsWith(name + ": ")) || "").slice(name.length + 2).trim();

// The session cookie: wallet.expiry.mac, or wallet.expiry.sid.mac when the sign-in is part of the shared Printer
// login (sid = the id.printerlaunch.com session; signing out anywhere ends it, so this cookie stops counting too).
export async function sessionOf(request, secret) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)pr_wallet=([^;]+)/);
  if (!m) return null;
  const parts = decodeURIComponent(m[1]).split(".");
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [wallet, exp] = parts, sid = parts.length === 4 ? parts[2] : null, mac = parts[parts.length - 1];
  if (!isWallet(wallet) || !(+exp > Date.now()) || (sid && !/^[a-f0-9]{32}$/.test(sid))) return null;
  const msg = sid ? `session.${wallet}.${exp}.${sid}` : `session.${wallet}.${exp}`;
  return same(mac, (await hmac(secret, msg)).slice(0, 40)) ? { wallet, exp: +exp, sid } : null;
}
// sso (optional): { alive(sid) -> row|null } from the shared login store
export async function session(request, secret, sso) {
  const s = await sessionOf(request, secret);
  if (!s) return null;
  if (s.sid && sso && !(await sso.alive(s.sid))) return null;
  return s.wallet;
}
export async function sessionCookie(secret, wallet, until, sid, secure = true) {
  const msg = sid ? `session.${wallet}.${until}.${sid}` : `session.${wallet}.${until}`;
  const mac = (await hmac(secret, msg)).slice(0, 40);
  const value = sid ? `${wallet}.${until}.${sid}.${mac}` : `${wallet}.${until}.${mac}`;
  return `pr_wallet=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor((until - Date.now()) / 1000))}${secure ? "; Secure" : ""}`;
}
const clearCookie = (secure) => `pr_wallet=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
function jsonCookies(obj, list, status = 200) {
  const h = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const c of list) if (c) h.append("set-cookie", c);
  return new Response(JSON.stringify(obj), { status, headers: h });
}

const tierFor = (printer, ctx, owner) => owner || printer >= ctx.whaleMin ? "whale" : printer >= ctx.holderMin ? "holder" : "free";

// the signed-in wallet's profile and $Printer balance, refreshed daily (or on ?refresh, at most once a minute)
export async function userOf(w, ctx, refresh = false) {
  if (!w) return null;
  const { db } = ctx;
  let [row] = await db.all("SELECT wallet, name, x, pfp, src, holder, printer, updated FROM users WHERE wallet = ?", w);
  const age = row ? Date.now() - Date.parse(row.updated || 0) : Infinity;
  const legacy = row && !row.src; // cached before the Printer profile lookup: refresh on the next visit
  if (!row || age > DAY || ((refresh || legacy) && age > 60e3)) {
    // a profile answer replaces the cached one (so a hidden X disappears); a failed lookup keeps what we had
    let pr = null, failed = false;
    try { pr = await ctx.profile?.(w); } catch { failed = true; }
    const keep = failed || !pr;
    const bal = await ctx.balance?.(w).catch(() => null);
    const printer = bal == null ? Number(row?.printer) || 0 : bal;
    row = { wallet: w, name: keep ? row?.name ?? null : pr.name ?? null, x: keep ? row?.x ?? null : pr.x ?? null, pfp: keep ? row?.pfp ?? null : pr.pfp ?? null, src: keep ? row?.src ?? null : pr.source ?? null, printer, holder: printer >= ctx.holderMin ? 1 : 0, updated: new Date().toISOString() };
    await db.run("INSERT INTO users (wallet, name, x, pfp, src, holder, printer, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET name = excluded.name, x = excluded.x, pfp = excluded.pfp, src = excluded.src, holder = excluded.holder, printer = excluded.printer, updated = excluded.updated", w, row.name, row.x, row.pfp, row.src, row.holder, printer, row.updated);
  }
  const owner = ctx.owners.has(w);
  const printer = Number(row.printer) || 0;
  return { wallet: w, name: row.name, x: row.x, pfp: row.pfp, printer, holder: printer > 0, tier: tierFor(printer, ctx, owner), owner };
}

// which data files need which tier; the free site reads the -public versions
export const GATED = [[/^\/data\/(identities|graph)\.json$/, "holder"], [/^\/data\/coin\/[1-9A-HJ-NP-Za-km-z]{32,44}\.json$/, "holder"], [/^\/data\/(hidden|tails)\.json$/, "whale"]];
export const RANK = { free: 0, holder: 1, whale: 2 };
export const needFor = (path) => (GATED.find(([re]) => re.test(path)) || [])[1] || null;

// the tier of whoever is asking (for gated data files)
export async function gate(request, ctx) {
  const w = await session(request, ctx.secret, ctx.sso);
  if (!w) return "free";
  return (await userOf(w, ctx)).tier;
}

export async function handle(request, ctx) {
  const u = new URL(request.url);
  const p = u.pathname;
  if (!p.startsWith("/api/auth/") && !p.startsWith("/api/community/")) return null;
  const { db, secret } = ctx;
  const secure = u.protocol === "https:" ? "; Secure" : "";
  const body = async () => { try { return JSON.parse((await request.text()).slice(0, 20000) || "{}"); } catch { return {}; } };
  if (request.method === "POST" && request.headers.get("origin") && request.headers.get("origin") !== u.origin) return json({ error: "Use the page on this site." }, 403);
  const wallet = await session(request, secret, ctx.sso);

  const meOf = (w, refresh) => userOf(w, ctx, refresh);

  // ----- sign-in -----
  // the page asks for a sign-in request; the wallet signs it (its own signIn, or signMessage of our text)
  if (p === "/api/auth/challenge" && request.method === "POST") {
    const b = await body();
    const input = siwsInput(u.origin, Date.now());
    const token = await hmac(secret, `siws|${input.domain}|${input.nonce}|${input.issuedAt}|${input.expirationTime}`);
    return json({ input, token, message: isWallet(b.wallet) ? siwsText(input, b.wallet) : null });
  }
  if (p === "/api/auth/verify" && request.method === "POST") {
    const b = await body();
    const fail = (why, code = 400) => json({ error: why }, code);
    let bytes;
    try { bytes = b64decode(String(b.signedMessage || "")); } catch { return fail("The wallet sent back something we could not read. Try again."); }
    const text = new TextDecoder().decode(bytes);
    const lines = text.split("\n");
    const w = (lines[1] || "").trim();
    const nonce = field(text, "Nonce"), issuedAt = field(text, "Issued At"), exp = field(text, "Expiration Time");
    if (lines[0] !== `${u.host} wants you to sign in with your Solana account:`) return fail(`That sign-in was for a different site (${(lines[0] || "").split(" ")[0] || "unknown"}).`);
    if (!isWallet(w)) return fail("The signed message has no wallet address.");
    if (!same(String(b.token || ""), await hmac(secret, `siws|${u.host}|${nonce}|${issuedAt}|${exp}`))) return fail("That sign-in request is not one this site made. Try again.");
    if (!(Date.parse(exp) > Date.now())) return fail("That sign-in request expired. Try again.");
    let ok = false;
    try {
      const key = await crypto.subtle.importKey("raw", b58decode(w), { name: "Ed25519" }, false, ["verify"]);
      ok = await crypto.subtle.verify({ name: "Ed25519" }, key, b64decode(String(b.signature || "")), bytes);
    } catch { ok = false; }
    if (!ok) return fail("The wallet signature did not check out.", 401);
    // join the shared Printer login when it is switched on; signing in here still works on its own if it is not
    let shared = null;
    if (ctx.sso) { try { shared = await ctx.sso.start(w, u.host, String(b.return || "/")); } catch (e) { console.warn("printer login hub unavailable", e?.message); } }
    const until = shared ? shared.expiresAt : Date.now() + SESSION_DAYS * DAY;
    return jsonCookies({ me: await meOf(w, true), next: shared?.next || null }, [await sessionCookie(secret, w, until, shared?.sid || null, !!secure), shared?.cookie]);
  }
  if (p === "/api/auth/logout" && request.method === "POST") {
    // signing out here signs out everywhere: the shared login ends, so every Printer site drops it
    const s = await sessionOf(request, secret);
    if (s?.sid && ctx.sso) await ctx.sso.end(s.sid).catch(() => {});
    return jsonCookies({ me: null }, [clearCookie(!!secure), ctx.sso?.checkedCookie]);
  }
  if (p === "/api/auth/me" || p === "/api/community/me") {
    const tiers = { holder: ctx.holderMin, whale: ctx.whaleMin }, shared = !!ctx.sso?.enabledFor?.(u.host);
    const s = await sessionOf(request, secret);
    if (s?.sid && ctx.sso) {
      // ended elsewhere: drop the cookie; still on: keep it alive as long as the shared login (renewed daily)
      const row = await ctx.sso.alive(s.sid, true);
      if (!row) return jsonCookies({ me: null, tiers, shared }, [clearCookie(!!secure)]);
      const out = { me: await meOf(s.wallet, u.searchParams.has("refresh")), tiers, shared };
      return jsonCookies(out, [Number(row.expires_at) > s.exp + DAY ? await sessionCookie(secret, s.wallet, Number(row.expires_at), s.sid, !!secure) : null]);
    }
    return json({ me: await meOf(wallet, u.searchParams.has("refresh")), tiers, shared });
  }

  // ----- comments -----
  const me = wallet ? { wallet, owner: ctx.owners.has(wallet) } : null;
  const view = (c) => ({ id: c.id, target: c.target, wallet: c.wallet, name: c.name || null, x: c.x || null, pfp: c.pfp || null, holder: !!c.holder, body: c.hidden ? null : c.body, at: c.at, hidden: c.hidden || false, mine: c.wallet === wallet, likes: Number(c.likes) || 0, liked: !!c.liked, reply: c.reply || null });
  const SELECT = "SELECT c.*, u.name, u.x, u.pfp, u.src, u.holder, (SELECT COUNT(*) FROM likes l WHERE l.comment = c.id) AS likes, (SELECT 1 FROM likes l WHERE l.comment = c.id AND l.wallet = ?) AS liked FROM comments c LEFT JOIN users u ON u.wallet = c.wallet";
  if (p === "/api/community/comments" && request.method === "GET") {
    const t = u.searchParams.get("target");
    if (!okTarget(t)) return json({ error: "bad target" }, 400);
    const rows = await db.all(`${SELECT} WHERE c.target = ? AND (c.hidden IS NULL OR ?) ORDER BY c.at DESC LIMIT 200`, wallet || "", t, me?.owner ? 1 : 0);
    const fromPrinter = [...new Set(rows.filter((r) => r.src === "printer").map((r) => r.wallet))];
    const stillPublic = fromPrinter.length ? await ctx.visible?.(fromPrinter).catch(() => null) : null;
    if (stillPublic) for (const r of rows) if (r.src === "printer" && !stillPublic.has(r.wallet)) { r.name = null; r.x = null; r.pfp = null; }
    return json({ me, comments: rows.map(view) });
  }
  if (p === "/api/community/comments" && request.method === "POST") {
    if (!me) return json({ error: "Sign in with your wallet to comment." }, 401);
    const b = await body();
    if (!okTarget(b.target)) return json({ error: "bad target" }, 400);
    const text = clean(b.body, 500);
    if (text.length < 2) return json({ error: "Say a little more." }, 400);
    const [last] = await db.all("SELECT at FROM comments WHERE wallet = ? ORDER BY at DESC LIMIT 1", wallet);
    if (last && Date.now() - Date.parse(last.at) < 20000) return json({ error: "Slow down: one comment every 20 seconds." }, 429);
    await meOf(wallet);
    const id = crypto.randomUUID();
    await db.run("INSERT INTO comments (id, target, wallet, body, at, hidden, reply) VALUES (?, ?, ?, ?, ?, NULL, ?)", id, b.target, wallet, text, new Date().toISOString(), typeof b.reply === "string" ? b.reply.slice(0, 40) : null);
    const [c] = await db.all(`${SELECT} WHERE c.id = ?`, wallet, id);
    return json({ comment: view(c) });
  }
  const act = p.match(/^\/api\/community\/comments\/([0-9a-f-]{36})\/(like|report|hide|unhide|delete)$/);
  if (act && request.method === "POST") {
    if (!me) return json({ error: "Sign in with your wallet first." }, 401);
    const [c] = await db.all("SELECT * FROM comments WHERE id = ?", act[1]);
    if (!c) return json({ error: "not found" }, 404);
    const a = act[2];
    if (a === "like") {
      const [has] = await db.all("SELECT 1 AS y FROM likes WHERE comment = ? AND wallet = ?", c.id, wallet);
      if (has) await db.run("DELETE FROM likes WHERE comment = ? AND wallet = ?", c.id, wallet);
      else await db.run("INSERT OR IGNORE INTO likes (comment, wallet) VALUES (?, ?)", c.id, wallet);
    }
    if (a === "report") {
      await db.run("INSERT OR IGNORE INTO reports (comment, wallet) VALUES (?, ?)", c.id, wallet);
      const [n] = await db.all("SELECT COUNT(*) AS n FROM reports WHERE comment = ?", c.id);
      if (Number(n.n) >= 3 && !c.hidden) await db.run("UPDATE comments SET hidden = 'reported' WHERE id = ?", c.id);
    }
    if ((a === "hide" || a === "unhide") && !me.owner) return json({ error: "Moderators only." }, 403);
    if (a === "hide") await db.run("UPDATE comments SET hidden = 'owner' WHERE id = ?", c.id);
    if (a === "unhide") await db.run("UPDATE comments SET hidden = NULL WHERE id = ?", c.id);
    if (a === "delete") {
      if (c.wallet !== wallet && !me.owner) return json({ error: "Not yours." }, 403);
      await db.run("DELETE FROM comments WHERE id = ?", c.id);
      await db.run("DELETE FROM likes WHERE comment = ?", c.id);
      await db.run("DELETE FROM reports WHERE comment = ?", c.id);
      return json({ deleted: true });
    }
    const [v] = await db.all(`${SELECT} WHERE c.id = ?`, wallet, c.id);
    return json({ comment: view(v) });
  }
  return json({ error: "unknown" }, 404);
}
