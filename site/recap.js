// Printer Recap 2026: cards, the print animation, KOL board, bubble map, share.
import { gated, lockHtml } from "./access.js";
import { openDesk } from "./desk.js";
import { mountComments } from "./community.js";
const $ = (s, el = document) => el.querySelector(s);
const W = 1200, H = 675;
const C = { paper: "#fffcf5", ink: "#1d2327", muted: "#59646f", line: "#e6dece", hole: "#efe7d4", blue: "#2f4bff", gold: "#d9a93a", bad: "#b3261e", sunk: "#f6f1e6", card: "#ffffff" };
// Card themes for the card maker: the same layouts in another paper
export const THEMES = {
  paper: { ...C, markFilter: "" },
  night: { paper: "#0d0f15", ink: "#f3efe4", muted: "#9aa3ad", line: "#2a2f3a", hole: "#1b1f29", blue: "#7d92ff", gold: "#f2b632", bad: "#ff6b5e", sunk: "#141821", card: "#161a24", markFilter: "invert(1) hue-rotate(180deg) brightness(1.1)" },
  gold: { markFilter: "", paper: "#fff4d6", ink: "#2a1f08", muted: "#6f5a2a", line: "#ecd28c", hole: "#f1dc9e", blue: "#2f4bff", gold: "#b37d12", bad: "#b3261e", sunk: "#f8e6b0", card: "#fffaf0" },
};
export function themed(name, fn) {
  const saved = { ...C };
  Object.assign(C, THEMES[name] || THEMES.paper);
  try { return fn(); } finally { Object.assign(C, saved); }
}

// ---------- assets as data URIs (so exported PNGs carry the font and art) ----------
const asset = {};
async function dataUri(url, type) {
  const buf = await (await fetch(url)).arrayBuffer();
  let s = "";
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(s)}`;
}
let assetsP = null;
function loadAssets() {
  return (assetsP ||= Promise.all([
    dataUri("/assets/Geist.woff2", "font/woff2"),
    dataUri("/assets/lil-printer-builder.png", "image/png"),
    dataUri("/assets/printer-wordmark.svg", "image/svg+xml"),
  ]).then(([font, lil, mark]) => Object.assign(asset, { font, lil, mark })));
}

const sceneCache = new Map();
function sceneUri(name) {
  if (!name) return Promise.resolve(null);
  if (!sceneCache.has(name)) sceneCache.set(name, fetch(`/assets/scenes/${name}.webp`, { method: "HEAD" }).then((r) => (r.ok ? dataUri(`/assets/scenes/${name}.webp`, "image/webp") : null)).catch(() => null));
  return sceneCache.get(name);
}
const imgCache = new Map();
function imgUri(url) {
  if (!url) return Promise.resolve(null);
  if (!imgCache.has(url)) imgCache.set(url, fetch("/api/img?u=" + encodeURIComponent(url)).then((r) => (r.ok ? r.blob() : null)).then((b) => b && new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); })).catch(() => null));
  return imgCache.get(url);
}
const pfpCache = new Map();
async function pfpUri(url) {
  if (!url) return null;
  if (!pfpCache.has(url)) pfpCache.set(url, dataUri(url, "image/webp").catch(() => null));
  return pfpCache.get(url);
}
const circleImg = (href, cx, cy, r, id) => `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><image href="${href}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${C.paper}" stroke-width="3"/>`;

// ---------- formatting ----------
const usd = (v) => {
  const s = Math.abs(v);
  const t = s >= 1e6 ? (s / 1e6).toFixed(s >= 1e7 ? 1 : 2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(s >= 1e5 ? 0 : 1) + "K" : s.toFixed(0);
  return (v < 0 ? "-$" : "$") + t;
};
const short = (a) => (a ? a.slice(0, 4) + "..." + a.slice(-4) : "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Text width: measured with the real font when the browser can, else Geist's rough advance at weight 900
const measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
function textW(t, size) {
  if (measureCtx) { measureCtx.font = `900 ${size}px Geist, system-ui, sans-serif`; return measureCtx.measureText(t).width * 1.04; }
  return [...t].length * size * 0.6;
}
// Wrap text into lines that fit a width
function wrap(text, size, maxW) {
  const words = String(text).split(" ");
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (textW(next, size) > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
// Biggest size whose lines all fit; past the smallest size, the last line is cut with "..."
function fitText(text, maxW, sizes, maxLines = 2) {
  for (const s of sizes) {
    const l = wrap(text, s, maxW);
    if (l.length <= maxLines && l.every((x) => textW(x, s) <= maxW)) return { size: s, lines: l };
  }
  const s = sizes.at(-1);
  const lines = wrap(text, s, maxW).slice(0, maxLines);
  let last = lines[lines.length - 1];
  while (last.length > 1 && textW(last + "...", s) > maxW) last = last.slice(0, -1);
  if (last !== lines[lines.length - 1] || wrap(text, s, maxW).length > maxLines) lines[lines.length - 1] = last.trimEnd() + "...";
  return { size: s, lines };
}

// ---------- the card (one SVG: animated on screen, its final frame is the PNG) ----------
const KIND_LABEL = { custom: "KOL REPORT CARD", persona: "YOUR PRINTER TYPE", coin: "KOL COIN", cover: "PRINTER RECAP", pnl: "PROFIT", coins: "COINS TRADED", best: "BEST COIN", bag: "STILL HOLDING", worst: "SOLD AT A LOSS", speed: "FASTEST FLIP", clip: "BIGGEST ONE CLIP", free: "FREE COINS", twin: "KOL TWIN", final: "THE WHOLE YEAR" };
const FB = `style="transform-box:fill-box;transform-origin:center"`;
const FBL = `style="transform-box:fill-box;transform-origin:left center"`;
const FBB = `style="transform-box:fill-box;transform-origin:center bottom"`;

function tractor(x) {
  let s = `<rect x="${x}" y="0" width="46" height="${H}" fill="${C.sunk}"/>`;
  for (let y = 28; y < H; y += 44) s += `<circle cx="${x + 23}" cy="${y}" r="8" fill="${C.hole}" stroke="#e2d8c2" stroke-width="1.5"/>`;
  const lx = x === 0 ? 46 : x;
  s += `<line x1="${lx}" y1="0" x2="${lx}" y2="${H}" stroke="#d9cfb8" stroke-width="1.5" stroke-dasharray="3 6"/>`;
  return s;
}
// a small seeded random so every card of the same wallet animates the same way
function rng(seed) { let x = 0; for (const ch of String(seed)) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }

function coinBadge(uri, sym, cx, cy, r, ring, id) {
  const inner = uri
    ? circleImg(uri, cx, cy, r, id)
    : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.blue}"/><text x="${cx}" y="${cy + r * 0.32}" text-anchor="middle" font-size="${r * 0.9}" font-weight="900" fill="#fff">${esc((sym || "?").slice(0, 1).toUpperCase())}</text>`;
  return `<g class="a-logo" ${FB}><circle class="a-ring" cx="${cx}" cy="${cy}" r="${r + 9}" fill="none" stroke="${ring}" stroke-width="5" stroke-dasharray="${(r + 9) * 0.9} ${(r + 9) * 0.32}" ${FB}/>${inner}</g>`;
}

// which scene goes with which card
function sceneFor(card, sum) {
  if (card.scene) return card.scene;
  const m = { coins: "coinrain", best: "explorer", bag: "fishing", worst: "paperhands", speed: "breathless", clip: "rocket", free: "gift", twin: "mirror", final: "party", coin: "detective" };
  if (card.kind === "pnl") return card.tone === "down" ? "jammed" : "rocket";
  if (card.kind === "cover") return "builder";
  return m[card.kind] || "builder";
}
function scenePanel(uri, { x = 708, y = 112, size = 400, caption = "", rot = 2 } = {}) {
  const pad = 14, capH = 52, w = size + pad * 2, h = size + pad + capH;
  const cx = x + w / 2, cy = y + h / 2;
  return `<g class="a-scene" ${FB}><g transform="rotate(${rot} ${cx} ${cy})">
    <rect x="${x + 6}" y="${y + 10}" width="${w}" height="${h}" rx="6" fill="#1d2327" opacity=".16"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff" stroke="#e6dece" stroke-width="2"/>
    <clipPath id="scl${size}"><rect x="${x + pad}" y="${y + pad}" width="${size}" height="${size}" rx="3"/></clipPath>
    <g clip-path="url(#scl${size})"><image class="a-scene-img" href="${uri}" x="${x + pad}" y="${y + pad}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" ${FB}/></g>
    ${caption ? `<text x="${cx}" y="${y + size + pad + 36}" text-anchor="middle" font-size="24" font-weight="800" fill="#59646f" font-style="italic">${esc(caption)}</text>` : ""}
    <g class="a-tape" ${FB}><rect x="${x - 22}" y="${y + 4}" width="86" height="26" fill="#f2d27a" opacity=".85" transform="rotate(-38 ${x + 20} ${y + 17})"/></g>
    <g class="a-tape" ${FB}><rect x="${x + w - 64}" y="${y + 4}" width="86" height="26" fill="#f2d27a" opacity=".85" transform="rotate(38 ${x + w - 20} ${y + 17})"/></g>
  </g></g>`;
}
const CAPTION = { rocket: "to the moon, brrr", jammed: "printer jammed", coinrain: "bro wyd", explorer: "found the one", fishing: "plz hold", paperhands: "y u sell", breathless: "out of breath", gift: "free coins?", mirror: "twins", party: "what a year", detective: "follow the money", whale: "big fish", diamond: "never selling", builder: "brrr" };

function spark(points, x, y, w, h) {
  if (!points || points.length < 2) return "";
  const vals = points.map((p) => p[1]);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const sx = (i) => x + (i / (points.length - 1)) * w;
  const sy = (v) => y + h - ((v - lo) / (hi - lo || 1)) * h;
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)} ${sy(p[1]).toFixed(1)}`).join(" ");
  const pk = vals.indexOf(hi);
  const end = points.length - 1;
  return `<g class="a-chart">
    <rect x="${x - 14}" y="${y - 16}" width="${w + 28}" height="${h + 52}" rx="14" fill="#fff" stroke="${C.line}" stroke-width="2"/>
    <path class="a-spark" d="${d}" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="1 0"/>
    <g class="a-peak" ${FB}><circle cx="${sx(pk)}" cy="${sy(hi)}" r="8" fill="${C.gold}" stroke="#fff" stroke-width="3"/></g>
    <text x="${Math.min(sx(pk), x + w - 30)}" y="${sy(hi) - 14}" font-size="16" font-weight="800" fill="${C.gold}">peak</text>
    <g class="a-now" ${FB}><circle cx="${sx(end)}" cy="${sy(vals[end])}" r="8" fill="${C.bad}" stroke="#fff" stroke-width="3"/></g>
    <text x="${sx(end)}" y="${y + h + 28}" text-anchor="end" font-size="16" font-weight="800" fill="${C.bad}">now</text>
  </g>`;
}

// Particle layers: invisible in the still frame (opacity 0), only the animation shows them.
function fxLayer(card, sum) {
  const r = rng((sum.address || "") + card.kind);
  const LX = W - 250, LY = 420; // Lil Printer's paper slot
  let s = "";
  if (card.kind === "pnl" && card.tone !== "down") {
    for (let i = 0; i < 9; i++) s += `<g class="fx-bill" data-dx="${Math.round(-380 + r() * 420)}" data-dy="${Math.round(-300 + r() * 180)}" data-rot="${Math.round(-60 + r() * 120)}" opacity="0" ${FB}><rect x="${LX - 26}" y="${LY - 14}" width="52" height="28" rx="4" fill="#3fa565" stroke="#1f6b3d" stroke-width="2"/><circle cx="${LX}" cy="${LY}" r="9" fill="#bfe6c9"/><text x="${LX}" y="${LY + 5}" text-anchor="middle" font-size="14" font-weight="900" fill="#1f6b3d">$</text></g>`;
  }
  if ((card.kind === "pnl" && card.tone === "down") || card.kind === "worst" || card.kind === "bag") {
    for (let i = 0; i < 5; i++) s += `<circle class="fx-puff" cx="${W - 330 + i * 34 + r() * 10}" cy="${262 - r() * 16}" r="${14 + r() * 8}" fill="#b9b3a3" opacity="0" ${FB}/>`;
  }
  if (card.kind === "coins") {
    for (let i = 0; i < 14; i++) {
      const x = 80 + r() * (W - 160);
      s += `<g class="fx-coin" data-delay="${Math.round(r() * 900)}" opacity="0" ${FB}><circle cx="${x}" cy="-30" r="15" fill="${C.gold}" stroke="#b88a22" stroke-width="3"/><circle cx="${x}" cy="-30" r="8" fill="none" stroke="#b88a22" stroke-width="2"/></g>`;
    }
  }
  if (card.kind === "free") {
    for (let i = 0; i < 7; i++) {
      const x = W - 330 + r() * 160;
      s += `<g class="fx-drop" data-delay="${i * 150}" opacity="0" ${FB}><circle cx="${x}" cy="-30" r="16" fill="${C.gold}" stroke="#b88a22" stroke-width="3"/><text x="${x}" y="-24" text-anchor="middle" font-size="15" font-weight="900" fill="#8a6614">$</text></g>`;
    }
  }
  if (card.kind === "speed" || card.kind === "clip") {
    for (let i = 0; i < 5; i++) s += `<rect class="fx-line" x="60" y="${170 + i * 46 + r() * 10}" width="${180 + r() * 220}" height="${4 + r() * 4}" rx="3" fill="${i % 2 ? C.blue : C.gold}" opacity="0" ${FBL}/>`;
  }
  if (card.kind === "final" || card.kind === "cover") {
    const cols = [C.blue, C.gold, C.ink, "#ff5c8a"];
    for (let i = 0; i < 26; i++) {
      const x = 80 + r() * (W - 160);
      s += `<rect class="fx-confetti" data-dx="${Math.round(-60 + r() * 120)}" data-rot="${Math.round(r() * 720 - 360)}" data-delay="${Math.round(r() * 500)}" x="${x}" y="-20" width="${8 + r() * 8}" height="${12 + r() * 10}" rx="2" fill="${cols[i % 4]}" opacity="0" ${FB}/>`;
    }
  }
  return s;
}

function cardSvg(card, sum, { holder = false } = {}) {
  const tone = card.tone === "down" ? C.bad : C.blue;
  const accent = holder ? C.gold : C.blue;
  const head = `<defs><style>@font-face{font-family:G;src:url(${asset.font}) format('woff2');font-weight:100 900}text{font-family:G,system-ui,sans-serif}</style>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#1d2327" flood-opacity=".18"/></filter></defs>`;
  let body = `<rect width="${W}" height="${H}" fill="${C.paper}"/>${tractor(0)}${tractor(W - 46)}`;
  if (holder) body += `<rect x="58" y="12" width="${W - 116}" height="${H - 24}" rx="6" fill="none" stroke="${C.gold}" stroke-width="5"/>`;
  const fx = fxLayer(card, sum);
  if (card.kind === "coins" || card.kind === "speed" || card.kind === "clip") body += `<g class="fx-back">${fx}</g>`; // behind the words
  body += `<image href="${asset.mark}" x="84" y="40" width="148" height="40"${C.markFilter ? ` style="filter:${C.markFilter}"` : ""}/>`;
  body += `<text class="a-kind" x="92" y="122" font-size="20" font-weight="800" fill="${C.muted}" letter-spacing="3">${KIND_LABEL[card.kind] || ""}</text>`;
  // rubber stamp: double border, text with room on every side
  body += `<g class="a-stamp" ${FB}><g transform="translate(${W - 262} 40) rotate(-6 93 25)">
    <rect x="0" y="0" width="186" height="50" rx="10" fill="${C.paper}" stroke="${accent}" stroke-width="3.5"/>
    <rect x="5" y="5" width="176" height="40" rx="6" fill="none" stroke="${accent}" stroke-width="1.5"/>
    <text x="93" y="33" text-anchor="middle" font-size="22" font-weight="900" fill="${accent}" letter-spacing="2">2026 RECAP</text></g></g>`;
  if (holder) body += `<g transform="translate(${W - 262} 104) rotate(-6 93 0)"><text x="93" y="0" text-anchor="middle" font-size="17" font-weight="800" fill="${C.gold}">$Printer holder</text></g>`;

  // Lil Printer (smaller on the coin card, where the price line needs room)
  const lil = card.kind === "coin" ? { x: W - 290, y: 392, w: 190, h: 205 } : { x: W - 400, y: card.kind === "final" ? 230 : 250, w: 300, h: 324 };
  const lilSvg = `<g class="a-lil" ${FBB}><g filter="url(#sh)"><image href="${asset.lil}" x="${lil.x}" y="${lil.y}" width="${lil.w}" height="${lil.h}"/></g></g>`;

  if (card.kind === "coin") {
    const big = fitText(card.big, 640, [80, 70, 60, 52]);
    body += `<g class="a-big">${big.lines.map((l, i) => `<text class="a-line" x="88" y="${222 + i * big.size}" font-size="${big.size}" font-weight="900" fill="${C.ink}" letter-spacing="-2" ${FBL}>${esc(l)}</text>`).join("")}</g>`;
    const sy = 222 + (big.lines.length - 1) * big.size + 128;
    body += `<text class="a-stat" x="84" y="${sy}" font-size="120" font-weight="900" fill="${tone}" letter-spacing="-5" ${FBL}>${esc(card.stat)}</text>`;
    body += `<text class="a-label" x="92" y="${sy + 42}" font-size="26" font-weight="650" fill="${C.muted}">${esc(card.label)}</text>`;
    body += coinBadge(card.logoUri, card.symbol, 818, 168, 40, card.tone === "down" ? C.bad : C.gold, "lg");
    body += `<text x="874" y="166" font-size="34" font-weight="900" fill="${C.ink}">$${esc(card.symbol || "")}</text><text x="876" y="194" font-size="17" font-weight="650" fill="${C.muted}">${esc((card.coinName || "").slice(0, 22))}</text>`;
    body += spark(card.spark, 800, 252, 290, 104);
    body += card.sceneUri ? scenePanel(card.sceneUri, { x: 930, y: 396, size: 128, rot: 3 }) : lilSvg;
    body += `<g class="a-faces">`;
    (card.faces || []).slice(0, 9).forEach((f, i) => {
      const cx = 112 + i * 62, cy = H - 92;
      body += `<g class="a-face" ${FB}>${f.uri ? circleImg(f.uri, cx, cy, 26, "cf" + i) : `<circle cx="${cx}" cy="${cy}" r="26" fill="${C.blue}" stroke="${C.paper}" stroke-width="3"/>`}</g>`;
      if (f.tag) body += `<g class="a-tag" ${FB}><rect x="${cx - 32}" y="${cy + 24}" width="64" height="22" rx="11" fill="${f.tag === "first out" ? C.bad : C.ink}"/><text x="${cx}" y="${cy + 40}" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">${f.tag}</text></g>`;
    });
    body += `</g>`;
    body += `<text x="${W - 70}" y="${H - 58}" text-anchor="end" font-size="20" font-weight="800" fill="${C.ink}">recap.printer.fyi</text>`;
  } else if (card.kind === "final" || card.kind === "custom") {
    const custom = card.kind === "custom";
    if (custom) {
      const big = fitText(card.big, card.sceneUri ? 590 : 700, [62, 54, 46, 40], 2);
      body += `<g class="a-big">${big.lines.map((l, i) => `<text class="a-line" x="88" y="${196 + i * big.size}" font-size="${big.size}" font-weight="900" fill="${C.ink}" letter-spacing="-1.5" ${FBL}>${esc(l)}</text>`).join("")}</g>`;
    } else {
      const big = fitText(card.big, card.sceneUri ? 590 : 700, [80, 70, 60, 52], 1);
      body += `<g class="a-big"><text class="a-line" x="88" y="230" font-size="${big.size}" font-weight="900" fill="${C.ink}" letter-spacing="-2" ${FBL}>${esc(big.lines[0])}</text></g>`;
    }
    const cells = card.cells || [
      ["Realized profit", (sum.realized >= 0 ? "+" : "") + usd(sum.realized), sum.realized < 0 ? C.bad : C.blue],
      ["Coins traded", (sum.tokens || 0).toLocaleString("en-US"), C.ink],
      ["Best coin", sum.bestToken ? "$" + sum.bestToken.symbol : "none", C.ink],
      ["Trades like", sum.twin ? sum.twin.name : "nobody", C.ink],
    ];
    cells.forEach(([k, v, col], i) => {
      const cw = card.sceneUri ? 286 : 310;
      const x = 90 + (i % 2) * (cw + 14), y = (custom ? 296 : 300) + Math.floor(i / 2) * 120;
      const logo = !custom && i === 2 && sum._bestLogo;
      const vs = fitText(v, logo ? cw - 84 : cw - 36, [52, 44, 36, 30, 26], 1);
      body += `<g class="a-cell" ${FB}><rect x="${x}" y="${y}" width="${cw}" height="104" rx="12" fill="${C.card}" stroke="${C.line}" stroke-width="2"/>`;
      body += `<text x="${x + 18}" y="${y + 34}" font-size="18" font-weight="700" fill="${C.muted}">${k}</text>`;
      if (logo) body += circleImg(sum._bestLogo, x + 40, y + 70, 22, "bl");
      body += `<text class="${(custom ? /^[+\-]?\$?[\d,.]+[KM%x]?$/.test(String(v)) : i < 2) ? "a-count" : ""}" x="${x + (logo ? 72 : 18)}" y="${y + 84}" font-size="${vs.size}" font-weight="900" fill="${col}" letter-spacing="-1">${esc(vs.lines[0])}</text></g>`;
    });
    if (custom) {
      const fx = sum._pfp ? 132 : 90;
      if (sum._pfp) body += circleImg(sum._pfp, 106, H - 42, 18, "fp");
      body += `<text x="${fx}" y="${H - 34}" font-size="22" font-weight="800" fill="${C.ink}">${esc(sum.name || "")}${sum.x ? `<tspan fill="${C.blue}" font-weight="700"> @${esc(sum.x)}</tspan>` : ""}<tspan fill="${C.muted}" font-weight="600">  ·  recap.printer.fyi/kol/${esc(sum.x || "")}</tspan></text>`;
    } else body += `<text x="90" y="${H - 34}" font-size="22" font-weight="800" fill="${C.ink}">print yours: <tspan fill="${C.blue}">recap.printer.fyi</tspan><tspan fill="${C.muted}" font-weight="600">  ·  launch a coin on printerlaunch.com</tspan></text>`;
    body += card.sceneUri ? scenePanel(card.sceneUri, { caption: custom ? card.caption || "" : CAPTION.party, rot: -2 }) : lilSvg;
  } else {
    const tw = card.sceneUri ? 580 : 680;
    const big = fitText(card.big, tw, [96, 84, 72, 60, 52]);
    let y = 150 + big.size;
    body += `<g class="a-big">${big.lines.map((l, i) => `<text class="a-line" x="88" y="${y + i * big.size * 1.02}" font-size="${big.size}" font-weight="900" fill="${C.ink}" letter-spacing="-2.5" ${FBL}>${esc(l)}</text>`).join("")}</g>`;
    y += (big.lines.length - 1) * big.size * 1.02;
    if (card.stat) {
      const sizes = big.lines.length > 1 ? [124, 110, 96, 84] : [150, 128, 110, 92];
      const st = fitText(card.stat, tw, sizes, 1);
      body += `<text class="a-stat" x="84" y="${y + 34 + st.size * 0.92}" font-size="${st.size}" font-weight="900" fill="${tone}" letter-spacing="-5" ${FBL}>${esc(st.lines[0])}</text>`;
      y += 34 + st.size * 0.92;
    }
    if (card.label) {
      const lb = fitText(card.label, tw, [30, 26, 22], 2);
      const ly = Math.min(y + 56, H - 82 - (lb.lines.length - 1) * lb.size * 1.15);
      body += `<text class="a-label" x="92" y="${ly}" font-size="${lb.size}" font-weight="650" fill="${C.muted}">${lb.lines.map((l, i) => `<tspan x="92" dy="${i ? lb.size * 1.15 : 0}">${esc(l)}</tspan>`).join("")}</text>`;
    }
    const fxx = sum._pfp ? 132 : 90;
    if (sum._pfp) body += circleImg(sum._pfp, 106, H - 42, 18, "fp");
    body += `<text x="${fxx}" y="${H - 34}" font-size="22" font-weight="800" fill="${C.ink}">${esc(sum.name || short(sum.address))}${sum.x ? `<tspan fill="${C.blue}" font-weight="700"> @${esc(sum.x)}</tspan>` : ""}<tspan fill="${C.muted}" font-weight="600">  ·  recap.printer.fyi</tspan></text>`;
    if (card.kind === "cover" && sum._pfp) {
      body += `<g class="a-pfp" ${FB}>${circleImg(sum._pfp, 150, 470, 62, "cp")}</g>`;
      body += `<g class="a-who"><text x="232" y="462" font-size="34" font-weight="850" fill="${C.ink}">${esc(sum.username || sum.name || "")}</text>`;
      if (sum.followers) body += `<text x="232" y="500" font-size="24" font-weight="600" fill="${C.muted}">${Number(sum.followers).toLocaleString("en-US")} followers on pump.fun</text>`;
      body += `</g>`;
    }
    body += card.sceneUri ? scenePanel(card.sceneUri, { caption: card.kind === "twin" ? "" : CAPTION[card._scene] || "", rot: card.kind === "bag" || card.kind === "worst" ? -2 : 2 }) : lilSvg;
    if (card.kind === "best" || card.kind === "bag" || card.kind === "worst") body += card.sceneUri ? coinBadge(card.logoUri, card.symbol, 724, 142, 48, card.kind === "best" ? C.gold : C.bad, "lg") : coinBadge(card.logoUri, card.symbol, 830, 214, 52, card.kind === "best" ? C.gold : C.bad, "lg");
    if (card.kind === "twin") {
      const you = sum._pfp ? circleImg(sum._pfp, 0, 0, 40, "ty") : `<circle r="40" fill="${C.ink}"/><text y="9" text-anchor="middle" font-size="24" font-weight="900" fill="#fff">you</text>`;
      const [ax, bx, ty] = card.sceneUri ? [840, 1000, 560] : [830, 925, 205];
      body += `<g class="a-twin-a" ${FB}><g transform="translate(${ax} ${ty})">${you}</g></g>`;
      body += `<g class="a-twin-b" ${FB}><g transform="translate(${bx} ${ty})">${card.twinUri ? circleImg(card.twinUri, 0, 0, 40, "tk") : `<circle r="40" fill="${C.blue}"/>`}</g></g>`;
      body += `<g class="a-twin-eq" ${FB}><circle cx="${(ax + bx) / 2}" cy="${ty}" r="17" fill="${C.gold}" stroke="#fff" stroke-width="3"/><text x="${(ax + bx) / 2}" y="${ty + 7}" text-anchor="middle" font-size="20" font-weight="900" fill="${C.ink}">=</text></g>`;
    }
    if (card.kind !== "final" && !card.sceneUri) body += `<g class="a-brrr" fill="${C.gold}" font-weight="900" font-size="26"><text class="a-b1" x="${W - 420}" y="300" transform="rotate(-10 ${W - 420} 300)">brrr</text><text class="a-b2" x="${W - 110}" y="250" transform="rotate(8 ${W - 110} 250)">brrr</text></g>`;
  }
  if (card.kind !== "coins" && card.kind !== "speed" && card.kind !== "clip") body += `<g class="fx-front">${fx}</g>`;
  body += `<text x="${W - 70}" y="${H - 34}" text-anchor="end" font-size="16" font-weight="600" fill="${C.muted}">Data by Coingecko API${card.kind === "coin" || card.kind === "cover" ? " · pump.fun" : ""}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="card k-${card.kind}">${head}${body}</svg>`;
}

const svgUrl = (svg) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
async function svgToPng(svg, scale = 2) {
  const img = new Image();
  img.src = svgUrl(svg);
  await img.decode();
  await new Promise((r) => setTimeout(r, 30)); // let the embedded font settle
  const c = document.createElement("canvas");
  c.width = W * scale; c.height = H * scale;
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, "image/png"));
}

// ---------- the choreography: every card has its own ----------
const EASE = { out: "cubic-bezier(.16,1,.3,1)", back: "cubic-bezier(.34,1.56,.64,1)", in: "cubic-bezier(.5,0,.75,0)" };
function countUp(el, ms, delay) {
  const final = el.textContent;
  const m = final.match(/^([+\-]?\$?)([\d,]*\.?\d+)([KM%]?)(.*)$/);
  if (!m) return;
  const [, pre, num, unit, rest] = m;
  const target = parseFloat(num.replace(/,/g, ""));
  const dec = (num.split(".")[1] || "").length;
  const commas = num.includes(",");
  const t0 = performance.now() + delay;
  const fmt = (v) => pre + (commas ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec)) + unit + rest;
  el.textContent = fmt(0);
  const tick = (now) => {
    const p = Math.min(1, Math.max(0, (now - t0) / ms));
    const e = 1 - Math.pow(1 - p, 4);
    el.textContent = p >= 1 ? final : fmt(target * e);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function playCard(svg, card) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const q = (s) => svg.querySelector(s), qa = (s) => [...svg.querySelectorAll(s)];
  const A = (el, kf, o) => el && el.animate(kf, { fill: "backwards", ...o });
  let t = 80;
  // stamp slams down, the paper shivers
  A(q(".a-stamp"), [{ opacity: 0, transform: "scale(2.4) rotate(-14deg)" }, { opacity: 1, transform: "scale(.92) rotate(2deg)", offset: 0.7 }, { opacity: 1, transform: "scale(1) rotate(0)" }], { duration: 420, delay: t, easing: EASE.in });
  A(svg, [{ transform: "translateY(0)" }, { transform: "translateY(4px)" }, { transform: "translateY(0)" }], { duration: 180, delay: t + 300, easing: "ease-out", fill: "none" });
  A(q(".a-kind"), [{ opacity: 0, clipPath: "inset(0 100% 0 0)" }, { opacity: 1, clipPath: "inset(0 0 0 0)" }], { duration: 380, delay: t + 120, easing: EASE.out });
  t += 260;
  qa(".a-line").forEach((el, i) => A(el, [{ opacity: 0, transform: "translateY(38px) skewY(4deg)" }, { opacity: 1, transform: "none" }], { duration: 560, delay: t + i * 110, easing: EASE.out }));
  t += 220 + qa(".a-line").length * 110;
  const stat = q(".a-stat");
  if (stat) {
    A(stat, [{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "scale(1.06)", offset: 0.75 }, { opacity: 1, transform: "scale(1)" }], { duration: 950, delay: t, easing: EASE.out });
    countUp(stat, 900, t);
  }
  A(q(".a-label"), [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: t + 650, easing: EASE.out });
  // Lil Printer: comes up, hops when the number lands, then keeps printing
  const lil = q(".a-lil");
  A(lil, [{ opacity: 0, transform: "translateY(40px) scale(.9)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: 120, easing: EASE.back });
  lil?.animate([{ transform: "none" }, { transform: "translateY(-16px) rotate(-3deg)" }, { transform: "none" }], { duration: 420, delay: t + 900, easing: "ease-out" });
  lil?.animate([{ transform: "translateY(0)" }, { transform: "translateY(-4px)" }], { duration: 900, delay: t + 1400, iterations: Infinity, direction: "alternate", easing: "ease-in-out" });
  qa(".a-brrr text").forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "translateY(-6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 700, delay: t + 900 + i * 160, fill: "backwards", easing: EASE.out }));
  // the photo slides in, tape lands, the scene slowly zooms out and keeps swaying
  const scene = q(".a-scene");
  if (scene) {
    A(scene, [{ opacity: 0, transform: "translate(140px, 30px) rotate(12deg) scale(.9)" }, { opacity: 1, transform: "translate(-8px, 0) rotate(-1.5deg) scale(1.02)", offset: 0.7 }, { opacity: 1, transform: "none" }], { duration: 900, delay: 160, easing: EASE.out });
    q(".a-scene-img")?.animate([{ transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 2600, delay: 160, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" });
    svg.querySelectorAll(".a-tape").forEach((el, i) => A(el, [{ opacity: 0, transform: "translateY(-30px) scale(1.4)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 900 + i * 140, easing: EASE.back }));
    scene.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(.8deg)" }], { duration: 2200, delay: 2400, iterations: Infinity, direction: "alternate", easing: "ease-in-out" });
  }
  // coin logo pops, its ring spins once
  const logo = q(".a-logo");
  A(logo, [{ opacity: 0, transform: "scale(0) rotate(-40deg)" }, { opacity: 1, transform: "scale(1.15) rotate(6deg)", offset: 0.7 }, { opacity: 1, transform: "none" }], { duration: 620, delay: t - 200, easing: EASE.out });
  q(".a-ring")?.animate([{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }], { duration: 1400, delay: t - 200, easing: EASE.out });
  const fxs = { bill: qa(".fx-bill"), puff: qa(".fx-puff"), coin: qa(".fx-coin"), drop: qa(".fx-drop"), line: qa(".fx-line"), conf: qa(".fx-confetti") };
  // up big: dollar bills fly out of Lil Printer
  fxs.bill.forEach((el, i) => el.animate([
    { opacity: 0, transform: "translate(0,0) rotate(0) scale(.4)" },
    { opacity: 1, transform: `translate(${el.dataset.dx * 0.6}px,${el.dataset.dy * 0.8}px) rotate(${el.dataset.rot / 2}deg) scale(1)`, offset: 0.45 },
    { opacity: 0, transform: `translate(${el.dataset.dx}px,${+el.dataset.dy + 260}px) rotate(${el.dataset.rot}deg) scale(.9)` },
  ], { duration: 1800, delay: t + 600 + i * 90, easing: "cubic-bezier(.2,.7,.4,1)" }));
  // down bad: the printer jams and smokes
  if (fxs.puff.length) {
    lil?.animate([{ transform: "translateX(0)" }, { transform: "translateX(-5px) rotate(-2deg)" }, { transform: "translateX(5px) rotate(2deg)" }, { transform: "translateX(0)" }], { duration: 120, delay: t + 700, iterations: 6 });
    fxs.puff.forEach((el, i) => el.animate([{ opacity: 0, transform: "scale(.3) translateY(0)" }, { opacity: 0.75, transform: "scale(1) translateY(-20px)", offset: 0.3 }, { opacity: 0, transform: "scale(1.8) translateY(-70px)" }], { duration: 1500, delay: t + 700 + i * 120, easing: "ease-out" }));
  }
  // bro wyd: it rains coins
  fxs.coin.forEach((el) => el.animate([{ opacity: 1, transform: "translateY(0) rotate(0)" }, { opacity: 1, transform: `translateY(${H + 60}px) rotate(540deg)` }], { duration: 1500, delay: t + +el.dataset.delay, easing: EASE.in }));
  // free coins drop into Lil Printer
  fxs.drop.forEach((el) => el.animate([{ opacity: 1, transform: "translateY(0) scale(1)" }, { opacity: 1, transform: "translateY(320px) scale(1)", offset: 0.8 }, { opacity: 0, transform: "translateY(340px) scale(.2)" }], { duration: 900, delay: t + 300 + +el.dataset.delay, easing: EASE.in }));
  // speed: lines whoosh across
  fxs.line.forEach((el, i) => el.animate([{ opacity: 0, transform: "translateX(-300px) scaleX(.2)" }, { opacity: 0.9, transform: "translateX(400px) scaleX(1)", offset: 0.5 }, { opacity: 0, transform: "translateX(1100px) scaleX(.3)" }], { duration: 700, delay: t - 300 + i * 70, easing: "ease-in" }));
  // final and cover: paper confetti
  fxs.conf.forEach((el) => el.animate([{ opacity: 1, transform: "translate(0,0) rotate(0)" }, { opacity: 1, transform: `translate(${el.dataset.dx}px,${H * 0.75}px) rotate(${el.dataset.rot}deg)`, offset: 0.85 }, { opacity: 0, transform: `translate(${el.dataset.dx}px,${H + 40}px) rotate(${el.dataset.rot}deg)` }], { duration: 2000, delay: (card.kind === "final" ? t : 200) + +el.dataset.delay, easing: "cubic-bezier(.3,.6,.5,1)" }));
  // cover: the face drops in with a bounce
  A(q(".a-pfp"), [{ opacity: 0, transform: "translateY(-120px) scale(.6)" }, { opacity: 1, transform: "translateY(10px) scale(1.05)", offset: 0.7 }, { opacity: 1, transform: "none" }], { duration: 700, delay: t - 100, easing: EASE.out });
  A(q(".a-who"), [{ opacity: 0, transform: "translateX(-20px)" }, { opacity: 1, transform: "none" }], { duration: 500, delay: t + 300, easing: EASE.out });
  // twin: two faces slide together, then the = sign pops
  A(q(".a-twin-a"), [{ opacity: 0, transform: "translateX(-140px)" }, { opacity: 1, transform: "translateX(12px)", offset: 0.8 }, { opacity: 1, transform: "none" }], { duration: 700, delay: t - 150, easing: EASE.out });
  A(q(".a-twin-b"), [{ opacity: 0, transform: "translateX(140px)" }, { opacity: 1, transform: "translateX(-12px)", offset: 0.8 }, { opacity: 1, transform: "none" }], { duration: 700, delay: t - 150, easing: EASE.out });
  A(q(".a-twin-eq"), [{ opacity: 0, transform: "scale(0)" }, { opacity: 1, transform: "scale(1.3)", offset: 0.7 }, { opacity: 1, transform: "scale(1)" }], { duration: 420, delay: t + 500, easing: EASE.back });
  // final: the four boxes flip in, numbers count
  qa(".a-cell").forEach((el, i) => A(el, [{ opacity: 0, transform: "perspective(600px) rotateX(80deg)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: t - 200 + i * 130, easing: EASE.out }));
  qa(".a-count").forEach((el, i) => countUp(el, 800, t - 100 + i * 130));
  // coin: the price line draws to the peak and down to now, then the KOLs pop in by buy order
  const sp = q(".a-spark");
  if (sp) {
    sp.animate([{ strokeDasharray: "0 1" }, { strokeDasharray: "1 0" }], { duration: 1300, delay: t - 300, easing: "cubic-bezier(.45,0,.55,1)", fill: "backwards" });
    A(q(".a-chart"), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: t - 400 });
    A(q(".a-peak"), [{ opacity: 0, transform: "scale(0)" }, { opacity: 1, transform: "scale(1.8)", offset: 0.6 }, { opacity: 1, transform: "scale(1)" }], { duration: 500, delay: t + 300, easing: EASE.back });
    A(q(".a-now"), [{ opacity: 0, transform: "translateY(-30px)" }, { opacity: 1, transform: "none" }], { duration: 500, delay: t + 900, easing: "cubic-bezier(.5,0,.5,1.6)" });
  }
  qa(".a-face").forEach((el, i) => A(el, [{ opacity: 0, transform: "translateY(30px) scale(.4)" }, { opacity: 1, transform: "translateY(-6px) scale(1.1)", offset: 0.7 }, { opacity: 1, transform: "none" }], { duration: 480, delay: t + 300 + i * 140, easing: EASE.out }));
  qa(".a-tag").forEach((el, i) => A(el, [{ opacity: 0, transform: "scale(.2)" }, { opacity: 1, transform: "scale(1)" }], { duration: 360, delay: t + 600 + qa(".a-face").length * 140 + i * 160, easing: EASE.back }));
}

// ---------- state ----------
let KOLS = [];
let current = null; // { summary, cards, i, holder }
const toast = (t) => { const el = $("[data-rtoast]"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 1800); };

// ---------- the press: Lil Printer prints one sheet at a time ----------
async function printSheet() {
  if (!current) return;
  const press = $("[data-press]"), feed = $("[data-feed]"), machine = $(".machine");
  const card = current.cards[current.i];
  const svgText = cardSvg(card, current.summary, { holder: current.holder });
  const sheet = document.createElement("div");
  sheet.className = "sheet";
  sheet.setAttribute("role", "img");
  sheet.setAttribute("aria-label", `${card.big} ${card.stat || ""} ${card.label || ""}`.trim());
  sheet.innerHTML = svgText;
  sheet.dataset.i = current.i;
  const prev = feed.querySelector(".sheet");
  if (prev) {
    const thumb = new Image();
    thumb.src = svgUrl(prev._svg);
    thumb.alt = prev.getAttribute("aria-label");
    thumb.dataset.i = prev.dataset.i;
    thumb.onclick = () => { current.i = +thumb.dataset.i; feed.replaceChildren(); printSheet(); };
    $("[data-pile]").append(thumb);
    prev.remove();
  }
  sheet._svg = svgText;
  feed.append(sheet);
  const svg = sheet.querySelector("svg");
  svg.removeAttribute("width"); svg.removeAttribute("height");
  sheet.onclick = () => playCard(svg, card); // tap the sheet to replay it
  machine.classList.add("busy");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frames = [];
  for (let k = 0; k <= 14; k++) frames.push({ transform: `translate(${k < 14 ? (k % 2 ? 1.5 : -1.5) : 0}px, ${(-100 + (k / 14) * 100).toFixed(1)}%)`, offset: k / 14 });
  const feedAnim = sheet.animate(frames, { duration: reduce ? 1 : 1100, easing: "linear", fill: "both" });
  setTimeout(() => playCard(svg, card), reduce ? 0 : 650); // the card comes alive while it is still coming out
  await feedAnim.finished;
  machine.classList.remove("busy");
  await sheet.animate([{ transform: "translateY(0)" }, { transform: "translateY(6px) rotate(-.5deg)" }, { transform: "translateY(0)" }], { duration: reduce ? 1 : 260, easing: "ease-out" }).finished;
  $("[data-count]").textContent = `sheet ${current.i + 1} of ${current.cards.length}`;
  $("[data-next]").textContent = current.i + 1 < current.cards.length ? "Print next sheet" : "Print again";
  setTimeout(() => (press.dataset.ready = "1"), reduce ? 0 : 2600);
}

async function openPress(recap, title) {
  current = { summary: recap.summary, cards: recap.cards, i: 0, holder: !!recap.summary.printerHolder, url: recap.url };
  $("[data-press]").removeAttribute("data-ready");
  recap.summary._pfp = await pfpUri(recap.summary.pfp);
  recap.summary._bestLogo = recap.summary.bestToken?.logo ? await imgUri(recap.summary.bestToken.logo) : null;
  for (const c of recap.cards) {
    for (const f of c.faces || []) f.uri = f.uri || (await pfpUri(f.pfp));
    if (c.logo && !c.logoUri) c.logoUri = await imgUri(c.logo);
    if (c.kind === "twin" && recap.summary.twin) c.twinUri = await pfpUri(kolBy(recap.summary.twin.name).pfp);
    c._scene = sceneFor(c, recap.summary);
    c.sceneUri = c.sceneUri || (await sceneUri(c._scene));
  }
  const press = $("[data-press]");
  press.hidden = false;
  $("[data-press-title]").textContent = title;
  $("[data-feed]").replaceChildren();
  $("[data-pile]").replaceChildren();
  $("[data-receipts]")?.remove();
  if (!recap.url?.startsWith("/coin/")) $("[data-desk]").hidden = true;
  let wc = $("[data-wallet-comments]");
  if (!wc) { wc = document.createElement("div"); wc.dataset.walletComments = ""; $("[data-press]").append(wc); }
  if (recap.url?.startsWith("/coin/")) wc.replaceChildren();
  else mountComments(wc, "wallet:" + recap.summary.address, { title: `Comments on ${recap.summary.name || "this wallet"}` });
  press.scrollIntoView({ behavior: "smooth", block: "start" });
  if (!/^\/(recap|coin)\//.test(location.pathname)) window.__pressFrom = location.pathname;
  history.replaceState(null, "", recap.url || "/recap/" + recap.summary.address);
  printSheet();
}

function nextSheet() {
  if (!current) return;
  current.i = (current.i + 1) % current.cards.length;
  if (current.i === 0) $("[data-pile]").replaceChildren();
  printSheet();
}

function shareText(card, s) {
  const tail = (s.x && card.kind !== "coin" && card.kind !== "final" ? ` @${s.x}` : "") + "\n\nprint yours:";
  switch (card.kind) {
    case "pnl": return (card.tone === "down" ? `printer jammed. ${card.stat} this year` : `money printer go brrr ${card.stat}`) + tail;
    case "coins": return `${card.stat} coins this year. bro wyd` + tail;
    case "bag": return `brrr plz hold. ${card.label}` + tail;
    case "worst": return `brrr y u sell. ${card.label}` + tail;
    case "speed": return `${card.big} brrr.` + tail;
    case "clip": return `one clip: ${card.stat} out of $${card.symbol} in a single sell` + tail;
    case "twin": return `apparently i trade like ${s.twin?.name} (${card.stat} match)` + tail;
    case "free": return `devs sent me ${card.stat} coins for free this year` + tail;
    case "coin": return `${card.big}. ${card.stat} ${card.label}. ${(card.faces || []).filter((f) => f.x).map((f) => "@" + f.x).slice(0, 6).join(" ")}` + tail;
    default: return (s.x ? `@${s.x}'s 2026, printed by Lil Printer. idek what to say` : `my 2026, printed by Lil Printer. idek what to say`) + tail;
  }
}
const recapUrl = () => `https://recap.printer.fyi${current.url || "/recap/" + current.summary.address}`;

// Copy the card as an image, ready to paste into an X post or a DM
async function copyImage() {
  if (!current) return;
  const card = current.cards[current.i];
  try {
    const blob = svgToPng(cardSvg(card, current.summary, { holder: current.holder }));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    toast("Image copied. Paste it in your post.");
  } catch {
    toast("This browser blocked copying images. Use Save PNG.");
  }
}

async function savePng() {
  if (!current) return;
  const card = current.cards[current.i];
  const blob = await svgToPng(cardSvg(card, current.summary, { holder: current.holder }));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `printer-recap-${(current.summary.name || short(current.summary.address)).replace(/\W+/g, "")}-${card.kind}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("Saved");
}
async function share() {
  if (!current) return;
  const card = current.cards[current.i];
  const text = shareText(card, current.summary);
  const blob = await svgToPng(cardSvg(card, current.summary, { holder: current.holder }));
  const file = new File([blob], "printer-recap.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: text + " " + recapUrl() }); return; } catch { /* fall through to X */ }
  }
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(recapUrl())}`, "_blank", "noopener");
}

// ---------- your wallet ----------
async function printWallet(addr) {
  addr = addr.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) return toast("That does not look like a Solana wallet");
  const kol = KOLS.find((k) => k.summary.address === addr);
  if (kol) return openPress(kol, `Printing ${kol.summary.name}`);
  toast("Lil Printer is reading the chain...");
  try {
    const res = await fetch(`/api/recap/${addr}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
    const r = await res.json();
    openPress(r, "Printing your recap");
  } catch (e) {
    toast("Could not print that wallet yet: " + e.message);
  }
}

// ---------- KOL board ----------
// Period filter for the stats that have timestamps (Sold after the KOL bought)
const PERIODS = [
  { id: "24h", label: "24h", ms: 864e5 },
  { id: "7d", label: "7 days", ms: 7 * 864e5 },
  { id: "30d", label: "30 days", ms: 30 * 864e5 },
  { id: "2026", label: "All of 2026", since: Date.parse("2026-01-01T00:00:00Z") },
];
let period = PERIODS[3];
const inPeriod = (iso) => { const t = Date.parse(iso); return period.since ? t >= period.since : t >= Date.now() - period.ms; };
function extractedIn(s) {
  const ev = s.extracted?.events || [];
  const v = ev.filter(([at]) => inPeriod(at)).reduce((a, [, u]) => a + u, 0);
  return v || null;
}
function dataSpan() {
  const all = KOLS.flatMap((r) => (r.summary.extracted?.events || []).map(([at]) => at)).sort();
  return all.length ? `${new Date(all[0]).toLocaleDateString(undefined, { month: "short", day: "numeric" })} to ${new Date(all.at(-1)).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "";
}

// The fun stats. value() returns null when there is nothing to rank; low = smaller is better.
const firstOutBy = (name) => COINS?.summary.firstOut.find((x) => x.name === name)?.n || 0;
const METRICS = [
  { id: "profit", label: "Most profit", value: (s) => s.realized, show: (v) => (v >= 0 ? "+" : "") + usd(v), unit: "realized profit, all time", note: "Realized profit on CoinGecko, all time." },
  { id: "extracted", label: "Sold after the KOL bought", periods: true, value: (s) => extractedIn(s), show: (v) => usd(v), unit: "likely linked wallets sold within 30 min after the KOL's wallet bought", tone: "down", note: "Kolscan shows the main wallet buying. This adds up what wallets likely linked to the KOL (each an estimate with a % and its transactions) sold within 30 minutes after that buy, on the same coins." },
  { id: "side", label: "Most linked wallets", value: (s) => s.linked.length || null, show: (v) => String(v), unit: "likely linked wallets", tone: "down", note: "Wallets that moved SOL or USDC both ways with the KOL, plus hidden wallets that trade like them (link score 50%+)." },
  { id: "firstout", label: "Sold first most", value: (s) => firstOutBy(s.name) || null, show: (v) => v + "x", unit: "sold a shared coin first while other KOLs still bought", tone: "down", note: "From the KOL coins this week: how often this KOL was first to sell and at least one other KOL bought after." },
  { id: "clip", label: "Biggest one clip", value: (s) => s.clip?.usd || null, show: (v) => usd(v), unit: "out of one coin in a single sell", note: "The largest single sell of a memecoin in one transaction, from the trades we read. Click through to the coin and the transaction." },
  { id: "coins", label: "Most coins", value: (s) => s.tokens, show: (v) => v.toLocaleString("en-US"), unit: "different coins traded", note: "Different coins this wallet has traded on CoinGecko's record." },
  { id: "free", label: "Most free coins", value: (s) => s.freebies || null, show: (v) => String(v), unit: "coins devs sent in, unasked", note: "Coins sent into the wallet that it never bought, in the transfers we read." },
  { id: "bag", label: "Biggest bag held", value: (s) => (s.bag?.usd < 0 ? -s.bag.usd : null), show: (v) => "-" + usd(v), unit: "still down on one coin", tone: "down", note: "The largest unrealized loss on a single coin the wallet still holds." },
  { id: "followers", label: "Most followers", value: (s) => s.followers || null, show: (v) => (v / 1000).toFixed(0) + "K", unit: "followers on pump.fun", note: "Followers on the KOL's pump.fun profile." },
];
let metric = METRICS[0];

function renderFilters() {
  $("[data-filters]").replaceChildren(...METRICS.map((m) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "fchip"; b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(m === metric));
    b.textContent = m.label;
    b.onclick = () => { metric = m; renderFilters(); renderBoard(); };
    return b;
  }));
  const per = $("[data-periods]");
  per.hidden = !metric.periods;
  if (metric.periods) {
    per.replaceChildren(...PERIODS.map((p) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pchip"; b.setAttribute("aria-pressed", String(p === period));
      b.textContent = p.label;
      b.onclick = () => { period = p; renderFilters(); renderBoard(); };
      return b;
    }));
  }
  $("[data-filter-note]").textContent = metric.note + (metric.periods && dataSpan() ? ` Trades read so far: ${dataSpan()}.` : "");
}

function renderBoard() {
  const val = (r) => metric.value(r.summary);
  const sorted = [...KOLS].sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    return metric.low ? va - vb : vb - va;
  });
  $("[data-board]").replaceChildren(...sorted.map((r, i) => {
    const s = r.summary;
    const b = document.createElement("button");
    b.className = "kol";
    b.type = "button";
    b.dataset.metric = metric.id;
    const none = val(r) === null || val(r) === undefined;
    if (none) b.classList.add("dim");
    const prefs = [["clip", "coins"], ["bag", "free"], ["coins", "clip"], ["free", "bag"], ["twin", "coins"]][i % 5];
    const line = prefs.map((k) => r.cards.find((c) => c.kind === k)).find(Boolean) || r.cards.find((c) => c.kind === "coins");
    b.innerHTML = `<span class="rank">${none ? "" : i + 1}</span><div class="who">${s.pfp ? `<img src="${s.pfp}" alt="" width="40" height="40">` : ""}<div><div class="nm">${esc(s.name)}</div>${s.x ? `<div class="hx">@${esc(s.x)}${s.followers ? ` · ${(s.followers / 1000).toFixed(0)}K` : ""}</div>` : ""}</div></div>
      ${(() => { const v = val(r); const none = v === null || v === undefined; const down = metric.tone === "down" || (metric.id === "profit" && v < 0); return `<div class="pnl ${down && !none ? "down" : ""} ${none ? "none" : ""}">${none ? "none seen" : metric.show(v)}</div><div class="unit">${esc(metric.unit)}</div>`; })()}
      <div class="meta"><span>${s.tokens.toLocaleString("en-US")} coins</span><span>${s.linked.length} likely linked wallet${s.linked.length === 1 ? "" : "s"}</span>${s.twin ? `<span>twin: ${esc(s.twin.name)}</span>` : ""}</div>
      ${line ? `<div class="line">${esc(line.big)} ${esc(line.stat || "")}</div>` : ""}`;
    b.onclick = () => openPress(r, `Printing ${s.name}`);
    return b;
  }));
  const byProfit = [...KOLS].sort((a, b) => b.summary.realized - a.summary.realized);
  $("[data-chips]").replaceChildren(...byProfit.slice(0, 6).map((r) => {
    const c = document.createElement("button");
    c.type = "button"; c.className = "kchip"; c.textContent = r.summary.name;
    c.onclick = () => openPress(r, `Printing ${r.summary.name}`);
    return c;
  }));
}

// ---------- the KOL coins ----------
let COINS = null;
const kolBy = (name) => KOLS.find((k) => k.summary.name === name)?.summary || {};
const pct = (v) => (v === null || v === undefined ? "?" : (v > 0 ? "+" : "") + Math.round(v * 100) + "%");
const ago = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function coinRecap(c) {
  const faces = c.kols.map((k) => {
    const s = kolBy(k.name);
    const tag = c.firstOut && k.name === c.firstOut.name ? "first out" : c.firstIn && k.name === c.firstIn.name ? "first in" : "";
    return { name: k.name, pfp: s.pfp, x: s.x, tag };
  });
  const down = c.fromPeak !== null && c.fromPeak < 0;
  const order = [c.firstIn && `first in: ${c.firstIn.name}`, c.firstOut && `first out: ${c.firstOut.name}`].filter(Boolean).join(" · ");
  const cards = [{
    kind: "coin",
    symbol: c.symbol, coinName: c.name, logo: c.image, spark: c.spark,
    tone: down ? "down" : "up",
    big: `${c.kolCount} KOLs aped $${c.symbol}`,
    stat: pct(c.fromPeak),
    label: `from the peak. ${order}`,
    faces,
  }];
  if (c.boughtAfterFirstOut.length) cards.push({
    kind: "coin",
    symbol: c.symbol, coinName: c.name, logo: c.image, spark: c.spark,
    tone: "down",
    big: `${c.firstOut.name} was selling $${c.symbol}`,
    stat: `${c.boughtAfterFirstOut.length} KOL${c.boughtAfterFirstOut.length > 1 ? "s" : ""}`,
    label: `still bought after that: ${c.boughtAfterFirstOut.join(", ")}`,
    faces: faces.filter((f) => f.name === c.firstOut.name || c.boughtAfterFirstOut.includes(f.name)),
  });
  return { summary: { name: "$" + c.symbol, address: c.address }, cards, url: "/coin/" + c.address };
}

function renderCoins() {
  if (!COINS) return;
  const s = COINS.summary;
  $("[data-coin-hero]").innerHTML = `
    <div class="big-stat"><b>${s.coins}</b><span>pump.fun coins 2+ top KOLs traded this week</span></div>
    <div class="big-stat red"><b>${s.down90}</b><span>of them are down 90%+ from the peak or nearly out of money</span></div>
    <div class="big-stat red"><b>${pct(s.medianFromPeak)}</b><span>the typical one, from its peak</span></div>`;
  $("[data-coin-grid]").replaceChildren(...COINS.coins.map((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "coin";
    const faces = c.kols.slice(0, 8).map((k) => { const p = kolBy(k.name).pfp; return p ? `<img class="face" src="${p}" alt="${esc(k.name)}" title="${esc(k.name)}">` : ""; }).join("");
    b.innerHTML = `${c.dead ? '<span class="rip">RIP</span>' : ""}
      <div class="top-row">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<div><div class="sym">$${esc(c.symbol)}</div><div class="nm2">${esc(c.name)}</div></div></div>
      <div class="dd ${c.fromPeak !== null && c.fromPeak > -0.5 ? "ok" : ""}">${pct(c.fromPeak)} <small>from peak</small></div>
      <div class="stack">${faces}</div>
      <div class="order">${c.kolCount} KOLs · first in <b>${esc(c.firstIn?.name || "?")}</b>${c.firstOut ? ` · first out <b>${esc(c.firstOut.name)}</b>` : ""}</div>`;
    b.onclick = async () => { await openPress(coinRecap(c), `Printing $${c.symbol}`); openDesk(c.address, { kolBy }); };
    return b;
  }));
  const fo = s.firstOut.slice(0, 6);
  $("[data-first-out]").innerHTML = `<h3>First out, while others were still buying</h3>
    <p>How often a KOL was the first to sell a shared coin and at least one other KOL bought it after that. From the trades we read this week.</p>
    ${fo.map((r) => { const k = kolBy(r.name); return `<div class="fo-row">${k.pfp ? `<img class="face" src="${k.pfp}" alt="">` : ""}<div><b>${esc(r.name)}</b>${k.x ? ` <span class="hx">@${esc(k.x)}</span>` : ""}</div><span class="n">${r.n}x</span></div>`; }).join("")}`;
}

function showReceipts(c) {
  let el = $("[data-receipts]");
  if (!el) {
    el = document.createElement("div");
    el.className = "receipts";
    el.dataset.receipts = "";
    $("[data-press]").append(el);
  }
  const tx = (h, t) => (h ? `<a href="https://solscan.io/tx/${h}" target="_blank" rel="noopener">${t}</a>` : "");
  el.innerHTML = `<table><thead><tr><th>KOL</th><th>First buy</th><th>Bought</th><th>First sell</th><th>Sold</th><th>Net in the trades we read</th></tr></thead><tbody>
    ${c.kols.map((k) => `<tr><td><b>${esc(k.name)}</b></td><td>${tx(k.firstBuyTx, ago(k.firstBuy))}</td><td>${usd(k.buyUsd)}</td><td>${k.firstSell ? tx(k.firstSellTx, ago(k.firstSell)) : "still holding or not seen"}</td><td>${usd(k.sellUsd)}</td><td class="${k.net < 0 ? "neg" : "pos"}">${k.net >= 0 ? "+" : ""}${usd(k.net)}</td></tr>`).join("")}
  </tbody></table>
  <p class="fine" style="margin-top:6px">$${esc(c.symbol)} now ${c.price ? "$" + c.price.toPrecision(3) : "?"}, peak ${c.peak ? "$" + c.peak.toPrecision(3) : "?"} (${c.peakAt ? ago(c.peakAt) : "?"}), money in the pool $${Math.round(c.liquidity).toLocaleString("en-US")}. <a href="https://solscan.io/token/${c.address}" target="_blank" rel="noopener">Token</a></p>`;
}

// ---------- bubble map (small force layout on a canvas) ----------
function bubbleMap(graph) {
  const cv = $("[data-map]"), ctx = cv.getContext("2d");
  const dpr = Math.min(2, devicePixelRatio || 1);
  let w = 0, h = 0;
  const nodes = graph.nodes.map((n) => ({ ...n, x: 0, y: 0, vx: 0, vy: 0 }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = graph.links.filter((l) => byId.has(l.source) && byId.has(l.target)).map((l) => ({ ...l, s: byId.get(l.source), t: byId.get(l.target) }));
  for (const n of nodes) {
    if (n.pfp) { n.img = new Image(); n.img.src = n.pfp; }
    n.r = n.kind === "kol" ? 16 + 7 * Math.log10(Math.max(1, (n.realized || 0) / 1e4)) : n.kind === "bridge" ? 10 : 7;
    const a = Math.random() * Math.PI * 2;
    n.x = Math.cos(a) * 200; n.y = Math.sin(a) * 160;
  }
  let view = { x: 0, y: 0, k: 1 }, hover = null, picked = null, drag = null, heat = 1;
  function size() {
    const r = cv.getBoundingClientRect();
    w = r.width; h = r.height;
    cv.width = w * dpr; cv.height = h * dpr;
  }
  function tick() {
    if (heat < 0.002) return;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy || 1;
      const min = (a.r + b.r + 14) ** 2;
      const f = (d2 < min ? 900 : 360) / d2 * heat;
      const d = Math.sqrt(d2);
      dx /= d; dy /= d;
      a.vx -= dx * f * 6; a.vy -= dy * f * 6; b.vx += dx * f * 6; b.vy += dy * f * 6;
    }
    for (const l of links) {
      const dx = l.t.x - l.s.x, dy = l.t.y - l.s.y, d = Math.hypot(dx, dy) || 1;
      const want = l.t.kind === "kol" ? 160 : 70 + l.s.r;
      const f = (d - want) * 0.02 * heat;
      l.s.vx += dx / d * f; l.s.vy += dy / d * f; l.t.vx -= dx / d * f; l.t.vy -= dy / d * f;
    }
    for (const n of nodes) {
      if (n === drag) continue;
      n.vx -= n.x * 0.004 * heat; n.vy -= n.y * 0.005 * heat;
      n.x += n.vx; n.y += n.vy; n.vx *= 0.82; n.vy *= 0.82;
    }
    heat *= 0.992;
  }
  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2 + view.x, h / 2 + view.y);
    ctx.scale(view.k, view.k);
    const focus = picked || hover;
    const near = new Set();
    if (focus) { near.add(focus); for (const l of links) if (l.s === focus || l.t === focus) { near.add(l.s); near.add(l.t); } }
    for (const l of links) {
      const on = !focus || (near.has(l.s) && near.has(l.t));
      ctx.strokeStyle = on ? (l.t.kind === "bridge" ? "#1d2327" : "#c79a2f") : "#e6dece";
      ctx.globalAlpha = on ? 0.75 : 0.5;
      ctx.lineWidth = Math.min(8, 1 + Math.log2(l.n + 1));
      if (l.hidden) ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(l.s.x, l.s.y); ctx.lineTo(l.t.x, l.t.y); ctx.stroke();
      ctx.setLineDash([]);
      if (on && focus) { // money moving: dots along the line
        const p = (t / 1400 + (l.n % 7) / 7) % 1;
        ctx.fillStyle = "#d9a93a"; ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(l.s.x + (l.t.x - l.s.x) * p, l.s.y + (l.t.y - l.s.y) * p, 3, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const n of nodes) {
      const dim = focus && !near.has(n);
      const pulse = n.kind === "kol" ? 1 + Math.sin(t / 600 + n.x) * 0.02 : 1;
      ctx.globalAlpha = dim ? 0.25 : 1;
      ctx.fillStyle = n.kind === "kol" ? "#2f4bff" : n.kind === "bridge" ? "#1d2327" : "#d9a93a";
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r * pulse, 0, 7); ctx.fill();
      if (n.img?.complete && n.img.naturalWidth) {
        ctx.save(); ctx.beginPath(); ctx.arc(n.x, n.y, n.r * pulse - 2, 0, 7); ctx.clip();
        ctx.drawImage(n.img, n.x - n.r * pulse, n.y - n.r * pulse, n.r * pulse * 2, n.r * pulse * 2);
        ctx.restore();
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r * pulse, 0, 7);
      }
      ctx.lineWidth = n === focus ? 4 : 2; ctx.strokeStyle = "#fffcf5"; ctx.stroke();
      if (n.kind === "kol") {
        ctx.fillStyle = "#1d2327"; ctx.font = "800 13px Geist, system-ui"; ctx.textAlign = "center";
        ctx.fillText(n.name, n.x, n.y + n.r + 16);
      }
    }
    ctx.globalAlpha = 1;
  }
  function loop(t) { tick(); draw(t); requestAnimationFrame(loop); }
  const toWorld = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - w / 2 - view.x) / view.k, y: (e.clientY - r.top - h / 2 - view.y) / view.k }; };
  const hit = (p) => nodes.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < n.r + 4);
  cv.addEventListener("pointermove", (e) => {
    const p = toWorld(e);
    if (drag) { drag.x = p.x; drag.y = p.y; heat = Math.max(heat, 0.3); return; }
    hover = hit(p) || null;
    cv.style.cursor = hover ? "pointer" : "grab";
  });
  cv.addEventListener("pointerdown", (e) => { const n = hit(toWorld(e)); if (n) { drag = n; cv.setPointerCapture(e.pointerId); } });
  cv.addEventListener("pointerup", (e) => { if (drag) { picked = drag; showEvidence(drag, links); } drag = null; });
  cv.addEventListener("wheel", (e) => { e.preventDefault(); view.k = Math.min(3, Math.max(0.4, view.k * (e.deltaY < 0 ? 1.1 : 0.9))); }, { passive: false });
  addEventListener("resize", size);
  size();
  for (let i = 0; i < 400; i++) tick();
  requestAnimationFrame(loop);
}

function showEvidence(n, links) {
  const el = $("[data-evidence]");
  const solscan = (s, kind = "account") => `https://solscan.io/${kind}/${s}`;
  if (n.kind === "kol") {
    const mine = links.filter((l) => l.s === n);
    const kol = KOLS.find((k) => k.summary.address === n.id);
    el.innerHTML = `<h3>${esc(n.name)}</h3><p>+${usd(n.realized || 0).replace("$-", "-$")} realized, ${(n.tokens || 0).toLocaleString("en-US")} coins. <a href="${solscan(n.id)}" target="_blank" rel="noopener">${short(n.id)}</a></p>
      <p style="margin-top:8px">${mine.length ? `${mine.length} likely linked wallet${mine.length > 1 ? "s" : ""} in the transfers we read:` : "No wallet moved money with them both ways in the transfers we read."}</p>
      <ul>${mine.map((l) => `<li><b><a href="${solscan(l.t.id)}" target="_blank" rel="noopener">${short(l.t.id)}</a></b> · ${l.n} transfers (${l.in} in, ${l.out} out)</li>`).join("")}</ul>
      ${kol ? `<p style="margin-top:12px"><button class="ghost" type="button" data-print-kol>Print ${esc(n.name)}'s recap</button></p>` : ""}`;
    const btn = el.querySelector("[data-print-kol]");
    if (btn) btn.onclick = () => openPress(kol, `Printing ${n.name}`);
    return;
  }
  const mine = links.filter((l) => l.t === n);
  const hid = mine.find((l) => l.hidden);
  if (hid) {
    el.innerHTML = `<h3>Possible hidden wallet of ${esc((n.kols || []).join(" and "))}</h3>
      <p><a href="${solscan(n.id)}" target="_blank" rel="noopener">${n.id}</a></p>
      <p style="margin-top:8px"><b style="font-size:28px;color:var(--bad)">${Math.round(hid.score * 100)}%</b> link score (an estimate from trading behaviour, not proof)</p>
      <ul>
        <li><b>${hid.sameBlocks}</b> of ${hid.shared} shared coins bought in the same block as the KOL</li>
        <li><b>${Math.round((hid.exclusivity || 0) * 100)}%</b> of the coins this wallet trades are the KOL's coins</li>
        <li>Money link: <b>${hid.funding || "none found"}</b></li>
        ${hid.txs.map((t) => `<li>Bought ${usd(t.amount)} · <a href="${solscan(t.tx, "tx")}" target="_blank" rel="noopener">its tx</a> · <a href="${solscan(t.kolTx, "tx")}" target="_blank" rel="noopener">KOL's tx</a></li>`).join("")}
      </ul>`;
    return;
  }
  el.innerHTML = `<h3>${n.kind === "bridge" ? "Shared by " + (n.kols || []).join(" and ") : "Likely linked wallet of " + esc((n.kols || [])[0] || "")}</h3>
    <p><a href="${solscan(n.id)}" target="_blank" rel="noopener">${n.id}</a></p>
    <ul>${mine.map((l) => `<li><b>${esc(l.s.name)}</b>: ${l.n} transfers, ${l.in} in and ${l.out} out, ${l.first?.slice(0, 10)} to ${l.last?.slice(0, 10)}<br>${l.txs.map((t) => `<a href="${solscan(t.tx, "tx")}" target="_blank" rel="noopener">${t.dir === "in" ? "sent to KOL" : "sent by KOL"} ${(+t.amount).toFixed(2)} ${esc(t.symbol)}</a>`).join("<br>")}</li>`).join("")}</ul>
    <p style="margin-top:10px">A plain wallet that moved money both ways with this KOL more than once. That is all it shows.</p>`;
}

// ---------- hero sprite (45 frames, 9 x 5) ----------
function waveSprite() {
  const el = $(".wave");
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let f = 0;
  setInterval(() => {
    f = (f + 1) % 45;
    el.style.backgroundPosition = `${(f % 9) * 12.5}% ${Math.floor(f / 9) * 25}%`;
  }, 1000 / 24);
}

// ---------- boot ----------
async function boot() {
  waveSprite();
  await loadAssets();
  const [k, gg] = await Promise.all([fetch("/data/kols.json").then((r) => r.json()), gated("/data/graph.json")]);
  const g = gg.data;
  KOLS = k.recaps;
  renderFilters();
  renderBoard();
  COINS = await fetch("/data/coins.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  renderCoins();
  renderBoard(); // the "sold first" ranking needs the coins
  if (g) { bubbleMap(g); $("[data-built]").textContent = `Built ${new Date(g.meta.builtAt).toLocaleString()}.`; }
  else if (gg.locked) { const box = $("[data-map]")?.closest(".map-box") || $("[data-map]")?.parentElement; box?.classList.add("map-locked"); box?.insertAdjacentHTML("afterbegin", lockHtml(gg.locked, "the live bubble map: every KOL, every wallet they move money with, every likely linked wallet")); }
  $("[data-ask]").addEventListener("submit", (e) => { e.preventDefault(); printWallet($("#wallet").value); });
  $("[data-next]").onclick = nextSheet;
  $("[data-save]").onclick = savePng;
  $("[data-copyimg]").onclick = copyImage;
  $("[data-share]").onclick = share;
  $("[data-copy]").onclick = async () => { if (!current) return; await navigator.clipboard.writeText(recapUrl()); toast("Link copied"); };
  $("[data-close]").onclick = () => { $("[data-press]").hidden = true; current = null; history.replaceState(null, "", window.__pressFrom || "/"); };
  const m = location.pathname.match(/^\/recap\/([1-9A-HJ-NP-Za-km-z]{32,44})/);
  if (m) printWallet(m[1]);
  const mc = location.pathname.match(/^\/coin\/([1-9A-HJ-NP-Za-km-z]{32,44})/);
  const coin = mc && COINS?.coins.find((c) => c.address === mc[1]);
  if (coin) { await openPress(coinRecap(coin), `Printing $${coin.symbol}`); openDesk(coin.address, { kolBy }); }
}
boot();

// for the card maker on KOL profiles
export { cardSvg, playCard, svgToPng, sceneUri, pfpUri, imgUri, svgUrl, loadAssets };
