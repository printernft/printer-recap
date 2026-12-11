// Printer sign-in and access tiers for the page.
// Sign in = the same wallet sign-in as printerlaunch.com: the wallet signs a message naming this site. Free.
// Free: recaps, every KOL, report cards, callout records, $Printer, comments.
// Holder (1M+ $Printer): the found wallets, bubble maps, linked-wallet trades on coin charts.
// Whale (10M+ $Printer): everything, including the raw scanner evidence and data downloads.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const RANK = { free: 0, holder: 1, whale: 2 };
export let TIERS = { holder: 1e6, whale: 1e7 };
const big = (v) => (v >= 1e9 ? (v / 1e9).toFixed(1).replace(/\.0$/, "") + "B" : v >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : String(Math.round(v)));
const LOCK = `<svg viewBox="0 0 24 24" aria-hidden="true" class="lk"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
export const lockIcon = LOCK;

let ME, mePromise;
export function me(refresh = false) {
  if (ME !== undefined && !refresh) return Promise.resolve(ME);
  if (mePromise && !refresh) return mePromise;
  mePromise = fetch("/api/auth/me" + (refresh ? "?refresh=1" : "")).then((r) => r.json()).then((j) => { if (j.tiers?.holder) TIERS = j.tiers; ME = j.me || null; drawPill(); return ME; }).catch(() => (ME = null));
  return mePromise;
}
export const tierOf = (m) => m?.tier || "free";

// fetch a holder-only file; when locked, fall back to its free version
export async function gated(path, publicPath) {
  const r = await fetch(path).catch(() => null);
  if (r?.ok) return { data: await r.json(), locked: null };
  const j = r ? await r.json().catch(() => ({})) : {};
  if (r?.status === 403 && j.locked) {
    const data = publicPath ? await fetch(publicPath).then((x) => (x.ok ? x.json() : null)).catch(() => null) : null;
    return { data, locked: j.locked, need: j.need };
  }
  return { data: null, locked: null };
}

export function lockHtml(need, what, { compact = false } = {}) {
  const amt = big(need === "whale" ? TIERS.whale : TIERS.holder);
  const who = need === "whale" ? "Whales" : "Holders";
  return `<div class="lockbox${compact ? " compact" : ""}">${LOCK}<div><b>${who} only: ${esc(what)}</b><span>Hold ${amt} $Printer in your wallet and sign in to see it.${ME ? ` You hold ${big(ME.printer || 0)}.` : ""}</span></div>
    <div class="lock-acts">${ME ? `<button type="button" class="fbtn" data-refresh>I just bought: check again</button>` : `<button type="button" class="fbtn x" data-signin>Sign in with wallet</button>`}<a class="fbtn" href="https://trade.printer.fyi/">Buy $Printer</a></div></div>`;
}
// any lock box on the page works without extra wiring
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-signin]")) { e.preventDefault(); signIn(); }
  if (e.target.closest("[data-refresh]")) { e.preventDefault(); const m = await me(true); if (RANK[tierOf(m)] > 0) location.reload(); else toast(`Still ${big(m?.printer || 0)} $Printer in this wallet.`); }
  if (e.target.closest("[data-signout]")) { e.preventDefault(); await fetch("/api/auth/logout", { method: "POST" }); ME = null; location.reload(); }
});

// ---------- wallet sign-in ----------
function wallets() {
  const w = window, out = [];
  const add = (name, p) => p && !out.some((o) => o.p === p) && out.push({ name, p });
  add("Phantom", w.phantom?.solana);
  add("Solflare", w.solflare?.isSolflare ? w.solflare : null);
  add("Backpack", w.backpack?.solana || w.backpack);
  add("OKX Wallet", w.okxwallet?.solana);
  add("Wallet", w.solana);
  return out.filter((o) => o.p && typeof o.p.connect === "function");
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
export async function signIn() {
  const list = wallets();
  if (!list.length) return pickMobile();
  const pick = list.length === 1 ? list[0] : await choose(list);
  if (!pick) return;
  try {
    const res = await pick.p.connect();
    const wallet = (res?.publicKey || pick.p.publicKey).toString();
    const ch = await fetch("/api/auth/challenge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet }) }).then((r) => r.json());
    if (!ch.message) throw new Error(ch.error || "Sign-in could not start.");
    const signed = await pick.p.signMessage(new TextEncoder().encode(ch.message), "utf8");
    const sig = signed?.signature || signed;
    const v = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: ch.message, token: ch.token, signature: b64(new Uint8Array(sig)) }) }).then((r) => r.json());
    if (!v.me) throw new Error(v.error || "Sign-in failed.");
    ME = v.me;
    location.reload();
  } catch (e) {
    if (!/reject|cancel|denied|closed/i.test(String(e?.message))) toast(e?.message || "Sign-in failed.");
  }
}
function choose(list) {
  return new Promise((done) => {
    const d = document.createElement("dialog");
    d.className = "wpick";
    d.innerHTML = `<h3>Sign in to Printer</h3><p>Pick your wallet. You sign a message that names this site: free, no transaction.</p>${list.map((o, i) => `<button type="button" class="fbtn" data-i="${i}">${esc(o.name)}</button>`).join("")}<button type="button" class="ghost" data-i="-1">Cancel</button>`;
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
export function toast(t) {
  let el = document.querySelector(".acc-toast");
  if (!el) { el = document.createElement("div"); el.className = "acc-toast"; el.setAttribute("role", "status"); document.body.append(el); }
  el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2600);
}

// ---------- the header pill ----------
function drawPill() {
  const el = document.querySelector("[data-me]");
  if (!el) return;
  if (!ME) { el.innerHTML = `<button type="button" class="me-pill" data-signin>Sign in</button>`; return; }
  const nm = ME.name || (ME.x ? "@" + ME.x : ME.wallet.slice(0, 4) + "..." + ME.wallet.slice(-4));
  const face = ME.pfp || (ME.x ? `https://unavatar.io/x/${encodeURIComponent(ME.x)}` : null);
  el.innerHTML = `<details class="me-menu"><summary class="me-pill on">${face ? `<img src="${esc(face)}" alt="" referrerpolicy="no-referrer">` : ""}<span>${esc(nm)}</span><i class="tier t-${ME.tier}">${ME.tier}</i></summary>
    <div class="me-drop"><p><b>${big(ME.printer || 0)} $Printer</b> in this wallet. ${ME.tier === "whale" ? "Full access." : ME.tier === "holder" ? `Holder access. ${big(TIERS.whale)} for everything.` : `Hold ${big(TIERS.holder)} to unlock the wallet maps.`}</p>
      <a href="/recap/${ME.wallet}">Print my recap</a><a href="/printer">$Printer holders</a><button type="button" data-refresh>Check my balance again</button><button type="button" data-signout>Sign out</button></div></details>`;
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => me()); else me();

// broken profile pictures disappear (no inline handlers: the page's security policy blocks them)
document.addEventListener("error", (e) => { const t = e.target; if (t?.tagName === "IMG" && t.hasAttribute("data-hide-broken")) t.style.visibility = "hidden"; }, true);
