// Community comments under KOL profiles, coin charts and wallets. Local build: a JSON file store and a
// test sign-in. In production the same API moves into the printer.fyi Worker (D1) and sign-in comes from
// the shared Printer login (wallet + X), so every comment carries a linked X account.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function community(ROOT) {
  const DIR = path.join(ROOT, "data", "community");
  fs.mkdirSync(DIR, { recursive: true });
  const FILE = path.join(DIR, "comments.json");
  const SECRET_FILE = path.join(DIR, ".session-secret");
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString("hex"));
  const SECRET = fs.readFileSync(SECRET_FILE, "utf8").trim();
  const OWNERS = new Set((process.env.OWNER_X || "printer_launch").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean));
  let db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : { comments: [] };
  const save = () => { fs.writeFileSync(FILE + ".tmp", JSON.stringify(db, null, 1)); fs.renameSync(FILE + ".tmp", FILE); };
  const lastPost = new Map();

  const sign = (x) => { const v = `${x}.${Date.now()}`; return v + "." + crypto.createHmac("sha256", SECRET).update(v).digest("hex").slice(0, 32); };
  function session(req) {
    const m = (req.headers.cookie || "").match(/(?:^|;\s*)pr_session=([^;]+)/);
    if (!m) return null;
    const [x, at, mac] = decodeURIComponent(m[1]).split(".");
    if (!x || !mac || crypto.createHmac("sha256", SECRET).update(`${x}.${at}`).digest("hex").slice(0, 32) !== mac) return null;
    if (Date.now() - +at > 30 * 864e5) return null;
    return { x, owner: OWNERS.has(x.toLowerCase()) };
  }
  const clean = (s, n) => String(s || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
  const okTarget = (t) => /^(kol:[a-z0-9_:.-]{1,60}|coin:[1-9A-HJ-NP-Za-km-z]{32,44}|wallet:[1-9A-HJ-NP-Za-km-z]{32,44})$/i.test(t || "");
  const view = (c, me) => ({ id: c.id, target: c.target, x: c.x, body: c.hidden ? null : c.body, at: c.at, hidden: !!c.hidden, mine: me?.x === c.x, likes: c.likes?.length || 0, liked: !!me && (c.likes || []).includes(me.x), reply: c.reply || null });
  const send = (res, code, obj, headers = {}) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers }); res.end(JSON.stringify(obj)); };
  async function body(req) { let b = ""; for await (const ch of req) { b += ch; if (b.length > 20000) break; } try { return JSON.parse(b || "{}"); } catch { return {}; } }

  // returns true when it handled the request
  return async function handle(req, res, u) {
    if (!u.pathname.startsWith("/api/community/")) return false;
    const me = session(req);
    const route = u.pathname.slice("/api/community/".length);
    if (route === "me") return send(res, 200, { me }), true;
    if (route === "test-login" && req.method === "POST") {
      // LOCAL TEST ONLY: stands in for "Sign in with Printer" (wallet + X) until the shared login exists
      const b = await body(req);
      const x = clean(b.x, 20).replace(/^@/, "");
      if (!/^[A-Za-z0-9_]{1,20}$/.test(x)) return send(res, 400, { error: "Enter an X handle" }), true;
      return send(res, 200, { me: { x, owner: OWNERS.has(x.toLowerCase()) } }, { "set-cookie": `pr_session=${encodeURIComponent(sign(x))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}` }), true;
    }
    if (route === "logout" && req.method === "POST") return send(res, 200, { me: null }, { "set-cookie": "pr_session=; Path=/; Max-Age=0" }), true;
    if (route === "comments" && req.method === "GET") {
      const t = u.searchParams.get("target");
      if (!okTarget(t)) return send(res, 400, { error: "bad target" }), true;
      const list = db.comments.filter((c) => c.target === t && (!c.hidden || me?.owner)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
      return send(res, 200, { me, comments: list.map((c) => view(c, me)) }), true;
    }
    if (route === "comments" && req.method === "POST") {
      if (!me) return send(res, 401, { error: "Sign in with X to comment" }), true;
      const b = await body(req);
      if (!okTarget(b.target)) return send(res, 400, { error: "bad target" }), true;
      const text = clean(b.body, 500);
      if (text.length < 2) return send(res, 400, { error: "Say a little more" }), true;
      if (Date.now() - (lastPost.get(me.x) || 0) < 20000) return send(res, 429, { error: "Slow down: one comment every 20 seconds" }), true;
      lastPost.set(me.x, Date.now());
      const c = { id: crypto.randomUUID(), target: b.target, x: me.x, body: text, at: new Date().toISOString(), reports: [], likes: [], reply: typeof b.reply === "string" ? b.reply.slice(0, 40) : null };
      db.comments.push(c); save();
      return send(res, 200, { comment: view(c, me) }), true;
    }
    const act = route.match(/^comments\/([0-9a-f-]{36})\/(like|report|hide|unhide|delete)$/);
    if (act && req.method === "POST") {
      if (!me) return send(res, 401, { error: "Sign in with X first" }), true;
      const c = db.comments.find((x) => x.id === act[1]);
      if (!c) return send(res, 404, { error: "not found" }), true;
      const a = act[2];
      if (a === "like") { c.likes ||= []; c.likes = c.likes.includes(me.x) ? c.likes.filter((x) => x !== me.x) : [...c.likes, me.x]; }
      if (a === "report") { c.reports ||= []; if (!c.reports.includes(me.x)) c.reports.push(me.x); if (c.reports.length >= 3) c.hidden = "reported"; }
      if ((a === "hide" || a === "unhide") && !me.owner) return send(res, 403, { error: "owner only" }), true;
      if (a === "hide") c.hidden = "owner";
      if (a === "unhide") c.hidden = false;
      if (a === "delete") { if (c.x !== me.x && !me.owner) return send(res, 403, { error: "not yours" }), true; db.comments = db.comments.filter((x) => x !== c); save(); return send(res, 200, { deleted: true }), true; }
      save();
      return send(res, 200, { comment: view(c, me) }), true;
    }
    return send(res, 404, { error: "unknown" }), true;
  };
}
