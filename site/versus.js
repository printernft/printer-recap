// Printers vs Drainers: what happened to the people who bought right after a KOL's call, 24 hours later.
// KOLs whose buyers made money on one side, KOLs whose buyers lost it on the other, with the totals as a
// tug of war. Source: pump.fun callout stats (identities-public.json). Every row opens the KOL's profile.
import { lockHtml } from "./access.js?v=5e490d5681";
import { onView } from "./nav.js?v=5e490d5681";
import { localPfps } from "./data.js?v=5e490d5681";
import { track } from "./track.js?v=5e490d5681";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => { const s = Math.abs(v); const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0); return (v < 0 ? "-$" : "$") + t; };
const signed = (v) => (v > 0 ? "+" : "") + usd(v);
const PER = [["weekly", "7 days"], ["monthly", "30 days"], ["allTime", "All time"], ["daily", "24h"]];
const MIN_BUYERS = 25, MIN_CALLS = 3, SHOW = 10, MAX = 30;

let PFPS = null, period = "weekly", open = { print: false, drain: false }, cache = new Map(), tok = 0;

function face(r) { return (r.x && PFPS?.get(r.x.toLowerCase())) || r.pfp || ""; }
function row(r, n, side) {
  const per = r.pnl24h / r.buyers, h1 = r.pnl1h, pic = face(r);
  const drift = h1 != null ? (side === "drain" ? (r.pnl24h < h1 ? "worse after a day" : "recovered a bit") : (r.pnl24h > h1 ? "kept climbing" : "faded a bit")) : "";
  return `<li><a href="/kol/${encodeURIComponent(r.x || r.key)}">
    <span class="vs-rank">${n}</span>
    ${pic ? `<img src="${esc(pic)}" alt="" width="40" height="40" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="vs-ph">${esc(r.name[0] || "?")}</span>`}
    <span class="vs-who"><b>${esc(r.name)}</b><small>${r.buyers.toLocaleString("en-US")} buyers · ${r.calls} calls · ${Math.round(r.twoX ?? 0)}% hit 2x</small>
      ${h1 != null ? `<small class="vs-drift">1h ${signed(h1)} → 24h ${signed(r.pnl24h)} · ${drift}</small>` : ""}</span>
    <span class="vs-num"><b>${signed(r.pnl24h)}</b><small>${signed(per)} per buyer</small></span></a></li>`;
}
const head = () => `<div class="sec-head"><h2>Printers vs Drainers <span class="chain-pill">Holders see names · Whales see numbers</span> <span class="chain-pill">Solana only · Multichain coming soon</span></h2>
      <p>What happened to the people who bought right after a KOL's call, 24 hours later. KOLs with ${MIN_BUYERS}+ buyers after their calls. Source: pump.fun.</p></div>
    <div class="periods vs-pers" role="tablist" aria-label="Time period">${PER.map(([p, l]) => `<button type="button" class="pchip" aria-pressed="${p === period}" data-vs-per="${p}">${l}</button>`).join("")}</div>`;
function wire(box) {
  box.querySelectorAll("[data-vs-per]").forEach((b) => (b.onclick = () => { period = b.dataset.vsPer; open = { print: false, drain: false }; track("versus", period); load(); }));
  box.querySelectorAll("[data-vs-more]").forEach((b) => (b.onclick = () => { open[b.dataset.vsMore] = !open[b.dataset.vsMore]; draw(cache.get(period)); }));
}
function draw(d) {
  const box = $("[data-versus]");
  if (!box || !d) return;
  if (d.locked) {
    const t = d.teaser || {};
    box.innerHTML = head() + `<div class="vs-score vs-teaser">
        <div class="vs-side print"><small>KOLs that print</small><b>${t.printers ?? "?"}</b><span>their buyers came out ahead</span></div>
        <div class="vs-mid"><div class="vs-bar"><i style="width:${t.printers + t.drainers ? Math.max(4, Math.min(96, Math.round((t.printers / (t.printers + t.drainers)) * 100))) : 50}%"></i></div><p>In the last ${esc(d.label)}.</p></div>
        <div class="vs-side drain"><small>KOLs that drain</small><b>${t.drainers ?? "?"}</b><span>their buyers came out behind</span></div></div>
      <div class="vs-peek">${[["print", "Top printers", "+$00.0K"], ["drain", "Top drainers", "-$00.0K"]].map(([side, h, fake]) => `<div class="${side}"><h4>${h}</h4><ol>${(t.top ? t.top[side] : Array.from({ length: 3 }, () => null)).map((r, n) => r
        ? `<li><a href="/kol/${encodeURIComponent(r.x || r.key)}"><span class="vs-rank">${n + 1}</span>${face(r) ? `<img src="${esc(face(r))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="vs-ph">${esc(r.name[0] || "?")}</span>`}<b>${esc(r.name)}</b><span class="vs-blur" aria-hidden="true">${fake}</span></a></li>`
        : `<li class="vs-hidden"><a data-signin href="#"><span class="vs-rank">${n + 1}</span><span class="vs-ph"></span><b class="vs-blur" aria-hidden="true">${side === "print" ? "hidden printer" : "hidden drainer"}</b><span class="vs-blur" aria-hidden="true">${fake}</span></a></li>`).join("")}</ol></div>`).join("")}</div>
      ${d.locked === "holder"
        ? lockHtml("holder", "who the top printers and drainers are (whales also see every number)")
        : lockHtml("whale", `the full rankings (${t.printers + t.drainers} KOLs): how much each one's buyers made or lost, per buyer, 1 hour vs 24 hours`)}`;
    return wire(box);
  }
  const { totals: T, printers, drainers, label } = d;
  const pct = T.made + T.lost ? Math.max(4, Math.min(96, Math.round((T.made / (T.made + T.lost)) * 100))) : 50;
  const list = (arr, side) => `<ol class="vs-list">${arr.slice(0, open[side] ? MAX : SHOW).map((r, n) => row(r, n + 1, side)).join("")}</ol>${arr.length > SHOW ? `<button type="button" class="fbtn vs-more" data-vs-more="${side}">${open[side] ? "Show fewer" : `Show ${arr.length - SHOW} more`}</button>` : ""}`;
  box.innerHTML = head() + `
    <div class="vs-score">
      <div class="vs-side print"><small>KOLs that print</small><b>${T.printers}</b><span>their buyers made <em>${signed(T.made)}</em></span><span class="fine">${T.buyersP.toLocaleString("en-US")} buyers</span></div>
      <div class="vs-mid"><div class="vs-bar" role="img" aria-label="Made ${usd(T.made)} against lost ${usd(T.lost)}"><i style="width:${pct}%"></i></div>
        <p>Buyers after ${T.printers} KOLs made <b>${usd(T.made)}</b>; buyers after ${T.drainers} KOLs lost <b>${usd(T.lost)}</b>. Net for all ${T.buyers.toLocaleString("en-US")} buyers: <b>${signed(T.net)}</b>, ${signed(T.net / Math.max(1, T.buyers))} each, in the last ${esc(label)}.</p>
        ${printers[0] && drainers[0] ? `<p class="fine">Biggest each way: ${esc(printers[0].name)} ${signed(printers[0].pnl24h)}, ${esc(drainers[0].name)} ${signed(drainers[0].pnl24h)}.</p>` : ""}</div>
      <div class="vs-side drain"><small>KOLs that drain</small><b>${T.drainers}</b><span>their buyers lost <em>${usd(T.lost)}</em></span><span class="fine">${T.buyersD.toLocaleString("en-US")} buyers</span></div>
    </div>
    <div class="vs-cols">
      <section class="vs-col print"><h3>KOLs that print <small>buyers up 24h after the call</small></h3>${printers.length ? list(printers, "print") : `<p class="fine">No KOL's buyers came out ahead in the last ${esc(label)}.</p>`}</section>
      <section class="vs-col drain"><h3>KOLs that drain <small>buyers down 24h after the call</small></h3>${drainers.length ? list(drainers, "drain") : `<p class="fine">No KOL's buyers lost money in the last ${esc(label)}.</p>`}</section>
    </div>
    <p class="fine vs-note">On-chain data only, ranked by the numbers. Buyers = wallets that bought the coin after the KOL's call; their combined profit or loss 1 hour and 24 hours later, as pump.fun reports it. Not financial advice.</p>`;
  wire(box);
}
async function load() {
  const box = $("[data-versus]");
  if (!box) return;
  const t = ++tok, p = period;
  if (!cache.has(p)) {
    box.querySelector(".vs-score, .vs-cols") ? box.style.opacity = ".6" : (box.innerHTML = `<p class="loading">Counting what KOL followers made and lost...</p>`);
    const d = await fetch(`/api/versus?p=${p}`).then((r) => r.json()).catch(() => null);
    if (d) cache.set(p, d);
  }
  if (t !== tok) return;
  box.style.opacity = "";
  draw(cache.get(p) || { locked: "whale", label: "", teaser: {} });
}
async function init() {
  PFPS = await localPfps();
  load();
}
onView("versus", init);
function markTabs() { document.querySelectorAll("[data-kol-tab]").forEach((a) => ((a.pathname === location.pathname || (a.pathname === "/kols" && location.pathname === "/top-kols")) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"))); }
addEventListener("fyi:route", markTabs);
markTabs();
