// Every KOL: the cross-referenced directory. Each person, every wallet tied to them with a % match,
// and pump.fun's public callout stats with time filters.
import { identities, lockHtml, lockIcon, me } from "./access.js?v=3938071f3a";
import { onView } from "./nav.js?v=3938071f3a";
import { localPfps } from "./data.js?v=3938071f3a";
import { rekt, rektStamp } from "./stamp.js?v=3938071f3a";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => {
  const s = Math.abs(v);
  const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0);
  return (v < 0 ? "-$" : "$") + t;
};
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const SRC = { pump_profile: "its own pump.fun profile", kolscan: "Kolscan", public_list: "a public KOL list", cabalspy: "a public KOL list", money_link: "money moving both ways", trading_behaviour: "trading like them", self_post: "their own post", tracker_report: "an on-chain tracker's report" };

const ICON = {
  x: '<path d="M5 4l14 16M19 4 5 20"/>',
  telegram: '<path d="M21 4 3 11l6 2 2 6 3-4 5 4z"/><path d="m9 13 8-6"/>',
  tiktok: '<path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 4c.5 2.5 2.5 4 5 4"/>',
  instagram: '<rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><circle cx="17" cy="7" r=".6"/>',
  youtube: '<rect x="3" y="6" width="18" height="12" rx="4"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>',
  twitch: '<path d="M5 4h15v10l-4 4h-4l-3 3v-3H5z"/><path d="M11 8v4M15 8v4"/>',
  kick: '<path d="M6 4v16M6 12l7-8M6 12l7 8"/>',
  pump: '<rect x="5" y="9" width="14" height="6" rx="3" transform="rotate(-35 12 12)"/>',
};
const SOCIAL_NAME = { x: "X", telegram: "Telegram", tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", twitch: "Twitch", kick: "Kick", pump: "pump.fun" };
export const socialsHtml = (s) => Object.entries(s || {}).map(([k, url]) => ICON[k] ? `<a class="soc soc-${k}" href="${esc(url)}" target="_blank" rel="noopener" title="${SOCIAL_NAME[k]}" aria-label="${SOCIAL_NAME[k]}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg></a>` : "").join("");
const PERIODS = [["daily", "24h"], ["weekly", "7 days"], ["monthly", "30 days"], ["allTime", "All time"]];
const EXTRACT_MS = { daily: 864e5, weekly: 7 * 864e5, monthly: 30 * 864e5 };
const extractedIn = (i, p) => {
  const since = p === "allTime" ? Date.parse("2026-01-01T00:00:00Z") : Date.now() - EXTRACT_MS[p];
  const v = (i.extracted || []).filter(([at]) => Date.parse(at) >= since).reduce((a, [, u]) => a + u, 0);
  return v || null;
};
const SORTS = [
  { id: "wallets", label: "Most wallets tied", value: (i) => i.wallets.length, show: (v) => `${v} wallet${v === 1 ? "" : "s"}` },
  { id: "extracted", label: "Sold after the KOL bought", value: (i, p) => extractedIn(i, p), show: (v) => usd(v), unit: "sold by likely linked wallets after the KOL bought", tone: "bad", periods: true },
  { id: "followers_lost", whale: true, label: "Followers lost most", value: (i, p) => { const v = i.callouts?.[p]?.tailPnl24h; return v < 0 ? -v : null; }, show: (v) => "-" + usd(v), unit: "lost by their buyers, 24h later", tone: "bad", periods: true },
  { id: "followers_made", whale: true, label: "Followers made most", value: (i, p) => { const v = i.callouts?.[p]?.tailPnl24h; return v > 0 ? v : null; }, show: (v) => "+" + usd(v), unit: "made by their buyers, 24h later", periods: true },
  { id: "calls", label: "Most callouts", value: (i, p) => i.callouts?.[p]?.calls || null, show: (v) => `${v} calls`, periods: true },
  { id: "twox", label: "Best 2x rate", value: (i, p) => (i.callouts?.[p]?.calls >= 3 ? i.callouts[p].twoX : null), show: (v) => Math.round(v) + "% hit 2x", periods: true },
  { id: "tail", label: "Most followers tailing", value: (i, p) => i.callouts?.[p]?.tailBuyers || null, show: (v) => v.toLocaleString("en-US") + " buyers", periods: true },
  { id: "followers", label: "Most followers", value: (i) => i.followers || null, show: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "K" : v) + " followers" },
];
let sort = SORTS[0], period = "allTime", query = "", limit = 60, DATA = [], PFP = new Map(), TIER = "free";
const WHALE_LOCK = "the KOLs ranked by what their followers made or lost 24h after each call (Printers vs Drainers)";

function render() {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  let list = DATA.filter((i) => !q || i.key.includes(q) || i.names.some((n) => n.toLowerCase().includes(q)) || i.wallets.some((w) => w.wallet?.toLowerCase().startsWith(q)));
  const val = (i) => sort.value(i, period);
  list = list.sort((a, b) => { const va = val(a), vb = val(b); if (va == null) return 1; if (vb == null) return -1; return vb - va; });
  $("[data-dir-count]").textContent = `${list.length.toLocaleString("en-US")} people, ${DATA.reduce((n, i) => n + i.wallets.length, 0).toLocaleString("en-US")} wallets`;
  $("[data-dir-sorts]").replaceChildren(...SORTS.map((s) => {
    const b = document.createElement("button");
    const locked = s.whale && TIER !== "whale";
    b.type = "button"; b.className = locked ? "fchip gold" : "fchip"; b.setAttribute("aria-pressed", String(s === sort));
    if (locked) { b.innerHTML = `${lockIcon}<span>${esc(s.label)}</span>`; b.title = "Whales only (10M $Printer)"; } else b.textContent = s.label;
    b.onclick = () => { sort = s; limit = 60; render(); window.syncMapFromDir?.(s.id, period); };
    return b;
  }));
  const per = $("[data-dir-periods]");
  per.hidden = !sort.periods;
  per.replaceChildren(...PERIODS.map(([id, label]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pchip"; b.setAttribute("aria-pressed", String(id === period)); b.textContent = label;
    b.onclick = () => { period = id; render(); window.syncMapFromDir?.(sort.id, id); };
    return b;
  }));
  if (sort.whale && TIER !== "whale") { $("[data-dir-list]").innerHTML = `<li class="dir-lock">${lockHtml("whale", WHALE_LOCK)}</li>`; $("[data-dir-more]").hidden = true; return; }
  $("[data-dir-list]").innerHTML = list.slice(0, limit).map((i, n) => {
    const v = val(i);
    const name = i.names[0] || i.username || (i.x ? "@" + i.x : "unknown");
    const pfp = (i.x && PFP.get(i.x.toLowerCase())) || i.pfp || i.pumpPfp; // the small local picture when kols.json has one
    const c = i.callouts?.[period];
    return `<li class="dir-row">
      <span class="dir-rank">${v == null ? "" : n + 1}</span>
      ${pfp ? `<img class="dir-pfp" src="${esc(pfp)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="dir-pfp none"></span>`}
      <div class="dir-who"><a class="dir-name" href="/kol/${encodeURIComponent(i.x || i.key)}">${esc(name)}</a>${rektStamp(rekt(i), true)}${i.x ? ` <a href="https://x.com/${esc(i.x)}" target="_blank" rel="noopener">@${esc(i.x)}</a>` : ""}
        <div class="dir-soc">${socialsHtml(i.socials)}</div>
        <div class="dir-sub">${i.followers ? `${i.followers.toLocaleString("en-US")} followers · ` : ""}${c?.calls ? `${c.calls} calls, ${Math.round(c.twoX ?? 0)}% hit 2x${c.tailPnl24h != null && TIER === "whale" ? `, followers ${c.tailPnl24h < 0 ? "lost" : "made"} ${usd(Math.abs(c.tailPnl24h))}` : ""}` : "no callouts seen"}</div></div>
      <div class="dir-val ${sort.tone === "bad" && v != null ? "bad" : ""}">${v == null ? "" : esc(sort.show(v))}${sort.unit && v != null ? `<small>${esc(sort.unit)}</small>` : ""}</div>
      <div class="dir-wallets">${i.wallets.slice(0, 6).map((w) => `${w.locked ? `<button type="button" class="wchip locked" data-signin title="Holders only: a wallet found by ${esc((w.sources || []).map((x) => SRC[x] || x).join(" + "))}">${lockIcon} hidden <b>${w.match}%</b></button>` : `<a class="wchip m${w.match >= 85 ? "hi" : w.match >= 60 ? "mid" : "lo"}" href="/recap/${w.wallet}" title="${esc(`${w.match}% match from ${w.sources.map((s) => SRC[s] || s).join(" + ")}${w.notes.length ? ". " + w.notes.join("; ") : ""}${w.disputed ? ". Also claimed for @" + w.disputed.join(", @") : ""}. Click to print this wallet.`)}">${short(w.wallet)} <b>${w.match}%</b>${w.disputed ? " ⚠" : ""}</a>`}`).join("")}${i.wallets.length > 6 ? `<span class="wmore">+${i.wallets.length - 6}</span>` : ""}</div>
    </li>`;
  }).join("");
  $("[data-dir-more]").hidden = list.length <= limit;
}

let started = false;
export async function initDirectory() {
  if (started) return;
  started = true;
  const [g, pfps] = await Promise.all([identities(), localPfps()]);
  PFP = pfps;
  const j = g.data;
  if (!j) return;
  DATA = j.identities;
  // free visitors: the found wallets are locked; whales: the raw data, ready to download
  let note = document.querySelector("[data-dir-lock]");
  if (!note) { note = document.createElement("div"); note.setAttribute("data-dir-lock", ""); }
  $("[data-dir-list]").before(note);
  const m = await me();
  TIER = m?.tier || "free";
  if (g.locked) note.innerHTML = lockHtml(g.locked, `${DATA.reduce((n, i) => n + i.wallets.filter((w) => w.locked).length, 0)} wallets we found by trading patterns and money moving`, { compact: true });
  else if (m?.tier === "whale") note.innerHTML = `<p class="fine whale-dl">Whale access: download the raw data <a href="/data/identities.json" download>identities.json</a> · <a href="/data/hidden.json" download>hidden-wallet scan</a> · <a href="/data/graph.json" download>bubble map graph</a></p>`;
  $("[data-dir-q]").addEventListener("input", (e) => { query = e.target.value; limit = 60; render(); });
  $("[data-dir-more]").onclick = () => { limit += 120; render(); };
  render();
}
onView("every", initDirectory); // built the first time the KOLs view is shown
