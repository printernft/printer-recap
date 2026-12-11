// Free versions of the holder-only files. Wallets a KOL lists publicly (Kolscan, CabalSpy, their pump.fun
// profile) stay; wallets we found (trading patterns, money moving) keep their % but lose the address.
// node data/public.mjs   (after crossref, build and coindetail)
import fs from "node:fs";
import path from "node:path";

const SITE = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..", "site", "data");
const read = (f) => JSON.parse(fs.readFileSync(path.join(SITE, f), "utf8"));
const write = (f, j) => { fs.mkdirSync(path.dirname(path.join(SITE, f)), { recursive: true }); fs.writeFileSync(path.join(SITE, f), JSON.stringify(j)); };
const listed = (w) => (w.sources || []).some((s) => ["kolscan", "cabalspy", "pump_profile", "self_post", "tracker_report"].includes(s));

let ids = read("identities.json");
// What followers made or lost (pump.fun tailPnl) is whale data: it moves to tails.json, and identities.json
// (holders) and identities-public.json (everyone) keep only which way it went and the rekt flag.
// crossref writes the full file; if this already ran, the numbers come from data/roster/identities.json.
const hasTails = (list) => list.some((i) => Object.values(i.callouts || {}).some((c) => c?.tailPnl24h != null));
if (!hasTails(ids.identities)) {
  const rosterFile = path.join(SITE, "..", "..", "data", "roster", "identities.json");
  if (fs.existsSync(rosterFile)) { const full = JSON.parse(fs.readFileSync(rosterFile, "utf8")); if (hasTails(full)) ids = { ...ids, identities: full }; }
}
if (hasTails(ids.identities)) {
  const tails = {};
  for (const i of ids.identities) for (const [p, c] of Object.entries(i.callouts || {})) if (c?.tailPnl24h != null || c?.tailPnl1h != null) (tails[i.key] ||= {})[p] = [c.tailPnl1h ?? null, c.tailPnl24h ?? null];
  write("tails.json", { builtAt: new Date().toISOString(), tails });
}
const rektOf = (c) => !!c && c.tailPnl24h != null && c.tailBuyers > 0 && c.tailPnl24h <= -50000 && c.tailPnl24h / c.tailBuyers <= -5;
const stripTails = (i) => !i.callouts ? i : { ...i, callouts: Object.fromEntries(Object.entries(i.callouts).map(([p, c]) => {
  if (!c) return [p, c];
  const { tailPnl1h, tailPnl24h, ...rest } = c;
  if (tailPnl24h == null) return [p, { ...rest, tailDir: c.tailDir ?? null, rekt: c.rekt ?? false }];
  return [p, { ...rest, tailDir: Math.sign(tailPnl24h), rekt: rektOf(c) }];
})) };
ids = { ...ids, identities: ids.identities.map(stripTails) };
write("identities.json", ids);
let found = 0;
const pub = {
  ...ids,
  locked: true,
  identities: ids.identities.map((i) => ({
    ...i,
    wallets: i.wallets.map((w) => (listed(w) ? w : (found++, { wallet: null, match: w.match, sources: w.sources, notes: [], locked: true }))),
    extracted: (i.extracted || []).map(([at, usd]) => [at, usd]),
  })),
};
write("identities-public.json", pub);

let coins = 0;
for (const f of fs.readdirSync(path.join(SITE, "coin"))) {
  const d = read(path.join("coin", f));
  const side = d.marks.filter((m) => m.kind !== "kol");
  write(path.join("coin-public", f), {
    ...d,
    locked: true,
    lockedMarks: side.length,
    lockedWallets: new Set(side.map((m) => m.wallet)).size,
    marks: d.marks.filter((m) => m.kind === "kol"),
    sameBlock: d.sameBlock.map((g) => ({ block: g.block, t: g.t, wallets: [] })),
    traders: d.traders.map((t) => (t.label && t.label.kind !== "kol" ? { ...t, address: null, label: { kind: "locked", score: t.label.score ?? null } } : t)),
  });
  coins++;
}
console.log(`public: ${ids.identities.length} people (${found} found wallets locked), ${coins} coin desks`);
