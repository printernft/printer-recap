// Printer Recap 2026: cards, the print animation, KOL board, bubble map, share.
import { gated, lockHtml, lockIcon, identities, me } from "./access.js?v=5e490d5681";
import { openDesk, closeDesk } from "./desk.js?v=5e490d5681";
import { mountComments } from "./community.js?v=5e490d5681";
import { onView, navigate } from "./nav.js?v=5e490d5681";
import { getJSON } from "./data.js?v=5e490d5681";
import { track } from "./track.js?v=5e490d5681";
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
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  const buf = await r.arrayBuffer();
  let s = "";
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(s)}`;
}
let assetsP = null;
function loadAssets() {
  return (assetsP ||= Promise.all([
    dataUri("/assets/Geist.woff2?v=5e490d5681", "font/woff2"),
    dataUri("/assets/lil-printer-builder.webp", "image/webp"), // same art as the png, a quarter of the size
    dataUri("/assets/printer-wordmark.svg", "image/svg+xml"),
    // CoinGecko's own "coingecko API" logo from their brand kit (CGAPI-Lockup.svg, unaltered), per their attribution guide
    dataUri("/assets/coingecko-api.svg", "image/svg+xml").catch(() => null),
  ]).then(([font, lil, mark, cg]) => Object.assign(asset, { font, lil, mark, cg })));
}

const sceneCache = new Map();
function sceneUri(name) {
  if (!name) return Promise.resolve(null);
  if (!sceneCache.has(name)) sceneCache.set(name, dataUri(`/assets/scenes/${name}.webp`, "image/webp").catch(() => null)); // one GET, no HEAD first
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

// "you are the" / "<name> is the" sits on one line above the type; a long name breaks before "is the", never leaving "the" alone
function personaFit(text, maxW) {
  const one = fitText(text, maxW, [96, 84, 72, 60], 1);
  if (one.lines.length === 1 && one.lines[0] === text) return one;
  const m = /^(.+) (is the)$/.exec(text);
  if (m) for (const s of [96, 84, 72, 60, 52]) if (textW(m[1], s) <= maxW) return { size: s, lines: [m[1], m[2]] };
  return fitText(text, maxW, [96, 84, 72, 60, 52]);
}

// Bottom-right credit: "Data powered by" + CoinGecko's API logo (their guide: logo with that text beside it), then " · pump.fun"
// where pump.fun data is on the card. Falls back to the old text line if the logo did not load.
function cgCredit(pump) {
  const y = H - 34, right = W - 70, txt = `font-size="16" font-weight="600" fill="${C.muted}"`;
  if (!asset.cg) return `<text x="${right}" y="${y}" text-anchor="end" ${txt}>Data by CoinGecko API${pump ? " · pump.fun" : ""}</text>`;
  const lh = 19, lw = Math.round((lh * 1000) / 182); // the logo's own 1000x182 shape
  let x = right, out = "";
  if (pump) { out += `<text x="${x}" y="${y}" text-anchor="end" ${txt}>· pump.fun</text>`; x -= Math.round(textW("· pump.fun", 16) * 0.86) + 7; }
  out += `<image href="${asset.cg}" x="${x - lw}" y="${y - 15}" width="${lw}" height="${lh}"/>`;
  out += `<text x="${x - lw - 7}" y="${y}" text-anchor="end" ${txt}>Data powered by</text>`;
  return out;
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
  body += `<text class="a-kind" x="92" y="122" font-size="20" font-weight="800" fill="${C.muted}" letter-spacing="3">${esc(card.kindLabel || KIND_LABEL[card.kind] || "")}</text>`;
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
    body += `<text x="${W - 70}" y="${H - 58}" text-anchor="end" font-size="20" font-weight="800" fill="${C.ink}">printer.fyi/recap</text>`;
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
      body += `<text x="${fx}" y="${H - 34}" font-size="22" font-weight="800" fill="${C.ink}">${esc(sum.name || "")}${sum.x ? `<tspan fill="${C.blue}" font-weight="700"> @${esc(sum.x)}</tspan>` : ""}<tspan fill="${C.muted}" font-weight="600">  ·  printer.fyi/${esc(sum.link || "kol/" + (sum.x || ""))}</tspan></text>`;
    } else body += `<text x="90" y="${H - 34}" font-size="22" font-weight="800" fill="${C.ink}">print yours: <tspan fill="${C.blue}">printer.fyi/recap</tspan><tspan fill="${C.muted}" font-weight="600">  ·  launch a coin on printerlaunch.com</tspan></text>`;
    body += card.sceneUri ? scenePanel(card.sceneUri, { caption: custom ? card.caption || "" : CAPTION.party, rot: -2 }) : lilSvg;
  } else {
    const tw = card.sceneUri ? 580 : 680;
    const big = card.kind === "persona" ? personaFit(card.big, tw) : fitText(card.big, tw, [96, 84, 72, 60, 52]);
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
    body += `<text x="${fxx}" y="${H - 34}" font-size="22" font-weight="800" fill="${C.ink}">${esc(sum.name || short(sum.address))}${sum.x ? `<tspan fill="${C.blue}" font-weight="700"> @${esc(sum.x)}</tspan>` : ""}<tspan fill="${C.muted}" font-weight="600">  ·  printer.fyi/recap</tspan></text>`;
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
  body += cgCredit(card.kind === "coin" || card.kind === "cover");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="card k-${card.kind}">${head}${body}</svg>`;
}

const svgUrl = (svg) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
// on screen a card goes in without its font <style> (an inline SVG style restyles the whole page); the page's Geist
// draws the text, and the full SVG (font included) is kept for thumbnails and exported PNGs
const screenSvg = (svg) => svg.replace(/<style>[\s\S]*?<\/style>/, "");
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
  lil?.animate([{ transform: "translateY(0)" }, { transform: "translateY(-4px)" }], { duration: 900, delay: t + 1400, iterations: 6, direction: "alternate", easing: "ease-in-out" });
  qa(".a-brrr text").forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "translateY(-6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 700, delay: t + 900 + i * 160, fill: "backwards", easing: EASE.out }));
  // the photo slides in, tape lands, the scene slowly zooms out and keeps swaying
  const scene = q(".a-scene");
  if (scene) {
    A(scene, [{ opacity: 0, transform: "translate(140px, 30px) rotate(12deg) scale(.9)" }, { opacity: 1, transform: "translate(-8px, 0) rotate(-1.5deg) scale(1.02)", offset: 0.7 }, { opacity: 1, transform: "none" }], { duration: 900, delay: 160, easing: EASE.out });
    q(".a-scene-img")?.animate([{ transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 2600, delay: 160, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" });
    svg.querySelectorAll(".a-tape").forEach((el, i) => A(el, [{ opacity: 0, transform: "translateY(-30px) scale(1.4)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 900 + i * 140, easing: EASE.back }));
    scene.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(.8deg)" }], { duration: 2200, delay: 2400, iterations: 4, direction: "alternate", easing: "ease-in-out" });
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
// kols.json and coins.json, loaded once at boot
let isReady = false, readyResolve;
const ready = new Promise((r) => (readyResolve = r));

// ---------- the press: Lil Printer prints one sheet at a time ----------
// The press belongs to the section it was opened in: it sits right above that section (data-in = that view), a move
// to another section closes it, opening another card replaces it, Back closes it. Close and Esc work too.
let printToken = 0, commentsIO = null;
const press$ = () => $("[data-press]");
const SECTION_URL = { home: "/", recap: "/recap", missed: "/missed", kols: "/kols", coins: "/coins", map: "/map", printer: "/printer" };
const ANCHOR = { home: "#print", recap: "#print", missed: "#missed", kols: "#kols", kol: "[data-kolpage]", coins: "#coins", map: "#map", printer: "[data-printerpage]", token: "[data-tokenpage]" };
const viewNow = () => document.documentElement.dataset.view || "recap";
function placePress(from, view) {
  const press = press$(), desk = $("[data-desk]");
  let host = from?.closest?.("[data-press], [data-desk], .rc > section, .rc > nav") || null;
  if (host !== press && host !== desk) { // a link inside the press or desk opens the next card in place
    if (!host || host === press || host.classList.contains("view-off")) host = $(ANCHOR[view] || "#print");
    if (host?.id === "print") host.after(press); else host?.before(press);
  }
  if (press.nextElementSibling !== desk) press.after(desk);
  press.dataset.in = desk.dataset.in = view;
  press.classList.remove("view-off"); desk.classList.remove("view-off");
}
function showShell(title, from, view = viewNow()) {
  const press = press$();
  placePress(from, view);
  press.hidden = false; press.removeAttribute("data-ready");
  $("[data-press-title]").textContent = title;
  $("[data-feed]").replaceChildren(); $("[data-pile]").replaceChildren();
  $("[data-count]").textContent = ""; $("[data-receipts]")?.remove();
  $(".machine").classList.add("busy"); // Lil Printer rumbles while the pictures arrive
  const r = press.getBoundingClientRect();
  if (r.top < 56 || r.top > innerHeight * 0.5) scrollTo({ top: Math.max(0, r.top + scrollY - 72), behavior: Math.abs(r.top) > innerHeight * 1.5 ? "auto" : "smooth" });
}
// one history entry per open card: from a section it is pushed (Back closes it), a second card replaces it,
// a direct load (/recap/<wallet>, /coin/<mint>) is the page itself
function setPressUrl(url, view, nav) {
  if (nav === "none") return;
  if (nav === "landing") return history.replaceState({ press: true, view, landing: true }, "", url);
  const s = history.state;
  if (s?.press || location.pathname === url) history.replaceState({ ...(s || {}), press: true, view }, "", url);
  else history.pushState({ press: true, view }, "", url);
}
// every picture of every card starts at once; each sheet waits only for its own
function prepCards(recap) {
  const s = recap.summary;
  const head = Promise.all([
    s._pfp !== undefined ? s._pfp : pfpUri(s.pfp).then((u) => (s._pfp = u)),
    s._bestLogo !== undefined ? s._bestLogo : s.bestToken?.logo ? imgUri(s.bestToken.logo).then((u) => (s._bestLogo = u)) : (s._bestLogo = null),
  ]);
  for (const c of recap.cards) {
    c._scene = sceneFor(c, s);
    c._ready ||= Promise.all([
      head,
      ...(c.faces || []).map((f) => f.uri || pfpUri(f.pfp).then((u) => (f.uri = u))),
      c.logo && !c.logoUri && imgUri(c.logo).then((u) => (c.logoUri = u)),
      c.kind === "twin" && s.twin && pfpUri(kolBy(s.twin.name).pfp).then((u) => (c.twinUri = u)),
      c.sceneUri || sceneUri(c._scene).then((u) => (c.sceneUri = u)),
    ]);
  }
}
async function printSheet(token = printToken) {
  const cur = current;
  if (!cur) return;
  const press = press$(), feed = $("[data-feed]"), machine = $(".machine");
  const card = cur.cards[cur.i];
  machine.classList.add("busy");
  await Promise.all([loadAssets(), card._ready]);
  if (token !== printToken || cur !== current) return; // closed, or another card or sheet was asked for meanwhile
  const svgText = cardSvg(card, cur.summary, { holder: cur.holder });
  const sheet = document.createElement("div");
  sheet.className = "sheet";
  sheet.setAttribute("role", "img");
  sheet.setAttribute("aria-label", `${card.big} ${card.stat || ""} ${card.label || ""}`.trim());
  sheet.innerHTML = screenSvg(svgText);
  sheet.dataset.i = cur.i;
  const prev = feed.querySelector(".sheet");
  if (prev) {
    const thumb = new Image();
    thumb.src = svgUrl(prev._svg);
    thumb.alt = prev.getAttribute("aria-label");
    thumb.dataset.i = prev.dataset.i;
    thumb.decoding = "async";
    thumb.onclick = () => { if (!current) return; current.i = +thumb.dataset.i; feed.replaceChildren(); printSheet(++printToken); };
    $("[data-pile]").append(thumb);
    prev.remove();
  }
  feed.replaceChildren();
  sheet._svg = svgText;
  feed.append(sheet);
  const svg = sheet.querySelector("svg");
  svg.removeAttribute("width"); svg.removeAttribute("height");
  sheet.onclick = () => playCard(svg, card); // tap the sheet to replay it
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frames = [];
  for (let k = 0; k <= 14; k++) frames.push({ transform: `translate(${k < 14 ? (k % 2 ? 1.5 : -1.5) : 0}px, ${(-100 + (k / 14) * 100).toFixed(1)}%)`, offset: k / 14 });
  const feedAnim = sheet.animate(frames, { duration: reduce ? 1 : 1100, easing: "linear", fill: "both" });
  setTimeout(() => sheet.isConnected && playCard(svg, card), reduce ? 0 : 650); // the card comes alive while it is still coming out
  await feedAnim.finished.catch(() => {});
  if (token !== printToken) return;
  machine.classList.remove("busy");
  await sheet.animate([{ transform: "translateY(0)" }, { transform: "translateY(6px) rotate(-.5deg)" }, { transform: "translateY(0)" }], { duration: reduce ? 1 : 260, easing: "ease-out" }).finished.catch(() => {});
  if (token !== printToken) return;
  $("[data-count]").textContent = `sheet ${cur.i + 1} of ${cur.cards.length}`;
  $("[data-next]").textContent = cur.i + 1 < cur.cards.length ? "Print next sheet" : "Print again";
  setTimeout(() => token === printToken && (press.dataset.ready = "1"), reduce ? 0 : 2600);
}

// opens in the same frame as the tap; sheet 1 prints as soon as its own pictures are in
function openPress(recap, title, { from = null, nav = "push" } = {}) {
  const token = ++printToken, view = viewNow();
  current = { summary: recap.summary, cards: recap.cards, i: 0, holder: !!recap.summary.printerHolder, url: recap.url };
  const isCoin = !!recap.url?.startsWith("/coin/");
  showShell(title, from, view);
  if (!isCoin) closeDesk();
  setPressUrl(recap.url || "/recap/" + recap.summary.address, view, nav);
  prepCards(recap);
  track("print", isCoin ? "coin:" + String(recap.summary.name || "").replace(/^\$/, "") : KOLS.includes(recap) ? "kol:" + recap.summary.name : "wallet");
  // wallet comments go with the press, mounted when scrolled near
  let wc = $("[data-wallet-comments]");
  if (!wc) { wc = document.createElement("div"); wc.dataset.walletComments = ""; press$().append(wc); }
  wc.replaceChildren();
  commentsIO?.disconnect();
  if (!isCoin) {
    const sum = recap.summary;
    commentsIO = new IntersectionObserver((es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      commentsIO.disconnect();
      if (current?.summary === sum) mountComments(wc, "wallet:" + sum.address, { title: `Comments on ${sum.name || "this wallet"}` });
    }, { rootMargin: "400px" });
    commentsIO.observe(wc);
  }
  return printSheet(token);
}
function closePress({ keepUrl = false } = {}) {
  const press = press$();
  if (!press || (press.hidden && !current)) return;
  const view = press.dataset.in;
  printToken++; current = null;
  press.hidden = true; press.removeAttribute("data-ready");
  $(".machine").classList.remove("busy");
  $("[data-feed]").replaceChildren(); $("[data-pile]").replaceChildren();
  commentsIO?.disconnect(); $("[data-wallet-comments]")?.replaceChildren();
  closeDesk();
  if (keepUrl) return;
  const s = history.state;
  if (s?.press && !s.landing) history.back();
  else if (/^\/(recap|coin)\//.test(location.pathname)) history.replaceState(null, "", SECTION_URL[view] || (location.pathname.startsWith("/coin/") ? "/coins" : "/recap"));
}

function nextSheet() {
  if (!current) return;
  current.i = (current.i + 1) % current.cards.length;
  if (current.i === 0) $("[data-pile]").replaceChildren();
  printSheet(++printToken);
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
const recapUrl = () => `https://printer.fyi${current.url || "/recap/" + current.summary.address}`;

// Copy the card as an image, ready to paste into an X post or a DM
async function copyImage() {
  if (!current) return;
  const card = current.cards[current.i];
  try {
    const blob = svgToPng(cardSvg(card, current.summary, { holder: current.holder }));
    track("card", "copy:" + card.kind);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    toast("Image copied. Paste it in your post.");
  } catch {
    toast("This browser blocked copying images. Use Save PNG.");
  }
}

async function savePng() {
  if (!current) return;
  const card = current.cards[current.i];
  track("card", "save:" + card.kind);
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
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(recapUrl())}`;
  window.track?.("share", "post:" + card.kind);
  if (!isPhone()) {
    window.open(intent, "_blank", "noopener");
    if (await copyCard(svgToPng(cardSvg(card, current.summary, { holder: current.holder })))) toast("Card copied: paste it into your post");
    return;
  }
  const blob = await svgToPng(cardSvg(card, current.summary, { holder: current.holder }));
  const file = new File([blob], "printer-recap.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: text + " " + recapUrl() }); return; } catch { /* fall through to X */ }
  }
  window.open(intent, "_blank", "noopener");
}

// phones and tablets get the native share sheet (the image goes along); desktops open X in a new tab right away
// (inside the click, so it is never blocked) and copy the card so it can be pasted into the post
const isPhone = () => matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints > 1;
async function copyCard(blobPromise) {
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]); return true; } catch { return false; }
}

// ---------- your wallet ----------
async function printWallet(addr, opts = {}) {
  addr = String(addr || "").trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) return toast("That does not look like a Solana wallet");
  const view = viewNow(), nav = opts.nav || "push";
  if (!isReady) { showShell("Lil Printer is reading the chain...", opts.from, view); await ready; }
  const kol = KOLS.find((k) => k.summary.address === addr);
  if (kol) return openPress(kol, `Printing ${kol.summary.name}`, opts);
  // the panel and the address change now; the live recap fills it when the chain answers
  const token = ++printToken;
  current = null;
  showShell("Lil Printer is reading the chain...", opts.from, view);
  closeDesk();
  setPressUrl("/recap/" + addr, view, nav);
  try {
    const res = await fetch(`/api/recap/${addr}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
    const r = await res.json();
    if (token !== printToken) return;
    openPress(r, "Printing your recap", { ...opts, nav: nav === "push" ? "push" : "none" });
  } catch (e) {
    if (token !== printToken) return;
    $(".machine").classList.remove("busy");
    $("[data-press-title]").textContent = "Lil Printer could not print that wallet yet";
    toast("Could not print that wallet yet: " + e.message);
  }
}
// a coin's cards and its desk, together, one scroll
function openCoin(addr, opts = {}) {
  const coin = COINS?.coins.find((c) => c.address === addr);
  if (!coin) return false;
  openPress(coinRecap(coin), `Printing $${coin.symbol}`, opts);
  openDesk(coin.address, { kolBy, scroll: false });
  return true;
}
async function openCoinWhenReady(addr, opts = {}) {
  if (!isReady) { showShell("Printing...", opts.from); await ready; }
  if (!openCoin(addr, opts)) { closePress({ keepUrl: true }); toast("That coin is not on the KOL coin list"); }
}
window.printWallet = printWallet;
window.closePress = closePress;
// wallet and coin links anywhere in the sections (nav.js) open here, in place
window.openPressLink = (kind, id, from) => (kind === "coin" ? openCoinWhenReady(id, { from }) : printWallet(id, { from }));
// the address changed (a link to another part of the site, Back or Forward)
addEventListener("fyi:route", (e) => {
  const { path, pop } = e.detail;
  const m = path.match(/^\/(recap|coin)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
  if (!m) return closePress({ keepUrl: true });
  if (current && (current.url || "/recap/" + current.summary.address) === path && !press$().hidden) return;
  const opts = { nav: pop ? "none" : "landing" };
  if (m[1] === "coin") openCoinWhenReady(m[2], opts); else printWallet(m[2], opts);
});
addEventListener("fyi:view", (e) => { const p = press$(); if (p && !p.hidden && e.detail !== p.dataset.in) closePress({ keepUrl: true }); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !press$()?.hidden && !e.defaultPrevented && !e.target.closest?.("input, textarea, dialog")) closePress(); });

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

// What each KOL's followers made or lost 24h after their calls: whales only (tails.json, merged into the directory's callouts by
// access.js), joined to the board's KOLs by their main wallet the way the map does it.
let boardTier = "free", boardIds = null;
const CALLOUT_PERIOD = { "24h": "daily", "7d": "weekly", "30d": "monthly", "2026": "allTime" };
const tailOf = (s) => boardIds?.get(s.address)?.callouts?.[CALLOUT_PERIOD[period.id]]?.tailPnl24h ?? null;
async function loadBoardFollowers() {
  boardTier = (await me().catch(() => null))?.tier || "free";
  if (boardTier === "whale" && !boardIds) boardIds = await mapIdentities();
}

// The fun stats. value() returns null when there is nothing to rank; low = smaller is better.
const firstOutBy = (name) => COINS?.summary.firstOut.find((x) => x.name === name)?.n || 0;
const METRICS = [
  { id: "profit", label: "Most profit", value: (s) => s.realized, show: (v) => (v >= 0 ? "+" : "") + usd(v), unit: "realized profit, all time", note: "Realized profit on CoinGecko, all time." },
  { id: "extracted", label: "Sold after the KOL bought", periods: true, value: (s) => extractedIn(s), show: (v) => usd(v), unit: "sold by likely linked wallets after the KOL bought", tone: "down", note: "What likely linked wallets sold within 30 min of the KOL's buy." },
  { id: "followers_lost", whale: true, label: "Followers lost most", periods: true, value: (s) => { const t = tailOf(s); return t < 0 ? -t : null; }, show: (v) => "-" + usd(v), unit: "lost by the people who bought their calls, 24h later", tone: "down", note: "What the people who bought after each call were down a day later, from pump.fun's own numbers." },
  { id: "followers_made", whale: true, label: "Followers made most", periods: true, value: (s) => { const t = tailOf(s); return t > 0 ? t : null; }, show: (v) => "+" + usd(v), unit: "made by the people who bought their calls, 24h later", note: "What the people who bought after each call were up a day later, from pump.fun's own numbers." },
  { id: "side", label: "Most linked wallets", value: (s) => s.linked.length || null, show: (v) => String(v), unit: "likely linked wallets", tone: "down", note: "Wallets that move money with the KOL or trade like them." },
  { id: "firstout", label: "Sold first most", value: (s) => firstOutBy(s.name) || null, show: (v) => v + "x", unit: "sold a shared coin first while other KOLs still bought", tone: "down", note: "How often they sold first while other KOLs still bought." },
  { id: "clip", label: "Biggest one clip", value: (s) => s.clip?.usd || null, show: (v) => usd(v), unit: "out of one coin in a single sell", note: "Their largest single sell of one coin, on Solana." },
  { id: "coins", label: "Most coins", value: (s) => s.tokens, show: (v) => v.toLocaleString("en-US"), unit: "different coins traded", note: "Different coins traded." },
  { id: "free", label: "Most free coins", value: (s) => s.freebies || null, show: (v) => String(v), unit: "coins devs sent in, unasked", note: "Coins sent in that they never bought." },
  { id: "bag", label: "Biggest bag held", value: (s) => (s.bag?.usd < 0 ? -s.bag.usd : null), show: (v) => "-" + usd(v), unit: "still down on one coin", tone: "down", note: "Their biggest unrealized loss on one coin." },
  { id: "followers", label: "Most followers", value: (s) => s.followers || null, show: (v) => (v / 1000).toFixed(0) + "K", unit: "followers on pump.fun", note: "Followers on the KOL's pump.fun profile." },
];
let metric = METRICS[0];

function renderFilters() {
  $("[data-filters]").replaceChildren(...METRICS.map((m) => {
    const b = document.createElement("button");
    const locked = m.whale && boardTier !== "whale";
    b.type = "button"; b.className = locked ? "fchip gold" : "fchip"; b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(m === metric));
    if (locked) { b.innerHTML = `${lockIcon}<span>${esc(m.label)}</span>`; b.title = "Whales only (10M $Printer)"; } else b.textContent = m.label;
    b.onclick = () => { metric = m; boardLimit = 24; renderFilters(); renderBoard(); window.syncMapFromBoard?.(m.id, period.id); };
    return b;
  }));
  const per = $("[data-periods]");
  per.hidden = !metric.periods;
  if (metric.periods) {
    per.replaceChildren(...PERIODS.map((p) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pchip"; b.setAttribute("aria-pressed", String(p === period));
      b.textContent = p.label;
      b.onclick = () => { period = p; renderFilters(); renderBoard(); window.syncMapFromBoard?.(metric.id, p.id); };
      return b;
    }));
  }
  $("[data-filter-note]").textContent = metric.note + (metric.id === "extracted" && dataSpan() ? ` ${dataSpan()}.` : "");
}

let boardLimit = 24;
function renderBoard() {
  if (metric.whale && boardTier !== "whale") {
    const more = $("[data-board-more]"); if (more) { more.hidden = true; more.style.display = "none"; }
    $("[data-board]").innerHTML = `<div class="board-lock">${lockHtml("whale", "the KOLs ranked by what their followers made or lost 24h after each call")}</div>`;
    return;
  }
  if (metric.whale && !boardIds) { $("[data-board]").innerHTML = `<p class="fine">Loading what their followers made and lost...</p>`; loadBoardFollowers().then(() => { renderFilters(); renderBoard(); }); return; }
  const val = (r) => metric.value(r.summary);
  const sorted = [...KOLS].sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    return metric.low ? va - vb : vb - va;
  });
  const shown = sorted.slice(0, boardLimit);
  const more = $("[data-board-more]");
  if (more) { more.style.display = ""; more.hidden = sorted.length <= boardLimit; more.textContent = `Show more (${sorted.length - boardLimit} more KOLs)`; more.onclick = () => { boardLimit += 24; renderBoard(); }; }
  $("[data-board]").replaceChildren(...shown.map((r, i) => {
    const s = r.summary;
    const b = document.createElement("button");
    b.className = "kol";
    b.type = "button";
    b.dataset.metric = metric.id;
    const none = val(r) === null || val(r) === undefined;
    if (none) b.classList.add("dim");
    const prefs = [["clip", "coins"], ["bag", "free"], ["coins", "clip"], ["free", "bag"], ["twin", "coins"]][i % 5];
    const line = prefs.map((k) => r.cards.find((c) => c.kind === k)).find(Boolean) || r.cards.find((c) => c.kind === "coins");
    b.innerHTML = `<span class="rank">${none ? "" : i + 1}</span><div class="who">${s.pfp ? `<img src="${s.pfp}" alt="" width="40" height="40" loading="lazy" decoding="async">` : ""}<div><div class="nm">${esc(s.name)}</div>${s.x ? `<div class="hx">@${esc(s.x)}${s.followers ? ` · ${(s.followers / 1000).toFixed(0)}K` : ""}</div>` : ""}</div></div>
      ${(() => { const v = val(r); const none = v === null || v === undefined; const down = metric.tone === "down" || (metric.id === "profit" && v < 0); return `<div class="pnl ${down && !none ? "down" : ""} ${none ? "none" : ""}">${none ? "none seen" : metric.show(v)}</div><div class="unit">${esc(metric.unit)}</div>`; })()}
      <div class="meta"><span>${s.tokens.toLocaleString("en-US")} coins</span><span>${s.linked.length} likely linked wallet${s.linked.length === 1 ? "" : "s"}</span>${s.twin ? `<span>twin: ${esc(s.twin.name)}</span>` : ""}</div>
      ${line ? `<div class="line">${esc(line.big)} ${esc(line.stat || "")}</div>` : ""}`;
    b.onclick = () => openKol(r, b);
    b.onpointerdown = () => prepCards(r); // pictures start loading before the click lands
    return b;
  }));
}
// the hero's KOL chips (home and /recap)
function renderChips() {
  const famous = [...KOLS].sort((a, b) => (b.summary.followers || 0) - (a.summary.followers || 0));
  $("[data-chips]").replaceChildren(...famous.slice(0, 8).map((r) => {
    const c = document.createElement("button");
    c.type = "button"; c.className = "kchip"; c.textContent = r.summary.name;
    c.onclick = () => openKol(r, c);
    c.onpointerdown = () => prepCards(r);
    return c;
  }));
}

// a KOL's card opens their profile, with their recap printed on it (no profile: print here)
function openKol(r, from) {
  const x = r.summary.x;
  if (x) { navigate(`/kol/${encodeURIComponent(x)}`, { from }); return; }
  openPress(r, `Printing ${r.summary.name}`, { from });
}
window.printKolRecap = async (wallets, from) => {
  await ready;
  const r = KOLS.find((k) => wallets.includes(k.summary.address));
  if (!r) return false;
  openPress(r, `Printing ${r.summary.name}`, { from });
  return true;
};
// the KOL page prints before its own profile data has loaded: kols.json knows the handle
window.printKolByX = async (x, from) => {
  await ready;
  const k = String(x || "").toLowerCase();
  const r = KOLS.find((q) => q.summary.x?.toLowerCase() === k);
  if (!r) return false;
  openPress(r, `Printing ${r.summary.name}`, { from });
  return true;
};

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
    const faces = c.kols.slice(0, 8).map((k) => { const p = kolBy(k.name).pfp; return p ? `<img class="face" src="${p}" alt="${esc(k.name)}" title="${esc(k.name)}" loading="lazy" decoding="async">` : ""; }).join("");
    b.innerHTML = `${c.dead ? '<span class="rip">RIP</span>' : ""}
      <div class="top-row">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<div><div class="sym">$${esc(c.symbol)}</div><div class="nm2">${esc(c.name)}</div></div></div>
      <div class="dd ${c.fromPeak !== null && c.fromPeak > -0.5 ? "ok" : ""}">${pct(c.fromPeak)} <small>from peak</small></div>
      <div class="stack">${faces}</div>
      <div class="order">${c.kolCount} KOLs · first in <b>${esc(c.firstIn?.name || "?")}</b>${c.firstOut ? ` · first out <b>${esc(c.firstOut.name)}</b>` : ""}</div>`;
    b.onclick = () => openCoin(c.address, { from: b });
    return b;
  }));
  const fo = s.firstOut.slice(0, 6);
  $("[data-first-out]").innerHTML = `<h3>First out, while others were still buying</h3>
    <p>Sold a shared coin first while other KOLs still bought. This week.</p>
    ${fo.map((r) => { const k = kolBy(r.name); return `<div class="fo-row">${k.pfp ? `<img class="face" src="${k.pfp}" alt="" loading="lazy" decoding="async">` : ""}<div><b>${esc(r.name)}</b>${k.x ? ` <span class="hx">@${esc(k.x)}</span>` : ""}</div><span class="n">${r.n}x</span></div>`; }).join("")}`;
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
  el.innerHTML = `<table><thead><tr><th>KOL</th><th>First buy</th><th>Bought</th><th>First sell</th><th>Sold</th><th>Net</th></tr></thead><tbody>
    ${c.kols.map((k) => `<tr><td><b>${esc(k.name)}</b></td><td>${tx(k.firstBuyTx, ago(k.firstBuy))}</td><td>${usd(k.buyUsd)}</td><td>${k.firstSell ? tx(k.firstSellTx, ago(k.firstSell)) : "still holding or not seen"}</td><td>${usd(k.sellUsd)}</td><td class="${k.net < 0 ? "neg" : "pos"}">${k.net >= 0 ? "+" : ""}${usd(k.net)}</td></tr>`).join("")}
  </tbody></table>
  <p class="fine" style="margin-top:6px">$${esc(c.symbol)} now ${c.price ? "$" + c.price.toPrecision(3) : "?"}, peak ${c.peak ? "$" + c.peak.toPrecision(3) : "?"} (${c.peakAt ? ago(c.peakAt) : "?"}), money in the pool $${Math.round(c.liquidity).toLocaleString("en-US")}. <a href="https://solscan.io/token/${c.address}" target="_blank" rel="noopener">Token</a></p>`;
}

// ---------- bubble map: force layout on a canvas. Drag to pan, wheel or pinch to zoom, tap for the receipts ----------
function bubbleMap(graph) {
  const cv = $("[data-map]"), ctx = cv.getContext("2d");
  const wrap = cv.closest(".map-wrap"), ev = $("[data-evidence]"), intro = ev.innerHTML;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  // controls, Find box, hint and focus pill sit on the canvas
  const stage = document.createElement("div");
  stage.className = "map-stage";
  cv.replaceWith(stage);
  stage.innerHTML = `<form class="map-find" role="search" autocomplete="off">
      <input type="search" role="combobox" placeholder="Find a KOL or wallet" aria-label="Find a KOL or wallet on the map" aria-controls="map-find-list" aria-autocomplete="list" aria-expanded="false" enterkeyhint="go" spellcheck="false">
      <ul id="map-find-list" role="listbox" hidden></ul>
    </form><div class="map-ctl" role="group" aria-label="Map controls">
      <button type="button" data-z="in" aria-label="Zoom in">+</button>
      <button type="button" data-z="out" aria-label="Zoom out">&minus;</button>
      <button type="button" data-z="fit" aria-label="Show the whole map">Fit</button>
      <button type="button" data-z="full" class="map-full" aria-label="Full screen map">Expand</button>
    </div><div class="map-hint" aria-live="polite"></div>
    <div class="map-focus" role="group" aria-label="Focused bubble" hidden>
      <button type="button" data-f="prev" aria-label="Previous KOL in this ranking">&lsaquo;</button>
      <span class="mf-txt"><b></b><small></small></span>
      <button type="button" data-f="next" aria-label="Next KOL in this ranking">&rsaquo;</button>
      <button type="button" data-f="ev" class="mf-ev">Receipts</button>
      <button type="button" data-f="back" aria-label="Clear and go back to where you were">&times;</button>
    </div>`;
  stage.prepend(cv);
  cv.tabIndex = 0;
  const hintEl = stage.querySelector(".map-hint"), fullBtn = stage.querySelector(".map-full"), ctlEl = stage.querySelector(".map-ctl");
  const findEl = stage.querySelector(".map-find"), fq = findEl.querySelector("input"), fl = findEl.querySelector("ul");
  const pill = stage.querySelector(".map-focus");
  const sizedEl = document.createElement("div");
  sizedEl.className = "map-sized";
  sizedEl.hidden = true;
  stage.append(sizedEl);

  // ----- state -----
  let w = 0, h = 0, dpr = 1, started = false, settling = false, userMoved = false, expanded = false, engaged = false;
  let raf = 0, visible = false, hover = null, picked = null, goal = null, kMin = 0.3, heat = 1, gx = 0.0036, gy = 0.0056, dragI = -1;
  let lastT = 0, dotsUntil = 0, anim = null, fling = null, trail = [], pulse = null, home = null, padSeen = mac, panHinted = false, fullId = 0;
  let insets = { l: 14, t: 14, r: 62, b: 14 };
  let pendingFocus = new URLSearchParams(location.search).get("focus");
  const view = { x: 0, y: 0, k: 1 }, K_MAX = 4, COOL = 0.005;
  const trailStack = []; // the bubbles you walked through, for the crumb trail
  const wake = () => { dotsUntil = performance.now() + 8000; }; // money dots run 8 s after the last touch, then rAF stops

  // ----- data + physics (typed arrays: ~15x faster than object fields at a few hundred nodes) -----
  const nodes = graph.nodes.map((n) => ({ ...n }));
  const N = nodes.length, idx = new Map(nodes.map((n, i) => [n.id, i]));
  const X = new Float64Array(N), Y = new Float64Array(N), VX = new Float64Array(N), VY = new Float64Array(N), CR = new Float64Array(N), PIN = new Uint8Array(N);
  nodes.forEach((n, i) => {
    n.i = i;
    n.r = n.kind === "kol" ? 16 + 7 * Math.log10(Math.max(1, (n.realized || 0) / 1e4)) : n.kind === "bridge" ? 10 : 7;
    CR[i] = n.r + (n.kind === "kol" ? 9 : 3); // collision radius: a little air round every bubble
    n.label = n.kind === "kol" ? n.name : short(n.id);
    if (n.pfp) { n.img = new Image(); n.img.onload = () => { n.spr = null; kick(); }; n.img.src = n.pfp; } // repaint when a face arrives
  });
  const links = graph.links.filter((l) => idx.has(l.source) && idx.has(l.target)).map((l) => {
    const s = nodes[idx.get(l.source)], t = nodes[idx.get(l.target)];
    return { ...l, s, t, want: t.kind === "kol" ? 160 : 70 + s.r };
  });
  const nbrs = new Map(nodes.map((n) => [n, []]));
  for (const l of links) { nbrs.get(l.s).push(l.t); nbrs.get(l.t).push(l.s); }
  const labelOrder = nodes.filter((n) => n.kind === "kol").sort((a, b) => b.r - a.r);
  const ranked = () => labelOrder.filter((n) => !n.dim); // sorted by r, and r follows the active stat
  const owner = (n) => (n.kind === "kol" ? n : nbrs.get(n).find((m) => m.kind === "kol"));
  // profile links: graph ids are wallets, the KOL page wants the X handle or key
  mapIdentities().then((m) => {
    for (const n of nodes) if (n.kind === "kol") { const i = m.get(n.id); n.profile = (i && (i.x || i.key)) || n.x || null; }
    if (picked) select(picked);
  });

  // ----- filter sync: KOLs sized by the active stat (the same filters as the KOL boards), the rest fade -----
  const baseR = nodes.map((n) => n.r);
  function applyMetric(m) {
    const kols = nodes.filter((n) => n.kind === "kol");
    const vals = m ? kols.map((n) => m.values.get(n.id)).filter((v) => v > 0) : [];
    const max = Math.max(1, ...vals);
    for (const n of kols) {
      const v = m ? m.values.get(n.id) : null;
      n.dim = !!m && !(v > 0);
      n.r = !m ? baseR[n.i] : v > 0 ? 12 + 24 * Math.sqrt(v / max) : 9;
      n.stat = m && v > 0 ? m.show(v) : null;
      CR[n.i] = n.r + 9;
    }
    for (const n of nodes) if (n.kind !== "kol") n.dim = !!m && !links.some((l) => (l.s === n && !l.t.dim && l.t.kind === "kol") || (l.t === n && !l.s.dim && l.s.kind === "kol"));
    labelOrder.sort((a, b) => b.r - a.r);
    sizedEl.innerHTML = m ? `Sized by <b>${m.label}</b>${vals.length ? ` · ${vals.length} KOLs` : " · nobody yet"}` : "";
    sizedEl.hidden = !m;
    renderPill(); // also refreshes the insets
    heat = Math.max(heat, 0.3); settling = !userMoved; kick();
  }
  window.mapMetric = applyMetric;

  function seed(aspect) { // sunflower spiral: same picture every visit, no two bubbles start on top of each other
    gx = 0.0045 / Math.sqrt(aspect); gy = 0.0045 * Math.sqrt(aspect); // wide canvas, wide layout; tall phone, tall layout
    for (let i = 0; i < N; i++) { const a = i * 2.39996, rr = 18 * Math.sqrt(i + 0.5); X[i] = Math.cos(a) * rr * Math.sqrt(aspect); Y[i] = Math.sin(a) * rr / Math.sqrt(aspect); }
  }
  function tick() {
    for (let i = 0; i < N; i++) {
      const xi = X[i], yi = Y[i], ci = CR[i];
      for (let j = i + 1; j < N; j++) {
        let dx = X[j] - xi, dy = Y[j] - yi;
        const d2 = Math.max(dx * dx + dy * dy, 100), d = Math.sqrt(d2); // floor: close bubbles no longer fling each other off the map
        dx /= d; dy /= d;
        const f = 1400 / d2 * heat;
        VX[i] -= dx * f; VY[i] -= dy * f; VX[j] += dx * f; VY[j] += dy * f;
        const min = ci + CR[j];
        if (d < min) { // hard collision, not scaled by heat: a settled map never overlaps
          const p = (min - d) * 0.5;
          if (i !== dragI && !PIN[i]) { X[i] -= dx * p; Y[i] -= dy * p; }
          if (j !== dragI && !PIN[j]) { X[j] += dx * p; Y[j] += dy * p; }
        }
      }
    }
    for (const l of links) {
      const s = l.s.i, t = l.t.i, dx = X[t] - X[s], dy = Y[t] - Y[s], d = Math.hypot(dx, dy) || 1;
      const f = (d - l.want) * 0.02 * heat;
      VX[s] += dx / d * f; VY[s] += dy / d * f; VX[t] -= dx / d * f; VY[t] -= dy / d * f;
    }
    for (let i = 0; i < N; i++) {
      if (i === dragI || PIN[i]) { VX[i] = VY[i] = 0; continue; }
      VX[i] -= X[i] * gx * heat; VY[i] -= Y[i] * gy * heat;
      const v = Math.hypot(VX[i], VY[i]);
      if (v > 30) { VX[i] *= 30 / v; VY[i] *= 30 / v; }
      X[i] += VX[i]; Y[i] += VY[i]; VX[i] *= 0.82; VY[i] *= 0.82;
    }
    heat *= 0.99;
  }
  function settleFor(ms) { const until = performance.now() + ms; while (heat > COOL && performance.now() < until) tick(); settling = heat > COOL; }

  // ----- view: screen = centre + view + world * k -----
  const sx = (i) => w / 2 + view.x + X[i] * view.k, sy = (i) => h / 2 + view.y + Y[i] * view.k;
  const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const toWorld = (p) => ({ x: (p.x - w / 2 - view.x) / view.k, y: (p.y - h / 2 - view.y) / view.k });
  const tgt = () => (goal ? { k: goal.k, x: goal.x, y: goal.y } : { k: view.k, x: view.x, y: view.y }); // never copy the glide anchor
  function bounds(list = nodes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of list) { const i = n.i; x0 = Math.min(x0, X[i] - n.r); x1 = Math.max(x1, X[i] + n.r); y0 = Math.min(y0, Y[i] - n.r); y1 = Math.max(y1, Y[i] + n.r + (n.kind === "kol" ? 20 : 0)); }
    return { x0, y0, x1, y1 };
  }
  // the clear area: not under the zoom buttons, Find box, Sized-by tag or focus pill (cached: fitView runs every settling frame)
  function refreshInsets() {
    const s = { l: 14, t: 14, r: ctlEl.offsetWidth + 20, b: 14 };
    if (!findEl.hidden) s.t = Math.max(s.t, findEl.offsetTop + fq.offsetHeight + 8);
    if (!sizedEl.hidden) s.t = Math.max(s.t, sizedEl.offsetTop + sizedEl.offsetHeight + 8);
    if (!pill.hidden && h) s.b = Math.max(s.b, h - pill.offsetTop + 8);
    // the control column is a right margin, or on a tall canvas a top margin: keep whichever shows the whole map bigger
    const o = { ...s, t: Math.max(s.t, ctlEl.offsetTop + ctlEl.offsetHeight + 8), r: 14 };
    if (w && h) {
      const bb = bounds(), bw = Math.max(1, bb.x1 - bb.x0), bh = Math.max(1, bb.y1 - bb.y0);
      const fk = (q) => Math.min((w - q.l - q.r) / bw, (h - q.t - q.b) / bh);
      if (fk(o) > fk(s)) Object.assign(s, o);
    }
    if (w && s.l + s.r > w * 0.5) s.r = Math.max(14, w * 0.5 - s.l); // tiny canvas: never squeeze the map to nothing
    if (h && s.t + s.b > h * 0.6) { s.t = Math.min(s.t, h * 0.3); s.b = Math.min(s.b, h * 0.3); }
    insets = s;
  }
  const centreOn = (cx, cy, k, s = insets) => ({ k, x: (s.l - s.r) / 2 - cx * k, y: (s.t - s.b) / 2 - cy * k });
  function fitView(list = nodes, s = insets, cap = 1.6) {
    const b = bounds(list), cw = w - s.l - s.r, ch = h - s.t - s.b;
    const k = Math.min(cap, cw / Math.max(1, b.x1 - b.x0), ch / Math.max(1, b.y1 - b.y0));
    if (list === nodes) kMin = Math.min(1, k * 0.75); // can zoom a bit past "whole map", never to a speck
    return centreOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, k, s);
  }
  function clampXY(v) { // at least 80px of the map stays on screen
    const b = bounds(), m = Math.min(80, w / 4, h / 4);
    v.x = Math.min(w / 2 - m - b.x0 * v.k, Math.max(m - w / 2 - b.x1 * v.k, v.x));
    v.y = Math.min(h / 2 - m - b.y0 * v.k, Math.max(m - h / 2 - b.y1 * v.k, v.y));
    return v;
  }
  function clampView(v) { v.k = Math.min(K_MAX, Math.max(kMin, v.k)); return clampXY(v); }
  const rb = (o) => (reduce ? 0 : o * 0.55 / (1 + Math.abs(o) / 160)); // resistance past the edge
  function soft(v) { const c = clampXY({ ...v }); return { k: v.k, x: c.x + rb(v.x - c.x), y: c.y + rb(v.y - c.y) }; }
  const softK = (k) => (reduce ? Math.min(K_MAX, Math.max(kMin, k)) : k > K_MAX ? K_MAX * Math.pow(k / K_MAX, 0.3) : k < kMin ? kMin * Math.pow(k / kMin, 0.3) : k);
  function setView(v, animate) {
    fling = null; anim = null;
    clampView(v); userMoved = true;
    if (animate && !reduce) goal = v; else { goal = null; Object.assign(view, v); }
    kick();
  }
  function springBack() { // over-zoom or over-pan: ease back inside the limits
    const c = clampView({ k: view.k, x: view.x, y: view.y });
    if (c.k !== view.k || c.x !== view.x || c.y !== view.y) setView(c, true);
  }
  function zoomAt(p, factor, animate) { // the world point under p stays under p, and quick notches stack
    const base = animate && goal ? goal : view;
    const k = Math.min(K_MAX, Math.max(kMin, base.k * factor));
    const wx = (p.x - w / 2 - view.x) / view.k, wy = (p.y - h / 2 - view.y) / view.k;
    const v = { k, x: p.x - w / 2 - wx * k, y: p.y - h / 2 - wy * k }, raw = { ...v };
    setView(v, animate);
    if (goal === v && v.x === raw.x && v.y === raw.y) Object.assign(v, { ax: p.x, ay: p.y, wx, wy }); // not clamped: anchored glide
  }
  // long hops: pull back, travel, dive in along one arc (van Wijk and Nuij, as in d3 interpolateZoom)
  function flyTo(to) {
    clampView(to); fling = null; userMoved = true;
    if (reduce) { goal = anim = null; Object.assign(view, { k: to.k, x: to.x, y: to.y }); return kick(); }
    const c0 = { x: -view.x / view.k, y: -view.y / view.k }, w0 = w / view.k, w1 = w / to.k;
    const dx = -to.x / to.k - c0.x, dy = -to.y / to.k - c0.y, d2 = dx * dx + dy * dy, d1 = Math.sqrt(d2);
    if (d1 * view.k < w * 0.6) { anim = null; goal = { k: to.k, x: to.x, y: to.y }; return kick(); } // short hop: the spring
    const rho = 1.4, r2 = rho * rho;
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d2) / (2 * w0 * r2 * d1), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d2) / (2 * w1 * r2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (r1 - r0) / rho;
    goal = null;
    anim = { t0: performance.now(), dur: Math.min(1100, Math.max(400, S * 700)), c0, w0, dx, dy, d1, r0, rho, S, to };
    kick();
  }
  function stepAnim(t) {
    const a = anim, u0 = Math.max(0, Math.min(1, (t - a.t0) / a.dur));
    const e = u0 < 0.5 ? 4 * u0 * u0 * u0 : 1 - Math.pow(-2 * u0 + 2, 3) / 2, s = e * a.S, ch = Math.cosh(a.r0);
    const u = a.w0 / (a.rho * a.rho * a.d1) * (ch * Math.tanh(a.rho * s + a.r0) - Math.sinh(a.r0));
    view.k = w / (a.w0 * ch / Math.cosh(a.rho * s + a.r0));
    view.x = -(a.c0.x + u * a.dx) * view.k; view.y = -(a.c0.y + u * a.dy) * view.k;
    if (u0 >= 1) { view.k = a.to.k; view.x = a.to.x; view.y = a.to.y; anim = null; }
  }
  function release(e) { // let go of a pan: keep gliding, or spring back if stretched past the edge
    const a = trail[0], b = trail[trail.length - 1], dt = b ? b.t - a.t : 0;
    if (!reduce && dt > 0 && e.timeStamp - b.t < 50) {
      const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt, s = Math.hypot(vx, vy);
      if (s > 0.25) { const cap = Math.min(1, 3 / s); fling = { vx: vx * cap, vy: vy * cap }; }
    }
    const c = clampView({ k: view.k, x: view.x, y: view.y });
    if (c.x !== view.x || c.y !== view.y || c.k !== view.k) { fling = null; setView(c, true); }
    kick();
  }
  function stepFling(dt) { // px per ms, decays with a 325 ms time constant like iOS
    const nx = view.x + fling.vx * dt, ny = view.y + fling.vy * dt, c = clampXY({ k: view.k, x: nx, y: ny });
    view.x = c.x; view.y = c.y; userMoved = true;
    if (c.x !== nx) fling.vx = 0;
    if (c.y !== ny) fling.vy = 0;
    const d = Math.exp(-dt / 325); fling.vx *= d; fling.vy *= d;
    if (Math.hypot(fling.vx, fling.vy) < 0.01) fling = null;
  }
  function fit() { flyTo(fitView()); userMoved = false; }

  // ----- drawing, on demand only -----
  function kick() { if (!raf && visible && w) raf = requestAnimationFrame(frame); }
  function frame(t) {
    raf = 0;
    const dt = lastT && t - lastT < 100 ? t - lastT : 16.7; lastT = t;
    if (heat > COOL) { tick(); if (settling && !userMoved) Object.assign(view, fitView()); } else settling = false;
    if (anim) stepAnim(t);
    else if (goal) { // frame-rate-true ease, zoom in log space
      const a = 1 - Math.exp(-dt / 70);
      view.k = Math.exp(Math.log(view.k) + Math.log(goal.k / view.k) * a);
      if (goal.ax !== undefined) { view.x = goal.ax - w / 2 - goal.wx * view.k; view.y = goal.ay - h / 2 - goal.wy * view.k; }
      else { view.x += (goal.x - view.x) * a; view.y += (goal.y - view.y) * a; }
      if (Math.abs(Math.log(goal.k / view.k)) < 0.001 && (goal.ax !== undefined || (Math.abs(goal.x - view.x) < 0.5 && Math.abs(goal.y - view.y) < 0.5))) { view.k = goal.k; view.x = goal.x; view.y = goal.y; goal = null; }
    }
    if (fling) stepFling(dt);
    draw(t);
    const dots = (picked || hover) && !reduce && t < dotsUntil;
    if (heat > COOL || goal || anim || fling || pulse || dots) kick(); else lastT = 0;
  }
  function face(n, px) { // a pre-clipped round face, cached per power-of-two size (px = on-screen diameter in device pixels)
    const b = Math.min(256, 1 << Math.ceil(Math.log2(Math.max(16, px))));
    const c = (n.spr ||= {});
    if (!c[b]) { const s = document.createElement("canvas"); s.width = s.height = b; const g = s.getContext("2d"); g.beginPath(); g.arc(b / 2, b / 2, b / 2, 0, 7); g.clip(); g.drawImage(n.img, 0, 0, b, b); c[b] = s; }
    return c[b];
  }
  function draw(t) {
    const k = view.k, sw = (v) => v * Math.min(1.3, Math.max(0.6, k)) / k; // strokes stay 0.6x..1.3x on screen
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2 + view.x, h / 2 + view.y);
    ctx.scale(k, k);
    const focus = picked || hover, near = new Set(focus ? [focus, ...nbrs.get(focus)] : []);
    const vx0 = (-w / 2 - view.x) / k, vx1 = (w / 2 - view.x) / k, vy0 = (-h / 2 - view.y) / k, vy1 = (h / 2 - view.y) / k;
    for (const l of links) {
      const a = l.s.i, b = l.t.i;
      if (Math.max(X[a], X[b]) < vx0 || Math.min(X[a], X[b]) > vx1 || Math.max(Y[a], Y[b]) < vy0 || Math.min(Y[a], Y[b]) > vy1) continue;
      const on = !focus ? !(l.s.dim && l.t.dim) : near.has(l.s) && near.has(l.t);
      if (picked && !on) continue; // picked: only its own thread
      ctx.strokeStyle = on ? (l.t.kind === "bridge" ? "#1d2327" : "#c79a2f") : "#e6dece";
      ctx.globalAlpha = on ? 0.75 : 0.5;
      ctx.lineWidth = sw(Math.min(8, 1 + Math.log2(l.n + 1)));
      if (l.hidden) ctx.setLineDash([sw(6), sw(5)]);
      ctx.beginPath(); ctx.moveTo(X[a], Y[a]); ctx.lineTo(X[b], Y[b]); ctx.stroke();
      ctx.setLineDash([]);
      if (on && focus && !reduce) {
        const p = (t / 1400 + (l.n % 7) / 7) % 1;
        ctx.fillStyle = "#d9a93a"; ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(X[a] + (X[b] - X[a]) * p, Y[a] + (Y[b] - Y[a]) * p, sw(3), 0, 7); ctx.fill();
      }
    }
    for (const n of nodes) {
      const x = X[n.i], y = Y[n.i], r = n.r;
      if (x + r < vx0 || x - r > vx1 || y + r < vy0 || y - r > vy1) continue;
      ctx.globalAlpha = focus && !near.has(n) ? (picked ? 0.12 : 0.25) : !focus && n.dim ? 0.16 : 1;
      ctx.fillStyle = n.kind === "kol" ? "#2f4bff" : n.kind === "bridge" ? "#1d2327" : "#d9a93a";
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      if (n.img?.complete && n.img.naturalWidth && r * k > 5) { const ir = r - sw(2); if (ir > 0) ctx.drawImage(face(n, ir * 2 * k * dpr), x - ir, y - ir, ir * 2, ir * 2); }
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
      ctx.lineWidth = sw(n === focus ? 4 : n === hover ? 3 : 2);
      ctx.strokeStyle = n === hover && n !== picked ? "#d9a93a" : "#fffcf5"; ctx.stroke();
    }
    // labels in screen pixels: same size at every zoom, biggest KOLs first, never on top of each other
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.font = "800 12px Geist, system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.lineJoin = "round"; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255,252,245,.92)"; ctx.fillStyle = "#1d2327";
    const taken = [];
    const put = (n, must) => {
      const rr = n.r * k, x = sx(n.i), y = sy(n.i) + rr + 4;
      if (!must && rr < 8) return; // too small to name at this zoom
      const text = n.stat ? `${n.label} · ${n.stat}` : n.label;
      const tw = ctx.measureText(text).width;
      const b = [x - tw / 2 - 2, y, x + tw / 2 + 2, y + 15];
      if (b[2] < 0 || b[0] > w || b[1] > h || b[3] < 0) return;
      if (!must && taken.some((o) => o[0] < b[2] && b[0] < o[2] && o[1] < b[3] && b[1] < o[3])) return;
      taken.push(b);
      ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
    };
    if (focus) near.forEach((n) => put(n, true)); else labelOrder.forEach((n) => { if (!n.dim) put(n, false); });
    if (pulse) { // crowd tap: a short gold ring where the finger landed
      const a = (t - pulse.t) / 320;
      if (a >= 1) pulse = null;
      else if (a >= 0) { ctx.globalAlpha = 1 - a; ctx.strokeStyle = "#d9a93a"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(pulse.x, pulse.y, 10 + a * 26, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
    }
  }

  // ----- picking -----
  function hit(p, touch) { // screen pixels, nearest wins, finger-sized slop on touch
    let best = null, bd = touch ? 14 : 4;
    for (let i = N - 1; i >= 0; i--) {
      const n = nodes[i], d = Math.hypot(sx(i) - p.x, sy(i) - p.y) - Math.max(n.r * view.k, touch ? 12 : 5);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }
  function hitAll(p) { const out = []; for (let i = 0; i < N; i++) { const n = nodes[i]; if (Math.hypot(sx(i) - p.x, sy(i) - p.y) - Math.max(n.r * view.k, 12) < 14) out.push(n); } return out; }
  function writeUrl() { // quiet: /map?focus=<id>, no history entries
    if (location.pathname !== "/map") return;
    const q = new URLSearchParams(location.search);
    if (picked) q.set("focus", picked.id); else q.delete("focus");
    const s = q.toString(), url = "/map" + (s ? "?" + s : "");
    if (url !== location.pathname + location.search) history.replaceState(history.state, "", url);
  }
  function select(n) {
    picked = n;
    if (n) showEvidence(n, links); else { ev.innerHTML = intro; trailStack.length = 0; }
    if (n && trailStack.length) ev.insertAdjacentHTML("afterbegin", `<nav class="ev-trail" aria-label="Your path">${trailStack.map((m, i) => `<button type="button" data-crumb="${i}">${esc(m.kind === "kol" ? m.name : short(m.id))}</button><span aria-hidden="true">›</span>`).join("")}</nav>`);
    writeUrl(); renderPill(); wake(); kick();
  }
  // frame a bubble and its linked wallets in the clear area; no move if they already fit
  function frameSel(n, force) {
    const list = [n, ...nbrs.get(n)], s = insets;
    const inside = list.every((m) => { const r = m.r * view.k, x = sx(m.i), y = sy(m.i); return x - r > s.l && x + r < w - s.r && y - r > s.t && y + r + 18 < h - s.b; });
    if (inside && !force) return;
    const b = bounds(list), f = { ...s, b: s.b + 18 }; // room for the wallet labels under their bubbles
    let k = fitView(list, f, 2.2).k;
    if (!force) k = Math.min(k, Math.max(view.k, 14 / n.r)); // a plain tap only zooms in on tiny bubbles
    flyTo(centreOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, k, f));
  }
  function pick(n, { fly = true, force = false, push = true } = {}) {
    if (n && !picked) home = { k: view.k, x: view.x, y: view.y }; // where the x button flies back to
    if (n && picked && n !== picked && push) { trailStack.push(picked); if (trailStack.length > 5) trailStack.shift(); }
    select(n);
    if (n && fly) frameSel(n, force);
  }
  function focusIds(ids) { // /map?focus=addr1,addr2: frame that KOL and its wallets
    const found = ids.map((id) => nodes[idx.get(id)]).filter(Boolean);
    const n = found.find((x) => x.kind === "kol") || found[0];
    if (n) pick(n, { force: true });
  }
  window.mapFocus = (q) => { if (!q) return; if (started) focusIds(q.split(",")); else pendingFocus = q; };

  // ----- focus pill: where am I, step the ranking, a real way back -----
  function renderPill() {
    pill.hidden = !picked;
    if (picked) {
      const r = ranked(), o = owner(picked), at = o ? r.indexOf(o) : -1, c = nbrs.get(picked).length;
      pill.querySelector("b").textContent = picked.kind === "kol" ? picked.name : short(picked.id);
      pill.querySelector("small").textContent = picked.kind === "kol" ? `${at >= 0 ? `#${at + 1} of ${r.length}` : "not in this ranking"} · ${c} wallet${c === 1 ? "" : "s"}` : picked.kind === "bridge" ? `shared by ${c} KOLs` : `wallet of ${o?.name || "a KOL"}`;
    }
    refreshInsets();
  }
  function step(d) {
    const r = ranked();
    if (!r.length) return;
    const o = picked && owner(picked), at = o ? r.indexOf(o) : -1;
    pick(r[at < 0 ? (d > 0 ? 0 : r.length - 1) : (at + d + r.length) % r.length], { force: true });
  }
  function unfocus() { const back = home; home = null; trailStack.length = 0; select(null); if (back) flyTo({ ...back }); }
  pill.addEventListener("click", (e) => {
    const f = e.target.closest("[data-f]")?.dataset.f;
    if (f === "prev") step(-1); else if (f === "next") step(1); else if (f === "back") unfocus();
    else if (f === "ev") ev.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  });

  // ----- receipts that move the map: fly links and the crumb trail -----
  ev.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fly], [data-crumb]");
    if (!b) return;
    if (b.dataset.crumb !== undefined) { const i = +b.dataset.crumb, n = trailStack[i]; trailStack.length = i; if (n) pick(n, { force: true, push: false }); }
    else { const i = idx.get(b.dataset.fly); if (i !== undefined) pick(nodes[i], { force: true }); }
    const r = stage.getBoundingClientRect();
    if (!expanded && (r.bottom < 60 || r.top > innerHeight - 60)) stage.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  });

  // ----- Find a KOL or wallet -----
  const hay = nodes.map((n) => [n, `${n.name || ""} ${n.username || ""} ${n.x || ""}`.toLowerCase(), n.id.toLowerCase()]);
  let hits = [], hi = 0;
  function search(q) {
    q = q.trim().toLowerCase().replace(/^@/, "");
    if (!q) return [];
    const sc = ([, name, id]) => (name.startsWith(q) ? 0 : name.includes(" " + q) ? 1 : name.includes(q) ? 2 : id.startsWith(q) ? 3 : q.length >= 4 && id.includes(q) ? 4 : 9);
    return hay.map((e) => [sc(e), e[0]]).filter(([s]) => s < 9)
      .sort((a, b) => a[0] - b[0] || (b[1].kind === "kol") - (a[1].kind === "kol") || b[1].r - a[1].r)
      .slice(0, 6).map(([, n]) => n);
  }
  function showList(on) { fl.hidden = !on; fq.setAttribute("aria-expanded", String(on)); }
  function mark() {
    fl.querySelectorAll("[data-i]").forEach((li) => li.setAttribute("aria-selected", String(+li.dataset.i === hi)));
    if (hits.length) fq.setAttribute("aria-activedescendant", "mf-" + hi); else fq.removeAttribute("aria-activedescendant");
  }
  function renderFind() {
    hits = search(fq.value); hi = 0; showList(!!fq.value.trim());
    fl.innerHTML = hits.length ? hits.map((n, i) => `<li role="option" id="mf-${i}" data-i="${i}">${n.pfp ? `<img src="${esc(n.pfp)}" alt="" referrerpolicy="no-referrer">` : `<i class="${n.kind === "bridge" ? "b" : ""}"></i>`}<span>${esc(n.kind === "kol" ? n.name : short(n.id))}</span><small>${n.kind === "kol" ? nbrs.get(n).length + " wallets" : "of " + esc(owner(n)?.name || "a KOL")}</small></li>`).join("") : '<li aria-disabled="true">No match on the map</li>';
    mark();
  }
  function choose(n) { if (!n) return; window.track?.("map", "find:" + n.kind); fq.value = ""; showList(false); pick(n, { force: true }); cv.focus({ preventScroll: true }); }
  fq.addEventListener("input", renderFind);
  fq.addEventListener("focus", () => { if (fq.value.trim()) renderFind(); });
  fq.addEventListener("keydown", (e) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; mark(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fq.value = ""; showList(false); cv.focus({ preventScroll: true }); }
  });
  findEl.addEventListener("submit", (e) => { e.preventDefault(); choose(hits[hi]); });
  fl.addEventListener("pointerdown", (e) => e.preventDefault()); // keep the input focused so the click lands
  fl.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) choose(hits[+li.dataset.i]); });
  fq.addEventListener("blur", () => setTimeout(() => showList(false), 150));

  let hintT = 0, hints = 0;
  function hint(text) {
    if (hintEl.classList.contains("on")) { clearTimeout(hintT); hintT = setTimeout(() => hintEl.classList.remove("on"), 1600); return; }
    if (hints >= 3) return;
    hints++; hintEl.textContent = text; hintEl.classList.add("on");
    hintT = setTimeout(() => hintEl.classList.remove("on"), 1600);
  }

  // ----- pointers: mouse, pen and touch in one path -----
  const pts = new Map();
  let gest = null, downPt = null, moved = false, lastTap = { t: 0, x: 0, y: 0 };
  function startPinch() {
    const [a, b] = [...pts.values()];
    dragI = -1; moved = true; // a pinch is never a tap
    gest = { kind: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y) || 1, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: { k: view.k, x: view.x, y: view.y } };
  }
  cv.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const p = local(e);
    pts.set(e.pointerId, p);
    try { cv.setPointerCapture(e.pointerId); } catch {}
    if (e.pointerType === "mouse") engaged = true; // from now on the wheel moves the map
    fling = null; anim = null; goal = null; wake();
    trail = [{ x: p.x, y: p.y, t: e.timeStamp }];
    if (pts.size === 2) return startPinch();
    if (pts.size > 2) return;
    downPt = p; moved = false;
    const n = hit(p, e.pointerType !== "mouse");
    if (n) { const q = toWorld(p); gest = { kind: "node", n, ox: X[n.i] - q.x, oy: Y[n.i] - q.y }; }
    else gest = { kind: "pan", x: p.x, y: p.y, v: { k: view.k, x: view.x, y: view.y } };
  });
  cv.addEventListener("pointermove", (e) => {
    const p = local(e);
    if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
    if (gest?.kind === "pinch") {
      if (pts.size < 2) return;
      const [a, b] = [...pts.values()], g = gest;
      const k = softK(g.v.k * Math.hypot(a.x - b.x, a.y - b.y) / g.d);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const wx = (g.m.x - w / 2 - g.v.x) / g.v.k, wy = (g.m.y - h / 2 - g.v.y) / g.v.k; // zoom around the fingers, and pan with them
      Object.assign(view, soft({ k, x: m.x - w / 2 - wx * k, y: m.y - h / 2 - wy * k }));
      trail.push({ x: m.x, y: m.y, t: e.timeStamp }); while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
      userMoved = true; kick(); return;
    }
    if (gest && !moved && Math.hypot(p.x - downPt.x, p.y - downPt.y) > (e.pointerType === "mouse" ? 4 : 10)) moved = true;
    if (gest?.kind === "pan" && moved) {
      trail.push({ x: p.x, y: p.y, t: e.timeStamp }); while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
      Object.assign(view, soft({ k: view.k, x: gest.v.x + p.x - gest.x, y: gest.v.y + p.y - gest.y }));
      userMoved = true; cv.style.cursor = "grabbing"; kick(); return;
    }
    if (gest?.kind === "node" && moved) { // drag a bubble; it stays where you drop it
      const q = toWorld(p), i = gest.n.i;
      dragI = i; X[i] = q.x + gest.ox; Y[i] = q.y + gest.oy;
      heat = Math.max(heat, 0.08); userMoved = true; cv.style.cursor = "grabbing"; kick(); return;
    }
    if (!gest && e.pointerType === "mouse") {
      const n = hit(p, false);
      if (n !== hover) { hover = n; wake(); kick(); }
      cv.style.cursor = n ? "pointer" : "grab";
    }
  });
  function end(e) {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (gest?.kind === "pinch") {
      if (pts.size === 1) { const [p] = pts.values(); gest = { kind: "pan", x: p.x, y: p.y, v: { k: view.k, x: view.x, y: view.y } }; downPt = p; trail = [{ x: p.x, y: p.y, t: e.timeStamp }]; }
      else if (!pts.size) { gest = null; springBack(); }
      return;
    }
    const g = gest; gest = null; cv.style.cursor = "grab";
    if (dragI >= 0) { PIN[dragI] = 1; dragI = -1; }
    if (!g) return;
    if (e.type === "pointercancel") { springBack(); if (e.pointerType === "touch" && !expanded) hint("Use two fingers to move the map, or tap Expand"); return; }
    if (moved) { if (g.kind === "pan") release(e); return; }
    const p = local(e), now = performance.now();
    if (now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
      lastTap.t = 0;
      const n2 = hit(p, e.pointerType !== "mouse");
      if (n2) pick(n2, { force: true }); else zoomAt(p, e.shiftKey ? 0.5 : 2, true);
      return;
    }
    lastTap = { t: now, x: p.x, y: p.y };
    if (e.pointerType === "touch" && !(g.kind === "node" && g.n.r * view.k >= 18)) { // a finger on a crowd of specks: zoom in first
      const c = hitAll(p);
      if (c.length >= 2 && view.k < K_MAX * 0.9) {
        const smallest = Math.min(...c.map((n) => n.r * view.k));
        if (smallest < 10) {
          zoomAt(p, Math.max(1.4, Math.min(3, 22 / smallest)), true);
          if (!reduce) pulse = { x: p.x, y: p.y, t: performance.now() };
          lastTap.t = 0; return; // so the next tap is not read as a double tap
        }
      }
    }
    if (g.kind === "node") window.track?.("map", "select:" + g.n.kind);
    if (g.kind === "node") pick(g.n); else select(null); // tap empty space to clear, the camera stays
  }
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", end);
  cv.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { engaged = false; if (hover) { hover = null; kick(); } } });
  // two fingers: stop the page from scrolling so the pinch reaches us (one finger still scrolls the page)
  cv.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  cv.addEventListener("wheel", (e) => {
    if (!engaged && !expanded && !e.ctrlKey && !e.metaKey) { hint(mac ? "Click the map to explore: scroll moves it, pinch zooms" : "Click the map, or hold Ctrl, to zoom"); return; } // let the page scroll
    e.preventDefault();
    fling = null; wake();
    if (e.deltaX && !e.shiftKey) padSeen = true; // a sideways scroll means a touchpad: two fingers pan from now on
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1;
    const ddx = e.deltaX * unit, ddy = e.deltaY * unit;
    if (!e.ctrlKey && !e.metaKey && (padSeen || e.shiftKey)) {
      goal = null; anim = null;
      const mx = e.shiftKey && !ddx ? ddy : ddx, my = e.shiftKey ? 0 : ddy;
      Object.assign(view, clampXY({ k: view.k, x: view.x - mx, y: view.y - my }));
      userMoved = true;
      if (mac && !panHinted) { panHinted = true; hint("Pinch or Cmd + scroll to zoom"); }
      kick(); return;
    }
    const notch = e.deltaMode !== 0 || (!e.ctrlKey && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50); // a real wheel notch glides
    zoomAt(local(e), Math.exp(-ddy * (e.ctrlKey ? 0.01 : 0.0015)), notch); // pinch stays 1:1 with the fingers
  }, { passive: false });
  cv.addEventListener("keydown", (e) => {
    const c = { x: w / 2, y: h / 2 }, s = 60, v = tgt(), mod = e.ctrlKey || e.metaKey || e.altKey;
    const full = () => (expanded ? closeFull() : openFull());
    const act = { "+": () => zoomAt(c, 1.4, true), "=": () => zoomAt(c, 1.4, true), "-": () => zoomAt(c, 1 / 1.4, true), "0": fit,
      ArrowLeft: () => setView({ ...v, x: v.x + s }, true), ArrowRight: () => setView({ ...v, x: v.x - s }, true),
      ArrowUp: () => setView({ ...v, y: v.y + s }, true), ArrowDown: () => setView({ ...v, y: v.y - s }, true),
      "[": () => step(-1), "]": () => step(1), "/": () => fq.focus(), f: full, F: full,
      Escape: () => (picked ? unfocus() : expanded ? closeFull() : null) }[e.key];
    if (!act || (mod && /^[fF\/[\]]$/.test(e.key))) return;
    fling = null;
    if (act() !== null) e.preventDefault(); // only when something acted
  });

  // ----- buttons + full screen (a history step, so Back closes it) -----
  function setExpanded(on) {
    if (w && !picked && !goal && !anim && Math.abs(Math.log(view.k / fitView().k)) < 0.05) userMoved = false; // was showing the whole map: refit to the new size
    expanded = on;
    wrap.classList.toggle("map-full-on", on);
    document.documentElement.style.overflow = on ? "hidden" : ""; // inline: scoped CSS cannot reach <html>
    fullBtn.textContent = on ? "Close" : "Expand";
    fullBtn.setAttribute("aria-label", on ? "Close full screen" : "Full screen map");
    if (on) cv.focus({ preventScroll: true });
    refreshInsets();
  }
  function openFull() { if (expanded) return; fullId = Date.now(); history.pushState({ ...(history.state || {}), mapFull: fullId }, "", location.href); setExpanded(true); }
  function closeFull() { if (!expanded) return; if (history.state?.mapFull === fullId) history.back(); else setExpanded(false); }
  addEventListener("keydown", (e) => { if (e.key === "Escape" && expanded && !e.defaultPrevented) closeFull(); });
  addEventListener("popstate", () => { if (expanded && history.state?.mapFull !== fullId) { setExpanded(false); writeUrl(); } });
  window.mapCollapse = () => { if (expanded) setExpanded(false); };
  ctlEl.addEventListener("click", (e) => {
    const z = e.target.closest("[data-z]")?.dataset.z, c = { x: w / 2, y: h / 2 };
    if (z === "in") zoomAt(c, 1.5, true);
    else if (z === "out") zoomAt(c, 1 / 1.5, true);
    else if (z === "fit") fit();
    else if (z === "full") (expanded ? closeFull() : openFull());
  });

  // ----- size: wait until the section is actually shown (nav.js hides it with display:none) -----
  function size() {
    const r = cv.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    w = r.width; h = r.height;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    if (!started) { started = true; seed(w / h); settleFor(reduce ? 2000 : 120); } // ~60ms for today's 146 nodes; bigger graphs finish settling live
    refreshInsets();
    const f = fitView();
    if (!userMoved) Object.assign(view, f); else clampView(view);
    if (goal) goal = { k: goal.k, x: goal.x, y: goal.y }; // the glide anchor was in old pixels
    if (pendingFocus) { const q = pendingFocus; pendingFocus = null; focusIds(q.split(",")); }
    if (window.__mapPending) { applyMetric(window.__mapPending); window.__mapPending = null; }
    draw(performance.now()); // resizing wiped the bitmap: repaint now, no blank frame
    kick();
  }
  new ResizeObserver(size).observe(cv);
  addEventListener("resize", size); // also catches devicePixelRatio changes (browser zoom, other monitor)
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }).observe(cv);
}

// ---------- map stats: the same filters as the boards, kept in sync both ways ----------
const MAP_STATS = [
  { id: "profit", label: "Most profit", periods: false, show: (v) => "+" + usd(v) },
  { id: "extracted", label: "Sold after the KOL bought", periods: true, show: (v) => usd(v) },
  { id: "wallets", label: "Most linked wallets", periods: false, show: (v) => String(v) },
  { id: "followers_lost", whale: true, label: "Followers lost most", periods: true, show: (v) => "-" + usd(v) },
  { id: "followers_made", whale: true, label: "Followers made most", periods: true, show: (v) => "+" + usd(v) },
  { id: "calls", label: "Most callouts", periods: true, show: (v) => v.toLocaleString("en-US") },
  { id: "followers", label: "Most followers", periods: false, show: (v) => (v >= 1000 ? Math.round(v / 1000) + "K" : String(v)) },
];
const MAP_PERIODS = [["24h", "24h", 864e5, "daily"], ["7d", "7 days", 7 * 864e5, "weekly"], ["30d", "30 days", 30 * 864e5, "monthly"], ["2026", "All of 2026", null, "allTime"]];
const BOARD_TO_MAP = { profit: "profit", extracted: "extracted", side: "wallets", followers_lost: "followers_lost", followers_made: "followers_made", followers: "followers" };
const DIR_TO_MAP = { wallets: "wallets", extracted: "extracted", followers_lost: "followers_lost", followers_made: "followers_made", calls: "calls", followers: "followers" };
const DIR_PERIOD = { daily: "24h", weekly: "7d", monthly: "30d", allTime: "2026" };
let mapSel = { id: "profit", period: "2026" }, mapGraph = null, mapIds = null;
async function mapIdentities() {
  if (!mapIds) mapIds = identities().then((g) => g.data || { identities: [] }).then((j) => {
    const byWallet = new Map();
    // a wallet claimed by two people: keep the one with the most data (the directory makes the same call)
    const weight = (i) => (i.extracted?.length || 0) + (i.wallets?.length || 0) + (i.callouts ? 1 : 0);
    for (const i of j.identities) for (const w of i.wallets) if (w.wallet) { const cur = byWallet.get(w.wallet); if (!cur || weight(i) > weight(cur)) byWallet.set(w.wallet, i); }
    return byWallet;
  }).catch(() => new Map());
  return mapIds;
}
async function mapValues(sel) {
  const stat = MAP_STATS.find((s) => s.id === sel.id) || MAP_STATS[0];
  const per = MAP_PERIODS.find((p) => p[0] === sel.period) || MAP_PERIODS[3];
  const since = per[2] ? Date.now() - per[2] : Date.parse("2026-01-01T00:00:00Z");
  const byWallet = await mapIdentities();
  const values = new Map();
  for (const n of mapGraph?.nodes || []) {
    if (n.kind !== "kol") continue;
    const i = byWallet.get(n.id);
    let v = null;
    if (stat.id === "profit") v = n.realized > 0 ? n.realized : null;
    else if (stat.id === "followers") v = n.followers || i?.followers || null;
    else if (i && stat.id === "wallets") v = i.wallets.length > 1 ? i.wallets.length - 1 : null;
    else if (i && stat.id === "extracted") v = (i.extracted || []).filter(([at]) => Date.parse(at) >= since).reduce((a, [, u]) => a + u, 0) || null;
    else if (i && stat.id === "followers_lost") { const t = i.callouts?.[per[3]]?.tailPnl24h; v = t < 0 ? -t : null; }
    else if (i && stat.id === "followers_made") { const t = i.callouts?.[per[3]]?.tailPnl24h; v = t > 0 ? t : null; }
    else if (i && stat.id === "calls") v = i.callouts?.[per[3]]?.calls || null;
    if (v > 0) values.set(n.id, v);
  }
  const label = stat.periods ? `${stat.label}, ${per[1]}` : stat.label;
  return { id: stat.id, label, values, show: stat.show };
}
function drawMapChips() {
  const el = $("[data-map-stats]");
  if (!el) return;
  const stat = MAP_STATS.find((s) => s.id === mapSel.id) || MAP_STATS[0];
  const locked = (s) => s.whale && mapTier !== "whale";
  el.innerHTML = `<div class="map-chips">${MAP_STATS.map((s) => `<button type="button" class="fchip${locked(s) ? " gold" : ""}" aria-pressed="${s.id === stat.id}" data-ms="${s.id}"${locked(s) ? ' title="Whales only (10M $Printer)"' : ""}>${locked(s) ? lockIcon : ""}${locked(s) ? `<span>${s.label}</span>` : s.label}</button>`).join("")}</div>
    ${locked(stat) ? lockHtml("whale", "the map sized by what each KOL's followers made or lost 24h after the call", { compact: true }) : ""}
    ${stat.periods ? `<div class="map-chips per">${MAP_PERIODS.map(([id, l]) => `<button type="button" class="pchip" aria-pressed="${id === mapSel.period}" data-mp="${id}">${l}</button>`).join("")}</div>` : ""}`;
  el.querySelectorAll("[data-ms]").forEach((b) => (b.onclick = () => { track("map", "chip:" + b.dataset.ms); setMapStat(b.dataset.ms, mapSel.period); }));
  el.querySelectorAll("[data-mp]").forEach((b) => (b.onclick = () => { track("map", "period:" + b.dataset.mp); setMapStat(mapSel.id, b.dataset.mp); }));
}
// called by the map chips, the KOL board and the Every KOL list
let mapTier = "free";
async function setMapStat(id, period) {
  if (!id) return;
  const sel = (mapSel = { id, period: period || mapSel.period });
  mapTier = (await me())?.tier || "free";
  if (sel !== mapSel) return;
  drawMapChips();
  if (!mapGraph) return;
  if (MAP_STATS.find((s) => s.id === sel.id)?.whale && mapTier !== "whale") { if (window.mapMetric) window.mapMetric(null); else window.__mapPending = null; return; }
  // Most profit is the map's own default (KOLs sized by realized profit); the other stats resize and fade
  const m = sel.id === "profit" ? null : await mapValues(sel);
  if (sel !== mapSel) return; // a newer choice was made while this one loaded
  if (window.mapMetric) window.mapMetric(m); else window.__mapPending = m;
}
window.setMapStat = setMapStat;
window.syncMapFromBoard = (metricId, periodId) => { const id = BOARD_TO_MAP[metricId]; if (id) setMapStat(id, periodId); };
window.syncMapFromDir = (sortId, period) => { const id = DIR_TO_MAP[sortId]; if (id) setMapStat(id, DIR_PERIOD[period] || mapSel.period); };

function showEvidence(n, links) {
  const el = $("[data-evidence]");
  const solscan = (s, kind = "account") => `https://solscan.io/${kind}/${s}`;
  const fly = (m, text) => `<button type="button" class="fly" data-fly="${esc(m.id)}">${esc(text)}</button>`; // moves the map there
  if (n.kind === "kol") {
    const mine = links.filter((l) => l.s === n);
    const kol = KOLS.find((k) => k.summary.address === n.id);
    el.innerHTML = `<h3>${esc(n.name)}</h3><p>+${usd(n.realized || 0).replace("$-", "-$")} realized, ${(n.tokens || 0).toLocaleString("en-US")} coins. <a href="${solscan(n.id)}" target="_blank" rel="noopener">${short(n.id)}</a>${n.profile ? ` · <a href="/kol/${encodeURIComponent(n.profile)}">Profile</a>` : ""}</p>
      <p style="margin-top:8px">${mine.length ? `${mine.length} likely linked wallet${mine.length > 1 ? "s" : ""}:` : "No linked wallets found."}</p>
      <ul>${mine.map((l) => `<li>${fly(l.t, short(l.t.id))} · ${l.n} transfers (${l.in} in, ${l.out} out) <a class="ext" href="${solscan(l.t.id)}" target="_blank" rel="noopener">Solscan</a></li>`).join("")}</ul>
      ${kol ? `<p style="margin-top:12px"><button class="ghost" type="button" data-print-kol>Print ${esc(n.name)}'s recap</button></p>` : ""}`;
    const btn = el.querySelector("[data-print-kol]");
    if (btn) btn.onclick = () => openPress(kol, `Printing ${n.name}`);
    return;
  }
  const mine = links.filter((l) => l.t === n);
  const hid = mine.find((l) => l.hidden);
  const who = (fallback) => (mine.length ? mine.map((l) => fly(l.s, l.s.name)).join(" and ") : esc(fallback.join(" and "))); // KOL names that fly
  if (hid) {
    el.innerHTML = `<h3>Possible hidden wallet of ${who(n.kols || [])}</h3>
      <p><a href="${solscan(n.id)}" target="_blank" rel="noopener">${n.id}</a></p>
      <p style="margin-top:8px"><b style="font-size:28px;color:var(--bad)">${Math.round(hid.score * 100)}%</b> link score</p>
      <ul>
        <li><b>${hid.sameBlocks}</b> of ${hid.shared} shared coins bought in the same block as the KOL</li>
        <li><b>${Math.round((hid.exclusivity || 0) * 100)}%</b> of the coins this wallet trades are the KOL's coins</li>
        <li>Money link: <b>${hid.funding || "none found"}</b></li>
        ${hid.txs.map((t) => `<li>Bought ${usd(t.amount)} · <a href="${solscan(t.tx, "tx")}" target="_blank" rel="noopener">its tx</a> · <a href="${solscan(t.kolTx, "tx")}" target="_blank" rel="noopener">KOL's tx</a></li>`).join("")}
      </ul>`;
    return;
  }
  el.innerHTML = `<h3>${n.kind === "bridge" ? "Shared by " + esc((n.kols || []).join(" and ")) : "Likely linked wallet of " + esc((n.kols || [])[0] || "")}</h3>
    <p><a href="${solscan(n.id)}" target="_blank" rel="noopener">${n.id}</a></p>
    <ul>${mine.map((l) => `<li>${fly(l.s, l.s.name)}: ${l.n} transfers, ${l.in} in and ${l.out} out, ${l.first?.slice(0, 10)} to ${l.last?.slice(0, 10)}<br>${l.txs.map((t) => `<a href="${solscan(t.tx, "tx")}" target="_blank" rel="noopener">${t.dir === "in" ? "sent to KOL" : "sent by KOL"} ${(+t.amount).toFixed(2)} ${esc(t.symbol)}</a>`).join("<br>")}</li>`).join("")}</ul>
    `;
}

// ---------- hero sprite (45 frames, 9 x 5) ----------
function waveSprite() {
  const el = $(".wave");
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let f = 0;
  setInterval(() => {
    f = (f + 1) % 45;
    if (!/^(home|recap)$/.test(document.documentElement.dataset.view)) return; // only while the hero is shown
    el.style.backgroundPosition = `${(f % 9) * 12.5}% ${Math.floor(f / 9) * 25}%`;
  }, 1000 / 24);
}

// ---------- boot ----------
// buttons first (a submit during load prints instead of reloading), then kols.json and coins.json together;
// the board, the coins and the map are built the first time their view is shown (nav.js onView)
async function initMap() {
  const gg = await gated("/data/graph.json");
  const g = gg.data;
  if (g) {
    mapTier = (await me())?.tier || "free";
    mapGraph = g; drawMapChips(); bubbleMap(g);
    $("[data-built]").textContent = `Built ${new Date(g.meta.builtAt).toLocaleString()}.`;
    if (mapSel.id !== "profit") setMapStat(mapSel.id, mapSel.period); // a ranking picked on the boards before the map was opened
  } else if (gg.locked) { const box = $("[data-map]")?.closest(".map-box") || $("[data-map]")?.parentElement; box?.classList.add("map-locked"); box?.insertAdjacentHTML("afterbegin", lockHtml(gg.locked, "the live bubble map")); }
}
async function boot() {
  $("[data-ask]").addEventListener("submit", async (e) => {
    e.preventDefault();
    const typed = $("#wallet").value.trim();
    if (typed) return printWallet(typed, { from: e.target });
    // signed in and nothing pasted: print their own wallet
    const m = await me();
    if (m?.wallet) return printWallet(m.wallet, { from: e.target });
    toast("Paste a Solana wallet, or sign in to print yours");
    $("#wallet").focus();
  });
  me().then((m) => { if (m?.wallet) $("#wallet").placeholder = "Paste a wallet, or tap Print for yours"; });
  $("[data-next]").onclick = nextSheet;
  $("[data-save]").onclick = savePng;
  $("[data-copyimg]").onclick = copyImage;
  $("[data-share]").onclick = share;
  $("[data-copy-link]").onclick = async () => { if (!current) return; track("card", "link"); await navigator.clipboard.writeText(recapUrl()); toast("Link copied"); };
  $("[data-close]").onclick = () => closePress();
  waveSprite();
  onView("map", initMap);
  // a direct load of a card: the panel shows now, the cards as soon as the data is in
  const m = location.pathname.match(/^\/recap\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/);
  if (m) printWallet(m[1], { nav: "landing" });
  const mc = location.pathname.match(/^\/coin\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/);
  if (mc) openCoinWhenReady(mc[1], { nav: "landing" });
  const [k, c] = await Promise.all([getJSON("/data/kols.json"), getJSON("/data/coins.json")]);
  KOLS = k?.recaps || [];
  COINS = c;
  isReady = true; readyResolve();
  renderChips();
  onView("kols", () => { renderFilters(); renderBoard(); loadBoardFollowers().then(() => { renderFilters(); if (metric.whale) renderBoard(); }); });
  onView("coins", renderCoins);
}
boot();
window.kolPfpByX = (x) => (x && KOLS.find((r) => r.summary.x?.toLowerCase() === String(x).toLowerCase())?.summary.pfp) || null;

// for the card maker on KOL profiles
export { cardSvg, playCard, svgToPng, sceneUri, pfpUri, imgUri, svgUrl, loadAssets, screenSvg };
