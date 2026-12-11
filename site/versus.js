// Printers vs Drainers: what happened to the people who bought right after a KOL's call, 24 hours later.
// KOLs whose buyers made money on one side, KOLs whose buyers lost it on the other, with the totals as a
// tug of war. Source: pump.fun callout stats (identities-public.json). Every row opens the KOL's profile.
import { identities } from "./access.js?v=6b5caee556";
import { onView } from "./nav.js?v=6b5caee556";
import { localPfps } from "./data.js?v=6b5caee556";
import { track } from "./track.js?v=6b5caee556";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => { const s = Math.abs(v); const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0); return (v < 0 ? "-$" : "$") + t; };
const signed = (v) => (v > 0 ? "+" : "") + usd(v);
const PER = [["weekly", "7 days"], ["monthly", "30 days"], ["allTime", "All time"], ["daily", "24h"]];
const MIN_BUYERS = 25, MIN_CALLS = 3, SHOW = 10, MAX = 30;

let ROWS = null, PFPS = null, period = "weekly", open = { print: false, drain: false };

// one row per callout wallet: the same wallet can sit on two names (a main and a "calls" account), so the
// entry with the most to show (X handle, followers, picture) stands for it and the totals count it once
function rowsFor(p) {
  const best = new Map();
  const weight = (i) => (i.x ? 1e9 : 0) + (i.followers || 0) + (i.pfp || i.pumpPfp ? 1 : 0);
  for (const i of ROWS) {
    const c = i.callouts?.[p];
    if (!c || c.tailPnl24h == null || (c.tailBuyers || 0) < MIN_BUYERS || (c.calls || 0) < MIN_CALLS) continue;
    const key = i.calloutWallet || [c.calls, c.tailBuyers, Math.round(c.tailPnl24h)].join(":");
    const cur = best.get(key);
    if (!cur || weight(i) > weight(cur.i)) best.set(key, { i, c });
  }
  return [...best.values()];
}
function face(i) { return (i.x && PFPS?.get(i.x.toLowerCase())) || i.pfp || i.pumpPfp || ""; }
function row({ i, c }, n, side) {
  const name = i.names?.[0] || i.username || (i.x ? "@" + i.x : "unknown");
  const per = c.tailPnl24h / c.tailBuyers;
  const h1 = c.tailPnl1h;
  const drift = h1 != null ? (side === "drain" ? (c.tailPnl24h < h1 ? "worse after a day" : "recovered a bit") : (c.tailPnl24h > h1 ? "kept climbing" : "faded a bit")) : "";
  const pic = face(i);
  return `<li><a href="/kol/${encodeURIComponent(i.x || i.key)}">
    <span class="vs-rank">${n}</span>
    ${pic ? `<img src="${esc(pic)}" alt="" width="40" height="40" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="vs-ph">${esc(name[0] || "?")}</span>`}
    <span class="vs-who"><b>${esc(name)}</b><small>${c.tailBuyers.toLocaleString("en-US")} buyers · ${c.calls} calls · ${Math.round(c.twoX ?? 0)}% hit 2x</small>
      ${h1 != null ? `<small class="vs-drift">1h ${signed(h1)} → 24h ${signed(c.tailPnl24h)} · ${drift}</small>` : ""}</span>
    <span class="vs-num"><b>${signed(c.tailPnl24h)}</b><small>${signed(per)} per buyer</small></span></a></li>`;
}
function draw() {
  const box = $("[data-versus]");
  if (!box || !ROWS) return;
  const all = rowsFor(period);
  const printers = all.filter(({ c }) => c.tailPnl24h > 0).sort((a, b) => b.c.tailPnl24h - a.c.tailPnl24h);
  const drainers = all.filter(({ c }) => c.tailPnl24h < 0).sort((a, b) => a.c.tailPnl24h - b.c.tailPnl24h);
  const made = printers.reduce((s, x) => s + x.c.tailPnl24h, 0), lost = -drainers.reduce((s, x) => s + x.c.tailPnl24h, 0);
  const buyersP = printers.reduce((s, x) => s + x.c.tailBuyers, 0), buyersD = drainers.reduce((s, x) => s + x.c.tailBuyers, 0);
  const pct = made + lost ? Math.max(4, Math.min(96, Math.round((made / (made + lost)) * 100))) : 50;
  const nm = (r) => esc(r.i.names?.[0] || r.i.username || "@" + r.i.x);
  const all24 = all.reduce((s, x) => s + x.c.tailPnl24h, 0), allBuyers = all.reduce((s, x) => s + x.c.tailBuyers, 0);
  const label = PER.find(([p]) => p === period)[1].toLowerCase();
  const list = (arr, side) => {
    const shown = arr.slice(0, open[side] ? MAX : SHOW);
    return `<ol class="vs-list">${shown.map((r, n) => row(r, n + 1, side)).join("")}</ol>${arr.length > SHOW ? `<button type="button" class="fbtn vs-more" data-vs-more="${side}">${open[side] ? "Show fewer" : `Show ${Math.min(MAX, arr.length) - SHOW} more`}</button>` : ""}`;
  };
  box.innerHTML = `
    <div class="sec-head"><h2>Printers vs Drainers <span class="chain-pill">Solana only · Multichain coming soon</span></h2>
      <p>What happened to the people who bought right after a KOL's call, 24 hours later. KOLs with ${MIN_BUYERS}+ buyers after their calls. Source: pump.fun.</p></div>
    <div class="periods vs-pers" role="tablist" aria-label="Time period">${PER.map(([p, l]) => `<button type="button" class="pchip" aria-pressed="${p === period}" data-vs-per="${p}">${l}</button>`).join("")}</div>
    <div class="vs-score">
      <div class="vs-side print"><small>KOLs that print</small><b>${printers.length}</b><span>their buyers made <em>${signed(made)}</em></span><span class="fine">${buyersP.toLocaleString("en-US")} buyers</span></div>
      <div class="vs-mid"><div class="vs-bar" role="img" aria-label="Made ${usd(made)} against lost ${usd(lost)}"><i style="width:${pct}%"></i></div>
        <p>Buyers after ${printers.length} KOLs made <b>${usd(made)}</b>; buyers after ${drainers.length} KOLs lost <b>${usd(lost)}</b>. Net for all ${allBuyers.toLocaleString("en-US")} buyers: <b>${signed(all24)}</b>, ${signed(all24 / Math.max(1, allBuyers))} each, in the last ${label}.</p>
        ${printers[0] && drainers[0] ? `<p class="fine">Biggest each way: ${nm(printers[0])} ${signed(printers[0].c.tailPnl24h)}, ${nm(drainers[0])} ${signed(drainers[0].c.tailPnl24h)}.</p>` : ""}</div>
      <div class="vs-side drain"><small>KOLs that drain</small><b>${drainers.length}</b><span>their buyers lost <em>${usd(lost)}</em></span><span class="fine">${buyersD.toLocaleString("en-US")} buyers</span></div>
    </div>
    <div class="vs-cols">
      <section class="vs-col print"><h3>KOLs that print <small>buyers up 24h after the call</small></h3>${printers.length ? list(printers, "print") : `<p class="fine">No KOL's buyers came out ahead in the last ${label}.</p>`}</section>
      <section class="vs-col drain"><h3>KOLs that drain <small>buyers down 24h after the call</small></h3>${drainers.length ? list(drainers, "drain") : `<p class="fine">No KOL's buyers lost money in the last ${label}.</p>`}</section>
    </div>
    <p class="fine vs-note">On-chain data only, ranked by the numbers. Buyers = wallets that bought the coin after the KOL's call; their combined profit or loss 1 hour and 24 hours later, as pump.fun reports it. Not financial advice.</p>`;
  box.querySelectorAll("[data-vs-per]").forEach((b) => (b.onclick = () => { period = b.dataset.vsPer; open = { print: false, drain: false }; track("versus", period); draw(); }));
  box.querySelectorAll("[data-vs-more]").forEach((b) => (b.onclick = () => { open[b.dataset.vsMore] = !open[b.dataset.vsMore]; draw(); }));
}
async function init() {
  const box = $("[data-versus]");
  if (!box) return;
  box.innerHTML = `<p class="loading">Counting what KOL followers made and lost...</p>`;
  const [g, pfps] = await Promise.all([identities(), localPfps()]);
  ROWS = g.data?.identities || [];
  PFPS = pfps;
  draw();
}
onView("kols", init);
