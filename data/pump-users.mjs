// A small index of every pump.fun account we have fetched (KOLs, the roster, $Printer holders), for the search box:
// username, wallet, followers, picture, X. pump.fun has no public search by partial name, so this covers the people we
// know; any other exact username is looked up live through /api/pump-user/<name>.
// node data/pump-users.mjs   writes site/data/pump-users.json
import fs from "node:fs";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const CACHE = path.join(HERE, "roster", "pump-cache");
const out = new Map();
for (const f of fs.readdirSync(CACHE)) {
  if (!/^users_[1-9A-HJ-NP-Za-km-z]{32,44}\.json$/.test(f)) continue;
  let u;
  try { u = JSON.parse(fs.readFileSync(path.join(CACHE, f), "utf8")); } catch { continue; }
  if (!u?.username || !u.address || u.is_banned) continue;
  out.set(u.address, { u: u.username, a: u.address, f: u.followers || 0, p: u.profile_image || null, x: u.x_username || null });
}
const list = [...out.values()].sort((a, b) => b.f - a.f);
fs.writeFileSync(path.join(HERE, "..", "site", "data", "pump-users.json"), JSON.stringify(list));
console.log(`pump users: ${list.length}`);
