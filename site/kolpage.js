// KOL profile: recap.printer.fyi/kol/<x handle>. Who they are, their twin, a report card anyone can read in
// five seconds, every wallet tied to them with a % match, their callout record, a card maker to share
// any of it, and the community's comments.
import { mountComments } from "./community.js";
import { socialsHtml } from "./directory.js";
import { cardSvg, playCard, svgToPng, sceneUri, imgUri, loadAssets, themed, THEMES } from "./recap.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => { const s = Math.abs(v); const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0); return (v < 0 ? "-$" : "$") + t; };
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const SRC = { pump_profile: "own pump.fun profile", kolscan: "Kolscan", cabalspy: "CabalSpy", money_link: "money both ways", trading_behaviour: "trades like them" };
const PER = [["daily", "24h"], ["weekly", "7 days"], ["monthly", "30 days"], ["allTime", "All time"]];
const SCENES = ["builder", "rocket", "jammed", "coinrain", "explorer", "fishing", "paperhands", "breathless", "gift", "mirror", "party", "detective", "whale", "diamond"];

// Printer type from trading style (the same idea as wallet recaps, read from the KOL's own trades)
function printerType(st) {
  if (!st) return null;
  if (st.tradeUsd >= 2000) return { name: "Whale", scene: "whale" };
  if (st.quickShare >= 0.6 || st.fastest <= 3) return { name: "Speedrunner", scene: "breathless" };
  if (st.coinsPerDay >= 80) return { name: "Degen", scene: "coinrain" };
  if (st.holdMedian >= 86400) return { name: "Diamond", scene: "diamond" };
  return { name: "Discoverer", scene: "explorer" };
}
// Report card: a letter grade from public numbers, with one plain sentence each
// 26% reads as "about 1 in 4", 70% as "about 7 in 10"
const inN = (pct) => !pct ? "none of their calls doubled" : pct >= 50 ? `about ${Math.round(pct / 10)} in 10 calls doubled` : `about 1 in ${Math.max(2, Math.round(100 / pct))} calls doubled`;
const ago = (iso) => { const m = (Date.now() - Date.parse(iso)) / 60e3; return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
const grade = (v, cuts) => { const L = ["A", "B", "C", "D"]; for (let i = 0; i < cuts.length; i++) if (v >= cuts[i]) return L[i]; return "F"; };

function stats(id, p) {
  const c = id.callouts?.[p] || null;
  const since = p === "allTime" ? Date.parse("2026-01-01T00:00:00Z") : Date.now() - { daily: 864e5, weekly: 7 * 864e5, monthly: 30 * 864e5 }[p];
  const extracted = (id.extracted || []).filter(([at]) => Date.parse(at) >= since).reduce((a, [, u]) => a + u, 0);
  const hidden = id.wallets.filter((w) => w.sources.includes("trading_behaviour") || w.sources.includes("money_link")).length;
  const perBuyer = c?.tailBuyers && c.tailPnl24h != null ? c.tailPnl24h / c.tailBuyers : null;
  return { c, extracted, hidden, perBuyer };
}

function reportCard(id, p) {
  const { c, extracted, hidden, perBuyer } = stats(id, p);
  const tiles = [];
  if (c?.calls) tiles.push({ g: grade(c.twoX ?? 0, [60, 45, 30, 15]), big: `${Math.round(c.twoX ?? 0)}%`, label: "of their calls hit 2x", line: `${inN(c.twoX)} (${c.calls.toLocaleString("en-US")} calls)` });
  if (perBuyer != null) tiles.push({ g: grade(perBuyer, [5, 0, -5, -15]), big: usd(c.tailPnl24h), label: "people who bought after their calls, a day later", line: `${c.tailBuyers.toLocaleString("en-US")} buyers, about ${usd(perBuyer)} each`, bad: c.tailPnl24h < 0 });
  tiles.push({ big: String(id.wallets.length), label: `wallet${id.wallets.length === 1 ? "" : "s"} we can tie to them`, line: hidden ? `${hidden} found by following the money or trading patterns` : "only the ones they list publicly" });
  if (extracted) tiles.push({ big: usd(extracted), label: "their likely linked wallets sold within 30 min after the KOL's wallet bought", line: "estimate: wallets linked to them by trading patterns or money moving", bad: true });
  if (id.twin) tiles.push({ big: id.twin.name, label: "their KOL twin", line: `${id.twin.score}% the same trading style`, twin: id.twin });
  return tiles;
}

let STATE = null;
function headlines(id, p) {
  const name = id.names[0] || "they";
  const { c, extracted, perBuyer } = stats(id, p);
  const out = [];
  if (c?.calls) out.push(`${name} hits 2x on ${Math.round(c.twoX ?? 0)}% of calls`);
  if (perBuyer != null && c.tailPnl24h < 0) out.push(`buying ${name}'s calls cost people ${usd(-c.tailPnl24h)}`);
  if (perBuyer != null && c.tailPnl24h > 0) out.push(`${name}'s calls printed ${usd(c.tailPnl24h)} for followers`);
  if (id.wallets.length > 1) out.push(`${name} has ${id.wallets.length} wallets we can see`);
  if (extracted) out.push(`${name}'s likely linked wallets sold ${usd(extracted)} after the buy`);
  if (id.twin) out.push(`${name} trades like ${id.twin.name}`);
  out.push(`${name}'s 2026, printed.`);
  return out;
}
// [key, label, value(id, period), show(v), tone(v)] for the card's stat boxes
const STAT_OPTIONS = [
  ["calls", "Callouts", (id, p) => stats(id, p).c?.calls || null, (v) => String(v)],
  ["twox", "Hit 2x", (id, p) => stats(id, p).c?.twoX ?? null, (v) => Math.round(v) + "%"],
  ["buyers", "Buyers after calls", (id, p) => stats(id, p).c?.tailBuyers || null, (v) => v.toLocaleString("en-US")],
  ["after", "Those buyers, 24h", (id, p) => stats(id, p).c?.tailPnl24h ?? null, (v) => usd(v), (v) => (v < 0 ? "bad" : "blue")],
  ["wallets", "Wallets tied", (id) => id.wallets.length, (v) => String(v)],
  ["extracted", "Linked wallets sold", (id, p) => stats(id, p).extracted || null, (v) => usd(v), () => "bad"],
  ["twin", "Trades like", (id) => id.twin?.name ?? null, (v) => v],
  ["type", "Printer type", (id) => printerType(id.style)?.name ?? null, (v) => v],
  ["followers", "Followers", (id) => id.followers || null, (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "K" : String(v))],
];

function renderMaker() {
  const { id } = STATE;
  const box = $("[data-maker]");
  const heads = headlines(id, STATE.period);
  if (!STATE.customHead && !heads.includes(STATE.headline)) STATE.headline = heads[0];
  const avail = STAT_OPTIONS.filter(([, , val]) => val(id, STATE.period) != null);
  if (!STATE.stats) STATE.stats = avail.slice(0, 4).map(([k]) => k);
  STATE.stats = STATE.stats.filter((k) => avail.some(([a]) => a === k));
  box.style.minHeight = box.offsetHeight ? box.offsetHeight + "px" : ""; // keep the page still while it redraws
  box.innerHTML = `
    <div class="mk-preview"><div class="mk-sheet" data-mk-sheet></div>
      <div class="mk-actions"><button type="button" data-mk="copy">Copy image</button><button type="button" class="ghost" data-mk="save">Save PNG</button><button type="button" class="ghost" data-mk="post">Post on X</button><button type="button" class="ghost" data-mk="link">Copy link</button><button type="button" class="ghost" data-mk="replay">Replay</button></div></div>
    <div class="mk-opts">
      <p class="mk-l">Headline</p><div class="mk-chips">${heads.map((h) => `<button type="button" class="mchip" aria-pressed="${h === STATE.headline && !STATE.customHead}" data-head="${esc(h)}">${esc(h)}</button>`).join("")}</div>
      <input class="mk-own" maxlength="60" placeholder="or write your own (60 characters)" value="${esc(STATE.customHead || "")}">
      <p class="mk-l">Stats (up to 4)</p><div class="mk-chips">${avail.map(([k, label]) => `<button type="button" class="mchip" aria-pressed="${STATE.stats.includes(k)}" data-stat="${k}">${label}</button>`).join("")}</div>
      <p class="mk-l">Time</p><div class="mk-chips">${PER.map(([p, l]) => `<button type="button" class="mchip" aria-pressed="${p === STATE.period}" data-per="${p}">${l}</button>`).join("")}</div>
      <p class="mk-l">Lil Printer scene</p><div class="mk-scenes">${SCENES.map((s) => `<button type="button" class="mscene" aria-pressed="${s === STATE.scene}" data-scene="${s}" title="${s}"><img src="/assets/scenes/${s}.webp" alt="${s}" loading="lazy"></button>`).join("")}</div>
      <p class="mk-l">Paper</p><div class="mk-chips">${["paper", "night", "gold"].map((t) => `<button type="button" class="mchip" aria-pressed="${t === STATE.theme}" data-theme="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>
    </div>`;
  const set = (k, v) => { STATE[k] = v; renderMaker(); };
  box.querySelectorAll("[data-head]").forEach((b) => (b.onclick = () => { STATE.customHead = ""; set("headline", b.dataset.head); }));
  box.querySelector(".mk-own").oninput = (e) => { STATE.customHead = e.target.value; clearTimeout(STATE.t); STATE.t = setTimeout(() => drawSheet(false), 250); };
  box.querySelectorAll("[data-stat]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.stat;
    STATE.stats = STATE.stats.includes(k) ? STATE.stats.filter((x) => x !== k) : [...STATE.stats, k].slice(-4);
    renderMaker();
  }));
  box.querySelectorAll("[data-per]").forEach((b) => (b.onclick = () => set("period", b.dataset.per)));
  box.querySelectorAll("[data-scene]").forEach((b) => (b.onclick = () => set("scene", b.dataset.scene)));
  box.querySelectorAll("[data-theme]").forEach((b) => (b.onclick = () => set("theme", b.dataset.theme)));
  box.querySelectorAll("[data-mk]").forEach((b) => (b.onclick = () => act(b.dataset.mk)));
  drawSheet(true);
}

async function drawSheet(animate) {
  const { id } = STATE;
  await loadAssets();
  if (STATE.pfp === undefined) STATE.pfp = await imgUri(id.pfp || id.pumpPfp);
  const scene = await sceneUri(STATE.scene);
  const pal = THEMES[STATE.theme] || THEMES.paper;
  const cells = STATE.stats.map((k) => {
    const [, label, val, show, tone] = STAT_OPTIONS.find(([a]) => a === k);
    const v = val(id, STATE.period);
    const t = tone ? tone(v) : "ink";
    return [label, show(v), pal[t] || pal.ink];
  });
  const card = { kind: "custom", big: STATE.customHead || STATE.headline, cells, sceneUri: scene, caption: STATE.scene === "detective" ? "follow the money" : "" };
  const svg = themed(STATE.theme, () => cardSvg(card, { name: id.names[0] || id.username || "", x: id.x, _pfp: STATE.pfp }));
  STATE.svg = svg;
  const sheet = $("[data-mk-sheet]");
  sheet.innerHTML = svg;
  const el = sheet.querySelector("svg");
  el.removeAttribute("width"); el.removeAttribute("height");
  if (animate) playCard(el, card);
}

async function act(what) {
  const { id } = STATE;
  const link = `https://recap.printer.fyi/kol/${id.x || id.key}`;
  const text = `${STATE.customHead || STATE.headline}${id.x ? ` @${id.x}` : ""}\n\nthe on-chain record:`;
  if (what === "replay") return drawSheet(true);
  if (what === "link") { await navigator.clipboard.writeText(link); return flash("Link copied"); }
  const blob = await svgToPng(STATE.svg);
  if (what === "copy") {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); flash("Image copied. Paste it in your post."); }
    catch { flash("This browser blocked copying images. Use Save PNG."); }
  }
  if (what === "save") { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `printer-${id.x || "kol"}-card.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); flash("Saved"); }
  if (what === "post") {
    const file = new File([blob], "printer-kol-card.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: text + " " + link }); return; } catch {} }
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`, "_blank", "noopener");
  }
}
function flash(t) { const el = $("[data-mk-flash]"); el.textContent = t; el.classList.add("on"); clearTimeout(flash.t); flash.t = setTimeout(() => el.classList.remove("on"), 1800); }

async function show(key) {
  const j = await fetch("/data/identities.json").then((r) => r.json()).catch(() => null);
  const id = j?.identities.find((i) => i.key === key.toLowerCase() || i.x === key.toLowerCase());
  const el = $("[data-kolpage]");
  if (!id) { el.hidden = false; el.innerHTML = `<p>No KOL found for "${esc(key)}". <a href="/kols">See every KOL</a>.</p>`; return; }
  const name = id.names[0] || id.username || (id.x ? "@" + id.x : "unknown");
  document.title = `${name} on Printer.fyi | wallets, callouts and receipts`;
  const type = printerType(id.style);
  STATE = { id, period: "allTime", scene: type?.scene || "detective", theme: "paper", headline: null, customHead: "", stats: null, pfp: undefined };
  el.hidden = false;
  el.innerHTML = `
    <div class="kp-head">
      ${id.pfp || id.pumpPfp ? `<img class="kp-pfp" src="${esc(id.pfp || id.pumpPfp)}" alt="" referrerpolicy="no-referrer">` : ""}
      <div class="kp-who"><p class="kicker">KOL profile${type ? ` · Printer type: ${type.name}` : ""}</p><h2>${esc(name)}</h2>
        <div class="kp-line">${id.x ? `<a class="fbtn x sm" href="https://x.com/intent/follow?screen_name=${esc(id.x)}" target="_blank" rel="noopener">Follow @${esc(id.x)}</a>` : ""}<div class="dir-soc">${socialsHtml(id.socials)}</div>${id.followers ? `<span class="fine">${id.followers.toLocaleString("en-US")} followers on pump.fun</span>` : ""}</div>
        ${id.bio ? `<p class="kp-bio">${esc(id.bio)}</p>` : ""}</div>
      ${id.twin ? `<a class="kp-twin" href="/kol/${encodeURIComponent(id.twin.x || id.twin.key || "")}">${id.twin.pfp ? `<img src="${esc(id.twin.pfp)}" alt="" referrerpolicy="no-referrer">` : ""}<span><small>KOL twin</small><b>${esc(id.twin.name)}</b><em>${id.twin.score}% same style</em></span></a>` : ""}
    </div>
    <div class="kp-pers">${PER.map(([p, l]) => `<button type="button" class="pchip" aria-pressed="${p === "allTime"}" data-kp-per="${p}">${l}</button>`).join("")}</div>
    <div class="kp-report" data-kp-report></div>
    <p class="fine kp-attr">Callout numbers from pump.fun's public stats${id.calloutsAt ? `, updated ${ago(id.calloutsAt)}` : ""}. Trades, prices and wallets: <a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a>. Linked wallets are estimates, each with its % and transactions.</p>
    <h3 class="kp-sub">Make a card</h3>
    <div class="maker" data-maker></div><div class="mk-flash" data-mk-flash role="status"></div>
    <div class="kp-grid">
      <div class="kp-box"><h3>Wallets tied to ${esc(name)}</h3><ul class="kp-wallets">${id.wallets.map((w) => `<li>
        <a class="wchip m${w.match >= 85 ? "hi" : w.match >= 60 ? "mid" : "lo"}" href="/recap/${w.wallet}">${short(w.wallet)} <b>${w.match}%</b></a>
        <span>${w.sources.map((s) => SRC[s] || s).join(" + ")}${w.notes.length ? `<br><small>${esc(w.notes.join("; "))}</small>` : ""}${w.disputed ? `<br><small class="warn">also claimed for @${esc(w.disputed.join(", @"))}</small>` : ""}</span>
        <a class="fine" href="https://solscan.io/account/${w.wallet}" target="_blank" rel="noopener">Solscan</a></li>`).join("")}</ul></div>
      <div class="kp-box"><h3>Callout record</h3>${id.callouts ? `<table class="kp-table"><thead><tr><th></th>${PER.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>
        <tr><td>Callouts</td>${PER.map(([p]) => `<td>${id.callouts[p]?.calls ?? "-"}</td>`).join("")}</tr>
        <tr><td>Hit 2x</td>${PER.map(([p]) => `<td>${id.callouts[p]?.twoX != null ? Math.round(id.callouts[p].twoX) + "%" : "-"}</td>`).join("")}</tr>
        <tr><td>Buyers after the call</td>${PER.map(([p]) => `<td>${id.callouts[p]?.tailBuyers?.toLocaleString("en-US") ?? "-"}</td>`).join("")}</tr>
        <tr><td>Those buyers, 24h later</td>${PER.map(([p]) => { const v = id.callouts[p]?.tailPnl24h; return `<td class="${v < 0 ? "neg" : v > 0 ? "pos" : ""}">${v != null ? usd(v) : "-"}</td>`; }).join("")}</tr>
      </tbody></table><p class="fine">pump.fun's public callout stats.</p>` : `<p class="fine">No pump.fun callouts seen for this wallet yet.</p>`}</div>
    </div>
    <div class="kp-comments" data-kp-comments></div>`;
  const drawReport = (p) => {
    $("[data-kp-report]").innerHTML = reportCard(id, p).map((t) => {
      const inner = `${t.g ? `<span class="rc-grade g${t.g}">${t.g}</span>` : ""}${t.twin?.pfp ? `<img class="rc-twin" src="${esc(t.twin.pfp)}" alt="" referrerpolicy="no-referrer">` : ""}<b>${esc(t.big)}</b><span>${esc(t.label)}</span><small>${esc(t.line)}</small>`;
      return t.twin ? `<a class="rc-tile twin" href="/kol/${encodeURIComponent(t.twin.x || t.twin.key || "")}">${inner}</a>` : `<div class="rc-tile ${t.bad ? "bad" : ""}">${inner}</div>`;
    }).join("");
    el.querySelectorAll("[data-kp-per]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kpPer === p)));
  };
  el.querySelectorAll("[data-kp-per]").forEach((b) => (b.onclick = () => { drawReport(b.dataset.kpPer); STATE.period = b.dataset.kpPer; renderMaker(); }));
  drawReport("allTime");
  renderMaker();
  mountComments($("[data-kp-comments]"), "kol:" + id.key.replace(/[^a-z0-9_.-]/gi, "-").slice(0, 60), { title: `The community on ${name}` });
  scrollTo({ top: el.getBoundingClientRect().top + scrollY - 76, behavior: "smooth" });
}

const m = location.pathname.match(/^\/kol\/([^/]+)/);
if (m) show(decodeURIComponent(m[1]));
