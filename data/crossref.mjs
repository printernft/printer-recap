// Cross-reference: who is behind each wallet, and how sure we are.
// Every source that ties a wallet to a person (by X handle) is a vote with a weight. Votes combine as
// 1 - product(1 - weight), so two independent sources agreeing beat either alone. When sources tie
// one wallet to different people, each claim is marked "disputed" and scaled down.
// node data/crossref.mjs     writes data/roster/identities.json and site/data/identities.json
import fs from "node:fs";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const R = path.join(HERE, "roster");
const SITE = path.join(HERE, "..", "site", "data");
const read = (f, d = null) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : d);

// How much each kind of evidence says "this wallet is this person"
export const WEIGHTS = {
  pump_profile: 0.9, // the wallet's own pump.fun profile links that X account (set by the owner)
  kolscan: 0.85, // Kolscan's directory (KOLs apply to be listed)
  cabalspy: 0.75, // CabalSpy's KOL leaderboard label
  money_link: 0.45, // moves SOL/USDC both ways with the person's known wallet, more than once
  self_post: 0.95, // the person posted the address themselves (data/roster/attributions.json)
  tracker_report: 0.7, // a named on-chain investigator or tracker attributed it publicly
  // trading-behaviour links use their own link score times 0.8
};
const handle = (s) => {
  if (!s) return null;
  const m = String(s).match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,20})/i);
  const h = (m ? m[1] : String(s)).replace(/^@/, "").trim().toLowerCase();
  return /^[a-z0-9_]{1,20}$/.test(h) ? h : null;
};

const claims = new Map(); // wallet -> Map(identityKey -> [{source, weight, note}])
const meta = new Map(); // identityKey -> { names:Set, pfp, x }
// a person's own public denial beats any directory: that wallet is never theirs here
const ATTR = read(path.join(R, "attributions.json"), { claims: [], denials: [] });
const denied = new Set(ATTR.denials.map((d) => `${d.wallet}|${d.x.toLowerCase()}`));
function claim(wallet, key, source, weight, extra = {}) {
  if (!wallet || !key) return;
  if (denied.has(`${wallet}|${key}`)) return;
  if (!claims.has(wallet)) claims.set(wallet, new Map());
  const m = claims.get(wallet);
  if (!m.has(key)) m.set(key, []);
  if (!m.get(key).some((c) => c.source === source)) m.get(key).push({ source, weight, ...(extra.note ? { note: extra.note } : {}), ...(extra.url ? { url: extra.url } : {}) });
  const id = meta.get(key) || { names: new Set(), pfp: null, x: key };
  if (extra.name) id.names.add(extra.name);
  if (extra.pfp && !id.pfp) id.pfp = extra.pfp;
  meta.set(key, id);
}

// 1. Kolscan
for (const k of read(path.join(R, "kolscan-kols.json"), [])) claim(k.wallet, handle(k.twitter) || "name:" + k.name.toLowerCase(), "kolscan", WEIGHTS.kolscan, { name: k.name, pfp: k.pfp });
// 2. CabalSpy (name ; wallet ; x per line)
const cs = path.join(R, "cabalspy-kol-sol-20261210.txt");
if (fs.existsSync(cs)) for (const line of fs.readFileSync(cs, "utf8").split(/\r?\n/)) {
  const parts = line.split(" ; ");
  const wallet = parts.find((p) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(p));
  if (!wallet) continue;
  const name = parts.slice(0, parts.indexOf(wallet)).join(" ; ").trim();
  const x = parts.at(-1) !== wallet ? parts.at(-1) : null;
  claim(wallet, handle(x) || "name:" + name.toLowerCase(), "cabalspy", WEIGHTS.cabalspy, { name });
}
// 3. pump.fun profiles (the wallet's own profile says which X account it belongs to)
for (const w of read(path.join(R, "roster.json"), [])) if (w.x) claim(w.wallet, handle(w.x), "pump_profile", WEIGHTS.pump_profile, { name: w.username, pfp: w.pumpPfp });

// 3b. public attributions outside the directories: the person's own post, or a named tracker's report
for (const a of ATTR.claims) claim(a.wallet, a.x.toLowerCase(), a.type === "self" ? "self_post" : "tracker_report", a.type === "self" ? WEIGHTS.self_post : WEIGHTS.tracker_report, { name: a.name, note: `${a.source}${a.date ? ", " + a.date : ""}: ${a.note}`, url: a.url });

// identities known so far: X handle -> wallets with a direct claim
const identityWallets = new Map();
for (const [wallet, m] of claims) for (const key of m.keys()) (identityWallets.get(key) || identityWallets.set(key, new Set()).get(key)).add(wallet);
const keyOfWallet = (w) => { const m = claims.get(w); if (!m) return null; return [...m.entries()].sort((a, b) => b[1].length - a[1].length)[0][0]; };

// 4. money links and trading-behaviour links from our own analysis
const graph = read(path.join(SITE, "graph.json"), { links: [] });
for (const l of graph.links) {
  const key = keyOfWallet(l.source);
  if (!key) continue;
  if (l.hidden) claim(l.target, key, "trading_behaviour", Math.round(l.score * 0.8 * 100) / 100, { note: `${l.sameBlocks} same-block buys, ${Math.round((l.exclusivity || 0) * 100)}% of its coins are theirs` });
  else claim(l.target, key, "money_link", WEIGHTS.money_link, { note: `${l.n} SOL/USDC transfers both ways` });
}

// 5. the full hidden-wallet scan (data/hidden.mjs) for every KOL, plus "extracted": side wallets selling
//    within 30 minutes after the KOL's main wallet bought the same coin
const extracted = new Map(); // identity key -> [[iso, usd, wallet, token]]
for (const k of read(path.join(SITE, "hidden.json"), { kols: [] }).kols) {
  const key = keyOfWallet(k.address);
  if (!key) continue;
  for (const c of k.candidates) {
    if (c.score < 0.5 || c.otherKol || c.features.bot) continue;
    const sameBlocks = c.evidence.filter((e) => e.boughtBeforeSec === 0).length;
    claim(c.address, key, "trading_behaviour", Math.round(c.score * 0.8 * 100) / 100, { note: `${sameBlocks} same-block buys with them, ${Math.round(c.features.exclusivity * 100)}% of its coins are theirs${c.directTransfers ? ", direct transfers" : c.sharedFunder ? ", same funding wallet" : ""}` });
    for (const e of c.evidence) if (e.soldAfterKolBuySec >= 0 && e.soldAfterKolBuySec <= 1800 && e.sellUsd > 0 && e.sell) (extracted.get(key) || extracted.set(key, []).get(key)).push([e.sell, Math.round(e.sellUsd), c.address, e.token]);
  }
}

// combine
const combine = (list) => 1 - list.reduce((p, c) => p * (1 - c.weight), 1);
const identities = new Map();
for (const [wallet, m] of claims) {
  const disputed = m.size > 1;
  for (const [key, list] of m) {
    let match = combine(list);
    if (disputed) {
      // split confidence between competing claims in proportion to their strength
      const total = [...m.values()].reduce((s, l) => s + combine(l), 0);
      match = match * (combine(list) / total);
    }
    const id = identities.get(key) || { key, x: key.startsWith("name:") ? null : key, names: [...(meta.get(key)?.names || [])], pfp: meta.get(key)?.pfp || null, wallets: [] };
    id.wallets.push({ wallet, match: Math.round(match * 100), sources: list.map((c) => c.source), notes: list.map((c) => c.note).filter(Boolean), links: list.map((c) => c.url).filter(Boolean), disputed: disputed ? [...m.keys()].filter((k) => k !== key) : undefined });
    identities.set(key, id);
  }
}
const roster = new Map(read(path.join(R, "roster.json"), []).map((w) => [w.wallet, w]));
for (const id of identities.values()) {
  for (const w of id.wallets) {
    const r = roster.get(w.wallet);
    if (!r) continue;
    if (r.followers != null) id.followers = Math.max(id.followers || 0, r.followers);
    if (r.pumpPfp && !id.pumpPfp) id.pumpPfp = r.pumpPfp;
    if (r.username && !id.username) id.username = r.username;
    // the KOL's callout account is the wallet with the most calls, not whichever is listed last
    const calls = (c) => Math.max(0, ...Object.values(c || {}).map((x) => x?.calls || 0));
    if (r.callouts && calls(r.callouts) > calls(id.callouts)) { id.callouts = r.callouts; id.calloutWallet = w.wallet; id.calloutsAt = r.calloutsAt || null; }
  }
}
// a name from a public source (their own post, a tracker, a directory) beats a pump.fun username
for (const a of ATTR.claims) { const id = identities.get(a.x.toLowerCase()); if (id && a.name) id.names = [a.name, ...id.names.filter((n) => n !== a.name)]; }
// public denials show on the person's page, with the link
for (const d of ATTR.denials) { const id = identities.get(d.x.toLowerCase()); if (id) (id.denied ||= []).push({ wallet: d.wallet, url: d.url, date: d.date, note: d.note }); }
// a face for everyone with an X account and no picture yet
for (const id of identities.values()) if (!id.pfp && !id.pumpPfp && id.x) id.pfp = `https://unavatar.io/x/${id.x}`;
// every social we can find: Kolscan (X, Telegram, Twitch, Kick), and links in the KOL's own pump.fun bio
const kolscanByWallet = new Map(read(path.join(R, "kolscan-kols.json"), []).map((k) => [k.wallet, k]));
const PATTERNS = {
  tiktok: /tiktok\.com\/@([A-Za-z0-9_.]{2,30})/i,
  instagram: /instagram\.com\/([A-Za-z0-9_.]{2,30})/i,
  youtube: /(?:youtube\.com\/(@[A-Za-z0-9_.-]{2,40}|c\/[A-Za-z0-9_.-]{2,40}|channel\/[A-Za-z0-9_-]{10,40}))/i,
  twitch: /twitch\.tv\/([A-Za-z0-9_]{2,30})/i,
  kick: /kick\.com\/([A-Za-z0-9_]{2,30})/i,
  telegram: /t\.me\/([A-Za-z0-9_]{3,40})/i,
};
const URLS = { tiktok: (h) => `https://www.tiktok.com/@${h}`, instagram: (h) => `https://www.instagram.com/${h}`, youtube: (h) => `https://www.youtube.com/${h}`, twitch: (h) => `https://www.twitch.tv/${h}`, kick: (h) => `https://kick.com/${h}`, telegram: (h) => `https://t.me/${h}` };
for (const id of identities.values()) {
  const s = {};
  if (id.x) s.x = `https://x.com/${id.x}`;
  for (const w of id.wallets) {
    const k = kolscanByWallet.get(w.wallet);
    for (const f of ["telegram", "twitch", "kick"]) if (k?.[f] && !s[f]) s[f] = k[f].startsWith("http") ? k[f] : URLS[f](k[f].replace(/^@/, ""));
    const uf = path.join(R, "pump-cache", `users_${w.wallet}.json`);
    const bio = fs.existsSync(uf) ? JSON.parse(fs.readFileSync(uf, "utf8")).bio || "" : "";
    for (const [f, re] of Object.entries(PATTERNS)) { const m = bio.match(re); if (m && !s[f]) s[f] = URLS[f](m[1]); }
    if (bio && !id.bio) id.bio = bio.slice(0, 200);
  }
  s.pump = `https://pump.fun/profile/${id.calloutWallet || id.wallets[0].wallet}`;
  id.socials = s;
}
// KOL twin (data/styles.mjs): who they trade most like
const styles = new Map((read(path.join(SITE, "styles.json"), { kols: [] }).kols || []).map((k) => [k.address, k]));
const keyByWallet = new Map();
for (const id of identities.values()) for (const w of id.wallets) if (!keyByWallet.has(w.wallet) || w.match > 80) keyByWallet.set(w.wallet, id.key);
for (const id of identities.values()) {
  const st = id.wallets.map((w) => styles.get(w.wallet)).find(Boolean);
  if (!st?.twin) continue;
  const tk = keyByWallet.get(st.twin.address);
  const t = tk && identities.get(tk);
  id.twin = { name: t?.names?.[0] || st.twin.name, key: tk || null, x: t?.x || null, pfp: t?.pfp || t?.pumpPfp || null, score: st.twin.score };
  id.style = st.raw;
}
for (const [key, ev] of extracted) if (identities.has(key)) identities.get(key).extracted = ev.sort((a, b) => a[0].localeCompare(b[0]));
const out = [...identities.values()].map((id) => ({ ...id, wallets: id.wallets.sort((a, b) => b.match - a.match) })).sort((a, b) => b.wallets.length - a.wallets.length || b.wallets[0].match - a.wallets[0].match);
fs.writeFileSync(path.join(R, "identities.json"), JSON.stringify(out, null, 1));
fs.writeFileSync(path.join(SITE, "identities.json"), JSON.stringify({ builtAt: new Date().toISOString(), weights: WEIGHTS, identities: out }));
const multi = out.filter((i) => i.wallets.length > 1);
console.log(`identities ${out.length}, with 2+ wallets ${multi.length}, disputed wallets ${out.flatMap((i) => i.wallets).filter((w) => w.disputed).length}`);
for (const i of multi.slice(0, 12)) console.log(`  @${i.x || i.key} (${i.names.slice(0, 2).join(", ")}): ${i.wallets.map((w) => `${w.wallet.slice(0, 5)} ${w.match}% [${w.sources.join("+")}]`).join(" | ")}`);
