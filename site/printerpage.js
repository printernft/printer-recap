// The $Printer page (printer.fyi/printer): the coin, its chart with holders' trades on it,
// every holder with a face where we can find one, the reward record, and the KOLs in it.
import { mountComments } from "./community.js?v=5123c4f33c";
import { getJSON } from "./data.js?v=5123c4f33c";
import { track } from "./track.js?v=5123c4f33c";
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const usd = (v) => {
  if (v == null || !Number.isFinite(v)) return "-";
  const a = Math.abs(v), s = v < 0 ? "-" : "";
  return s + "$" + (a >= 1e6 ? (a / 1e6).toFixed(2) + "M" : a >= 1e3 ? (a / 1e3).toFixed(1) + "K" : a >= 1 ? a.toFixed(0) : a.toFixed(2));
};
const price = (v) => (v ? "$" + (v < 0.001 ? v.toFixed(8).replace(/0+$/, "") : v.toFixed(4)) : "-");
const big = (v) => (v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? (v / 1e3).toFixed(1) + "K" : String(Math.round(v)));
const ago = (t) => { const d = (Date.now() / 1000 - t) / 86400; return d < 1 ? "today" : d < 2 ? "yesterday" : d < 60 ? Math.round(d) + " days ago" : new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
const date = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "-");
const face = (h) => h.pfp || (h.x ? `https://unavatar.io/x/${encodeURIComponent(h.x)}` : null);
const CG = `<a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a>`;
const TAG = { "diamond hands": "Diamond hands", "earning hourly": "Earning hourly", "sold the rewards": "Sold the rewards", left: "Left", "day one": "Day one", "top 10": "Top 10", KOL: "KOL" };

const SORTS = [
  { id: "held", label: "Biggest holders", keep: (h) => h.held > 0, by: (h) => h.held },
  { id: "earned", label: "Most rewards earned", keep: (h) => h.earned > 0, by: (h) => h.earned },
  { id: "diamond", label: "Diamond hands", keep: (h) => h.tags.includes("diamond hands"), by: (h) => h.held },
  { id: "dayone", label: "Day one", keep: (h) => h.firstBuy, by: (h) => -h.firstBuy },
  { id: "bought", label: "Biggest buyers", keep: (h) => h.bought > 0, by: (h) => h.bought },
  { id: "profit", label: "Most profit", keep: (h) => h.realized !== 0, by: (h) => h.realized },
  { id: "faces", label: "Known faces", keep: (h) => h.name || h.x, by: (h) => h.held + h.earned },
  { id: "left", label: "Left", keep: (h) => h.held === 0 && (h.buys > 0 || h.earned > 0), by: (h) => h.sold + h.earned },
];

let D = null, sort = SORTS[0], query = "", shown = 50, range = "30d";

function avatar(h, size = 40) {
  const f = face(h);
  const init = esc((h.name || h.x || h.wallet).replace(/^@/, "").slice(0, 2).toUpperCase());
  const hue = parseInt(h.wallet.slice(0, 6), 36) % 360;
  return `<span class="pp-av" style="width:${size}px;height:${size}px;--h:${hue}">${f ? `<img src="${esc(f)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : ""}<i>${init}</i></span>`;
}

function head() {
  const c = D.coin, r = D.rewards;
  const fromAth = c.ath ? (c.price / c.ath - 1) * 100 : null;
  const hc = D.holdersChart.map(([, n]) => n);
  const holderLine = hc.length > 1 ? (() => {
    const mn = Math.min(...hc), mx = Math.max(...hc), w = 120, hgt = 28;
    const pts = hc.map((v, i) => `${(i / (hc.length - 1)) * w},${hgt - ((v - mn) / Math.max(1, mx - mn)) * hgt}`).join(" ");
    return `<svg class="pp-spark" viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
  })() : "";
  const top10 = c.distribution?.top_10 ? Math.round(+c.distribution.top_10) : null;
  return `
  <div class="pp-head">
    <img class="pp-logo" src="/assets/printer-icon.svg" alt="">
    <div class="pp-title"><p class="kicker">The Printer coin on Solana</p><h2>$Printer <span>${price(c.price)}</span> <em class="${c.change24 < 0 ? "neg" : "pos"}">${c.change24 >= 0 ? "+" : ""}${c.change24.toFixed(1)}% 24h</em></h2>
      <p class="fine">Hold an original Printer NFT plus 25,000 $Printer in the same wallet to earn every hour. ${CG}</p></div>
    <div class="pp-acts"><button class="fbtn" type="button" data-pp-copy>Copy CA</button><a class="fbtn x" href="https://trade.printer.fyi/">Trade $Printer</a><a class="fbtn" href="https://printerlaunch.com/nft">Printer NFTs</a></div>
  </div>
  <div class="pp-stats">
    <div><b>${usd(c.fdv)}</b><span>market cap</span></div>
    <div><b>${usd(c.liquidity)}</b><span>money in the pool</span></div>
    <div><b>${c.holders?.toLocaleString("en-US") ?? "-"}</b><span>coin holders${top10 ? `, top 10 hold ${top10}%` : ""}</span>${holderLine}</div>
    <div><b>${fromAth == null ? "-" : Math.round(fromAth) + "%"}</b><span>from the top (${price(c.ath)}, ${date(c.athAt)})</span></div>
    <div class="gold"><b>${big(r.printerPaid)}</b><span>$Printer paid to holders, plus ${Math.max(0, r.tokens - 1)} other coins</span></div>
    <div class="gold"><b>${r.wallets ?? "-"}</b><span>wallets paid${r.transfers ? `, ${r.transfers.toLocaleString("en-US")} payouts` : ""}</span></div>
    <div class="gold"><b>${r.eligible ?? "-"}</b><span>holders earning this hour${r.nfts ? ` (${r.nfts.toLocaleString("en-US")} NFTs)` : ""}</span></div>
    <div><b>${date(c.launchedAt)}</b><span>launched on pump.fun${c.graduatedAt ? `, graduated ${date(c.graduatedAt)}` : ""}</span></div>
  </div>`;
}

// ---------- chart: candles + every holder trade we can see ----------
function drawChart() {
  const box = $("[data-pp-chart]");
  const cv = box.querySelector("canvas"), tip = box.querySelector("[data-pp-tip]");
  const now = Date.now() / 1000;
  const src = range === "all" ? D.candles.day : D.candles.hour;
  const since = range === "7d" ? now - 7 * 86400 : range === "30d" ? now - 30 * 86400 : 0;
  let cs = src.filter((c) => c[0] >= since);
  if (cs.length < 3) cs = D.candles.day;
  const t0 = cs[0][0], t1 = cs[cs.length - 1][0] + (range === "all" ? 86400 : 3600);
  const marks = D.marks.filter((m) => m.t >= t0 && m.t <= t1 && m.price > 0);
  const W = box.clientWidth, H = Math.max(300, Math.min(440, W * 0.48)), dpr = devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const L = 8, R = 92, T = 14, B = 26;
  const lo = Math.min(...cs.map((c) => c[3]), ...marks.map((m) => m.price)), hi = Math.max(...cs.map((c) => c[2]), ...marks.map((m) => m.price));
  const ly = (v) => Math.log(Math.max(v, 1e-12));
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - (ly(v) - ly(lo)) / Math.max(1e-9, ly(hi) - ly(lo))) * (H - T - B);
  g.clearRect(0, 0, W, H);
  g.font = "600 11px Geist, system-ui"; g.fillStyle = "#59646f"; g.strokeStyle = "#e6dece"; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = Math.exp(ly(lo) + (i / 4) * (ly(hi) - ly(lo))), yy = y(v);
    g.beginPath(); g.moveTo(L, yy); g.lineTo(W - R, yy); g.stroke();
    g.fillText(price(v), W - R + 6, yy + 4);
  }
  for (let i = 0; i <= 4; i++) {
    const t = t0 + (i / 4) * (t1 - t0);
    g.fillText(DAY.format(new Date(t * 1000)), Math.min(W - R - 40, x(t)), H - 8);
  }
  const cw = Math.max(1, ((W - L - R) / cs.length) * 0.7);
  for (const [t, o, h, l, c] of cs) {
    const up = c >= o, xx = x(t + (range === "all" ? 43200 : 1800));
    g.strokeStyle = g.fillStyle = up ? "#17804a" : "#b3261e";
    g.beginPath(); g.moveTo(xx, y(h)); g.lineTo(xx, y(l)); g.stroke();
    g.fillRect(xx - cw / 2, Math.min(y(o), y(c)), cw, Math.max(1, Math.abs(y(o) - y(c))));
  }
  const who = new Map(D.holders.map((h) => [h.wallet, h]));
  const pts = [];
  for (const m of marks) {
    const h = who.get(m.wallet), xx = x(m.t), yy = y(m.price), r = Math.max(4, Math.min(11, 3 + Math.log10(Math.max(10, m.usd)) * 1.8));
    g.beginPath(); g.arc(xx, yy, r, 0, 7);
    g.fillStyle = m.side === "buy" ? "rgba(47,75,255,.85)" : "rgba(217,169,58,.95)";
    g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#fff"; g.stroke();
    pts.push({ xx, yy, r: r + 3, m, h });
  }
  cv.onmousemove = (e) => {
    const b = cv.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    const p = pts.filter((q) => Math.hypot(q.xx - mx, q.yy - my) < q.r).pop();
    cv.style.cursor = p ? "pointer" : "default";
    if (!p) { tip.hidden = true; return; }
    const nm = p.h?.name || (p.h?.x ? "@" + p.h.x : short(p.m.wallet));
    tip.innerHTML = `${p.h ? avatar(p.h, 28) : ""}<div><b>${esc(nm)}</b> ${p.m.side === "buy" ? "bought" : "sold"} <b>${usd(p.m.usd)}</b><br><small>at ${price(p.m.price)} · ${new Date(p.m.t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small></div>`;
    tip.hidden = false;
    tip.style.left = Math.min(b.width - 240, Math.max(0, mx + 14)) + "px"; tip.style.top = Math.max(0, my - 54) + "px";
  };
  cv.onmouseleave = () => (tip.hidden = true);
  cv.onclick = (e) => {
    const b = cv.getBoundingClientRect(), p = pts.filter((q) => Math.hypot(q.xx - (e.clientX - b.left), q.yy - (e.clientY - b.top)) < q.r).pop();
    if (p?.m.tx) window.open(`https://solscan.io/tx/${p.m.tx}`, "_blank", "noopener");
  };
  $("[data-pp-chart-note]").textContent = `${marks.length} holder trades on this view · ${range === "all" ? "daily" : "hourly"} candles · log scale`;
}

// ---------- holders board ----------
function row(h, i) {
  const nm = h.name || (h.x ? "@" + h.x : short(h.wallet));
  const tags = h.tags.map((t) => `<span class="pp-tag t-${t.replace(/\s+/g, "-")}">${TAG[t] || t}</span>`).join("");
  const value = h.held * D.coin.price;
  const main = sort.id === "earned" ? `<b>${big(h.earned)}</b><small>$Printer earned · ${h.payouts} payouts</small>`
    : sort.id === "bought" ? `<b>${usd(h.bought)}</b><small>bought · ${h.buys} buys</small>`
    : sort.id === "profit" ? `<b class="${h.realized < 0 ? "neg" : "pos"}">${h.realized >= 0 ? "+" : ""}${usd(h.realized)}</b><small>realized on $Printer</small>`
    : sort.id === "dayone" ? `<b>${h.firstBuy ? ago(h.firstBuy) : "-"}</b><small>first buy we saw</small>`
    : sort.id === "left" ? `<b>${usd(h.sold)}</b><small>sold${h.earned ? ` · earned ${big(h.earned)}` : ""}</small>`
    : `<b>${big(h.held)}</b><small>${h.pct ? h.pct.toFixed(2) + "% of supply · " : ""}${usd(value)}</small>`;
  return `<li class="pp-row">
    <span class="rank">${i + 1}</span>
    <a class="pp-who" href="/recap/${h.wallet}">${avatar(h)}<span><b>${esc(nm)}</b><small>${h.x && h.name ? "@" + esc(h.x) + " · " : ""}${short(h.wallet)}${h.followers ? ` · ${big(h.followers)} followers` : ""}</small></span></a>
    <span class="pp-main">${main}</span>
    <span class="pp-tags">${tags}${h.kol ? `<a class="pp-tag t-KOL" href="/kol/${encodeURIComponent(h.kol.key)}">KOL profile</a>` : ""}</span>
  </li>`;
}
function drawBoard() {
  const q = query.toLowerCase();
  const list = D.holders.filter(sort.keep).filter((h) => !q || h.wallet.toLowerCase().includes(q) || (h.name || "").toLowerCase().includes(q) || (h.x || "").toLowerCase().includes(q))
    .sort((a, b) => sort.by(b) - sort.by(a));
  $("[data-pp-count]").textContent = `${list.length.toLocaleString("en-US")} wallets`;
  $("[data-pp-list]").innerHTML = list.slice(0, shown).map(row).join("") || `<li class="fine">No one here yet.</li>`;
  $("[data-pp-more]").hidden = list.length <= shown;
  document.querySelectorAll("[data-pp-sort]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ppSort === sort.id)));
}

function kols() {
  const ks = D.holders.filter((h) => h.kol);
  if (!ks.length) return `<p class="fine">No KOLs in $Printer yet.</p>`;
  return `<ul class="pp-kols">${ks.map((h) => `<li><a href="/kol/${encodeURIComponent(h.kol.key)}">${avatar(h, 48)}<span><b>${esc(h.name || "@" + h.x)}</b>
    <small>${h.held > 0 ? `holds ${big(h.held)}` : "traded it, holds none now"}${h.kol.calls ? ` · ${h.kol.calls.toLocaleString("en-US")} callouts, ${Math.round(h.kol.twoX ?? 0)}% hit 2x` : ""}${h.kol.twin ? ` · twin ${esc(h.kol.twin)}` : ""}</small></span></a></li>`).join("")}</ul>`;
}

// fetched and drawn once per page life; coming back to $Printer is just a view switch
const TITLE = "$Printer holders, chart and rewards | Printer.fyi";
let built = false, building = null, chartW = 0;
export const loadPrinter = () => getJSON("/data/printer.json");
export function showPrinter() {
  const el = $("[data-printerpage]");
  if (!el) return;
  if (built) {
    el.hidden = false; document.title = TITLE;
    const w = el.querySelector("[data-pp-chart]")?.clientWidth;
    if (w && w !== chartW) requestAnimationFrame(redrawChart); // the window changed size while away
    return;
  }
  return (building ||= build(el).finally(() => (building = null)));
}
function redrawChart() { chartW = $("[data-pp-chart]")?.clientWidth || 0; drawChart(); }
async function build(el) {
  D = await loadPrinter();
  if (built) return;
  if (!D) { el.hidden = false; el.innerHTML = `<p>The $Printer record did not load. Try again in a minute.</p>`; return; }
  built = true;
  document.title = TITLE;
  const holding = D.holders.filter((h) => h.held > 0);
  el.hidden = false;
  el.innerHTML = `<p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / $Printer</p>${head()}
  <div class="pp-chart" data-pp-chart>
    <div class="pp-tools">${[["7d", "7 days"], ["30d", "30 days"], ["all", "Since launch"]].map(([k, l]) => `<button class="pchip" type="button" data-pp-range="${k}" aria-pressed="${k === range}">${l}</button>`).join("")}
      <span class="fine"><i class="dot buy"></i> holder bought <i class="dot sell"></i> holder sold · click a dot for the tx · ${CG}</span></div>
    <canvas aria-label="$Printer price chart with holder trades"></canvas><div class="tip" data-pp-tip hidden></div>
    <p class="fine" data-pp-chart-note></p>
  </div>
  <h3 class="kp-sub">Every holder we can see <span class="fine" data-pp-count></span></h3>
  <p class="fine">${holding.length.toLocaleString("en-US")} wallets holding now. Tap anyone to print their recap.</p>
  <div class="pp-sorts">${SORTS.map((s) => `<button class="pchip" type="button" data-pp-sort="${s.id}">${s.label}</button>`).join("")}<input class="pp-search" type="search" placeholder="Name, @handle or wallet" data-pp-search></div>
  <ol class="pp-list" data-pp-list></ol>
  <button class="fbtn pp-more" type="button" data-pp-more>Show more</button>
  <h3 class="kp-sub">KOLs and callers in $Printer</h3>
  <div data-pp-kols>${kols()}</div>
  <p class="fine">Built ${date(D.builtAt)}. ${CG}, pump.fun and Printer's reward record.</p>
  <div data-pp-comments></div>`;
  $("[data-pp-copy]").onclick = async () => { track("printer", "copy-ca"); try { await navigator.clipboard.writeText(D.mint); $("[data-pp-copy]").textContent = "Copied"; } catch {} };
  el.querySelectorAll("[data-pp-range]").forEach((b) => (b.onclick = () => { range = b.dataset.ppRange; track("printer", "range:" + range); el.querySelectorAll("[data-pp-range]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); drawChart(); }));
  el.querySelectorAll("[data-pp-sort]").forEach((b) => (b.onclick = () => { track("printer", "sort:" + b.dataset.ppSort); sort = SORTS.find((s) => s.id === b.dataset.ppSort); shown = 50; drawBoard(); }));
  $("[data-pp-search]").oninput = (e) => { query = e.target.value.trim(); shown = 50; drawBoard(); };
  $("[data-pp-more]").onclick = () => { shown += 100; drawBoard(); };
  drawBoard(); // the list paints first, the chart on the next frame
  requestAnimationFrame(() => setTimeout(redrawChart));
  addEventListener("resize", () => { clearTimeout(showPrinter.t); showPrinter.t = setTimeout(() => document.documentElement.dataset.view === "printer" && redrawChart(), 150); });
  mountComments($("[data-pp-comments]"), "coin:" + D.mint, { title: "The community on $Printer" });
}

window.showPrinter = showPrinter;
addEventListener("fyi:route", (e) => { if (e.detail.view === "printer") showPrinter(); });
if (/^\/(printer|t\/printer)\/?$/i.test(location.pathname)) showPrinter();
