// Printer sign-in and access tiers for the page.
// Sign in = the same wallet sign-in as printerlaunch.com: the wallet signs a message naming this site. Free.
// Free: recaps, every KOL, report cards, callout records, $Printer, comments.
// Holder (1M+ $Printer): the found wallets, bubble maps, linked-wallet trades on coin charts.
// Whale (10M+ $Printer): everything, including the raw scanner evidence and data downloads.
import { getJSON, v } from "./data.js?v=3938071f3a";
import { track } from "./track.js?v=3938071f3a";
import { accountMenu } from "./account-menu.js?v=3938071f3a";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const RANK = { free: 0, holder: 1, whale: 2 };
export let TIERS = { holder: 1e6, whale: 1e7 };
const big = (v) => { const r = (x, d) => x.toFixed(d).replace(/\.?0+$/, ""); return v >= 1e9 ? r(v / 1e9, 2) + "B" : v >= 1e6 ? r(Math.floor(v / 1e4) / 100, 2) + "M" : v >= 1e3 ? Math.floor(v / 1e3) + "K" : String(Math.round(v)); };
const LOCK = `<svg viewBox="0 0 24 24" aria-hidden="true" class="lk"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
export const lockIcon = LOCK;

let ME, mePromise, SHARED = false; // SHARED: the one Printer login (id.printerlaunch.com) is on
export function me(refresh = false) {
  if (ME !== undefined && !refresh) return Promise.resolve(ME);
  if (mePromise && !refresh) return mePromise;
  mePromise = fetch("/api/auth/me" + (refresh ? "?refresh=1" : "")).then((r) => r.json()).then((j) => { if (j.tiers?.holder) TIERS = j.tiers; SHARED = !!j.shared; ME = j.me || null; try { localStorage.setItem("fyi-tier", ME?.tier || "free"); } catch {} drawPill(); return ME; }).catch(() => (ME = null));
  return mePromise;
}
export const tierOf = (m) => m?.tier || "free";

// fetch a holder-only file; when locked, fall back to its free version
async function gatedFetch(path, publicPath) {
  // ask only when this wallet's tier opens the file (no 403s in the console for free visitors)
  const need = /\/data\/hidden\.json$/.test(path) ? "whale" : "holder";
  // probably a free visitor (last answer): start the free file now instead of after /api/auth/me
  let guessFree = true;
  try { guessFree = !/^(holder|whale)$/.test(localStorage.getItem("fyi-tier") || ""); } catch {}
  if (publicPath && guessFree) getJSON(publicPath);
  const m = await me();
  if (RANK[tierOf(m)] < RANK[need]) return { data: publicPath ? await getJSON(publicPath) : null, locked: need, need: TIERS[need] };
  const r = await fetch(v(path)).catch(() => null);
  if (r?.ok) return { data: await r.json(), locked: null };
  const j = r ? await r.json().catch(() => ({})) : {};
  if (r?.status === 403 && j.locked) return { data: publicPath ? await getJSON(publicPath) : null, locked: j.locked, need: j.need };
  return { data: null, locked: null };
}
// one fetch per file per page life (sign-in, sign-out and refresh reload the page, so a tier change starts fresh)
const gcache = new Map();
export function gated(path, publicPath) {
  const k = path + "|" + (publicPath || "");
  if (!gcache.has(k)) gcache.set(k, gatedFetch(path, publicPath).then((r) => { if (!r.data && !r.locked) gcache.delete(k); return r; }));
  return gcache.get(k);
}
// whales also get tails.json (what each KOL's followers made or lost), merged into the callouts
let IDS = null;
export function identities() {
  if (!IDS) IDS = (async () => {
    const g = await gated("/data/identities.json", "/data/identities-public.json");
    if (!g.data && !g.locked) { IDS = null; return g; }
    if (g.data && tierOf(await me()) === "whale") {
      const t = await gated("/data/tails.json");
      for (const i of t.data ? g.data.identities : []) for (const [p, [h1, h24]] of Object.entries(t.data.tails[i.key] || {})) if (i.callouts?.[p]) Object.assign(i.callouts[p], { tailPnl1h: h1, tailPnl24h: h24 });
    }
    return g;
  })();
  return IDS;
}

export function lockHtml(need, what, { compact = false } = {}) {
  const amt = big(need === "whale" ? TIERS.whale : TIERS.holder);
  const who = need === "whale" ? "Whales" : "Holders";
  return `<div class="lockbox${compact ? " compact" : ""}">${LOCK}<div><b>${who} only: ${esc(what)}</b><span>Hold ${amt} $Printer and sign in to see it.${ME ? ` You hold ${big(ME.printer || 0)}.` : ""}</span></div>
    <div class="lock-acts">${ME ? `<button type="button" class="fbtn" data-refresh>I just bought: check again</button>` : `<button type="button" class="fbtn x" data-signin>Sign in with wallet</button>`}<a class="fbtn" href="https://trade.printer.fyi/">Buy $Printer</a></div></div>`;
}
// any lock box on the page works without extra wiring
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-signin]")) { e.preventDefault(); signIn(); }
  if (e.target.closest("[data-refresh]")) { e.preventDefault(); const m = await me(true); if (RANK[tierOf(m)] > 0) location.reload(); else toast(`Still ${big(m?.printer || 0)} $Printer in this wallet.`); }
  if (e.target.closest("[data-signout]")) { e.preventDefault(); await fetch("/api/auth/logout", { method: "POST" }); ME = null; location.reload(); }
});

// ---------- wallet sign-in ----------
// Wallets are found two ways: the Wallet Standard (Phantom, Solflare, Backpack, OKX, Glow, Jupiter ...) and the
// older injected providers (window.phantom.solana, window.solflare ...). Sign In With Solana is used when the
// wallet has it; otherwise the wallet signs our sign-in text with signMessage. The server checks either way.
const STD = [];
function registerStd(...ws) {
  for (const w of ws) {
    const ok = w?.features?.["standard:connect"] && (w.features["solana:signIn"] || w.features["solana:signMessage"]) && (w.chains || []).some((c) => String(c).startsWith("solana:"));
    if (ok && !STD.includes(w)) STD.push(w);
  }
  return () => {};
}
try {
  addEventListener("wallet-standard:register-wallet", (e) => { try { e.detail({ register: registerStd }); } catch {} });
  dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register: registerStd } }));
} catch {}
function wallets() {
  const out = STD.map((w) => ({ name: w.name, icon: w.icon, std: w }));
  const w = window;
  const add = (name, p) => { if (p && typeof p.connect === "function" && !out.some((o) => o.name.toLowerCase().startsWith(name.toLowerCase().split(" ")[0]) || o.p === p)) out.push({ name, p }); };
  add("Phantom", w.phantom?.solana);
  add("Solflare", w.solflare?.isSolflare ? w.solflare : null);
  add("Backpack", w.backpack?.solana);
  add("OKX Wallet", w.okxwallet?.solana);
  if (!out.length) add("Solana wallet", w.solana);
  return out;
}
const b64 = (u8) => { let s = ""; for (const b of new Uint8Array(u8)) s += String.fromCharCode(b); return btoa(s); };
const enc = (t) => new TextEncoder().encode(t);
const challenge = (wallet) => fetch("/api/auth/challenge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(wallet ? { wallet } : {}) }).then((r) => r.json());
const addr = (pk) => (pk?.toBase58 ? pk.toBase58() : String(pk || ""));

async function signWith(o) {
  if (o.std) {
    const f = o.std.features;
    if (f["solana:signIn"]) {
      const ch = await challenge();
      const out = await f["solana:signIn"].signIn(ch.input);
      const r = Array.isArray(out) ? out[0] : out;
      return { signedMessage: r.signedMessage, signature: r.signature, token: ch.token };
    }
    const { accounts } = await f["standard:connect"].connect();
    const account = accounts?.[0];
    if (!account) throw new Error("The wallet did not share an account.");
    const ch = await challenge(account.address);
    const out = await f["solana:signMessage"].signMessage({ account, message: enc(ch.message) });
    const r = Array.isArray(out) ? out[0] : out;
    return { signedMessage: r.signedMessage || enc(ch.message), signature: r.signature, token: ch.token };
  }
  const p = o.p;
  if (typeof p.signIn === "function") {
    const ch = await challenge();
    const r = await p.signIn(ch.input);
    return { signedMessage: r.signedMessage, signature: r.signature, token: ch.token };
  }
  const res = await p.connect();
  const wallet = addr(res?.publicKey || p.publicKey);
  const ch = await challenge(wallet);
  const signed = await p.signMessage(enc(ch.message), "utf8");
  return { signedMessage: enc(ch.message), signature: signed?.signature || signed, token: ch.token };
}

// Sign in: first ask the Printer login hub (signed in on printerlaunch.com or printer.world already? then no wallet
// popup at all). If the hub has nobody, the page comes back with #signin and the wallet sign-in opens.
export async function signIn({ direct = false } = {}) {
  if (!direct) { await me(); if (SHARED && !ME) { track("signin", "start:hub"); location.assign("/sso/start?return=" + encodeURIComponent(location.pathname + location.search)); return; } }
  const list = wallets();
  if (!list.length) { track("signin", "start:no wallet"); return pickMobile(); }
  const pick = list.length === 1 ? list[0] : await choose(list);
  if (!pick) return track("signin", "fail:no pick");
  track("signin", "start:" + pick.name);
  toast("Check your wallet to sign in…", 8000);
  try {
    const s = await signWith(pick);
    const v = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ signedMessage: b64(s.signedMessage), signature: b64(s.signature), token: s.token, return: location.pathname + location.search }) }).then((r) => r.json());
    if (!v.me) throw new Error(v.error || "Sign-in failed.");
    ME = v.me;
    try { localStorage.setItem("fyi-tier", v.me.tier || "free"); } catch {}
    track("signin", "success:" + (v.me.tier || "free"));
    toast("Signed in. Loading your access…");
    // one quick hop through id.printerlaunch.com so printerlaunch.com and printer.world know too
    if (v.next) location.assign(v.next); else location.reload();
  } catch (e) {
    const m = String(e?.message || e || "");
    const cancelled = /reject|cancel|denied|declin|closed|abort/i.test(m);
    track("signin", "fail:" + (cancelled ? "cancelled" : "error"));
    toast(cancelled ? "Sign-in cancelled in the wallet." : `Sign-in failed: ${m || "the wallet did not answer"}`, 6000);
    console.warn("Printer sign-in", e);
  }
}
function choose(list) {
  return new Promise((done) => {
    const d = document.createElement("dialog");
    d.className = "wpick";
    d.innerHTML = `<h3>Sign in to Printer</h3><p>Pick your wallet. Free, no transaction.</p>${list.map((o, i) => `<button type="button" class="fbtn wbtn" data-i="${i}">${o.icon ? `<img src="${esc(o.icon)}" alt="">` : ""}${esc(o.name)}</button>`).join("")}<button type="button" class="ghost" data-i="-1">Cancel</button>`;
    document.body.append(d);
    d.onclick = (e) => { const b = e.target.closest("[data-i]"); if (!b) return; d.close(); d.remove(); done(list[+b.dataset.i] || null); };
    d.showModal();
  });
}
function pickMobile() {
  const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
  const d = document.createElement("dialog");
  d.className = "wpick";
  d.innerHTML = `<h3>Sign in to Printer</h3><p>No wallet in this browser. Open this page inside your wallet app:</p>
    <a class="fbtn x" href="https://phantom.app/ul/browse/${here}?ref=${ref}">Open in Phantom</a>
    <a class="fbtn" href="https://solflare.com/ul/v1/browse/${here}?ref=${ref}">Open in Solflare</a>
    <button type="button" class="ghost" data-x>Close</button>`;
  document.body.append(d);
  d.querySelector("[data-x]").onclick = () => { d.close(); d.remove(); };
  d.showModal();
}
export function toast(t, ms = 2600) {
  let el = document.querySelector(".acc-toast");
  if (!el) { el = document.createElement("div"); el.className = "acc-toast"; el.setAttribute("role", "status"); document.body.append(el); }
  el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), ms);
}

// ---------- the header pill ----------
const XI = `<svg class="xi" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4l14 16M19 4 5 20"/></svg>`;
const CHEV = `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const WAL = `<svg class="wal" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12h2M3 9h15"/></svg>`;
function drawPill() {
  const el = document.querySelector("[data-me]");
  if (!el) return;
  if (!ME) { el.innerHTML = `<button type="button" class="me-pill" data-signin>${WAL}Sign in</button>`; return; }
  const shortW = ME.wallet.slice(0, 4) + "..." + ME.wallet.slice(-4);
  const nm = ME.x ? "@" + ME.x : ME.name || shortW;
  const face = ME.pfp || (ME.x ? `https://unavatar.io/x/${encodeURIComponent(ME.x)}` : null);
  const next = ME.tier === "whale" ? "Full access" : ME.tier === "holder" ? `${big(TIERS.whale)} unlocks everything` : `${big(TIERS.holder)} unlocks the wallet maps`;
  el.innerHTML = `<details class="me-menu"><summary class="me-pill on" aria-label="Account: ${esc(nm)}">${face ? `<img src="${esc(face)}" alt="" referrerpolicy="no-referrer" data-hide-broken>` : WAL}<span>${esc(nm)}</span><i class="tier t-${ME.tier}">${ME.tier}</i>${CHEV}</summary>
    <div class="me-drop"><p>${ME.name && ME.x ? `<b>${esc(ME.name)}</b><br>` : ""}${big(ME.printer || 0)} $Printer · ${next}</p>
      ${ME.x ? `<a class="me-x" href="https://printerlaunch.com/community/account">${XI}<span>Showing <b>@${esc(ME.x)}</b></span><small>Change</small></a>`
        : `<a class="me-x add" href="https://printerlaunch.com/community/account">${XI}<span>Show my X</span><small>Link on your Printer profile</small></a>`}
      ${menuHtml()}</div></details>`;
}
// the Printer account menu: the same options on every Printer site (site/account-menu.js), printer.fyi's extras below
function menuHtml() {
  const extras = [{ label: "My wallet page", href: "/w/" + ME.wallet, link: true }, { label: "Check my balance again", button: "refresh" }];
  return accountMenu(ME, { site: "fyi", extras }).map((i) => i.divider ? `<hr class="me-sep">`
    : i.signout ? `<button type="button" data-signout>${esc(i.label)}</button>`
    : i.button ? `<button type="button" data-${i.button}>${esc(i.label)}</button>`
    : `<a href="${esc(i.current ? i.href.replace(/^https:\/\/printer\.fyi/, "") : i.href)}"${i.link || i.current ? " data-link" : ""}>${esc(i.label)}</a>`).join("");
}
// back from the hub: #signin means "nobody signed in anywhere, open the wallet sign-in"; _sso=0 is a no-cookies marker
(function landing() {
  const u = new URL(location.href), wantSignIn = u.hash === "#signin";
  if (!wantSignIn && !u.searchParams.has("_sso")) return;
  u.searchParams.delete("_sso"); if (wantSignIn) u.hash = "";
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  if (wantSignIn) me().then((m) => { if (!m) signIn({ direct: true }); });
})();
// menus close on an outside click or Escape
document.addEventListener("click", (e) => { for (const d of document.querySelectorAll(".me-menu[open], .top-more[open]")) if (!d.contains(e.target) || e.target.closest(".me-drop a")) d.open = false; }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll(".me-menu[open], .top-more[open]").forEach((d) => (d.open = false)); });
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => me()); else me();

// broken profile pictures disappear (no inline handlers: the page's security policy blocks them)
document.addEventListener("error", (e) => { const t = e.target; if (t?.tagName === "IMG" && t.hasAttribute("data-hide-broken")) t.style.visibility = "hidden"; }, true);

// tapping a wallet or coin address (short "AbCd...WxYz" or full) copies the full address
const B58ANY = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
document.addEventListener("click", async (e) => {
  const el = e.target;
  if (!(el instanceof Element) || el.closest("input, textarea, button, [data-copy]")) return;
  const text = (el.childElementCount ? "" : el.textContent || "").trim();
  if (!text || text.length > 90) return;
  let full = (text.match(B58ANY) || [])[0];
  if (!full) {
    const m = text.match(/([1-9A-HJ-NP-Za-km-z]{4})\.\.\.([1-9A-HJ-NP-Za-km-z]{4})/);
    if (!m) return;
    for (let n = el, i = 0; n && i < 5 && !full; n = n.parentElement, i++) full = (`${n.getAttribute?.("href") || ""} ${n.outerHTML}`.match(B58ANY) || []).find((a) => a.startsWith(m[1]) && a.endsWith(m[2]));
  }
  if (!full) return;
  e.preventDefault(); e.stopPropagation();
  try { await navigator.clipboard.writeText(full); toast("Address copied"); } catch {}
}, true);
