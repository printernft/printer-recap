// Build site/data/kols.json (recaps) and site/data/graph.json (bubble map) from the cached pulls.
import fs from "node:fs";
import path from "node:path";
import { boardKols as kols, cacheFile } from "./pull.mjs";
import { buildRecap } from "../lib/stats.mjs";
import { profile } from "./profiles.mjs";
import { attachLogos } from "../lib/logos.mjs";
import { get as cgGet } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const OUT = path.join(HERE, "..", "site", "data");
fs.mkdirSync(OUT, { recursive: true });
const read = (url) => {
  const f = cacheFile(url);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
};
function pages(urlBase) {
  const out = [];
  let url = urlBase;
  for (let i = 0; i < 20; i++) {
    const r = read(url);
    if (!r) break;
    out.push(r.json);
    const next = r.json?.meta?.next_cursor;
    if (!next) break;
    url = urlBase + "?cursor=" + encodeURIComponent(next);
  }
  return out;
}

const recaps = [];
for (const k of kols) {
  const pnl = read(`/onchain/wallets/${k.address}/pnl?networks=solana`)?.json;
  if (!pnl) continue;
  const bal = read(`/onchain/wallets/${k.address}/balances?networks=solana`)?.json;
  const tradePages = pages(`/onchain/networks/solana/wallets/${k.address}/trades`);
  const transferPages = pages(`/onchain/networks/solana/wallets/${k.address}/transfers`);
  const r = buildRecap({ name: k.name, address: k.address, pnl, bal, tradePages, transferPages });
  if (r) recaps.push({ rank: k.rank, ...r });
}

// KOL twin for each KOL against the others, now that every style vector exists.
const withStyle = recaps.map((r) => ({ name: r.summary.name, address: r.summary.address, style: r.summary.style }));
for (const r of recaps) {
  const again = buildRecap({
    name: r.summary.name,
    address: r.summary.address,
    pnl: read(`/onchain/wallets/${r.summary.address}/pnl?networks=solana`).json,
    bal: read(`/onchain/wallets/${r.summary.address}/balances?networks=solana`)?.json,
    tradePages: pages(`/onchain/networks/solana/wallets/${r.summary.address}/trades`),
    transferPages: pages(`/onchain/networks/solana/wallets/${r.summary.address}/transfers`),
    kols: withStyle,
  });
  r.summary = again.summary;
  r.cards = again.cards;
  // the wins and bags lists are tiered (the live /api/recap gates them), so they stay out of the public file
  delete r.summary.topWins; delete r.summary.topLosses; delete r.summary.held; delete r.summary.printerBalance;
}

// Bubble map: KOL nodes + their possible side wallets; a wallet linked to 2+ KOLs becomes a bridge.
const nodes = new Map();
const links = [];
const kolSet = new Set(recaps.map((r) => r.summary.address));
for (const r of recaps) {
  const s = r.summary;
  nodes.set(s.address, { id: s.address, kind: "kol", name: s.name, realized: s.realized, tokens: s.tokens });
}
for (const r of recaps) {
  for (const l of r.summary.linked) {
    if (!nodes.has(l.address)) nodes.set(l.address, { id: l.address, kind: kolSet.has(l.address) ? "kol" : "wallet", kols: [] });
    const n = nodes.get(l.address);
    if (n.kind === "wallet" && !n.kols.includes(r.summary.name)) n.kols.push(r.summary.name);
    links.push({ source: r.summary.address, target: l.address, n: l.n, in: l.in, out: l.out, first: l.first, last: l.last, txs: l.txs });
  }
}
// Only plain wallets (owned by the System Program) can be a person's side wallet. Program-owned
// accounts are apps, vaults or pools: drop them. Results cached in data/owners.json.
const OWNERS = path.join(HERE, "owners.json");
const owners = fs.existsSync(OWNERS) ? JSON.parse(fs.readFileSync(OWNERS, "utf8")) : {};
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
for (const n of nodes.values()) {
  if (n.kind === "kol" || owners[n.id] !== undefined) continue;
  try {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [n.id, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }] }),
    });
    const j = await res.json();
    owners[n.id] = j?.result?.value ? j.result.value.owner : "none";
  } catch {
    owners[n.id] = "error";
  }
  await new Promise((r) => setTimeout(r, 250));
}
fs.writeFileSync(OWNERS, JSON.stringify(owners, null, 1));
const SYSTEM = "11111111111111111111111111111111";
for (const [id, n] of nodes) if (n.kind !== "kol" && owners[id] !== SYSTEM) nodes.delete(id);
for (let i = links.length - 1; i >= 0; i--) if (!nodes.has(links[i].target)) links.splice(i, 1);
for (const r of recaps) r.summary.linked = r.summary.linked.filter((l) => nodes.has(l.address));
// hidden wallets: no money link needed, found by trading behaviour (data/hidden.mjs), score 50%+
const HIDDEN = path.join(HERE, "..", "site", "data", "hidden.json");
if (fs.existsSync(HIDDEN)) {
  for (const k of JSON.parse(fs.readFileSync(HIDDEN, "utf8")).kols) {
    for (const c of k.candidates) {
      if (c.score < 0.5 || c.otherKol || c.features.bot) continue;
      if (!nodes.has(c.address)) nodes.set(c.address, { id: c.address, kind: "wallet", kols: [] });
      const n = nodes.get(c.address);
      if (n.kind === "kol") continue;
      if (!n.kols.includes(k.name)) n.kols.push(k.name);
      n.hidden = true;
      n.score = Math.max(n.score || 0, c.score);
      const sameBlocks = c.evidence.filter((e) => e.boughtBeforeSec === 0).length;
      links.push({ source: k.address, target: c.address, hidden: true, score: c.score, n: c.evidence.length, in: c.directTransfers, out: 0, sameBlocks, shared: c.evidence.length, exclusivity: c.features.exclusivity, funding: c.directTransfers ? "direct" : c.sharedFunder ? "shared funder" : null, first: null, last: null, txs: c.evidence.slice(0, 6).map((e) => ({ tx: e.buyTx, dir: "buy", symbol: "", amount: e.buyUsd, at: e.buy, kolTx: e.kolBuyTx })) });
      const r = recaps.find((x) => x.summary.address === k.address);
      if (r && !r.summary.linked.some((l) => l.address === c.address)) r.summary.linked.push({ address: c.address, n: c.evidence.length, in: 0, out: 0, hidden: true, score: c.score });
      // "extracted": the main wallet buys (what Kolscan shows followers), the side wallet sells within 30 minutes
      if (r) {
        const ex = (r.summary.extracted ||= { usd: 0, coins: 0, wallets: 0, sells: [] });
        const hits = c.evidence.filter((e) => e.soldAfterKolBuySec >= 0 && e.soldAfterKolBuySec <= 1800 && e.sellUsd > 0);
        if (hits.length) ex.wallets++;
        for (const e of hits) {
          ex.usd += e.sellUsd; ex.coins++;
          (ex.events ||= []).push([e.sell, Math.round(e.sellUsd)]); // every sell with its time, for the period filters
          if (ex.sells.length < 12) ex.sells.push({ token: e.token, wallet: c.address, sellUsd: e.sellUsd, secsAfterKolBuy: e.soldAfterKolBuySec, kolBuyTx: e.kolBuyTx, sellTx: e.sellTx });
        }
      }
    }
  }
}
// KOLs beyond the first 18 who have a likely hidden wallet get a bubble too
const IDS = path.join(HERE, "..", "site", "data", "identities.json");
const idByWallet = new Map();
if (fs.existsSync(IDS)) for (const id of JSON.parse(fs.readFileSync(IDS, "utf8")).identities) for (const w of id.wallets) if (!idByWallet.has(w.wallet)) idByWallet.set(w.wallet, id);
for (const l of links) {
  if (nodes.has(l.source)) continue;
  const id = idByWallet.get(l.source);
  nodes.set(l.source, { id: l.source, kind: "kol", name: id?.names?.[0] || (id?.x ? "@" + id.x : l.source.slice(0, 6)), realized: 0, tokens: 0, pfp: null, x: id?.x || null });
}
for (const n of nodes.values()) if (n.kind === "wallet" && n.kols.length > 1) n.kind = "bridge";

for (const r of recaps) await attachLogos(r, async (u) => (await cgGet(u))?.json);

// pump.fun profiles (picture, X handle, followers) for KOLs and for every wallet on the map
const boardBy = new Map(kols.map((k) => [k.address, k]));
for (const r of recaps) {
  const p = await profile(r.summary.address);
  const k = boardBy.get(r.summary.address);
  if (p) Object.assign(r.summary, { pfp: p.pfp, x: p.x, followers: p.followers, username: p.username });
  if (k) {
    if (!r.summary.pfp && k.pfp) r.summary.pfp = k.pfp;
    if (k.x) r.summary.x = k.x; // the directory's X (the person's own) beats a username guess
    if (!r.summary.followers && k.followers) r.summary.followers = k.followers;
  }
}
for (const n of nodes.values()) {
  const p = await profile(n.id);
  if (p) Object.assign(n, { pfp: p.pfp, x: p.x, followers: p.followers, username: p.username });
}

const meta = {
  builtAt: new Date().toISOString(),
  source: "CoinGecko API: onchain wallet pnl, balances, trades, transfers (Solana)",
  kolList: "Kolscan KOL leaderboard, Solana, monthly, read 2026-12-10",
};
fs.writeFileSync(path.join(OUT, "kols.json"), JSON.stringify({ meta, recaps }, null, 1));
fs.writeFileSync(path.join(OUT, "graph.json"), JSON.stringify({ meta, nodes: [...nodes.values()], links }, null, 1));
console.log(`recaps ${recaps.length}, nodes ${nodes.size}, links ${links.length}`);
for (const r of recaps) {
  const s = r.summary;
  console.log(
    `${s.name.padEnd(12)} pnl ${Math.round(s.realized).toLocaleString().padStart(12)} tokens ${String(s.tokens).padStart(6)} win ${s.winRate === null ? "-" : Math.round(s.winRate * 100) + "%"} linked ${s.linked.length} free ${s.freebies} fast ${s.fastestSecs ?? "-"}s twin ${s.twin?.name}(${s.twin?.score}) cards ${r.cards.map((c) => c.kind).join(",")}`,
  );
}
