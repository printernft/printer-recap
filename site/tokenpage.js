// Any Solana token (printer.fyi/t/<mint>): price, market cap, holders and a 7 day chart for everyone, and for whales
// the holder analysis: top traders with faces, which KOLs and likely linked wallets are in it, profit and who still holds.
import { lockHtml, me } from "./access.js?v=6b5caee556";
import { track } from "./track.js?v=6b5caee556";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const usd = (v) => { if (v == null || !Number.isFinite(v)) return "-"; const a = Math.abs(v), s = v < 0 ? "-" : ""; return s + "$" + (a >= 1e9 ? (a / 1e9).toFixed(2) + "B" : a >= 1e6 ? (a / 1e6).toFixed(2) + "M" : a >= 1e3 ? (a / 1e3).toFixed(1) + "K" : a >= 1 ? a.toFixed(0) : a.toFixed(2)); };
const price = (v) => (v ? "$" + (v < 0.001 ? v.toPrecision(3) : v < 1 ? v.toFixed(5) : v.toFixed(2)) : "-");
const CG = `<a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a>`;

function chart(el, candles) {
  const cv = el.querySelector("canvas");
  if (!candles?.length) { el.innerHTML = `<p class="fine">No chart data yet.</p>`; return; }
  const W = el.clientWidth || 800, H = 240, dpr = devicePixelRatio || 1, R = 84, T = 10, B = 22;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const lo = Math.min(...candles.map((c) => c[3])), hi = Math.max(...candles.map((c) => c[2]));
  const t0 = candles[0][0], t1 = candles[candles.length - 1][0] + 3600;
  const x = (t) => ((t - t0) / (t1 - t0)) * (W - R), y = (v) => T + (1 - (Math.log(v) - Math.log(lo)) / Math.max(1e-9, Math.log(hi) - Math.log(lo))) * (H - T - B);
  g.font = "600 11px Geist, system-ui"; g.fillStyle = "#59646f"; g.strokeStyle = "#e6dece";
  for (let i = 0; i <= 3; i++) { const v = Math.exp(Math.log(lo) + (i / 3) * (Math.log(hi) - Math.log(lo))); g.beginPath(); g.moveTo(0, y(v)); g.lineTo(W - R, y(v)); g.stroke(); g.fillText(price(v), W - R + 6, y(v) + 4); }
  const cw = Math.max(1, ((W - R) / candles.length) * 0.7);
  for (const [t, o, h, l, c] of candles) { g.strokeStyle = g.fillStyle = c >= o ? "#17804a" : "#b3261e"; const xx = x(t + 1800); g.beginPath(); g.moveTo(xx, y(h)); g.lineTo(xx, y(l)); g.stroke(); g.fillRect(xx - cw / 2, Math.min(y(o), y(c)), cw, Math.max(1, Math.abs(y(o) - y(c)))); }
}

function face(r) {
  const src = r.who?.pfp || r.pump?.pfp || (r.who?.x ? `https://unavatar.io/x/${encodeURIComponent(r.who.x)}` : null);
  const hue = parseInt(r.wallet.slice(0, 6), 36) % 360;
  return `<span class="pp-av" style="width:36px;height:36px;--h:${hue}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : ""}<i>${esc((r.who?.name || r.pump?.name || r.wallet).slice(0, 2).toUpperCase())}</i></span>`;
}
function holderRows(d) {
  return `<div class="tk-sum"><span><b>${d.kols}</b> KOLs</span><span><b>${d.linked}</b> likely linked wallets</span><span><b>${d.holdingNow}</b> of ${d.traders.length} top traders still holding</span></div>
  <ol class="pp-list">${d.traders.map((r, i) => {
    const nm = r.who?.name || r.pump?.name || short(r.wallet);
    const tag = r.who?.kind === "kol" ? `<a class="pp-tag t-KOL" href="/kol/${encodeURIComponent(r.who.key)}">KOL</a>` : r.who?.kind === "linked" ? `<a class="pp-tag t-day-one" href="/kol/${encodeURIComponent(r.who.key)}">likely linked to ${esc(r.who.name)} · ${r.who.match}%</a>` : "";
    return `<li class="pp-row"><span class="rank">${i + 1}</span>
      <a class="pp-who" href="/w/${r.wallet}">${face(r)}<span><b>${esc(nm)}</b><small>${r.who?.x || r.pump?.x ? "@" + esc(r.who?.x || r.pump?.x) + " · " : ""}${short(r.wallet)}</small></span></a>
      <span class="pp-main"><b class="${r.realized < 0 ? "neg" : "pos"}">${r.realized >= 0 ? "+" : ""}${usd(r.realized)}</b><small>bought ${usd(r.bought)} · sold ${usd(r.sold)}</small></span>
      <span class="pp-tags">${tag}${r.holding ? `<span class="pp-tag t-earning-hourly">holding</span>` : `<span class="pp-tag t-left">sold out</span>`}${r.bot ? `<span class="pp-tag">bot-like</span>` : ""}</span></li>`;
  }).join("")}</ol>`;
}

let shownMint = null;
export async function showToken(mint) {
  const el = $("[data-tokenpage]");
  if (!el) return;
  if (shownMint === mint && el.dataset.title) { el.hidden = false; document.title = el.dataset.title; return; } // Back/Forward: already drawn
  const tok = (showToken.tok = (showToken.tok || 0) + 1);
  shownMint = mint;
  el.hidden = false;
  el.innerHTML = `<p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / Token</p><p class="loading">Reading the token...</p>`;
  const t = await fetch(`/api/token/${mint}`).then((r) => r.json()).catch(() => null);
  if (tok !== showToken.tok) return; // another token was opened meanwhile
  if (!t || t.error) shownMint = null;
  if (!t || t.error) { el.innerHTML = `<p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / Token</p><p>${esc(t?.error || "That token did not load. Try again in a minute.")}</p>`; return; }
  document.title = el.dataset.title = `$${t.symbol} holders and chart | Printer.fyi`;
  const top10 = t.distribution?.top_10 ? Math.round(+t.distribution.top_10) : null;
  el.innerHTML = `<p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / $${esc(t.symbol)}</p>
  <div class="pp-head">${t.image ? `<img class="pp-logo" src="${esc(t.image)}" alt="" referrerpolicy="no-referrer" data-hide-broken>` : ""}
    <div class="pp-title"><p class="kicker">Solana token</p><h2>$${esc(t.symbol)} <span>${price(t.price)}</span></h2><p class="fine">${esc(t.name)} · <span class="mono">${short(t.mint)}</span> · ${CG}</p></div>
    <div class="pp-acts"><button class="fbtn" type="button" data-tk-copy>Copy CA</button><a class="fbtn" href="https://dexscreener.com/solana/${t.mint}" target="_blank" rel="noopener">DEX Screener</a></div></div>
  <div class="pp-stats">
    <div><b>${usd(t.mcap || t.fdv)}</b><span>market cap</span></div>
    <div><b>${usd(t.liquidity)}</b><span>money in the pool</span></div>
    <div><b>${usd(t.volume24)}</b><span>volume, 24h</span></div>
    <div><b>${t.holders?.toLocaleString("en-US") ?? "-"}</b><span>holders${top10 ? `, top 10 hold ${top10}%` : ""}</span></div>
  </div>
  <div class="pp-chart" data-tk-chart><canvas aria-label="7 day price chart"></canvas><p class="fine">7 days · hourly candles · log scale</p></div>
  <h3 class="kp-sub">Holder analysis <span class="chain-pill">Whales only</span></h3>
  <div data-tk-holders><p class="loading">Checking your access...</p></div>`;
  $("[data-tk-copy]", el).onclick = async () => { try { await navigator.clipboard.writeText(t.mint); $("[data-tk-copy]", el).textContent = "Copied"; } catch {} };
  chart($("[data-tk-chart]", el), t.candles);
  track("lookup", "token:" + t.symbol);
  const box = $("[data-tk-holders]", el);
  const m = await me();
  if (tok !== showToken.tok) return;
  if (m?.tier !== "whale") { box.innerHTML = lockHtml("whale", `the holder analysis for $${t.symbol}: top traders with faces, the KOLs and likely linked wallets in it, and who still holds`); return; }
  box.innerHTML = `<p class="loading">Analyzing the top traders of $${esc(t.symbol)}...</p>`;
  const r = await fetch(`/api/token/${mint}/holders`);
  const d = await r.json().catch(() => null);
  if (tok !== showToken.tok) return;
  if (r.status === 403) { box.innerHTML = lockHtml("whale", "the holder analysis"); return; }
  if (!d?.traders?.length) { box.innerHTML = `<p class="fine">${esc(d?.note || "No trader data yet for this token.")}</p>`; return; }
  box.innerHTML = holderRows(d);
  track("lookup", "token-holders:" + t.symbol, d.traders.length);
}
window.showToken = showToken;
// /t/<mint> by link (search results, Missed Brrr rows), Back/Forward or a direct load
const fromPath = (path) => { const m = path.match(/^\/t\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/); if (m) showToken(m[1]); };
addEventListener("fyi:route", (e) => fromPath(e.detail.path));
fromPath(location.pathname);
