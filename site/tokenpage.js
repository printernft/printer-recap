// Any Solana token (printer.fyi/t/<mint>): price, market cap, holders and a 7 day chart for everyone, and for whales
// the holder analysis: top traders with faces, which KOLs and likely linked wallets are in it, profit and who still holds.
import { lockHtml } from "./access.js?v=0b7a4a47d4";
import { track } from "./track.js?v=0b7a4a47d4";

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
let PRICE = 0; // the coin's price, for what each holder's bag is worth now
const amt = (v) => (v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? (v / 1e3).toFixed(1) + "K" : v.toFixed(v < 10 ? 2 : 0));
const sign = (v) => (v > 0 ? "+" : "") + usd(v);
function row(r, i) {
  const nm = r.who?.name || r.pump?.name || short(r.wallet);
  const tag = r.who?.kind === "kol" ? `<a class="pp-tag t-KOL" href="/kol/${encodeURIComponent(r.who.key)}">KOL</a>` : r.who?.kind === "linked" ? `<a class="pp-tag t-day-one" href="/kol/${encodeURIComponent(r.who.key)}">linked to ${esc(r.who.name)} · ${r.who.match}%</a>` : "";
  const devTag = r.dev === "dev" ? `<span class="pp-tag tk-dev">DEV</span>` : r.dev === "linked" ? `<span class="pp-tag tk-dev">linked to dev</span>` : "";
  return `<li class="pp-row${r.dev ? " tk-devrow" : ""}"><span class="rank">${i + 1}</span>
    <a class="pp-who" href="${r.who?.key ? "/kol/" + encodeURIComponent(r.who.key) : "/w/" + r.wallet}">${face(r)}<span><b>${esc(nm)}</b><small>${r.who?.x || r.pump?.x ? "@" + esc(r.who?.x || r.pump?.x) + " · " : ""}${short(r.wallet)}</small></span></a>
    <span class="pp-main"><b class="${r.total < 0 ? "neg" : "pos"}">${sign(r.total)}</b><small>bought ${usd(r.bought)} · sold ${usd(r.sold)}${r.balance > 0 ? ` · holds ${amt(r.balance)}${PRICE ? ` (${usd(r.balance * PRICE)})` : ""}` : ""}</small></span>
    <span class="pp-tags">${devTag}${tag}${r.holding ? `<span class="pp-tag t-earning-hourly">holding</span>` : `<span class="pp-tag t-left">sold out</span>`}</span></li>`;
}
// one list with filter chips (no stacked lists to scroll through)
const FILTERS = [
  ["all", "All", () => true],
  ["win", "Winners", (r) => r.total > 0, (a, b) => b.total - a.total],
  ["loss", "Losers", (r) => r.total < 0, (a, b) => a.total - b.total],
  ["hold", "Still holding", (r) => r.holding],
  ["out", "Sold out", (r) => !r.holding],
  ["dev", "Dev", (r) => !!r.dev],
  ["kol", "KOLs", (r) => r.who?.kind === "kol"],
  ["x", "Known on X", (r) => !!(r.who?.x || r.pump?.x)],
  ["named", "Has a profile", (r) => !!(r.who || r.pump)],
  ["linked", "Linked to a KOL", (r) => r.who?.kind === "linked", null, "whale"],
  ["conn", "Connections", null, null, "whale"],
];
function devBox(v) {
  if (!v) return "";
  const nm = v.who?.name || v.pump?.name || short(v.wallet);
  const href = v.who?.key ? "/kol/" + encodeURIComponent(v.who.key) : "/kol/" + v.wallet;
  return `<div class="tk-devbox"><span class="pp-tag tk-dev">DEV</span><a href="${href}"><b>${esc(nm)}</b> <small>${short(v.wallet)}${v.who || v.pump?.x ? " · " + esc(v.who?.x ? "@" + v.who.x : v.pump?.x ? "@" + v.pump.x : "") : ""}</small></a>
    <span>${v.inTop ? `${v.holding ? "still holding" : "sold out"} · <b class="${v.total < 0 ? "neg" : "pos"}">${sign(v.total)}</b>` : "not in the top traders"}${v.linked ? ` · <b>${v.linked}</b> linked wallet${v.linked === 1 ? "" : "s"} in the top traders` : ""}</span></div>`;
}
function holderRows(d, sym, box) {
  const c = d.counts;
  const head = `<div class="tk-sum"><span><b>${c.traders}</b> top traders</span><span><b>${c.winners}</b> up <b class="pos">${sign(c.won)}</b></span><span><b>${c.losers}</b> down <b class="neg">${sign(c.lost)}</b></span><span><b>${c.kols}</b> KOLs</span><span><b>${c.connections}</b> connections</span><span><b>${c.holdingNow}</b> still holding</span></div>`;
  if (d.tier === "free") {
    box.innerHTML = head + `<div class="tk-peek"><div><small>Biggest winner</small><b class="pos">${d.preview.topWin != null ? sign(d.preview.topWin) : "-"}</b></div><div><small>Biggest loser</small><b class="neg">${d.preview.topLoss != null ? sign(d.preview.topLoss) : "-"}</b></div></div>`
      + `<div class="tk-chips">${FILTERS.map(([, l]) => `<span class="fchip" aria-disabled="true">${l}</span>`).join("")}</div>`
      + lockHtml("holder", `who they are: every top trader of $${sym} with filters (winners, losers, holders, KOLs, known on X)`);
    return;
  }
  let f = "all", n = 15;
  const draw = () => {
    const [id, , test, sort, need] = FILTERS.find((x) => x[0] === f);
    const locked = need === "whale" && d.tier !== "whale";
    let body;
    if (locked) body = lockHtml("whale", "the wallets likely linked to each KOL in this coin, grouped together");
    else if (id === "conn") body = d.connections.length ? `<ul class="tk-conn">${d.connections.map((g) => `<li><a href="/kol/${encodeURIComponent(g.key)}"><b>${esc(g.name)}</b> · ${g.wallets.length} wallet${g.wallets.length === 1 ? "" : "s"} · <span class="${g.total < 0 ? "neg" : "pos"}">${sign(g.total)}</span></a><small>${g.wallets.map((w) => `${short(w.wallet)} ${w.who.kind === "kol" ? "(theirs)" : `(linked ${w.who.match}%)`} ${sign(w.total)}`).join(" · ")}</small></li>`).join("")}</ul>` : `<p class="fine">No linked wallet groups in the top traders.</p>`;
    else {
      const rows = d.traders.filter(test).sort(sort || (() => 0));
      body = rows.length ? `<ol class="pp-list">${rows.slice(0, n).map(row).join("")}</ol>${rows.length > n ? `<button type="button" class="fbtn tk-more" data-tk-more>Show ${Math.min(30, rows.length - n)} more</button>` : ""}` : `<p class="fine">Nobody here for this filter.</p>`;
    }
    const count = (x) => (x[0] === "conn" ? d.connections?.length ?? "" : x[4] === "whale" && d.tier !== "whale" ? "" : d.traders.filter(x[2]).length);
    box.innerHTML = head + devBox(d.dev) + `<div class="tk-chips">${FILTERS.map((x) => `<button type="button" class="fchip" aria-pressed="${x[0] === f}" data-tk-f="${x[0]}">${x[4] === "whale" && d.tier !== "whale" ? "&#128274; " : ""}${x[1]} <small>${count(x)}</small></button>`).join("")}</div>${body}`;
    box.querySelectorAll("[data-tk-f]").forEach((b) => (b.onclick = () => { f = b.dataset.tkF; n = 15; track("lookup", "coin-filter:" + f); draw(); }));
    box.querySelector("[data-tk-more]")?.addEventListener("click", () => { n += 30; draw(); });
  };
  draw();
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
  <h3 class="kp-sub">Who's in it <span class="chain-pill">Open to everyone</span></h3>
  <div data-tk-holders><p class="loading">Checking your access...</p></div>`;
  $("[data-tk-copy]", el).onclick = async () => { try { await navigator.clipboard.writeText(t.mint); $("[data-tk-copy]", el).textContent = "Copied"; } catch {} };
  chart($("[data-tk-chart]", el), t.candles);
  track("lookup", "token:" + t.symbol);
  const box = $("[data-tk-holders]", el);
  box.innerHTML = `<p class="loading">Reading the top traders of $${esc(t.symbol)}...</p>`;
  const d = await fetch(`/api/token/${mint}/holders`).then((r) => r.json()).catch(() => null);
  if (tok !== showToken.tok) return;
  if (!d?.counts) { box.innerHTML = `<p class="fine">${esc(d?.note || "No trader data yet for this token.")}</p>`; return; }
  PRICE = t.price || 0;
  holderRows(d, t.symbol, box);
  track("lookup", "token-holders:" + d.tier);
}
window.showToken = showToken;
// /t/<mint> by link (search results, Missed Brrr rows), Back/Forward or a direct load
const fromPath = (path) => { const m = path.match(/^\/t\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/); if (m) showToken(m[1]); };
addEventListener("fyi:route", (e) => fromPath(e.detail.path));
fromPath(location.pathname);
