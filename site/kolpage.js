// KOL profile: printer.fyi/kol/<x handle>. Who they are, their twin, a report card anyone can read in
// five seconds, every wallet tied to them with a % match, their callout record, a card maker to share
// any of it, and the community's comments.
import { mountComments } from "./community.js?v=a66b59524e";
import { mountMissed } from "./missed.js?v=a66b59524e";
import { rekt, rektStamp } from "./stamp.js?v=a66b59524e";
import { identities, lockHtml, lockIcon, me } from "./access.js?v=a66b59524e";
import { socialsHtml } from "./directory.js?v=a66b59524e";
import { cardSvg, playCard, svgToPng, sceneUri, imgUri, pfpUri, loadAssets, themed, THEMES, screenSvg } from "./recap.js?v=a66b59524e";
import { getJSON, localPfps } from "./data.js?v=a66b59524e";
import { track } from "./track.js?v=a66b59524e";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => { const s = Math.abs(v); const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0); return (v < 0 ? "-$" : "$") + t; };
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const SRC = { pump_profile: "own pump.fun profile", kolscan: "Kolscan", public_list: "a public KOL list", cabalspy: "a public KOL list", money_link: "money both ways", trading_behaviour: "trades like them", self_post: "their own post", tracker_report: "on-chain tracker report" };
const PER = [["daily", "24h"], ["weekly", "7 days"], ["monthly", "30 days"], ["allTime", "All time"]];
const SCENES = ["builder", "rocket", "jammed", "coinrain", "explorer", "fishing", "paperhands", "breathless", "gift", "mirror", "party", "detective", "whale", "diamond"];

// Printer type from trading style (the same idea as wallet recaps, read from the KOL's own trades)
function printerType(st) {
  if (!st) return null;
  if (st.tradeUsd >= 2000) return { name: "Whale", scene: "whale" };
  if (st.quickShare >= 0.6 || st.fastest <= 3) return { name: "Speedrunner", scene: "breathless" };
  if (st.coinsPerDay >= 80) return { name: "Degen", scene: "coinrain" };
  if (st.holdMedian >= 86400) return { name: "Diamond", scene: "diamond" };
  return { name: "Discoverer", scene: "explorer" };
}
// Report card: a letter grade from public numbers, with one plain sentence each
// 26% reads as "about 1 in 4", 70% as "about 7 in 10"
const inN = (pct) => !pct ? "none of their calls doubled" : pct >= 50 ? `about ${Math.round(pct / 10)} in 10 calls doubled` : `about 1 in ${Math.max(2, Math.round(100 / pct))} calls doubled`;
const ago = (iso) => { const m = (Date.now() - Date.parse(iso)) / 60e3; return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
const grade = (v, cuts) => { const L = ["A", "B", "C", "D"]; for (let i = 0; i < cuts.length; i++) if (v >= cuts[i]) return L[i]; return "F"; };

function stats(id, p) {
  const c = id.callouts?.[p] || null;
  const since = p === "allTime" ? Date.parse("2026-01-01T00:00:00Z") : Date.now() - { daily: 864e5, weekly: 7 * 864e5, monthly: 30 * 864e5 }[p];
  const extracted = (id.extracted || []).filter(([at]) => Date.parse(at) >= since).reduce((a, [, u]) => a + u, 0);
  const hidden = id.wallets.filter((w) => w.sources.includes("trading_behaviour") || w.sources.includes("money_link")).length;
  const perBuyer = c?.tailBuyers && c.tailPnl24h != null ? c.tailPnl24h / c.tailBuyers : null;
  return { c, extracted, hidden, perBuyer };
}

function reportCard(id, p) {
  if (id.pump) return pumpTiles(id);
  const { c, extracted, hidden, perBuyer } = stats(id, p);
  const tiles = [];
  if (c?.calls) tiles.push({ g: grade(c.twoX ?? 0, [60, 45, 30, 15]), big: `${Math.round(c.twoX ?? 0)}%`, label: "of their calls hit 2x", line: `${inN(c.twoX)} (${c.calls.toLocaleString("en-US")} calls)` });
  if (perBuyer == null && c?.tailBuyers && c.tailDir) tiles.push({ big: c.tailDir < 0 ? "Down" : "Up", label: "people who bought after their calls, a day later", line: `${c.tailBuyers.toLocaleString("en-US")} buyers`, bad: c.tailDir < 0, lock: true });
  if (perBuyer != null) tiles.push({ g: grade(perBuyer, [5, 0, -5, -15]), big: usd(c.tailPnl24h), label: "people who bought after their calls, a day later", line: `${c.tailBuyers.toLocaleString("en-US")} buyers, about ${usd(perBuyer)} each`, bad: c.tailPnl24h < 0 });
  tiles.push({ big: String(id.wallets.length), label: `wallet${id.wallets.length === 1 ? "" : "s"} we can tie to them`, line: hidden ? `${hidden} found by following the money or trading patterns` : "only the ones they list publicly" });
  if (extracted) tiles.push({ big: usd(extracted), label: "sold by likely linked wallets after the KOL bought", line: "within 30 min of the buy", bad: true });
  if (id.twin) tiles.push({ big: id.twin.name, label: "their KOL twin", line: `${id.twin.score}% the same trading style`, twin: id.twin });
  return tiles;
}


// ---------- their wallets, mapped: a small bubble map plus the summary ----------
const KIND = (w) => w.sources.some((s) => ["kolscan", "cabalspy", "pump_profile", "self_post", "tracker_report"].includes(s)) ? "listed" : w.sources.includes("trading_behaviour") ? "pattern" : "money";
const KCOL = { listed: "#2f4bff", pattern: "#d9a93a", money: "#59646f" };
const KTXT = { listed: "listed as theirs", pattern: "trades like them", money: "money moves both ways" };
function walletMap(id, name) {
  const ev = id.extracted || [];
  const soldBy = new Map(), coinsBy = new Map();
  for (const [, u, w, coin] of ev) { soldBy.set(w, (soldBy.get(w) || 0) + u); (coinsBy.get(w) || coinsBy.set(w, new Set()).get(w)).add(coin); }
  const ws = id.wallets.map((w) => ({ ...w, kind: KIND(w), sold: soldBy.get(w.wallet) || 0, coins: coinsBy.get(w.wallet)?.size || 0, block: +((w.notes.join(" ").match(/(\d+) same-block buys/) || [])[1] || 0) }));
  const W = 560, H = 380, cx = W / 2, cy = H / 2;
  const n = ws.length;
  const pts = ws.map((w, i) => {
    const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2 + (n === 1 ? 0 : 0.3);
    const rr = 112 + (100 - w.match) * 1.3 + (i % 2) * 14;
    const r = 13 + Math.min(26, Math.sqrt(w.sold) / 6) + (w.kind === "listed" ? 4 : 0);
    return { w, x: cx + Math.cos(a) * rr * 1.35, y: cy + Math.sin(a) * Math.min(rr, 140), r };
  });
  const pad = 12, half = 38; // half a label ("ABCD...WXYZ" at 11px)
  let x0 = cx - 40, x1 = cx + 40, y0 = cy - 40, y1 = cy + 40;
  for (const p of pts) { x0 = Math.min(x0, p.x - Math.max(p.r, half)); x1 = Math.max(x1, p.x + Math.max(p.r, half)); y0 = Math.min(y0, p.y - p.r); y1 = Math.max(y1, p.y + p.r + 18); }
  let vw = x1 - x0 + pad * 2; const vh = y1 - y0 + pad * 2;
  if (vw / vh < 1.3) { x0 -= (vh * 1.3 - vw) / 2; vw = vh * 1.3; } // one or two wallets: no tall strip
  const vb = `${Math.round(x0 - pad)} ${Math.round(y0 - pad)} ${Math.round(vw)} ${Math.round(vh)}`;
  const pfp = FACE || id.pfp || id.pumpPfp;
  const svg = `<svg viewBox="${vb}" class="kp-mapsvg" role="img" aria-label="${esc(name)}'s wallets">
    <defs><clipPath id="kpc"><circle cx="${cx}" cy="${cy}" r="34"/></clipPath></defs>
    ${pts.map((p, i) => `<a ${p.w.locked ? 'href="#" data-signin' : `href="/recap/${p.w.wallet}"`} data-kpw="${i}" aria-label="${p.w.locked ? "hidden wallet" : short(p.w.wallet)}, ${p.w.match}%">
      <line x1="${cx}" y1="${cy}" x2="${p.x}" y2="${p.y}" stroke="${KCOL[p.w.kind]}" stroke-width="${1 + p.w.match / 30}" ${p.w.kind === "listed" ? "" : 'stroke-dasharray="5 5"'} opacity=".7"/>
      <circle cx="${p.x}" cy="${p.y}" r="${p.r + 10}" fill="transparent"/>
      <circle class="kp-bub" cx="${p.x}" cy="${p.y}" r="${p.r}" fill="${KCOL[p.w.kind]}" fill-opacity="${p.w.locked ? .45 : p.w.kind === "listed" ? 1 : .85}" stroke="#fff" stroke-width="3"/>
      <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="11" font-weight="850" fill="#fff">${p.w.match}%</text>
      <text x="${p.x}" y="${p.y + p.r + 14}" text-anchor="middle" font-size="11" font-weight="700" fill="#1d2327">${p.w.locked ? "hidden" : short(p.w.wallet)}</text></a>`).join("")}
    <circle cx="${cx}" cy="${cy}" r="37" fill="#fff" stroke="#1d2327" stroke-width="3"/>
    ${pfp ? `<image href="${esc(pfp)}" x="${cx - 34}" y="${cy - 34}" width="68" height="68" clip-path="url(#kpc)" preserveAspectRatio="xMidYMid slice"/>` : `<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="18" font-weight="900">${esc(name.slice(0, 2))}</text>`}
  </svg>`;
  const by = (k) => ws.filter((w) => w.kind === k).length;
  const sold = ev.reduce((s, e) => s + e[1], 0);
  const topBlock = [...ws].sort((a, b) => b.block - a.block)[0];
  const topSold = [...ws].sort((a, b) => b.sold - a.sold)[0];
  const coins = new Set(ev.map((e) => e[3])).size;
  const sum = `<ul class="kp-sum">
    <li><b>${n}</b><span>wallet${n === 1 ? "" : "s"} tied: ${by("listed")} listed as theirs, ${by("pattern")} by trading patterns, ${by("money")} by money moving</span></li>
    ${sold ? `<li class="bad"><b>${usd(sold)}</b><span>sold by likely linked wallets after ${esc(name)} bought, ${coins} coin${coins === 1 ? "" : "s"}</span></li>` : ""}
    ${topBlock?.block ? `<li><b>${topBlock.block}</b><span>buys in the very same block as ${esc(name)}, by ${topBlock.locked ? "a hidden wallet" : short(topBlock.wallet)} (${topBlock.match}%)</span></li>` : ""}
    ${topSold?.sold && !topSold.locked ? `<li><b>${usd(topSold.sold)}</b><span>sold after their buys by one wallet: ${short(topSold.wallet)}, on ${topSold.coins} coin${topSold.coins === 1 ? "" : "s"}</span></li>` : ""}
    <li class="legend2"><i style="background:${KCOL.listed}"></i>listed as theirs <i style="background:${KCOL.pattern}"></i>trades like them <i style="background:${KCOL.money}"></i>money both ways · bubble size = sold after their buys</li>
  </ul>
  <p class="fine">Tap a bubble to print that wallet. <a href="/map${(() => { const f = ws.filter((w) => !w.locked && w.wallet).map((w) => w.wallet).join(","); return f ? "?focus=" + encodeURIComponent(f) : ""; })()}">Full bubble map</a></p>`;
  return { svg, sum, ws };
}


let STATE = null;
let LOCKED = null;
let FACE = null; // the small local picture (/assets/pfp) when kols.json has one, not the IPFS original
let makerIO = null;
let printKol = null; // prints the open KOL's recap (set by show)

// the KOL coins this person was in (pump.fun coins two or more KOLs traded), each linking to its chart
async function coinsOf(id) {
  const j = await getJSON("/data/coins.json");
  const mine = new Set(id.wallets.map((w) => w.wallet).filter(Boolean));
  return (j?.coins || []).map((c) => ({ c, me: (c.kols || []).find((k) => mine.has(k.address)) })).filter((x) => x.me);
}
function coinsBox(list, name) {
  if (!list.length) return "";
  const pct = (v) => (v == null ? "?" : Math.round(v * 100) + "%");
  return `<div class="kp-box kp-coins"><h3>Coins ${esc(name)} was in with other KOLs</h3><ul>${list.map(({ c, me }) => {
    const firstIn = c.firstIn?.name === me.name, firstOut = c.firstOut?.name === me.name;
    return `<li><a href="/coin/${c.address}">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : ""}<b>$${esc(c.symbol)}</b>
      <span class="neg">${pct(c.fromPeak)} from peak</span><small>${c.kolCount} KOLs in · bought ${usd(me.buyUsd || 0)}, sold ${usd(me.sellUsd || 0)}${firstIn ? " · <b>first in</b>" : ""}${firstOut ? " · <b>first out</b>" : ""}</small></a></li>`;
  }).join("")}</ul><p class="fine">Tap a coin for its chart.</p></div>`;
}
function headlines(id, p) {
  if (id.pump) return pumpHeads(id);
  const name = id.names[0] || "they";
  const { c, extracted, perBuyer } = stats(id, p);
  const out = [];
  if (c?.calls) out.push(`${name} hits 2x on ${Math.round(c.twoX ?? 0)}% of calls`);
  if (perBuyer != null && c.tailPnl24h < 0) out.push(`buying ${name}'s calls cost people ${usd(-c.tailPnl24h)}`);
  if (perBuyer != null && c.tailPnl24h > 0) out.push(`${name}'s calls printed ${usd(c.tailPnl24h)} for followers`);
  if (perBuyer == null && c?.tailDir < 0) out.push(`buying ${name}'s calls lost money a day later`);
  if (perBuyer == null && c?.tailDir > 0) out.push(`buying ${name}'s calls made money a day later`);
  if (id.wallets.length > 1) out.push(`${name} has ${id.wallets.length} wallets we can see`);
  if (extracted) out.push(`${name}'s likely linked wallets sold ${usd(extracted)} after the buy`);
  if (id.twin) out.push(`${name} trades like ${id.twin.name}`);
  out.push(`${name}'s 2026, printed.`);
  return out;
}
// [key, label, value(id, period), show(v), tone(v)] for the card's stat boxes
const STAT_OPTIONS = [
  ["calls", "Callouts", (id, p) => stats(id, p).c?.calls || null, (v) => String(v)],
  ["twox", "Hit 2x", (id, p) => stats(id, p).c?.twoX ?? null, (v) => Math.round(v) + "%"],
  ["buyers", "Buyers after calls", (id, p) => stats(id, p).c?.tailBuyers || null, (v) => v.toLocaleString("en-US")],
  ["after", "Those buyers, 24h", (id, p) => { const c = stats(id, p).c; return c?.tailPnl24h ?? (c?.tailDir ? (c.tailDir < 0 ? "Down" : "Up") : null); }, (v) => (typeof v === "number" ? usd(v) : v), (v) => ((typeof v === "number" ? v < 0 : v === "Down") ? "bad" : "blue")],
  ["wallets", "Wallets tied", (id) => id.wallets.length, (v) => String(v)],
  ["extracted", "Linked wallets sold", (id, p) => stats(id, p).extracted || null, (v) => usd(v), () => "bad"],
  ["twin", "Trades like", (id) => id.twin?.name ?? null, (v) => v],
  ["type", "Printer type", (id) => printerType(id.style)?.name ?? null, (v) => v],
  ["followers", "Followers", (id) => id.followers || null, (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "K" : String(v))],
  ["realized", "Realized PnL", (id) => id.sum?.realized ?? null, (v) => usd(v), (v) => (v < 0 ? "bad" : "blue")],
  ["tokens", "Coins traded", (id) => id.sum?.tokens || null, (v) => v.toLocaleString("en-US")],
  ["best", "Best coin", (id) => (id.sum?.bestToken ? `$${id.sum.bestToken.symbol}` : null), (v) => v],
  ["bestusd", "Best coin made", (id) => id.sum?.bestToken?.usd ?? null, (v) => usd(v), () => "blue"],
  ["fastest", "Fastest flip", (id) => id.sum?.fastestSecs ?? null, (v) => (v < 60 ? v + "s" : Math.round(v / 60) + "m")],
  ["value", "Wallet value", (id) => id.sum?.holdingsUsd ?? null, (v) => usd(v)],
  ["persona", "Printer type", (id) => id.persona?.name ?? null, (v) => v],
];
// a pump.fun profile that is not on the KOL list: their profile plus their live recap, shown like a KOL
const PERSONA = { speedrunner: ["Speedrunner", "breathless"], whale: ["Whale", "whale"], fisherman: ["Fisherman", "fishing"], degen: ["Degen", "coinrain"], diamond: ["Diamond", "diamond"], discoverer: ["Discoverer", "explorer"], builder: ["Builder", "builder"] };
async function pumpIdentity(key) {
  let user = await fetch(`/api/pump-user/${encodeURIComponent(key)}`).then((r) => r.json()).then((j) => j.user).catch(() => null);
  // any wallet without a pump.fun profile still gets the same profile, named by its address
  if (!user && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(key)) user = { u: short(key), a: key, f: 0, p: null, x: null, bio: null, plain: true };
  if (!user) return null;
  const p = { key: user.plain ? user.a : user.u.toLowerCase(), plain: !!user.plain, pump: true, names: [user.u], username: user.u, x: user.x, pfp: user.p, followers: user.f, bio: user.bio, address: user.a, socials: {}, wallets: [{ wallet: user.a, match: 100, sources: ["pump_profile"], notes: [] }] };
  p.recap = recapOf(user.a);
  return p;
}
function pumpTiles(id) {
  const s = id.sum;
  if (!s) return [{ big: "-", label: "no trades we can read yet", line: "Their card still shows who they are" }];
  const t = [{ big: usd(s.realized), label: "realized profit in 2026", line: `${(s.tokens || 0).toLocaleString("en-US")} coins traded`, bad: s.realized < 0 }];
  if (s.bestToken) t.push({ big: "$" + s.bestToken.symbol, label: "their best coin", line: `made ${usd(s.bestToken.usd)}` });
  if (s.worstToken) t.push({ big: "$" + s.worstToken.symbol, label: "their worst coin", line: `lost ${usd(Math.abs(s.worstToken.usd))}`, bad: true });
  if (id.persona) t.push({ big: id.persona.name, label: "Printer type", line: "from how they trade" });
  if (s.holdingsUsd != null) t.push({ big: usd(s.holdingsUsd), label: "in the wallet now", line: `${(s.holdingsCount || 0).toLocaleString("en-US")} tokens` });
  return t;
}
function pumpHeads(id) {
  const n = id.names[0], s = id.sum, out = [];
  if (s?.realized > 0) out.push(`${n} printed ${usd(s.realized)} in 2026`);
  if (s?.realized < 0) out.push(`${n} gave back ${usd(-s.realized)} in 2026`);
  if (s?.bestToken) out.push(`${n}'s best coin: $${s.bestToken.symbol}`);
  if (s?.tokens) out.push(`${n} traded ${s.tokens.toLocaleString("en-US")} coins`);
  if (id.persona) out.push(`${n} is a ${id.persona.name.toLowerCase()}`);
  out.push(`${n}'s 2026, printed.`);
  return out;
}

function renderMaker() {
  const { id } = STATE;
  const box = $("[data-maker]");
  const heads = headlines(id, STATE.period);
  if (!STATE.customHead && !heads.includes(STATE.headline)) STATE.headline = heads[0];
  const avail = STAT_OPTIONS.filter(([k, , val]) => val(id, STATE.period) != null && !(id.pump && k === "wallets"));
  if (!STATE.stats) STATE.stats = avail.slice(0, 4).map(([k]) => k);
  STATE.stats = STATE.stats.filter((k) => avail.some(([a]) => a === k));
  box.style.minHeight = box.offsetHeight ? box.offsetHeight + "px" : ""; // keep the page still while it redraws
  box.innerHTML = `
    <div class="mk-preview"><div class="mk-sheet" data-mk-sheet></div>
      <div class="mk-actions"><button type="button" data-mk="copy">Copy image</button><button type="button" class="ghost" data-mk="save">Save PNG</button><button type="button" class="ghost" data-mk="post">Post on X</button><button type="button" class="ghost" data-mk="link">Copy link</button><button type="button" class="ghost" data-mk="replay">Replay</button></div></div>
    <div class="mk-opts">
      <p class="mk-l">Headline</p><div class="mk-chips">${heads.map((h) => `<button type="button" class="mchip" aria-pressed="${h === STATE.headline && !STATE.customHead}" data-head="${esc(h)}">${esc(h)}</button>`).join("")}</div>
      <input class="mk-own" maxlength="60" placeholder="or write your own (60 characters)" value="${esc(STATE.customHead || "")}">
      <p class="mk-l">Stats (up to 4)</p><div class="mk-chips">${avail.map(([k, label]) => `<button type="button" class="mchip" aria-pressed="${STATE.stats.includes(k)}" data-stat="${k}">${label}</button>`).join("")}</div>
      ${id.pump ? "" : `<p class="mk-l">Time</p><div class="mk-chips">${PER.map(([p, l]) => `<button type="button" class="mchip" aria-pressed="${p === STATE.period}" data-per="${p}">${l}</button>`).join("")}</div>`}
      <p class="mk-l">Lil Printer scene</p><div class="mk-scenes">${SCENES.map((s) => `<button type="button" class="mscene" aria-pressed="${s === STATE.scene}" data-scene="${s}" title="${s}"><img src="/assets/scenes/thumb/${s}.webp" width="64" height="64" alt="${s}" loading="lazy" decoding="async"></button>`).join("")}</div>
      <p class="mk-l">Paper</p><div class="mk-chips">${["paper", "night", "gold"].map((t) => `<button type="button" class="mchip" aria-pressed="${t === STATE.theme}" data-theme="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>
    </div>`;
  const set = (k, v) => { STATE[k] = v; renderMaker(); };
  box.querySelectorAll("[data-head]").forEach((b) => (b.onclick = () => { STATE.customHead = ""; set("headline", b.dataset.head); }));
  box.querySelector(".mk-own").oninput = (e) => { STATE.customHead = e.target.value; clearTimeout(STATE.t); STATE.t = setTimeout(() => drawSheet(false), 250); };
  box.querySelectorAll("[data-stat]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.stat;
    STATE.stats = STATE.stats.includes(k) ? STATE.stats.filter((x) => x !== k) : [...STATE.stats, k].slice(-4);
    renderMaker();
  }));
  box.querySelectorAll("[data-per]").forEach((b) => (b.onclick = () => set("period", b.dataset.per)));
  box.querySelectorAll("[data-scene]").forEach((b) => (b.onclick = () => set("scene", b.dataset.scene)));
  box.querySelectorAll("[data-theme]").forEach((b) => (b.onclick = () => set("theme", b.dataset.theme)));
  box.querySelectorAll("[data-mk]").forEach((b) => (b.onclick = () => act(b.dataset.mk)));
  drawSheet(true);
}

async function drawSheet(animate) {
  const st = STATE, { id } = st;
  await loadAssets();
  if (STATE.pfp === undefined) { const u = STATE.pfpUrl || ""; STATE.pfp = /^\/assets\//.test(u) ? await pfpUri(u) : await imgUri(u.startsWith("/api/img?") ? new URL(u, location.origin).searchParams.get("u") : u); }
  const scene = await sceneUri(STATE.scene);
  if (st !== STATE) return; // another KOL opened meanwhile
  const pal = THEMES[STATE.theme] || THEMES.paper;
  const cells = STATE.stats.map((k) => {
    const [, label, val, show, tone] = STAT_OPTIONS.find(([a]) => a === k);
    const v = val(id, STATE.period);
    const t = tone ? tone(v) : "ink";
    return [label, show(v), pal[t] || pal.ink];
  });
  const card = { kind: "custom", kindLabel: id.plain ? "WALLET CARD" : id.pump ? "PUMP.FUN CARD" : "", big: STATE.customHead || STATE.headline, cells, sceneUri: scene, caption: STATE.scene === "detective" ? "follow the money" : "" };
  const svg = themed(STATE.theme, () => cardSvg(card, { name: id.names[0] || id.username || "", x: id.x, link: id.plain ? "kol/" + id.address.slice(0, 6) + "..." : id.pump ? "kol/" + id.username : "", _pfp: STATE.pfp }));
  STATE.svg = svg;
  const sheet = $("[data-mk-sheet]");
  sheet.innerHTML = screenSvg(svg); // STATE.svg keeps the font for the PNG
  const el = sheet.querySelector("svg");
  el.removeAttribute("width"); el.removeAttribute("height");
  if (animate) playCard(el, card);
}

async function act(what) {
  const { id } = STATE;
  const link = `https://printer.fyi/kol/${encodeURIComponent(id.plain ? id.address : id.pump ? id.username : id.x || id.key)}`;
  const text = `${STATE.customHead || STATE.headline}${id.x ? ` @${id.x}` : ""}\n\nthe on-chain record:`;
  track("maker", what);
  if (what === "replay") return drawSheet(true);
  if (what === "link") { await navigator.clipboard.writeText(link); return flash("Link copied"); }
  // desktop: open X in a new tab inside the click (never blocked) and copy the card to paste in; phones: share sheet
  const phone = matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints > 1;
  if (what === "post" && !phone) {
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`, "_blank", "noopener");
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": svgToPng(STATE.svg) })]); flash("Card copied: paste it into your post"); } catch {}
    return;
  }
  const blob = await svgToPng(STATE.svg);
  if (what === "copy") {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); flash("Image copied. Paste it in your post."); }
    catch { flash("This browser blocked copying images. Use Save PNG."); }
  }
  if (what === "save") { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `printer-${id.x || "kol"}-card.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); flash("Saved"); }
  if (what === "post") {
    const file = new File([blob], "printer-kol-card.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: text + " " + link }); return; } catch {} }
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`, "_blank", "noopener");
  }
}
function flash(t) { const el = $("[data-mk-flash]"); el.textContent = t; el.classList.add("on"); clearTimeout(flash.t); flash.t = setTimeout(() => el.classList.remove("on"), 1800); }

// opens in the page (nav.js): the same KOL again is instant, another one renders from the data already loaded
async function show(key, { print = false } = {}) {
  const tok = (show.tok = (show.tok || 0) + 1);
  const k = key.toLowerCase();
  const el = $("[data-kolpage]");
  // their recap prints right away (kols.json knows the handle), before the profile data is in
  // their recap: from ?print=1 links, and the Print button on the profile
  printKol = () => window.printKolByX?.(k, el).then(async (ok) => {
    if (ok) return; // not on the KOL board: find their wallets in the directory
    const id = (await identities()).data?.identities.find((i) => i.key === k || i.x === k);
    if (id) window.printKolRecap?.(id.wallets.map((w) => w.wallet).filter(Boolean), el);
  });
  if (print) {
    history.replaceState(history.state, "", location.pathname);
    printKol();
  }
  if (STATE && (STATE.id.key === k || (!STATE.id.pump && STATE.id.x === k) || STATE.id.address === key)) {
    el.hidden = false;
    document.title = STATE.title;
    return;
  }
  const [g, pfps] = await Promise.all([identities(), localPfps()]);
  if (tok !== show.tok) return; // another KOL was opened meanwhile
  const j = g.data;
  LOCKED = g.locked;
  let id = j?.identities.find((i) => i.key === k || i.x === k);
  if (!id) {
    el.hidden = false;
    el.innerHTML = `<p class="loading">Looking up ${esc(key)} on pump.fun...</p>`;
    id = await pumpIdentity(key);
    if (tok !== show.tok) return;
    if (!id) { el.innerHTML = `<p>No KOL or pump.fun profile found for "${esc(key)}". <a href="/every-kol">See every KOL</a>.</p>`; return; }
    if (print) window.printKolRecap?.([id.address], el);
  }
  if (id.pump) return showPump(id, el, tok);
  const name = id.names[0] || id.username || (id.x ? "@" + id.x : "unknown");
  const title = (document.title = `${name} on Printer.fyi | wallets, callouts and receipts`);
  const type = printerType(id.style);
  FACE = (id.x && pfps.get(id.x.toLowerCase())) || null;
  const face = FACE || id.pfp || id.pumpPfp;
  STATE = { id, title, period: "allTime", scene: type?.scene || "detective", theme: "paper", headline: null, customHead: "", stats: null, pfp: undefined, pfpUrl: face, makerOn: false };
  el.hidden = false;
  el.innerHTML = `
    <p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / <a href="/kols">KOLs</a> / ${esc(name)}</p>
    <div class="kp-head">
      ${face ? `<img class="kp-pfp" src="${esc(face)}" alt="" width="96" height="96" decoding="async" referrerpolicy="no-referrer">` : ""}
      <div class="kp-who"><p class="kicker">KOL profile${type ? ` · Printer type: ${type.name}` : ""}</p><h2 class="kp-name">${esc(name)}${rektStamp(rekt(id))}</h2>
        <div class="kp-line"><button type="button" class="fbtn sm kp-print" data-kp-print>Print their 2026 recap</button>${id.x ? `<a class="fbtn x sm" href="https://x.com/intent/follow?screen_name=${esc(id.x)}" target="_blank" rel="noopener">Follow @${esc(id.x)}</a>` : ""}<div class="dir-soc">${socialsHtml(id.socials)}</div>${id.followers ? `<span class="fine">${id.followers.toLocaleString("en-US")} followers on pump.fun</span>` : ""}</div>
        ${id.bio ? `<p class="kp-bio">${esc(id.bio)}</p>` : ""}</div>
      ${id.twin ? `<a class="kp-twin" href="/kol/${encodeURIComponent(id.twin.x || id.twin.key || "")}">${id.twin.pfp ? `<img src="${esc((id.twin.x && pfps.get(id.twin.x.toLowerCase())) || id.twin.pfp)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}<span><small>KOL twin</small><b>${esc(id.twin.name)}</b><em>${id.twin.score}% same style</em></span></a>` : ""}
    </div>
    <div class="kp-pers">${PER.map(([p, l]) => `<button type="button" class="pchip" aria-pressed="${p === "allTime"}" data-kp-per="${p}">${l}</button>`).join("")}</div>
    <div class="kp-report" data-kp-report></div>
    <p class="fine kp-attr"><span class="chain-pill">Solana only · Multichain coming soon</span> Callouts: pump.fun${id.calloutsAt ? `, updated ${ago(id.calloutsAt)}` : ""}. <a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a></p>
    <h3 class="kp-sub">Make a card</h3>
    <div class="maker" data-maker></div><div class="mk-flash" data-mk-flash role="status"></div>
    <div class="kp-grid">
      <div class="kp-box"><h3>Wallets tied to ${esc(name)}</h3><ul class="kp-wallets">${id.wallets.map((w) => `<li>
        ${w.locked ? `<button type="button" class="wchip locked" data-signin>${lockIcon} hidden <b>${w.match}%</b></button>` : `<a class="wchip m${w.match >= 85 ? "hi" : w.match >= 60 ? "mid" : "lo"}" href="/recap/${w.wallet}">${short(w.wallet)} <b>${w.match}%</b></a>`}
        <span>${w.sources.map((s) => SRC[s] || s).join(" + ")}${w.notes.length ? `<br><small>${esc(w.notes.join("; "))}</small>` : ""}${(w.links || []).map((u) => ` <a class="fine" href="${esc(u)}" target="_blank" rel="noopener">source</a>`).join("")}${w.disputed ? `<br><small class="warn">also claimed for @${esc(w.disputed.join(", @"))}</small>` : ""}</span>
        ${w.locked ? `<span class="fine">holders only</span>` : `<a class="fine" href="https://solscan.io/account/${w.wallet}" target="_blank" rel="noopener">Solscan</a>`}</li>`).join("")}</ul>${(id.denied || []).map((d) => `<p class="fine kp-denied">${short(d.wallet)}: ${esc(name)} said it is not theirs (${esc(d.date || "")}). Not counted. <a href="${esc(d.url)}" target="_blank" rel="noopener">Source</a></p>`).join("")}</div>
      <div class="kp-box"><h3>Callout record</h3>${id.callouts ? `<table class="kp-table"><thead><tr><th></th>${PER.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>
        <tr><td>Callouts</td>${PER.map(([p]) => `<td>${id.callouts[p]?.calls ?? "-"}</td>`).join("")}</tr>
        <tr><td>Hit 2x</td>${PER.map(([p]) => `<td>${id.callouts[p]?.twoX != null ? Math.round(id.callouts[p].twoX) + "%" : "-"}</td>`).join("")}</tr>
        <tr><td>Buyers after the call</td>${PER.map(([p]) => `<td>${id.callouts[p]?.tailBuyers?.toLocaleString("en-US") ?? "-"}</td>`).join("")}</tr>
        <tr><td>Those buyers, 24h later</td>${PER.map(([p]) => { const v = id.callouts[p]?.tailPnl24h, d = id.callouts[p]?.tailDir; if (v == null && d) return `<td class="${d < 0 ? "neg" : "pos"}">${d < 0 ? "Down" : "Up"} ${lockIcon}</td>`; return `<td class="${v < 0 ? "neg" : v > 0 ? "pos" : ""}">${v != null ? usd(v) : "-"}</td>`; }).join("")}</tr>
      </tbody></table><p class="fine">Source: pump.fun.</p>` : `<p class="fine">No callouts yet.</p>`}</div>
    </div>
    <div data-pf-extras></div>
    <div data-kp-coins></div>
    <div data-kp-missed></div>
    <div class="kp-box kp-mapbox"><h3>${esc(name)}'s wallets, mapped</h3><div class="kp-mapin" data-kp-map></div></div>
    <div class="kp-comments" data-kp-comments></div>`;
  const drawReport = (p) => {
    $("[data-kp-report]").innerHTML = reportCard(id, p).map((t) => {
      if (t.lock) return `<div class="rc-tile ${t.bad ? "bad" : ""}"><b>${esc(t.big)}</b><span>${esc(t.label)}</span><small>${esc(t.line)}</small><button type="button" class="rc-peek" data-signin>${lockIcon} Whales see how much</button></div>`;
      const inner = `${t.g ? `<span class="rc-grade g${t.g}">${t.g}</span>` : ""}${t.twin?.pfp ? `<img class="rc-twin" src="${esc((t.twin.x && pfps.get(t.twin.x.toLowerCase())) || t.twin.pfp)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}<b>${esc(t.big)}</b><span>${esc(t.label)}</span><small>${esc(t.line)}</small>`;
      return t.twin ? `<a class="rc-tile twin" href="/kol/${encodeURIComponent(t.twin.x || t.twin.key || "")}">${inner}</a>` : `<div class="rc-tile ${t.bad ? "bad" : ""}">${inner}</div>`;
    }).join("");
    el.querySelectorAll("[data-kp-per]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kpPer === p)));
  };
  el.querySelector("[data-kp-print]")?.addEventListener("click", () => { track("print", "kol:" + name); printKol?.(); });
  el.querySelectorAll("[data-kp-per]").forEach((b) => (b.onclick = () => { drawReport(b.dataset.kpPer); STATE.period = b.dataset.kpPer; if (STATE.makerOn) renderMaker(); }));
  drawReport("allTime");
  coinsOf(id).then((list) => { const box = $("[data-kp-coins]"); if (box) box.innerHTML = coinsBox(list, name); });
  { const m = walletMap(id, name); const hidden = m.ws.filter((w) => w.locked).length; $("[data-kp-map]").innerHTML = m.svg + `<div>${m.sum}${LOCKED && hidden ? lockHtml(LOCKED, `the ${hidden} wallet${hidden === 1 ? "" : "s"} we found for ${name}, and what each one did`, { compact: true }) : ""}</div>`; }
  // the card maker is drawn when it is scrolled near (it is the heaviest part of the page)
  const mk = $("[data-maker]");
  mk.style.minHeight = "560px";
  makerIO?.disconnect();
  makerIO = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; makerIO.disconnect(); STATE.makerOn = true; mk.style.minHeight = ""; renderMaker(); }, { rootMargin: "300px" });
  makerIO.observe(mk);
  // their main wallet (the callout wallet, else the best publicly listed one): wins, bags, community, Missed Brrr
  const main = id.calloutWallet || id.wallets.filter((w) => w.wallet).sort((a, b) => b.match - a.match)[0]?.wallet;
  mountExtras($("[data-pf-extras]"), main, name, main && recapOf(main), id);
  mountMissed($("[data-kp-missed]"), main, { name });
  mountComments($("[data-kp-comments]"), "kol:" + id.key.replace(/[^a-z0-9_.-]/gi, "-").slice(0, 60), { title: `The community on ${name}` });
}

// Best wins and Still holding (from their live recap), and their place in the Printer community
const big = (v) => (v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? (Math.floor(v / 1e4) / 100) + "M" : v >= 1e3 ? Math.floor(v / 1e3) + "K" : String(Math.round(v)));
const coinRow = (t, right, sub, cls = "") => `<li><a href="/t/${encodeURIComponent(t.address)}">${t.logo ? `<img src="${esc(t.logo)}" alt="" width="34" height="34" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="pf-ph">${esc((t.symbol || "?")[0])}</span>`}<span class="pf-sym"><b>$${esc(t.symbol)}</b>${sub ? `<small>${sub}</small>` : ""}</span><em class="${cls}">${right}</em></a></li>`;
function moreLock(need, n, what) {
  return n > 0 ? `<li class="pf-more">${lockHtml(need, `${n} more ${what}`, { compact: true })}</li>` : "";
}
function winsBox(s, name) {
  const w = s?.topWins || [], g = s?.gate || {};
  return `<div class="kp-box pf-box"><h3>Best wins${g.wins ? ` <span class="pf-count">${g.wins}</span>` : ""}</h3>${w.length ? `<ol class="pf-list">${w.map((t, i) => coinRow(t, "+" + usd(t.usd), i === 0 ? "best of 2026" : "", "pos")).join("")}${moreLock("holder", (g.wins || 0) - w.length, `wins: every coin ${name} printed on`)}</ol>` : `<p class="fine">No winning sells we can read for ${esc(name)} yet.</p>`}</div>`;
}
function lossBox(s, name) {
  const w = s?.topLosses || [], g = s?.gate || {};
  return `<div class="kp-box pf-box"><h3>Biggest losses${g.losses ? ` <span class="pf-count">${g.losses}</span>` : ""}</h3>${w.length ? `<ol class="pf-list">${w.map((t, i) => coinRow(t, usd(t.usd), i === 0 ? "worst of 2026" : "", "neg")).join("")}${moreLock("holder", (g.losses || 0) - w.length, `losses: every coin ${name} lost money on`)}</ol>` : `<p class="fine">No losing sells we can read for ${esc(name)}.</p>`}</div>`;
}
function holdBox(s, name) {
  const h = s?.held || [], g = s?.gate || {};
  return `<div class="kp-box pf-box"><h3>Still holding${g.held ? ` <span class="pf-count">${g.held}</span>` : ""}</h3>${h.length ? `<ol class="pf-list">${h.map((t) => coinRow(t, usd(t.usd), t.unrealized != null && Math.abs(t.unrealized) >= 1 ? `<span class="${t.unrealized < 0 ? "neg" : "pos"}">${t.unrealized < 0 ? "down " + usd(-t.unrealized) : "up " + usd(t.unrealized)}</span>` : "")).join("")}${moreLock("holder", (g.held || 0) - h.length, `bags: what else ${name} is holding and how each is doing`)}</ol>` : `<p class="fine">${esc(name)} holds no coins worth a dollar right now.</p>`}</div>`;
}
function linksBox(s, name) {
  const l = s?.linked || [];
  if (!l.length) return "";
  if (l[0].locked) return `<div class="kp-box pf-box pf-links"><h3>Money moves with <span class="pf-count">${l.length}</span></h3>${lockHtml("whale", `the ${l.length} wallet${l.length === 1 ? "" : "s"} ${name} sends money to and gets money from, and how much`, { compact: true })}</div>`;
  return `<div class="kp-box pf-box pf-links"><h3>Money moves with <span class="pf-count">${l.length}</span></h3><ul class="pf-list">${l.slice(0, 8).map((x) => `<li><a href="/w/${x.address}"><span class="pf-ph">${x.n}</span><span class="pf-sym"><b>${short(x.address)}</b><small>${x.n} transfer${x.n === 1 ? "" : "s"}${x.first ? " since " + new Date(x.first).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}</small></span><em>${x.in ? `<span class="pos">in ${usd(x.in)}</span>` : ""}${x.in && x.out ? " · " : ""}${x.out ? `<span class="neg">out ${usd(x.out)}</span>` : ""}</em></a></li>`).join("")}</ul><p class="fine">Likely linked, not proof: wallets that sent money both ways.</p></div>`;
}
// the shared profile block: Best wins, Still holding, Money moves with, Printer community
// Pros and cons: plain facts from the numbers this profile already has (pump.fun callouts, what buyers did after
// the calls, likely linked wallets, the live 2026 recap). Each item has a weight; the strongest come first.
// Everyone sees the top pro and the top con; holders see them all. No opinions, only what the chain says.
function prosCons(id, s) {
  const pros = [], cons = [];
  const add = (list, w, text) => list.push({ w, text });
  const c = id?.callouts?.allTime || id?.callouts?.monthly;
  if (c?.calls >= 10 && c.twoX != null) {
    if (c.twoX >= 50) add(pros, 60 + c.twoX / 2, `${Math.round(c.twoX)}% of ${c.calls.toLocaleString("en-US")} calls hit 2x`);
    else if (c.twoX < 25) add(cons, 50 + (25 - c.twoX), `Only ${Math.round(c.twoX)}% of ${c.calls.toLocaleString("en-US")} calls hit 2x`);
  }
  if (c?.tailBuyers) {
    const v = c.tailPnl24h, d = v != null ? Math.sign(v) : c.tailDir;
    if (d > 0) add(pros, 90, `People who bought after their calls were up a day later${v != null ? ` (${usd(v)}, ${c.tailBuyers.toLocaleString("en-US")} buyers)` : ` (${c.tailBuyers.toLocaleString("en-US")} buyers)`}`);
    if (d < 0) add(cons, c.rekt ? 100 : 85, `People who bought after their calls were down a day later${v != null ? ` (${usd(v)}, ${c.tailBuyers.toLocaleString("en-US")} buyers)` : ` (${c.tailBuyers.toLocaleString("en-US")} buyers)`}`);
  }
  const ext = (id?.extracted || []).reduce((a, [, u]) => a + u, 0);
  if (ext > 0) add(cons, 80, `Likely linked wallets sold ${usd(ext)} within 30 min of the KOL buying`);
  const found = (id?.wallets || []).filter((w) => w.sources?.some((x) => x === "trading_behaviour" || x === "money_link")).length;
  if (found) add(cons, 40, `${found} more wallet${found === 1 ? "" : "s"} found by trading patterns or money links than they list`);
  if (id?.followers >= 1000) add(pros, 30 + Math.log10(id.followers) * 5, `${id.followers >= 1e6 ? (id.followers / 1e6).toFixed(1) + "M" : Math.round(id.followers / 1000) + "K"} followers on pump.fun`);
  if (s) {
    if (s.realized > 0) add(pros, 70 + Math.log10(1 + s.realized) * 3, `Realized ${usd(s.realized)} profit in 2026`);
    if (s.realized < 0) add(cons, 70 + Math.log10(1 + -s.realized) * 3, `Realized ${usd(s.realized)} in 2026`);
    if (s.bestToken?.usd > 0) add(pros, 55, `Best coin: $${s.bestToken.symbol}, made ${usd(s.bestToken.usd)}`);
    if (s.worstToken?.usd < -100) add(cons, 50, `Worst coin: $${s.worstToken.symbol}, lost ${usd(-s.worstToken.usd)}`);
    if (s.bag?.usd < -100) add(cons, 45, `Still holding $${s.bag.symbol}, down ${usd(-s.bag.usd)}`);
    const heldUp = (s.held || []).reduce((a, h) => a + (h.unrealized || 0), 0);
    if (heldUp > 100) add(pros, 45, `Coins still held are up ${usd(heldUp)}`);
    if (s.tokens >= 100) add(pros, 25, `Active: ${s.tokens.toLocaleString("en-US")} coins traded in 2026`);
    if (s.fastestSecs != null && s.fastestSecs <= 10) add(pros, 20, `Fast: in and out of a coin in ${s.fastestSecs}s`);
    if (s.printerBalance > 0) add(pros, 35, `Holds $Printer`);
  }
  const by = (a, b) => b.w - a.w;
  return { pros: pros.sort(by).slice(0, 6), cons: cons.sort(by).slice(0, 6) };
}
async function prosBox(box, id, s, name) {
  const { pros, cons } = prosCons(id, s);
  if (!pros.length && !cons.length) { box.innerHTML = ""; return; }
  const tier = (await me())?.tier || "free";
  if (!box.isConnected) return;
  const full = tier !== "free";
  const shownP = full ? pros : pros.slice(0, 1), shownC = full ? cons : cons.slice(0, 1);
  const more = pros.length - shownP.length + cons.length - shownC.length;
  const col = (side, title, list, all) => `<div class="pc-col ${side}"><h4>${title} <span class="pf-count">${all.length}</span></h4>${list.length ? `<ul>${list.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ul>` : `<p class="fine">Nothing ${side === "pro" ? "in their favour" : "against them"} in the numbers.</p>`}</div>`;
  box.innerHTML = `<div class="kp-box pc-box"><h3>Pros and cons</h3>
    <div class="pc-cols">${col("pro", "Pros", shownP, pros)}${col("con", "Cons", shownC, cons)}</div>
    ${more > 0 ? lockHtml("holder", `${more} more pros and cons for ${name}`, { compact: true }) : ""}
    <p class="fine">From on-chain numbers only: pump.fun callouts and the wallet's 2026 trades. Not financial advice.</p></div>`;
}
function mountExtras(box, addr, name, sumP, id = null) {
  if (!box || !addr) return;
  box.innerHTML = `<p class="loading">Reading ${esc(name)}'s wins and bags...</p>`;
  Promise.resolve(sumP).then((s) => {
    if (!box.isConnected) return;
    box.innerHTML = `<div data-pf-pc></div><div class="kp-grid pf-grid">${winsBox(s, name)}${lossBox(s, name)}</div><div class="kp-grid pf-grid">${holdBox(s, name)}</div>${linksBox(s, name)}<div data-pf-comm></div>`;
    prosBox(box.querySelector("[data-pf-pc]"), id, s, name);
    communityBox(box.querySelector("[data-pf-comm]"), addr, name, s);
  });
}
const recapOf = (addr) => fetch(`/api/recap/${addr}`).then((r) => (r.ok ? r.json() : null)).then((r) => r?.summary || null).catch(() => null);
async function communityBox(box, addr, name, s) {
  const [m, w] = await Promise.all([fetch(`/api/member/${addr}`).then((r) => r.json()).catch(() => null), fetch(`/api/wallet/${addr}`).then((r) => r.json()).catch(() => null)]);
  if (!box.isConnected) return;
  const amt = s?.printerBalance || 0, hMin = m?.holderMin || 1e6, wMin = m?.whaleMin || 1e7;
  const tier = amt >= wMin ? "Whale" : amt >= hMin ? "Holder" : amt > 0 ? "Holds some" : "";
  const rw = w?.rewards && !w.rewards.none && w.rewards.printer > 0 ? w.rewards : null;
  const b = [];
  if (amt > 0) b.push(["coin", `$Printer ${tier.toLowerCase() === "holds some" ? "holder" : tier.toLowerCase()}`, `${big(amt)} $Printer`, "/t/printer", tier === "Whale" ? "gold" : "on"]);
  if (rw) b.push(["gift", "Earns hourly rewards", `${big(rw.printer)} $Printer paid in ${rw.transfers.toLocaleString("en-US")} rewards`, `/w/${addr}`, "on"]);
  if (m?.profile) b.push(["user", "Printer profile", m.profile.x ? "@" + m.profile.x : m.profile.name, "https://printerlaunch.com/community", "on"]);
  if (m?.signedIn) b.push(["key", "On printer.fyi", m.comments ? `${m.comments} comment${m.comments === 1 ? "" : "s"}` : "signed in", "", "on"]);
  const ICON = { coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v10M9 9.5c0-1 1.3-1.8 3-1.8s3 .8 3 1.8-1.3 1.6-3 2-3 1-3 2 1.3 1.8 3 1.8 3-.8 3-1.8", gift: "M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3-2-5 1", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c1-4 4-6 7-6s6 2 7 6", key: "M14 10a4 4 0 1 0-3 3.9V17h2v2h2v-2h2v-3.1" };
  const svg = (k) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/></svg>`;
  box.innerHTML = `<div class="kp-box pf-comm"><h3>Part of the Printer community${b.length ? ` <span class="pf-count">${b.length}/4</span>` : ""}</h3>${b.length
    ? `<ul class="pf-badges">${b.map(([i, t, sub, href, c]) => `<li class="${c}">${href ? `<a href="${esc(href)}"${/^https/.test(href) ? ' target="_blank" rel="noopener"' : ""}>` : "<div>"}${svg(i)}<span><b>${esc(t)}</b><small>${esc(sub)}</small></span>${href ? "</a>" : "</div>"}</li>`).join("")}</ul>`
    : `<p class="fine">${esc(name)} is not in the Printer community yet: no $Printer, no rewards, no Printer profile.</p>`}
    ${amt < hMin ? `<p class="pf-cta"><a class="btn sm" href="https://trade.printer.fyi/">Buy $Printer</a><span class="fine">Hold ${big(hMin)} $Printer to unlock holder tools on printer.fyi.</span></p>` : ""}</div>`;
}

// a pump.fun profile, branded like a KOL: who they are, their 2026 in tiles, the card maker, their Missed Brrr
async function showPump(id, el, tok) {
  const name = id.names[0];
  const title = (document.title = `${name} on Printer.fyi | 2026 recap and card`);
  STATE = { id, title, period: "allTime", scene: "explorer", theme: "paper", headline: null, customHead: "", stats: null, pfp: undefined, pfpUrl: id.pfp, makerOn: false };
  const head = (type) => `
    <p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / <a href="/w/${id.address}">Wallet</a> / ${esc(name)}</p>
    <div class="kp-head">
      ${id.pfp ? `<img class="kp-pfp" src="${esc(id.pfp)}" alt="" width="96" height="96" decoding="async" referrerpolicy="no-referrer">` : ""}
      <div class="kp-who"><p class="kicker">${id.plain ? "Wallet profile" : "pump.fun profile"}${type ? ` · Printer type: ${type}` : ""}</p><h2 class="kp-name">${esc(name)}</h2>
        <div class="kp-line"><a class="fbtn sm kp-print" href="/recap/${id.address}">Print their 2026 recap</a>${id.x ? `<a class="fbtn x sm" href="https://x.com/intent/follow?screen_name=${esc(id.x)}" target="_blank" rel="noopener">Follow @${esc(id.x)}</a>` : ""}${id.plain ? `<a class="ghost sm" href="https://solscan.io/account/${id.address}" target="_blank" rel="noopener">Solscan</a>` : `<a class="ghost sm" href="https://pump.fun/profile/${esc(name)}" target="_blank" rel="noopener">pump.fun</a>`}${id.followers ? `<span class="fine">${id.followers.toLocaleString("en-US")} followers on pump.fun</span>` : ""}</div>
        ${id.bio ? `<p class="kp-bio">${esc(id.bio)}</p>` : ""}</div>
    </div>`;
  el.innerHTML = head("") + `<p class="loading">Reading ${esc(name)}'s trades...</p>`;
  const sum = await id.recap;
  if (tok !== show.tok) return;
  id.sum = sum;
  const pe = sum?.persona && PERSONA[sum.persona];
  id.persona = pe ? { name: pe[0] } : null;
  if (pe) STATE.scene = pe[1];
  el.innerHTML = head(id.persona?.name) + `
    <div class="kp-report" data-kp-report>${pumpTiles(id).map((t) => `<div class="rc-tile ${t.bad ? "bad" : ""}"><b>${esc(t.big)}</b><span>${esc(t.label)}</span><small>${esc(t.line)}</small></div>`).join("")}</div>
    <p class="fine kp-attr"><span class="chain-pill">Solana only · Multichain coming soon</span> Profile: pump.fun. Trades: 2026, read live. <a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a></p>
    <h3 class="kp-sub">Make a card</h3>
    <div class="maker" data-maker></div><div class="mk-flash" data-mk-flash role="status"></div>
    <div data-pf-extras></div>
    <div class="kp-grid">
      <div class="kp-box"><h3>${esc(name)}'s wallet</h3><ul class="kp-wallets"><li><a class="wchip mhi" href="/w/${id.address}">${short(id.address)} <b>100%</b></a><span>their own pump.fun profile</span><a class="fine" href="https://solscan.io/account/${id.address}" target="_blank" rel="noopener">Solscan</a></li></ul></div>
      <div class="kp-box"><h3>Their 2026 recap</h3><p class="fine">Every card from ${esc(name)}'s year: profit, best and worst coin, speed, bags.</p><p><a class="btn sm" href="/recap/${id.address}">Print ${esc(name)}'s recap</a></p></div>
    </div>
    <div data-kp-coins></div>
    <div data-kp-missed></div>
    <div class="kp-comments" data-kp-comments></div>`;
  coinsOf(id).then((list) => { const box = $("[data-kp-coins]"); if (box) box.innerHTML = coinsBox(list, name); });
  const mk = $("[data-maker]");
  mk.style.minHeight = "560px";
  makerIO?.disconnect();
  makerIO = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; makerIO.disconnect(); STATE.makerOn = true; mk.style.minHeight = ""; renderMaker(); }, { rootMargin: "300px" });
  makerIO.observe(mk);
  mountExtras($("[data-pf-extras]"), id.address, name, sum, id);
  mountMissed($("[data-kp-missed]"), id.address, { name });
  mountComments($("[data-kp-comments]"), "wallet:" + id.address, { title: `The community on ${name}` });
}

// /kol/<x> by link, Back/Forward or a direct load (nav.js sends "fyi:route")
const fromPath = (path) => {
  const m = path.match(/^\/kol\/([^/]+)\/?$/i);
  if (m) show(decodeURIComponent(m[1]), { print: new URLSearchParams(location.search).has("print") });
};
addEventListener("fyi:route", (e) => fromPath(e.detail.path));
fromPath(location.pathname);
