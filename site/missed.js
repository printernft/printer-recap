// Missed Brrr (printer.fyi/missed, /missed/<wallet>, and a block on every profile): the coins that ran after a wallet
// sold them, and what those sells would have been worth at the top. Numbers from /api/missed/<wallet> (lib/missed.mjs).
// Everyone sees the total and how far each coin ran. Which coins, the market caps and the receipts are for $Printer
// holders, any amount: the server only sends them to a signed-in wallet that holds some.
import { cardSvg, playCard, svgToPng, sceneUri, imgUri, loadAssets } from "./recap.js?v=e746c4a27a";
import { me, toast, lockIcon } from "./access.js?v=e746c4a27a";
import { track } from "./track.js?v=e746c4a27a";
import { applyView } from "./nav.js?v=e746c4a27a";

const $ = (s, r = document) => r.querySelector(s);
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const usd = (v) => {
  const a = Math.abs(v);
  return "$" + (a >= 1e9 ? (a / 1e9).toFixed(2) + "B" : a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M" : a >= 1e3 ? (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + "K" : a >= 10 ? a.toFixed(0) : a.toFixed(2));
};
const times = (m) => (m >= 100 ? Math.round(m).toLocaleString("en-US") : m >= 10 ? m.toFixed(0) : m.toFixed(1)) + "x";
const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
function after(a, b) {
  const s = (Date.parse(b) - Date.parse(a)) / 1000;
  if (!(s > 0)) return "";
  return s < 5400 ? `${Math.max(1, Math.round(s / 60))} min later` : s < 172800 ? `${Math.round(s / 3600)} hours later` : `${Math.round(s / 86400)} days later`;
}
const CG = `<a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a>`;
const coins = (n) => `${n} coin${n === 1 ? "" : "s"}`;

let state = null; // the /missed page: { data, svg }
let running = 0;

function coinRow(c, i) {
  const mc = c.sellMc && c.peakMc ? `sold at <b>${usd(c.sellMc)}</b> market cap, it hit <b>${usd(c.peakMc)}</b>` : `it went <b>${times(c.mult)}</b> from where it was sold`;
  const when = after(c.soldAt, c.peakAt);
  return `<li class="ms-row"><span class="rank">${i + 1}</span>
    <a class="ms-coin" href="/t/${c.mint}">${c.logo ? `<img src="/api/img?u=${encodeURIComponent(c.logo)}" alt="" loading="lazy" data-hide-broken>` : `<i>${esc(c.symbol.slice(0, 1).toUpperCase())}</i>`}<span><b>$${esc(c.symbol)}</b><small>${esc(c.name.slice(0, 28))}</small></span></a>
    <span class="ms-what">${mc}<small>got ${usd(c.got)}${when ? " · the top came " + when : ""}${c.tx ? ` · <a href="https://solscan.io/tx/${c.tx}" target="_blank" rel="noopener">the sell</a>` : ""}</small></span>
    <span class="ms-x">${times(c.mult)}</span>
    <span class="ms-miss"><b>${usd(c.missed)}</b><small>missed</small></span></li>`;
}
// a row for someone without $Printer: the real miss and multiple, the coin covered (the server did not send it)
function hiddenRow(r, i) {
  return `<li class="ms-row ms-hid"><span class="rank">${i + 1}</span>
    <span class="ms-coin"><i>?</i><span><b class="ms-blur" aria-hidden="true">$HIDDEN</b><small>holders see the coin</small></span></span>
    <span class="ms-what ms-blur" aria-hidden="true">sold at $000K market cap, it hit $0.00M<small>got $0,000 · the top came 0 hours later</small></span>
    <span class="ms-x">${times(r.mult)}</span>
    <span class="ms-miss"><b>${usd(r.missed)}</b><small>missed</small></span></li>`;
}
function lockBox(d, m, whose) {
  return `<div class="lockbox ms-lock">${lockIcon}<div><b>Holders only: which ${coins(d.ran)} ran${whose ? " without " + esc(whose) : ""}</b><span>The names, the market caps and the receipts. Hold any amount of $Printer and sign in.${m ? " This wallet holds none yet." : ""}</span></div>
    <div class="lock-acts">${m ? `<button type="button" class="fbtn" data-ms-refresh>I just bought: check again</button>` : `<button type="button" class="fbtn x" data-signin>Sign in with wallet</button>`}<a class="fbtn ms-buy" href="https://trade.printer.fyi/" data-ms-buy>Buy $Printer</a></div></div>`;
}
const rowsOf = (d, limit) => (d.locked ? d.rows.slice(0, limit).map(hiddenRow) : d.coins.slice(0, limit).map(coinRow)).join("");

async function drawCard(d, animate) {
  const top = d.coins[0];
  await loadAssets();
  const [scene, logo] = await Promise.all([sceneUri("paperhands"), imgUri(top?.logo)]);
  // holders: the worst coin by name. everyone else: the total (the coin stays covered)
  const card = top
    ? { kind: "worst", tone: "down", big: "missed brrr", stat: usd(top.missed), label: top.sellMc && top.peakMc ? `sold $${top.symbol} at ${usd(top.sellMc)} market cap. it hit ${usd(top.peakMc)}.` : `sold $${top.symbol}. it went ${times(top.mult)} without me.`, symbol: top.symbol, logoUri: logo }
    : { kind: "worst", tone: "down", big: "missed brrr", stat: usd(d.total), label: `left on the table. ${coins(d.ran)} ran after the sell.`, symbol: "?" };
  Object.assign(card, { sceneUri: scene, _scene: "paperhands" });
  // the recap's "sold at a loss" layout with this page's own stamp, kind line and address
  const svg = cardSvg(card, { address: d.wallet, name: "" }).replace(">SOLD AT A LOSS<", ">LEFT ON THE TABLE<").replace(">2026 RECAP<", ">MISSED BRRR<").replace("  ·  printer.fyi/recap", "  ·  printer.fyi/missed");
  state = { data: d, svg };
  const el = $("[data-ms-card]");
  if (!el) return;
  el.innerHTML = svg;
  if (animate) playCard(el.querySelector("svg"), card);
}

const pageUrl = () => `https://printer.fyi/missed/${state.data.wallet}`;
function shareText() {
  const d = state.data, top = d.coins[0];
  const line = top ? `sold $${top.symbol}${top.sellMc && top.peakMc ? ` at ${usd(top.sellMc)} mc, it hit ${usd(top.peakMc)}` : `, it went ${times(top.mult)}`}.` : `${coins(d.ran)} ran after the sell.`;
  return `missed brrr: ${usd(d.total)} left on the table.\n${line} y u sell\n\ncheck yours:`;
}
async function act(kind) {
  if (!state) return;
  if (kind === "link") { try { await navigator.clipboard.writeText(pageUrl()); toast("Link copied."); } catch { toast(pageUrl()); } return; }
  if (kind === "copy") {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": svgToPng(state.svg) })]); toast("Image copied. Paste it in your post."); }
    catch { toast("This browser blocked copying images. Use Save PNG."); }
    return;
  }
  const blob = await svgToPng(state.svg);
  if (kind === "save") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `missed-brrr-${short(state.data.wallet).replace(/\W+/g, "")}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return toast("Saved");
  }
  track("share", "missed");
  const file = new File([blob], "missed-brrr.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: shareText() + " " + pageUrl() }); return; } catch { /* fall through to X */ } }
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(shareText())}&url=${encodeURIComponent(pageUrl())}`, "_blank", "noopener");
}

const getMissed = async (wallet) => {
  const r = await fetch(`/api/missed/${wallet}`).catch(() => null);
  const d = await r?.json().catch(() => null);
  return r?.ok && d && !d.error ? d : { error: d?.error || "That wallet did not load. Try again in a minute." };
};
const basisOf = (d) => `From this wallet's last ${d.trades.toLocaleString("en-US")} trades${d.window?.first ? ` (since ${day(d.window.first)})` : ""}, the ${d.coinsChecked} coins it sold the most of.`;

async function render(d) {
  const out = $("[data-missed-out]");
  if (!d.ran) {
    out.innerHTML = `<div class="ms-none"><img src="/assets/scenes/diamond.webp" width="160" height="160" alt=""><div><h3>nothing ran without you.</h3><p>${d.trades ? "Every coin this wallet sold stayed down, or it got back in before the move." : "No sells found for this wallet yet."}</p><p class="fine">${d.trades ? basisOf(d) + " " : ""}${CG}</p></div></div>`;
    return;
  }
  const m = d.locked ? await me() : null;
  const worst = d.locked ? `worst ran <b>${times(Math.max(...d.rows.map((r) => r.mult)))}</b>` : `worst: <b>$${esc(d.coins[0].symbol)}</b>, ${times(d.coins[0].mult)}`;
  out.innerHTML = `<div class="ms-result">
    <div class="ms-sum">
      <p class="kicker"><span class="mono">${short(d.wallet)}</span> left on the table</p>
      <p class="ms-total">${usd(d.total)}</p>
      <p class="ms-line">Sold for <b>${usd(d.got)}</b>. At the top after each sell: <b>${usd(d.got + d.total)}</b>.</p>
      <div class="ms-chips"><span><b>${d.ran}</b> coin${d.ran === 1 ? "" : "s"} ran after the sell</span><span>${worst}</span></div>
      <div class="ms-acts">
        <button type="button" class="ms-go" data-ms="share">Post on X</button>
        <button type="button" class="ghost" data-ms="copy">Copy image</button>
        <button type="button" class="ghost" data-ms="save">Save PNG</button>
        <button type="button" class="ghost" data-ms="link">Copy link</button>
      </div>
    </div>
    <div class="ms-card" data-ms-card aria-label="Missed Brrr card"></div>
  </div>
  <h3 class="ms-h">The ones that ran${d.locked ? ` <span class="chain-pill">$Printer holders</span>` : ""}</h3>
  ${d.locked ? lockBox(d, m) : ""}
  <ol class="ms-list">${rowsOf(d, 24)}</ol>
  <p class="fine ms-fine">${basisOf(d)} The top is the highest price a coin really traded at after each sell, and it stops counting if the wallet bought back in. Nobody sells the exact top. ${CG}</p>
  <p class="ms-next"><a class="fbtn" href="/recap/${d.wallet}">Print this wallet's recap</a><a class="fbtn" href="https://printerlaunch.com/" target="_blank" rel="noopener">Launch a coin on Printer</a></p>`;
  drawCard(d, true);
}

async function show(wallet) {
  const out = $("[data-missed-out]");
  if (!out) return;
  const run = ++running;
  const input = $("[data-missed-ask] input");
  if (input && !input.value) input.value = wallet;
  state = null;
  document.title = `Missed Brrr for ${short(wallet)} | Printer.fyi`;
  out.innerHTML = `<p class="loading ms-loading">Lil Printer is checking every sell against the top...</p>`;
  const d = await getMissed(wallet);
  if (run !== running) return;
  if (d.error) { out.innerHTML = `<p class="ms-err">${esc(d.error)}</p>`; return; }
  await render(d);
  track("lookup", d.locked ? "missed-locked" : "missed", Math.round(d.total));
}

// The block on a profile (KOL pages, wallet pages): the total for everyone, the coins for holders. It only asks the
// server once the block scrolls into view, so opening a profile costs nothing until someone looks.
export function mountMissed(el, wallet, { name = "" } = {}) {
  if (!el || !WALLET.test(wallet || "")) return;
  const who = name || short(wallet);
  el.innerHTML = `<h3 class="kp-sub ms-sub">Missed Brrr <span class="chain-pill">$Printer holders</span></h3><div class="ms-mini" data-ms-mini><p class="loading">Checking every sell against the top...</p></div>`;
  const box = $("[data-ms-mini]", el);
  const load = async () => {
    const d = await getMissed(wallet);
    if (!box.isConnected) return;
    if (d.error) { box.innerHTML = `<p class="fine">${esc(d.error)}</p>`; return; }
    if (!d.ran) { box.innerHTML = `<p class="ms-mini-line">nothing ran without ${esc(who)}. <span class="fine">${d.trades ? "last " + d.trades.toLocaleString("en-US") + " trades" : "no sells found yet"}</span></p>`; return; }
    const m = d.locked ? await me() : null;
    box.innerHTML = `<p class="ms-mini-line"><b class="ms-mini-total">${usd(d.total)}</b> left on the table by ${esc(who)}: ${coins(d.ran)} ran after the sell${d.window?.first ? `, since ${day(d.window.first)}` : ""}.</p>
      ${d.locked ? lockBox(d, m, who) : ""}
      <ol class="ms-list">${rowsOf(d, d.locked ? 3 : 5)}</ol>
      <p class="ms-next"><a class="fbtn" href="/missed/${wallet}">${d.locked || d.ran <= 5 ? "Open Missed Brrr" : `See all ${d.ran}`}</a><span class="fine">${CG}</span></p>`;
    track("lookup", d.locked ? "missed-profile-locked" : "missed-profile", Math.round(d.total));
  };
  if (!("IntersectionObserver" in window)) return void load();
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "200px" });
  io.observe(el);
}
window.mountMissed = mountMissed;

function fromPath() {
  const m = location.pathname.match(/^\/missed\/([^/]+)\/?$/);
  const out = $("[data-missed-out]");
  if (m && WALLET.test(m[1])) return show(m[1]);
  if (out && /^\/missed\/?$/.test(location.pathname)) { running++; state = null; out.innerHTML = ""; document.title = "Missed Brrr: the coins that ran after you sold | Printer.fyi"; }
}

document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-missed-ask]");
  if (!f) return;
  e.preventDefault();
  const w = f.querySelector("input").value.trim();
  if (!WALLET.test(w)) return toast("That does not look like a Solana wallet address.");
  history.pushState(null, "", "/missed/" + w);
  applyView(location.pathname);
  show(w);
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ms]");
  if (b) return act(b.dataset.ms);
  if (e.target.closest("[data-ms-buy]")) track("click", "missed-buy");
  if (e.target.closest("[data-ms-refresh]")) {
    e.preventDefault();
    const m = await me(true);
    if ((m?.printer || 0) > 0) location.reload(); else toast("Still no $Printer in this wallet. It can take a minute after a buy.");
    return;
  }
  if (e.target.closest("[data-missed-mine]")) {
    const m = await me();
    if (!m?.wallet) return;
    history.pushState(null, "", "/missed/" + m.wallet);
    applyView(location.pathname);
    $("[data-missed-ask] input").value = m.wallet;
    show(m.wallet);
  }
});
addEventListener("popstate", fromPath);
// signed-in visitors get a one-tap "my wallet"
me().then((m) => { const b = $("[data-missed-mine]"); if (b && m?.wallet) b.hidden = false; });
fromPath();
