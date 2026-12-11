import { gated, lockIcon } from "./access.js?v=36e1ecb770";
import { mountComments } from "./community.js?v=36e1ecb770";
// The coin desk: a DEX-style chart with every KOL and side-wallet trade on it, the tape,
// the coin's top wallets with labels, and a map of who is connected to whom in this coin.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => {
  const s = Math.abs(v);
  const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0);
  return (v < 0 ? "-$" : "$") + t;
};
const price = (p) => (p >= 1 ? "$" + p.toFixed(2) : p > 0 ? "$" + p.toPrecision(3) : "?");
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const when = (t) => new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const COL = { buy: "#17804a", sell: "#b3261e", kol: "#2f4bff", side: "#d9a93a", ink: "#1d2327", muted: "#59646f", line: "#e6dece", paper: "#fffcf5" };

let kolInfo = () => ({});
const imgs = new Map();
function img(src) {
  if (!src) return null;
  if (!imgs.has(src)) { const i = new Image(); i.src = src; imgs.set(src, i); }
  return imgs.get(src);
}

// one desk at a time: closing or opening another removes the old chart's window listeners
let deskAbort = null;
export function closeDesk() {
  deskAbort?.abort(); deskAbort = null;
  const el = $("[data-desk]");
  if (el && !el.hidden) { el.hidden = true; el.replaceChildren(); }
}
export async function openDesk(address, { kolBy, scroll = true }) {
  deskAbort?.abort();
  const ac = (deskAbort = new AbortController());
  kolInfo = kolBy;
  const el = $("[data-desk]");
  const g = await gated(`/data/coin/${address}.json`, `/data/coin-public/${address}.json`);
  if (ac.signal.aborted) return;
  const d = g.data;
  if (!d) { el.hidden = true; return; }
  el.hidden = false;
  const side = d.marks.filter((m) => m.kind !== "kol");
  el.innerHTML = `
    <p class="crumbs rc-crumbs"><a href="/">printer.fyi</a> / <a href="/kols">KOLs</a> / $${esc(d.symbol)}</p>
    <div class="desk-head">
      ${d.image ? `<img class="desk-logo" src="${esc(d.image)}" alt="" referrerpolicy="no-referrer">` : ""}
      <div><h2>$${esc(d.symbol)} <span>${esc(d.name)}</span></h2>
        <div class="chips">
          <span class="chip2">Now <b>${price(d.price)}</b></span>
          <span class="chip2 bad">From peak <b>${d.fromPeak === null ? "?" : Math.round(d.fromPeak * 100) + "%"}</b></span>
          <span class="chip2">Money in the pool <b>${usd(d.liquidity)}</b></span>
          <span class="chip2">${d.kolCount} KOLs in</span>
          ${side.length ? `<span class="chip2 gold">${new Set(side.map((m) => m.wallet)).size} likely linked wallets traded it</span>` : ""}
          ${d.locked && d.lockedMarks ? `<button type="button" class="chip2 gold locked" data-signin>${lockIcon} ${d.lockedMarks} trades by ${d.lockedWallets} likely linked wallets: holders only</button>` : ""}
          ${d.sameBlock.length ? `<span class="chip2 ink">${d.sameBlock.length} same-block buys with a KOL</span>` : ""}
        </div>
      </div>
      <a class="ghost sm" href="https://solscan.io/token/${d.address}" target="_blank" rel="noopener">Token</a>
    </div>
    <div class="desk-grid">
      <div class="chart-box">
        <div class="chart-tools">
          <label><input type="checkbox" data-f="kol" checked> KOLs</label>
          <label><input type="checkbox" data-f="side" checked> Linked wallets</label>
          <label><input type="checkbox" data-f="buy" checked> Buys</label>
          <label><input type="checkbox" data-f="sell" checked> Sells</label>
          <span class="fine">5 min candles · click a dot for the tx · <a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a></span>
        </div>
        <canvas data-chart></canvas>
        <div class="tip" data-tip hidden></div>
      </div>
      <aside class="tape"><h3>The tape</h3><ol data-tape></ol></aside>
    </div>
    <div class="desk-grid two">
      <div class="who-box"><h3>Who is connected in this coin</h3><svg data-web viewBox="0 0 600 460" aria-label="Connections between wallets in this coin"></svg>
        <p class="fine">Blue: KOLs. Gold: likely linked. Grey: top wallets.</p></div>
      <div class="traders-box"><h3>Top wallets in $${esc(d.symbol)}</h3><table class="traders"><thead><tr><th>Wallet</th><th>Bought</th><th>Sold</th><th>Profit</th></tr></thead><tbody data-traders></tbody></table></div>
    </div>
    <div data-desk-comments></div>`;
  mountComments(el.querySelector("[data-desk-comments]"), "coin:" + d.address, { title: `The community on $${d.symbol}` });
  drawTape(d);
  drawTraders(d);
  drawWeb(d);
  chart(d, ac.signal);
  if (scroll) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

function who(m) {
  if (m.kind === "kol") return { name: m.name, pfp: kolInfo(m.name).pfp, color: COL.kol };
  return { name: `${m.of}'s likely linked wallet${m.score ? ` · ${Math.round(m.score * 100)}%` : ""}`, pfp: null, color: COL.side };
}

function drawTape(d) {
  const sb = new Set(d.sameBlock.flatMap((g) => g.wallets.map((w) => w + g.block)));
  $("[data-tape]").innerHTML = d.marks.map((m) => {
    const w = who(m);
    const p = w.pfp ? `<img src="${w.pfp}" alt="">` : `<span class="dot2" style="background:${w.color}"></span>`;
    return `<li class="${m.side}">${p}<div><b>${esc(w.name)}</b> ${m.side === "buy" ? "bought" : "sold"} <b>${usd(m.usd)}</b>
      <div class="fine">${when(m.t)} at ${price(m.price)}${sb.has(m.wallet + m.block) && m.side === "buy" ? ' · <span class="same">same block as a KOL</span>' : ""} · <a href="https://solscan.io/tx/${m.tx}" target="_blank" rel="noopener">tx</a></div></div></li>`;
  }).join("") || `<li class="fine">No KOL trades in the window we read.</li>`;
}

function drawTraders(d) {
  $("[data-traders]").innerHTML = d.traders.map((t) => {
    const l = t.label;
    const k = l?.kind === "kol" ? kolInfo(l.name) : null;
    const face = k?.pfp ? `<img src="${k.pfp}" alt="">` : t.pump?.pfp ? `<img src="${t.pump.pfp}" alt="">` : `<span class="dot2" style="background:${l ? (l.kind === "kol" ? COL.kol : COL.side) : "#cfc6b2"}"></span>`;
    const tag = l
      ? l.kind === "kol"
        ? `<span class="tag kol">KOL</span>`
        : l.kind === "locked" ? `<button type="button" class="tag side locked" data-signin>${lockIcon} likely linked${l.score ? " · " + Math.round(l.score * 100) + "%" : ""}</button>`
        : `<span class="tag side" title="${esc(l.how || "")}">${esc(l.of)}'s likely linked wallet${l.score ? " · " + Math.round(l.score * 100) + "%" : ""}</span>`
      : t.buys + t.sells > 150 ? `<span class="tag bot">bot-like</span>` : "";
    const nm = l?.kind === "kol" ? l.name : t.pump?.username || (t.address ? short(t.address) : "hidden wallet");
    return `<tr><td>${t.address ? `<a class="wal" href="https://solscan.io/account/${t.address}" target="_blank" rel="noopener">${face}<span>${esc(nm)}</span></a>` : `<span class="wal">${face}<span>${esc(nm)}</span></span>`} ${tag}</td><td>${usd(t.boughtUsd)}</td><td>${usd(t.soldUsd)}</td><td class="${t.realized < 0 ? "neg" : "pos"}">${t.realized >= 0 ? "+" : ""}${usd(t.realized)}</td></tr>`;
  }).join("");
}

// radial map: coin in the middle, KOLs on the inner ring, everyone else outside
function drawWeb(d) {
  const svg = $("[data-web]");
  const cx = 300, cy = 230;
  const nodes = new Map();
  for (const m of d.marks) {
    const n = nodes.get(m.wallet) || { id: m.wallet, kind: m.kind, name: m.kind === "kol" ? m.name : `${m.of}'s likely linked wallet`, of: m.of, score: m.score, vol: 0 };
    n.vol += m.usd;
    nodes.set(m.wallet, n);
  }
  for (const t of d.traders.slice(0, 18)) {
    if (!t.address) continue;
    const n = nodes.get(t.address) || { id: t.address, kind: t.label?.kind || "other", name: t.label?.kind === "kol" ? t.label.name : t.pump?.username || short(t.address), of: t.label?.of, score: t.label?.score, vol: 0 };
    n.vol = Math.max(n.vol, t.boughtUsd + t.soldUsd);
    nodes.set(t.address, n);
  }
  const all = [...nodes.values()];
  const inner = all.filter((n) => n.kind === "kol");
  const outer = all.filter((n) => n.kind !== "kol");
  const place = (arr, r, off) => arr.forEach((n, i) => { const a = off + (i / Math.max(1, arr.length)) * Math.PI * 2; n.x = cx + Math.cos(a) * r; n.y = cy + Math.sin(a) * r * 0.82; });
  place(inner, 120, -Math.PI / 2);
  place(outer, 205, -Math.PI / 2 + 0.2);
  const maxV = Math.max(1, ...all.map((n) => n.vol));
  let s = "";
  for (const n of all) s += `<line x1="${cx}" y1="${cy}" x2="${n.x}" y2="${n.y}" stroke="${n.kind === "kol" ? COL.kol : n.kind === "other" ? "#d9d0bd" : COL.side}" stroke-opacity=".45" stroke-width="${1 + 6 * Math.sqrt(n.vol / maxV)}" data-for="${n.id}"/>`;
  for (const n of outer) {
    if (!n.of) continue;
    const k = inner.find((x) => x.name === n.of);
    if (k) s += `<line x1="${k.x}" y1="${k.y}" x2="${n.x}" y2="${n.y}" stroke="${COL.side}" stroke-width="3" stroke-dasharray="6 5" data-for="${n.id} ${k.id}"><animate attributeName="stroke-dashoffset" from="22" to="0" dur="1s" repeatCount="indefinite"/></line>`;
  }
  for (const g of d.sameBlock) {
    const ws = g.wallets.map((w) => nodes.get(w)).filter(Boolean);
    for (let i = 1; i < ws.length; i++) s += `<line x1="${ws[0].x}" y1="${ws[0].y}" x2="${ws[i].x}" y2="${ws[i].y}" stroke="${COL.ink}" stroke-width="2.5" data-for="${ws[0].id} ${ws[i].id}"/>`;
  }
  s += `<circle cx="${cx}" cy="${cy}" r="34" fill="#fff" stroke="${COL.ink}" stroke-width="3"/>`;
  if (d.image) s += `<clipPath id="wc"><circle cx="${cx}" cy="${cy}" r="30"/></clipPath><image href="${esc(d.image)}" x="${cx - 30}" y="${cy - 30}" width="60" height="60" clip-path="url(#wc)" referrerpolicy="no-referrer"/>`;
  all.forEach((n, i) => {
    const r = n.kind === "kol" ? 20 : 11 + 6 * Math.sqrt(n.vol / maxV);
    const pf = n.kind === "kol" ? kolInfo(n.name).pfp : null;
    const fill = n.kind === "kol" ? COL.kol : n.kind === "other" ? "#cfc6b2" : COL.side;
    s += `<g class="wn" data-id="${n.id}" tabindex="0"><title>${esc(n.name)}${n.score ? ` (${Math.round(n.score * 100)}% link score)` : ""} · ${usd(n.vol)} traded</title>
      <circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${fill}" stroke="#fff" stroke-width="3"/>
      ${pf ? `<clipPath id="wp${i}"><circle cx="${n.x}" cy="${n.y}" r="${r - 2}"/></clipPath><image href="${pf}" x="${n.x - r}" y="${n.y - r}" width="${r * 2}" height="${r * 2}" clip-path="url(#wp${i})"/>` : ""}
      ${n.kind !== "other" ? `<text x="${n.x}" y="${n.y + r + 14}" text-anchor="middle" font-size="11" font-weight="800" fill="${COL.ink}">${esc(n.kind === "kol" ? n.name : "linked: " + n.of)}</text>` : ""}</g>`;
  });
  svg.innerHTML = s;
  svg.querySelectorAll(".wn").forEach((g) => {
    const id = g.dataset.id;
    const on = () => svg.querySelectorAll("line").forEach((l) => l.classList.toggle("dim", !l.dataset.for.split(" ").includes(id)));
    const off = () => svg.querySelectorAll("line").forEach((l) => l.classList.remove("dim"));
    g.addEventListener("pointerenter", on); g.addEventListener("pointerleave", off);
    g.addEventListener("focus", on); g.addEventListener("blur", off);
    g.addEventListener("click", () => window.open(`https://solscan.io/account/${id}`, "_blank", "noopener"));
  });
}

// candles + trades, log scale, hover and click
function chart(d, signal) {
  const cv = $("[data-chart]"), tip = $("[data-tip]"), ctx = cv.getContext("2d");
  const dpr = Math.min(2, devicePixelRatio || 1);
  const show = { kol: true, side: true, buy: true, sell: true };
  document.querySelectorAll("[data-f]").forEach((c) => (c.onchange = () => { show[c.dataset.f] = c.checked; draw(); }));
  let w, h, hover = null, mouse = null, start = performance.now();
  const pad = { l: 12, r: 70, t: 18, b: 26 };
  const C = d.candles;
  const marks = d.marks.filter((m) => m.price > 0);
  const allT0 = Math.min(C[0]?.[0] ?? Infinity, marks[0]?.t ?? Infinity) - 300;
  const allT1 = Math.max(C.at(-1)?.[0] ?? 0, marks.at(-1)?.t ?? 0) + 600;
  // open on the KOL action: a little before the first KOL trade to a while after the last one
  const focusT0 = marks.length ? Math.max(allT0, marks[0].t - 1800) : allT0;
  const focusT1 = marks.length ? Math.min(allT1, Math.max(marks.at(-1).t + 3 * 3600, focusT0 + 4 * 3600)) : allT1;
  let t0 = focusT0, t1 = focusT1;
  let lo = 1, hi = 2;
  function fitY() {
    const inC = C.filter((c) => c[0] + 300 >= t0 && c[0] <= t1);
    const inM = marks.filter((m) => m.t >= t0 && m.t <= t1);
    const lows = [...inC.map((c) => c[3]), ...inM.map((m) => m.price)].filter((v) => v > 0);
    const highs = [...inC.map((c) => c[2]), ...inM.map((m) => m.price)].filter((v) => v > 0);
    if (!lows.length) return;
    lo = Math.min(...lows) * 0.8; hi = Math.max(...highs) * 1.15;
  }
  fitY();
  const zoomBtn = document.createElement("button");
  zoomBtn.type = "button"; zoomBtn.className = "ghost sm2"; zoomBtn.textContent = "Show full history";
  zoomBtn.onclick = () => {
    const full = t0 === focusT0 && t1 === focusT1;
    [t0, t1] = full ? [allT0, allT1] : [focusT0, focusT1];
    zoomBtn.textContent = full ? "Zoom to the KOL trades" : "Show full history";
    fitY(); draw();
  };
  document.querySelector(".chart-tools").append(zoomBtn);
  let drag = null;
  cv.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    const at = t0 + ((e.clientX - r.left - pad.l) / (w - pad.l - pad.r)) * (t1 - t0);
    const k = e.deltaY < 0 ? 0.8 : 1.25;
    t0 = Math.max(allT0, at - (at - t0) * k); t1 = Math.min(allT1, at + (t1 - at) * k);
    if (t1 - t0 < 1200) { const mid = (t0 + t1) / 2; t0 = mid - 600; t1 = mid + 600; }
    fitY(); draw();
  }, { passive: false });
  cv.addEventListener("pointerdown", (e) => { if (!hover) drag = { x: e.clientX, t0, t1 }; });
  addEventListener("pointerup", () => (drag = null), { signal });
  const X = (t) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const Y = (p) => pad.t + (1 - (Math.log(p) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (h - pad.t - pad.b);
  function size() { const r = cv.getBoundingClientRect(); w = r.width; h = r.height; cv.width = w * dpr; cv.height = h * dpr; }
  function draw() {
    const now = performance.now();
    const reveal = Math.min(1, (now - start) / 1200); // the chart prints in left to right
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // grid + price axis
    ctx.font = "600 11px Geist, system-ui"; ctx.fillStyle = COL.muted; ctx.strokeStyle = COL.line; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const p = Math.exp(Math.log(lo) + (i / 4) * (Math.log(hi) - Math.log(lo)));
      const y = Y(p);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(price(p), w - pad.r + 6, y + 4);
    }
    const clipX = pad.l + reveal * (w - pad.l - pad.r);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, clipX, h); ctx.clip();
    // peak line
    if (d.peak) { ctx.setLineDash([5, 5]); ctx.strokeStyle = COL.side; ctx.beginPath(); ctx.moveTo(pad.l, Y(d.peak)); ctx.lineTo(w - pad.r, Y(d.peak)); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = "#b88a22"; ctx.fillText("peak", pad.l + 4, Y(d.peak) - 5); }
    // candles
    const cw = Math.max(1.5, ((w - pad.l - pad.r) / ((t1 - t0) / 300)) * 0.7);
    for (const [t, o, hh, l, c] of C) {
      if (t + 300 < t0 || t > t1) continue;
      const x = X(t + 150), up = c >= o;
      ctx.strokeStyle = ctx.fillStyle = up ? COL.buy : COL.sell;
      ctx.beginPath(); ctx.moveTo(x, Y(hh)); ctx.lineTo(x, Y(Math.max(l, lo))); ctx.stroke();
      const yo = Y(o), yc = Y(c);
      ctx.fillRect(x - cw / 2, Math.min(yo, yc), cw, Math.max(1, Math.abs(yc - yo)));
    }
    // trades
    hover = null;
    for (const m of marks) {
      const kind = m.kind === "kol" ? "kol" : "side";
      if (!show[kind] || !show[m.side] || m.t < t0 || m.t > t1) continue;
      const x = X(m.t), y = Y(m.price);
      const r = 7 + Math.min(9, Math.sqrt(m.usd) / 4);
      const w2 = who(m);
      if (mouse && Math.hypot(mouse.x - x, mouse.y - y) < r + 3) hover = { m, x, y, r };
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#fff"; ctx.fill();
      const pf = img(w2.pfp);
      if (pf?.complete && pf.naturalWidth) { ctx.save(); ctx.beginPath(); ctx.arc(x, y, r - 2, 0, 7); ctx.clip(); ctx.drawImage(pf, x - r, y - r, r * 2, r * 2); ctx.restore(); }
      else { ctx.beginPath(); ctx.arc(x, y, r - 3, 0, 7); ctx.fillStyle = w2.color; ctx.fill(); }
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = m.side === "buy" ? COL.buy : COL.sell; ctx.stroke(); ctx.lineWidth = 1;
      // small arrow under buys, over sells
      ctx.fillStyle = m.side === "buy" ? COL.buy : COL.sell;
      ctx.beginPath();
      if (m.side === "buy") { ctx.moveTo(x, y + r + 2); ctx.lineTo(x - 4, y + r + 8); ctx.lineTo(x + 4, y + r + 8); }
      else { ctx.moveTo(x, y - r - 2); ctx.lineTo(x - 4, y - r - 8); ctx.lineTo(x + 4, y - r - 8); }
      ctx.fill();
    }
    ctx.restore();
    // time axis
    ctx.fillStyle = COL.muted;
    const ticks = w < 520 ? 1 : 4; // two labels on a phone, five on a wide screen
    for (let i = 0; i <= ticks; i++) { const t = t0 + (i / ticks) * (t1 - t0); ctx.textAlign = i === ticks ? "right" : "left"; ctx.fillText(when(t), i === ticks ? w - pad.r : X(t), h - 8); }
    ctx.textAlign = "left";
    // crosshair + tooltip
    if (mouse && !hover) {
      ctx.strokeStyle = "rgba(29,35,39,.35)"; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(mouse.x, pad.t); ctx.lineTo(mouse.x, h - pad.b); ctx.moveTo(pad.l, mouse.y); ctx.lineTo(w - pad.r, mouse.y); ctx.stroke(); ctx.setLineDash([]);
    }
    if (hover) {
      const m = hover.m, w2 = who(m);
      const same = d.sameBlock.find((g) => g.block === m.block && g.wallets.includes(m.wallet));
      tip.hidden = false;
      tip.innerHTML = `<b>${esc(w2.name)}</b><br>${m.side === "buy" ? "Bought" : "Sold"} ${usd(m.usd)} at ${price(m.price)}<br>${when(m.t)}${same ? `<br><span class="same">same block as ${same.wallets.length - 1} other tracked wallet${same.wallets.length > 2 ? "s" : ""}</span>` : ""}<br><span class="fine">click to open the transaction</span>`;
      tip.style.left = Math.min(w - 230, hover.x + 14) + "px";
      tip.style.top = Math.max(0, hover.y - 30) + "px";
      cv.style.cursor = "pointer";
    } else if (mouse) {
      const c = C.reduce((best, k) => (Math.abs(X(k[0] + 150) - mouse.x) < Math.abs(X(best[0] + 150) - mouse.x) ? k : best), C[0]);
      tip.hidden = !c;
      if (c) { tip.innerHTML = `${when(c[0])}<br>O ${price(c[1])} H ${price(c[2])}<br>L ${price(c[3])} C ${price(c[4])}`; tip.style.left = Math.min(w - 200, mouse.x + 14) + "px"; tip.style.top = "8px"; }
      cv.style.cursor = "crosshair";
    } else tip.hidden = true;
    if (reveal < 1) requestAnimationFrame(draw);
  }
  cv.onpointermove = (e) => {
    const r = cv.getBoundingClientRect();
    mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (drag) {
      const dt = ((e.clientX - drag.x) / (w - pad.l - pad.r)) * (drag.t1 - drag.t0);
      const span = drag.t1 - drag.t0;
      t0 = Math.min(Math.max(allT0, drag.t0 - dt), allT1 - span); t1 = t0 + span;
      fitY();
    }
    draw();
  };
  cv.onpointerleave = () => { mouse = null; draw(); };
  cv.onclick = () => { if (hover) window.open(`https://solscan.io/tx/${hover.m.tx}`, "_blank", "noopener"); };
  addEventListener("resize", () => { size(); draw(); }, { signal });
  size();
  for (const m of marks) img(who(m).pfp);
  setTimeout(draw, 200);
  requestAnimationFrame(draw);
}
