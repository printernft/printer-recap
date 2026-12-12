// Type-ahead for the header search: KOLs (name or @handle, with their face), coins ($ticker or name: the KOL coins
// and every Printer launch), and wallets we know. Arrow keys and Enter pick one; a full wallet address still works.
import { track } from "./track.js?v=fb2377c6d8";
import { identities } from "./access.js?v=fb2377c6d8";
import { getJSON } from "./data.js?v=fb2377c6d8";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const short = (a) => a.slice(0, 4) + "..." + a.slice(-4);
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let DATA = null;
function load() {
  if (DATA) return DATA;
  DATA = Promise.all([
    identities().then((g) => g.data || { identities: [] }), // the same copy the directory and KOL pages use
    getJSON("/data/coins.json").then((j) => j || { coins: [] }),
    fetch("/api/launches").then((r) => (r.ok ? r.json() : { rows: [] })).catch(() => ({ rows: [] })),
    getJSON("/data/pump-users.json").then((j) => j || []),
  ]).then(([ids, coins, launches, pumpUsers]) => {
    const kols = ids.identities.map((i) => ({ kind: "kol", name: i.names[0] || i.username || "@" + i.x, x: i.x, key: i.x || i.key, pfp: i.pfp || i.pumpPfp, followers: i.followers || 0, wallets: i.wallets.filter((w) => w.wallet).map((w) => w.wallet), hay: [i.x, i.key, ...i.names].filter(Boolean).join(" ").toLowerCase() }));
    const coinList = [
      { kind: "coin", symbol: "Printer", name: "Printer", href: "/printer", image: "/assets/printer-icon.svg", hay: "printer $printer" },
      ...(coins.coins || []).map((c) => ({ kind: "coin", symbol: c.symbol, name: c.name, href: "/coin/" + c.address, image: c.image, note: "KOL coin", hay: `${c.symbol} ${c.name}`.toLowerCase() })),
      ...(launches.rows || []).map((r) => ({ kind: "coin", symbol: r.symbol, name: r.name, href: "https://printerlaunch.com/explore", image: r.image, note: "Printer launch", hay: `${r.symbol} ${r.name}`.toLowerCase() })),
    ];
    const known = new Set(kols.flatMap((k) => k.wallets));
    const pump = pumpUsers.filter((p) => !known.has(p.a)).map((p) => ({ kind: "pump", name: p.u, a: p.a, x: p.x, pfp: p.p, followers: p.f, hay: [p.u, p.x].filter(Boolean).join(" ").toLowerCase() }));
    return { kols, coinList, pump };
  });
  return DATA;
}
function score(hay, q, extra = 0) {
  const i = hay.indexOf(q);
  if (i < 0) return -1;
  return (i === 0 ? 100 : hay[i - 1] === " " || hay[i - 1] === "@" ? 60 : 20) + extra;
}
async function results(q) {
  const { kols, coinList, pump } = await load();
  const raw = q.trim();
  const s = raw.toLowerCase().replace(/^[@$]/, "");
  if (!s) return [];
  const out = [];
  if (B58.test(raw)) {
    const k = kols.find((p) => p.wallets.includes(raw));
    if (k) out.push({ ...k, sub: "this wallet belongs to them" });
    out.push({ kind: "wallet", label: short(raw), href: "/w/" + raw, sub: "Wallet page and rewards" }, { kind: "wallet", label: "Print this wallet's recap", href: "/recap/" + raw, sub: short(raw) });
    return out;
  }
  const coinsHit = raw.startsWith("@") ? [] : coinList.map((c) => ({ c, sc: score(c.hay, s, raw.startsWith("$") ? 50 : 0) })).filter((x) => x.sc >= 0).sort((a, b) => b.sc - a.sc).slice(0, raw.startsWith("$") ? 6 : 3).map((x) => x.c);
  const kolHit = raw.startsWith("$") ? [] : kols.map((k) => ({ k, sc: score(k.hay, s, Math.log10(1 + k.followers) * 4) })).filter((x) => x.sc >= 0).sort((a, b) => b.sc - a.sc).slice(0, 6).map((x) => x.k);
  if (s.length >= 3) for (const k of kols) for (const w of k.wallets) if (w.toLowerCase().startsWith(s) && out.length < 3) out.push({ kind: "wallet", label: short(w), href: "/w/" + w, sub: `${k.name}'s wallet` });
  const pumpHit = raw.startsWith("$") ? [] : pump.map((p) => ({ p, sc: score(p.hay, s, Math.log10(1 + p.followers) * 3) })).filter((x) => x.sc >= 0).sort((a, b) => b.sc - a.sc).slice(0, 4).map((x) => x.p);
  return [...kolHit, ...pumpHit, ...coinsHit, ...out].slice(0, 10);
}
// slower lookups after a pause in typing: any exact pump.fun username, and any Solana token by ticker or name
const RCACHE = new Map();
function remote(q) {
  const k = q.trim().toLowerCase();
  if (!RCACHE.has(k)) RCACHE.set(k, remoteFetch(q).catch(() => { RCACHE.delete(k); return []; }));
  return RCACHE.get(k);
}
async function remoteFetch(q) {
  const raw = q.trim(), s = raw.replace(/^[@$]/, "");
  const jobs = [];
  if (B58.test(raw)) jobs.push(fetch(`/api/kind/${raw}`).then((r) => r.json()).then((k) => (k.token ? [{ kind: "coin", first: true, symbol: k.symbol, name: k.name, image: k.image, href: "/t/" + raw, note: "Coin: holders, KOLs, winners" }] : [])).catch(() => []));
  if (!raw.startsWith("$") && /^[A-Za-z0-9_.]{3,32}$/.test(s)) jobs.push(fetch(`/api/pump-user/${encodeURIComponent(s)}`).then((r) => r.json()).then((j) => (j.user ? [{ kind: "pump", name: j.user.u, a: j.user.a, x: j.user.x, pfp: j.user.p, followers: j.user.f, live: true }] : [])).catch(() => []));
  if (!raw.startsWith("@") && s.length >= 2) jobs.push(fetch(`/api/token-search?q=${encodeURIComponent(s)}`).then((r) => r.json()).then((j) => (j.tokens || []).map((t) => ({ kind: "coin", symbol: t.symbol, name: t.name, href: "/t/" + t.mint, image: t.image, note: `${t.liquidity >= 1000 ? "$" + Math.round(t.liquidity / 1000) + "K" : "$" + t.liquidity} in the pool` }))).catch(() => []));
  return (await Promise.all(jobs)).flat();
}
function row(r, i) {
  if (r.kind === "kol") return `<a role="option" id="sg-${i}" class="sg-row" href="/kol/${encodeURIComponent(r.key)}">${r.pfp ? `<img src="${esc(r.pfp)}" alt="" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="sg-ph"></span>`}<span><b>${esc(r.name)}</b><small>${r.x ? "@" + esc(r.x) + " · " : ""}${r.sub ? esc(r.sub) : r.followers ? Math.round(r.followers / 1000) + "K followers" : "KOL"}</small></span><i>KOL</i></a>`;
  if (r.kind === "pump") return `<a role="option" id="sg-${i}" class="sg-row" href="/kol/${encodeURIComponent(r.name)}">${r.pfp ? `<img src="${esc(r.pfp)}" alt="" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="sg-ph"></span>`}<span><b>${esc(r.name)}</b><small>${r.x ? "@" + esc(r.x) + " · " : ""}${r.followers ? r.followers.toLocaleString("en-US") + " followers · " : ""}${short(r.a)}</small></span><i>pump.fun</i></a>`;
  if (r.kind === "coin") return `<a role="option" id="sg-${i}" class="sg-row" href="${esc(r.href)}">${r.image ? `<img src="${esc(r.image)}" alt="" referrerpolicy="no-referrer" data-hide-broken>` : `<span class="sg-ph"></span>`}<span><b>$${esc(r.symbol)}</b><small>${esc(r.name)}${r.note ? " · " + esc(r.note) : ""}</small></span><i>Coin</i></a>`;
  return `<a role="option" id="sg-${i}" class="sg-row" href="${esc(r.href)}"><span class="sg-ph w"></span><span><b>${esc(r.label)}</b><small>${esc(r.sub || "")}</small></span><i>Wallet</i></a>`;
}

function attach(form) {
  const input = form.querySelector("input");
  if (!input || form.dataset.sg) return;
  form.dataset.sg = "1";
  const box = document.createElement("div");
  box.className = "sg";
  box.id = "sg-list";
  box.setAttribute("role", "listbox");
  box.hidden = true;
  form.append(box);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-controls", "sg-list");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  let items = [], at = -1, seq = 0;
  const close = () => { box.hidden = true; input.setAttribute("aria-expanded", "false"); at = -1; };
  // a pick (or any page change): empty box, list closed, pending lookups dropped, keyboard down, search folded
  const done = () => { seq++; clearTimeout(attach.t); input.value = ""; items = []; box.innerHTML = ""; close(); input.blur(); };
  addEventListener("fyi:route", done);
  const mark = () => box.querySelectorAll(".sg-row").forEach((el, i) => el.classList.toggle("on", i === at));
  input.addEventListener("focus", () => load());
  input.addEventListener("input", async () => {
    const mine = ++seq;
    const list = await results(input.value);
    if (mine !== seq) return;
    const draw = (list) => {
      items = list; at = list.length ? 0 : -1;
      box.innerHTML = list.length ? list.map(row).join("") : input.value.trim() ? `<p class="sg-none">Searching pump.fun names and Solana tokens...</p>` : "";
      box.hidden = !input.value.trim();
      input.setAttribute("aria-expanded", String(!box.hidden));
      mark();
    };
    draw(list);
    clearTimeout(attach.t);
    const q = input.value;
    attach.t = setTimeout(async () => {
      const more = await remote(q);
      if (mine !== seq) return;
      const seen = new Set(list.map((r) => r.href || r.a || r.key));
      const add = more.filter((r) => !seen.has(r.href || r.a));
      const merged = [...add.filter((r) => r.first), ...list, ...add.filter((r) => !r.first)].slice(0, 12);
      if (!merged.length) { box.innerHTML = `<p class="sg-none">No match. Try a full pump.fun username, a $ticker or a wallet address.</p>`; return; }
      draw(merged);
    }, 150);
  });
  input.addEventListener("keydown", (e) => {
    if (box.hidden || !items.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); at = (at + 1) % items.length; mark(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); at = (at - 1 + items.length) % items.length; mark(); }
    else if (e.key === "Escape") close();
    else if (e.key === "Enter" && at >= 0) {
      e.preventDefault(); e.stopPropagation();
      const a = box.querySelectorAll(".sg-row")[at];
      track("search", items[at].kind);
      done();
      a.click();
    }
  }, true);
  box.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus so the click lands
  box.addEventListener("click", (e) => { const a = e.target.closest(".sg-row"); if (!a) return; const i = +a.id.slice(3); track("search", items[i]?.kind || ""); done(); });
  input.addEventListener("blur", () => setTimeout(close, 120));
}
document.querySelectorAll("[data-search]").forEach(attach);
// the search index loads while the page is idle, so the first letters already find people
(window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => load(), { timeout: 4000 });
