// printer.fyi front end. Routes: /, /w/<wallet>, /t/printer, /status, /log
import { navigate } from './nav.js?v=a66b59524e';
import { identities } from './access.js?v=a66b59524e';
import { getJSON } from './data.js?v=a66b59524e';
const main = document.getElementById('main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PRINTER_MINT = '3e6to4qrHByU19Sij9DVKPB4AQD5RuyhH2Sj2ESLpump';
const PER_NFT = 25000;
const DF = { d: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }), dy: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), t: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }) };

const fmt = {
  big(n) {
    if (n == null || Number.isNaN(n)) return '-';
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return Math.round(n).toLocaleString('en-US');
  },
  int: n => n == null ? '-' : Number(n).toLocaleString('en-US'),
  sol: n => n == null ? '-' : (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(3)) + ' SOL',
  usd(n) {
    if (n == null) return '-';
    if (n >= 1) return '$' + n.toFixed(2);
    const s = n.toFixed(12); const m = s.match(/^0\.(0*)(\d{3})/);
    return m ? '$0.' + m[1] + m[2] : '$' + n.toPrecision(3);
  },
  // one formatter each (a fresh toLocale call per date costs a lot on phones)
  date: iso => iso ? DF.d.format(new Date(iso)) : '-',
  dateY: iso => iso ? DF.dy.format(new Date(iso)) : '-',
  time: iso => iso ? DF.t.format(new Date(iso)) : '-',
  short: a => a.slice(0, 4) + '...' + a.slice(-4),
};
const chip = (src, at) => src === 'live' ? `<span class="chip live">Live${at ? ' · ' + esc(fmt.time(at)) : ''}</span>`
  : src === 'recorded' ? `<span class="chip rec">Recorded ${esc(fmt.date(at))}</span>`
  : src === 'soon' ? '<span class="chip soon">Coming soon</span>'
  : src === 'through' ? `<span class="chip rec">Verified through ${esc(fmt.date(at))}</span>`
  : '<span class="chip sample">Sample</span>';

let overviewP = null;
function overview() {
  if (!overviewP) overviewP = fetch('/api/overview').then(r => r.ok ? r.json() : Promise.reject(r)).catch(e => { overviewP = null; throw e; });
  return overviewP;
}

// ---------- shared blocks ----------
function statsBlock(o) {
  const r = o.rewards, s = o.snapshot || {};
  return `<dl class="stats">
    <div class="stat"><dt>$Printer paid to holders</dt><dd>${fmt.big(r.printerPaid)}</dd></div>
    <div class="stat"><dt>Reward transfers</dt><dd>${fmt.int(r.transfers)}</dd></div>
    <div class="stat"><dt>Wallets paid</dt><dd>${fmt.int(r.wallets)}</dd></div>
    <div class="stat"><dt>Tokens paid out</dt><dd>${fmt.int(r.tokensPaidIn)}<small>picked by holders</small></dd></div>
    <div class="stat"><dt>NFTs in this hour's check</dt><dd>${fmt.int(s.nfts)}<small>${fmt.int(s.holders)} holders</small></dd></div>
    <div class="stat"><dt>$Printer price</dt><dd>${fmt.usd(o.price.usd)}<small>${esc(o.price.via)}</small></dd></div>
  </dl>`;
}

function statusRows(o, full) {
  const s = o.snapshot || {}, st = o.settlement || {};
  const behind = st.unassignedHours > 0;
  const rows = [
    `<li><span class="dot ${s.saved ? 'ok' : 'warn'}"></span><span class="what"><b>Hourly holder check</b><span>${fmt.int(s.nfts)} NFTs, ${fmt.int(s.holders)} holders counted at ${esc(fmt.time(s.hourAt))}</span></span><span class="val ${s.saved ? 'ok' : 'warn'}">${s.saved ? 'Saved' : 'Late'}</span></li>`,
    `<li><span class="dot ${behind ? 'warn' : 'ok'}"></span><span class="what"><b>Holder reward payouts</b><span>${behind ? `${fmt.int(st.unassignedHours)} hours waiting since ${esc(fmt.date(st.firstUnassignedHour))}. Last payment ${esc(fmt.date(o.rewards.lastPaymentAt))}.` : 'Every hour is paid.'}</span></span><span class="val ${behind ? 'warn' : 'ok'}">${behind ? 'Behind' : 'On time'}</span></li>`,
    ...o.sites.map(x => `<li><span class="dot ${x.ok ? 'ok' : 'bad'}"></span><span class="what"><b>${esc(x.name)}</b><span>${esc(new URL(x.url).host)}</span></span><span class="val ${x.ok ? 'ok' : ''}">${x.ok ? 'Up · ' + x.ms + ' ms' : 'Not answering'}</span></li>`),
  ];
  return `<ul class="rows">${full ? rows.join('') : rows.join('')}</ul>`;
}

const APPS = [
  { name: 'Printer Launch', host: 'printerlaunch.com', url: 'https://printerlaunch.com/', text: 'Launch a coin or NFT collection on Solana with holder rewards built in.', img: '/assets/printer-icon.svg' },
  { name: 'Printer World', host: 'printer.world', url: 'https://printer.world/', text: 'Islands, minigames and friends in your browser. No wallet needed to play.', img: '/assets/world-icon.png' },
  { name: 'Trade', host: 'trade.printer.fyi', url: 'https://trade.printer.fyi/', text: 'Trade Printer coins. 0.5% fee, 0.25% for holders.', svg: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>' },
  { name: 'Printer NFTs', host: 'printerlaunch.com/nft', url: 'https://printerlaunch.com/nft', text: 'The original Printer collection. Every NFT earns hourly.', img: '/assets/nft-0607.png' },
  { name: 'Shillrr', host: 'shillrr.com', url: 'https://shillrr.com/', text: 'Prize campaigns any Solana project can run, by Printer.', svg: '<path d="M4 10v4h3l6 4V6L7 10zM17 9a4 4 0 0 1 0 6"/>' },
  { name: 'Shop', host: 'shop.printer.world', url: 'https://shop.printer.world/', text: 'Printer World merch.', svg: '<path d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"/>' },
];
function appsBlock() {
  return `<ul class="rows apps">${APPS.map(a => {
    const ic = a.img ? `<span class="app-ic"><img src="${a.img}" alt="" width="40" height="40"></span>` : `<span class="app-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${a.svg}</svg></span>`;
    const body = `${ic}<span class="what"><b>${esc(a.name)}</b><span>${esc(a.text)}</span></span>`;
    return `<li>${a.url ? `<a class="app" href="${a.url}">${body}</a>` : `<span class="app">${body}</span>`}${a.soon ? chip('soon') : `<span class="host">${esc(a.host)}</span>`}</li>`;
  }).join('')}</ul>`;
}

// One-stop links: the official destinations listed on today's printer.fyi.
const ICON = {
  trade: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  tg: '<path d="M21 4 3 11l6 2 2 6 3-4 5 4z"/><path d="m9 13 8-6"/>',
  discord: '<path d="M7 7c3-1.4 7-1.4 10 0l2 9c-1.6 1.4-3.2 2-5 2l-1-2h-2l-1 2c-1.8 0-3.4-.6-5-2z"/><circle cx="9.5" cy="12.5" r="1"/><circle cx="14.5" cy="12.5" r="1"/>',
  x: '<path d="M5 4l14 16M19 4 5 20"/>',
  launch: '<path d="m5 19 5-5m-5 0-2 7 7-2M9 14C9 7 15 3 21 3c0 6-4 12-11 12M14 4l6 6"/>',
  world: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  shill: '<path d="M4 10v4h3l6 4V6L7 10zM17 9a4 4 0 0 1 0 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const QUICK = [
  { k: 'trade', name: 'Buy $Printer', sub: 'trade.printer.fyi', url: 'https://trade.printer.fyi/', main: true },
  { k: 'tg', name: 'Telegram', sub: 't.me/printerstreet', url: 'https://t.me/printerstreet' },
  { k: 'discord', name: 'Discord', sub: 'Holders verify here', url: 'https://discord.gg/6V6NwzPXZK' },
  { k: 'x', name: 'X', sub: '@printer_launch', url: 'https://x.com/printer_launch' },
  { k: 'launch', name: 'Launch', sub: 'printerlaunch.com', url: 'https://printerlaunch.com/' },
  { k: 'world', name: 'Play World', sub: 'printer.world', url: 'https://printer.world/' },
  { k: 'shill', name: 'Shillrr', sub: 'shillrr.com', url: 'https://shillrr.com/' },
];
const caCard = () => `<div class="ca-card">
      <div class="ca-text"><span class="ca-label">$Printer address</span><code class="ca-addr" data-copy="${PRINTER_MINT}" data-copy-label="$Printer address">${PRINTER_MINT}</code></div>
      <button class="btn ca-copy" type="button" data-copy="${PRINTER_MINT}" data-copy-label="$Printer address">${svg('copy')}<span>Copy address</span></button>
    </div>`;
function quickBlock() {
  return `<section class="onestop" aria-label="$Printer address and official links">
    ${caCard()}
    <div class="quick">${QUICK.map(q => `<a class="qbtn${q.main ? ' main' : ''}" href="${q.url}">${svg(q.k)}<span><b>${esc(q.name)}</b><small>${esc(q.sub)}</small></span></a>`).join('')}</div>
  </section>`;
}

function shillrrCards(d) {
  return d.campaigns.map(c => {
    const when = c.state === 'paid' ? 'Paid out' : c.closesIn === 0 ? 'Ends today' : c.closesIn == null ? '' : `${c.closesIn} day${c.closesIn === 1 ? '' : 's'} left`;
    const tag = c.state === 'paid' ? '<span class="chip live">Paid</span>' : c.state === 'open' ? '<span class="chip soon">Open</span>' : `<span class="chip">${esc(c.state)}</span>`;
    return `<li class="camp${d.source === 'sample' ? ' is-sample' : ''}">
      <div class="camp-top"><span class="camp-cat">${esc(c.category || 'Campaign')}</span>${tag}</div>
      <h3>${esc(c.title)}</h3><p class="camp-proj">by ${esc(c.project)}</p>
      <dl class="camp-meta"><div><dt>Prize pool</dt><dd>${esc(c.prize || '-')}</dd></div><div><dt>Entries</dt><dd>${fmt.int(c.entrants)}</dd></div><div><dt>${c.state === 'paid' ? 'Status' : 'Time'}</dt><dd>${esc(when)}</dd></div></dl>
    </li>`;
  }).join('');
}

// Coming soon: Lil Printer in his builder hat over a plain placeholder, for the parts still being built.
const soon = (title, text, { size = '', rows = 3 } = {}) => `<div class="wip ${size}">
  <div class="soon-ghost" aria-hidden="true">${'<span></span>'.repeat(rows)}</div>
  <div class="soon-card"><img src="/assets/lil-printer-builder.webp" alt="" width="120" height="129" loading="lazy">
    <div><p class="soon-kicker">Coming soon</p><h3>${esc(title)}</h3><p>${esc(text)}</p></div></div>
</div>`;

// From the release records (only shipped changes).
const LOG = [
  { d: '2026-12-11', tag: '', what: 'printer.fyi', text: 'Printer Recap is live: every KOL and their wallets, the $Printer holders page, wallet sign-in, and live status, launches and Shillrr.' },
  { d: '2026-12-09', tag: '', what: 'printer.fyi', text: 'New printer.fyi: one-tap $Printer address, live holder reward numbers and a wallet lookup.' },
  { d: '2026-12-08', tag: 'launch', what: 'Launch', text: 'printerlaunch.com is now the one main address. Old links forward to the same page.' },
  { d: '2026-12-08', tag: 'world', what: 'World', text: 'Wallet holdings load faster and stay steady across the island.' },
  { d: '2026-11-15', tag: '', what: 'printer.fyi', text: 'New directory: Launch, World and the original NFTs in one place.' },
  { d: '2026-11-14', tag: 'world', what: 'World', text: 'The player guide is live, with places, controls and the map.' },
  { d: '2026-11-08', tag: 'world', what: 'World', text: 'The skyline view page is live at printer.world/view.' },
  { d: '2026-10-23', tag: 'rewards', what: 'Rewards', text: 'Holders build their own reward basket: up to 5 of 24 tokens, picked in the Print Room.' },
];
const logBlock = n => `<ol class="log">${LOG.slice(0, n).map(e => `<li><time datetime="${e.d}">${esc(fmt.dateY(e.d + 'T12:00:00Z'))}</time><span class="tag ${e.tag}">${esc(e.what)}</span><p>${esc(e.text)}</p></li>`).join('')}</ol>`;


// ---------- live sections (worker/fyi-live.mjs) ----------
const getJ = (u) => fetch(u).then(r => r.ok ? r.json() : Promise.reject(Error('no answer')));
const usdS = v => v == null ? '-' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v);
const ago2 = iso => { const m = (Date.now() - Date.parse(iso)) / 60e3; return m < 1 ? 'just now' : m < 60 ? Math.round(m) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
async function fillStatus(el, big = false) {
  try {
    const s = await getJ('/api/status');
    const snap = s.snapshot;
    el.classList.remove('loading');
    el.innerHTML = `<ul class="stat-list">${s.apps.map(a => `<li><span class="dotst ${a.up ? 'up' : 'down'}" aria-hidden="true"></span><a href="${esc(a.url)}">${esc(a.name)}</a><span class="fine">${a.up ? (a.ms ? a.ms + ' ms' : 'up') : 'not answering'}</span></li>`).join('')}
      ${snap ? `<li><span class="dotst ${snap.saved ? 'up' : 'down'}" aria-hidden="true"></span><span>Hourly holder snapshot</span><span class="fine">${esc(ago2(snap.checkedAt || snap.hourAt))} · ${fmt.int(snap.holders)} holders, ${fmt.int(snap.nfts)} NFTs</span></li>` : ''}</ul>
      <p class="sec-note">Checked ${esc(ago2(s.checkedAt))}.</p>`;
  } catch { el.classList.remove('loading'); el.innerHTML = '<p class="empty">The status check did not answer. Try again in a minute.</p>'; }
}
async function fillShillrr(el) {
  try {
    const j = await getJ('/api/shillrr');
    el.innerHTML = j.campaigns.length
      ? `<ul class="shill-list">${j.campaigns.map(c => `<li><b>${esc(c.title || c.name || 'Campaign')}</b><span class="fine">${c.prize ? esc(String(c.prize)) + ' prize pool' : ''}</span></li>`).join('')}</ul>`
      : `<div class="panel shill-empty"><p><b>No live campaigns yet.</b> Be the first.</p><a class="btn sm" href="https://shillrr.com/">Start the first campaign</a></div>`;
  } catch { el.innerHTML = '<p class="empty">Shillrr did not answer. Try again in a minute.</p>'; }
}
async function fillLaunches(el, n = 12) {
  try {
    const j = await getJ('/api/launches');
    el.innerHTML = `<ul class="lgrid">${j.rows.slice(0, n).map(r => `<li><a href="https://printerlaunch.com/explore">${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : '<span class="lg-noimg"></span>'}
      <span class="lg-name"><b>$${esc(r.symbol)}</b> ${esc(r.name)}</span>
      <span class="fine">${usdS(r.marketCap)} · ${fmt.int(r.holders || 0)} holder${r.holders === 1 ? '' : 's'}</span>
      ${r.rewards.length ? `<span class="lg-pays">pays ${r.rewards.slice(0, 3).map(esc).join(' + ')}</span>` : ''}</a></li>`).join('')}</ul>
      <p class="sec-note">${fmt.int(j.total)} launches on Printer, busiest first.</p>`;
  } catch { el.innerHTML = '<p class="empty">The launch list did not answer. Try again in a minute.</p>'; }
}

// ---------- pages ----------
async function home() {
  if (!/^\/(recap|coin)\//.test(location.pathname)) document.title = 'Printer.fyi | Printer Recap 2026 and the public record for Printer';
  main.innerHTML = `
  ${quickBlock()}
  <section class="sec" aria-labelledby="h-rewards"><div class="sec-head"><h2 id="h-rewards">Holder rewards</h2><span data-chip></span><a class="more" href="/printer" data-link>$Printer page</a></div><div data-stats class="loading">Reading the reward record...</div></section>
  <div class="cols sec">
    <section aria-labelledby="h-status"><div class="sec-head"><h2 id="h-status">Status</h2><a class="more" href="/status" data-link>Status page</a></div><div class="panel loading" data-status>Checking every app...</div></section>
    <section aria-labelledby="h-apps"><div class="sec-head"><h2 id="h-apps">The Printer apps</h2></div><div class="panel">${appsBlock()}</div></section>
  </div>
  <section class="sec shillrr" id="shillrr" aria-labelledby="h-shillrr" tabindex="-1">
    <div class="shill-head">
      <div><h2 id="h-shillrr" class="shill-word"><span class="sw"><span>Shill</span><span class="rr">rr</span></span><small>by Printer</small></h2><p>Projects post a prize pool. The best memes, clips and art get paid.</p></div>
    </div>
    <div data-shill><p class="loading">Reading Shillrr...</p></div>
  </section>
  <section class="sec" aria-labelledby="h-launches"><div class="sec-head"><h2 id="h-launches">Launches</h2><a class="more" href="https://printerlaunch.com/explore">Explore on printerlaunch.com</a></div>
    <div data-launches><p class="loading">Reading the launch gallery...</p></div>
  </section>
  <section class="sec" aria-labelledby="h-log"><div class="sec-head"><h2 id="h-log">What changed</h2><a class="more" href="/log" data-link>Full changelog</a></div>${logBlock(4)}</section>`;

  fillStatus(main.querySelector('[data-status]'));
  fillShillrr(main.querySelector('[data-shill]'));
  fillLaunches(main.querySelector('[data-launches]'), 10);
  try {
    const o = await overview();
    main.querySelector('[data-stats]').outerHTML = statsBlock(o) + `<p class="sec-note">Checked ${esc(fmt.date(o.checkedAt))} ${esc(fmt.time(o.checkedAt))}.</p>`;
    main.querySelector('[data-chip]').outerHTML = chip(o.source, o.checkedAt);
  } catch {
    main.querySelector('[data-stats]').innerHTML = '<p class="empty">The reward record did not answer. Try again in a minute.</p>';
  }
}

async function walletPage(addr) {
  // every wallet is a profile (the same page as KOLs and pump.fun users); a token opens its coin page
  { const k = await fetch('/api/kind/' + addr).then(r => r.json()).catch(() => ({})); if (location.pathname === '/w/' + addr) { navigate((k.token ? '/t/' : '/kol/') + addr, { replace: true }); return; } }
  document.title = 'Wallet ' + fmt.short(addr) + ' | Printer.fyi';
  main.innerHTML = `<p class="crumbs"><a href="/" data-link>printer.fyi</a> / Wallet</p>
  <div class="page-head"><div><h1>Wallet ${esc(fmt.short(addr))}</h1><p class="sub"><span class="addr">${esc(addr)}</span> <button class="copy" type="button" data-copy="${esc(addr)}">Copy</button></p></div>
  <div class="actions"><a class="btn sm" href="/recap/${esc(addr)}">Print their 2026 recap</a><a class="btn ghost sm" href="https://solscan.io/account/${esc(addr)}">Solscan</a><a class="btn ghost sm" href="https://trade.printer.fyi/">Trade</a></div></div>
  <div data-body><p class="loading">Reading the chain and the reward record...</p></div>`;
  let w;
  try {
    const r = await fetch('/api/wallet/' + encodeURIComponent(addr));
    w = await r.json();
    if (!r.ok) throw Error(w.error);
  } catch (e) {
    main.querySelector('[data-body]').innerHTML = `<p class="empty">${esc(e.message || 'A public source did not answer. Try again in a minute.')}</p>`;
    return;
  }
  const rw = w.rewards;
  main.querySelector('[data-body]').innerHTML = `
  <section class="sec" aria-labelledby="h-hold"><div class="sec-head"><h2 id="h-hold">Holdings</h2></div>
    <div data-holdings><p class="loading">Reading this wallet's tokens. Big wallets take a few seconds.</p></div>
  </section>
  <section class="sec rc ms-embed" data-w-missed></section>
  <section class="sec" aria-labelledby="h-earned"><div class="sec-head"><h2 id="h-earned">Rewards received</h2>${chip('through', rw.through)}</div>
    ${rw.none ? `<div class="panel"><p class="empty"><b>No holder rewards on record for this wallet.</b> Hold an original Printer NFT and ${fmt.int(PER_NFT)} $Printer to start earning every hour.</p></div>`
      : `<dl class="stats four"><div class="stat"><dt>$Printer received</dt><dd>${fmt.big(rw.printer)}</dd></div><div class="stat"><dt>Reward transfers</dt><dd>${fmt.int(rw.transfers)}</dd></div><div class="stat"><dt>Verified through</dt><dd>${esc(fmt.date(rw.through))}</dd></div><div class="stat"><dt>Receipts</dt><dd><a class="dd-link" href="https://solscan.io/account/${esc(addr)}#transfers">On Solscan</a></dd></div></dl>`}
    <p class="sec-note">Verified through ${esc(fmt.dateY(rw.through))}.</p>
  </section>
  <div class="cols sec">
    <section aria-labelledby="h-world"><div class="sec-head"><h2 id="h-world">In Printer World</h2></div>${soon('Your World', 'Characters, Ink, land and packs for this wallet.', { size: 'small', rows: 2 })}</section>
    <section aria-labelledby="h-camp"><div class="sec-head"><h2 id="h-camp">Shillrr campaigns</h2></div><div data-wshill><p class="loading">Reading Shillrr...</p></div></section>
  </div>`;
  fillShillrr(main.querySelector('[data-wshill]'));
  // a pump.fun profile on this wallet: show who it is, with the way to their profile and card
  fetch('/api/pump-user/' + encodeURIComponent(addr)).then(r => r.json()).then(({ user: p }) => {
    if (!p || !main.querySelector('[data-body]')) return;
    const h = main.querySelector('.page-head');
    if (!h) return;
    h.insertAdjacentHTML('beforebegin', `<a class="w-pump" href="/kol/${encodeURIComponent(p.u)}">${p.p ? `<img src="${esc(p.p)}" alt="" width="44" height="44" referrerpolicy="no-referrer" data-hide-broken>` : ''}<span><b>${esc(p.u)}</b><small>${p.x ? '@' + esc(p.x) + ' · ' : ''}${fmt.int(p.f || 0)} followers on pump.fun</small></span><i>Profile and card</i></a>`);
  }).catch(() => {});
  import('/missed.js?v=a66b59524e').then(m => m.mountMissed(main.querySelector('[data-w-missed]'), addr)).catch(() => {});
  const hEl = main.querySelector('[data-holdings]');
  try {
    const h = await getJ('/api/holdings/' + encodeURIComponent(addr));
    hEl.innerHTML = `<dl class="stats four"><div class="stat"><dt>Wallet value</dt><dd>${usdS(h.totalUsd)}<small>${fmt.int(h.count)} tokens</small></dd></div>
      <div class="stat"><dt>$Printer</dt><dd>${fmt.big(h.printer)}<small>${usdS(h.printerUsd)}</small></dd></div>
      <div class="stat"><dt>Earning hourly?</dt><dd>${h.printer >= PER_NFT ? 'Has the $Printer' : 'Needs ' + fmt.int(PER_NFT)}<small>plus an original Printer NFT</small></dd></div>
      <div class="stat"><dt>Biggest bag</dt><dd>${h.top[0] ? '$' + esc(h.top[0].symbol) : '-'}<small>${h.top[0] ? usdS(h.top[0].usd) : ''}</small></dd></div></dl>
      ${h.top.length ? `<ul class="hold-list">${h.top.map(t => `<li><b>$${esc(t.symbol)}</b><span>${esc(t.name || '')}</span><span>${usdS(t.usd)}</span></li>`).join('')}</ul>` : ''}
      <p class="sec-note"><a class="cg-attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a></p>`;
  } catch { hEl.innerHTML = '<p class="empty">The token balances did not answer. Try again in a minute.</p>'; }
}

async function tokenPage() {
  document.title = '$Printer | Printer.fyi';
  main.innerHTML = `<p class="crumbs"><a href="/" data-link>printer.fyi</a> / Launches / $Printer</p>
  <div class="page-head"><span class="app-ic big"><img src="/assets/printer-icon.svg" alt="" width="56" height="56"></span>
    <div><h1>$Printer</h1><p class="sub">The Printer coin on Solana. Original Printer NFT holders earn every hour.</p></div>
    <div class="actions"><a class="btn ghost sm" href="https://printerlaunch.com/nft">Printer NFTs</a><a class="btn sm" href="https://trade.printer.fyi/">Trade $Printer</a></div></div>
  <div class="sec">${caCard()}</div>
  <section class="sec" aria-labelledby="h-num"><div class="sec-head"><h2 id="h-num">Numbers</h2><span data-chip></span></div><div data-stats class="loading">Reading...</div></section>
  <div class="cols sec">
    <section aria-labelledby="h-how"><div class="sec-head"><h2 id="h-how">How holder rewards work</h2></div><div class="panel explain">
      <p><b>Hold an original Printer NFT and 25,000 $Printer</b> in the same wallet. Each NFT needs its own 25,000.</p>
      <p><b>Every hour</b> Printer counts the holders and pays the reward basket each holder picked: up to 5 tokens.</p>
      <p><b>Every payment is a public transfer.</b> Look up any wallet here to see what it received.</p>
    </div></section>
    <section aria-labelledby="h-rec"><div class="sec-head"><h2 id="h-rec">Receipts</h2></div><div class="panel"><ul class="rows">
      <li><span class="what"><b>Coin address</b><span class="addr">${PRINTER_MINT}</span></span><button class="copy" type="button" data-copy="${PRINTER_MINT}" data-copy-label="$Printer address">Copy</button></li>
      <li><span class="what"><b>Reward wallet</b><span>Every payout leaves from here</span></span><a class="copy" href="https://solscan.io/account/8GD42uhcsNKjFHueswYKHxvirnBRiKQfK5zWJHvGWaBF">Solscan</a></li>
      <li><span class="what"><b>A top earning holder</b><span>From the public leaderboard</span></span><button class="copy" type="button" data-try>Look up</button></li>
    </ul></div></section>
  </div>`;
  try {
    const o = await overview(); const r = o.rewards;
    main.querySelector('[data-chip]').outerHTML = chip(o.source, o.checkedAt);
    main.querySelector('[data-stats]').outerHTML = `<dl class="stats four">
      <div class="stat"><dt>Price</dt><dd>${fmt.usd(o.price.usd)}<small>${esc(o.price.via)}</small></dd></div>
      <div class="stat"><dt>Paid to holders</dt><dd>${fmt.big(r.printerPaid)}<small>$Printer, plus ${fmt.int(r.tokensPaidIn - 1)} other tokens</small></dd></div>
      <div class="stat"><dt>Wallets paid</dt><dd>${fmt.int(r.wallets)}<small>${fmt.int(r.transfers)} transfers</small></dd></div>
      <div class="stat"><dt>Spent buying rewards</dt><dd>${fmt.sol(r.solSpent)}<small>verified through ${esc(fmt.date(r.solSpentThrough))}</small></dd></div>
    </dl>`;
  } catch { main.querySelector('[data-stats]').innerHTML = '<p class="empty">The reward record did not answer.</p>'; }
}

async function statusPage() {
  document.title = 'Status | Printer.fyi';
  main.innerHTML = `<p class="crumbs"><a href="/" data-link>printer.fyi</a> / Status</p><div class="page-head"><div><h1>Status</h1><p class="sub">Is everything working? One place to check.</p></div></div>
  <section class="sec"><div class="panel loading" data-status>Checking every app...</div></section>`;
  fillStatus(main.querySelector('[data-status]'), true);
}

function logPage() {
  document.title = 'Changelog | Printer.fyi';
  main.innerHTML = `<p class="crumbs"><a href="/" data-link>printer.fyi</a> / Changelog</p><div class="page-head"><div><h1>Changelog</h1><p class="sub">Everything that shipped across Launch, World, Trade and rewards, newest first.</p></div></div>
  <section class="sec">${logBlock(LOG.length)}</section>`;
}

// ---------- copy ----------
let toastTimer;
async function copyText(text, label) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t); t.select(); try { ok = document.execCommand('copy'); } catch {} t.remove();
  }
  const toast = document.querySelector('[data-toast]');
  toast.innerHTML = ok ? `<b>Copied</b> ${esc(label)}<span>${esc(text.length > 20 ? fmt.short(text) : text)}</span>` : 'Could not copy. Press and hold the address to copy it.';
  toast.hidden = false; toast.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.classList.remove('on'); setTimeout(() => toast.hidden = true, 200); }, 1800);
}

// ---------- router ----------
// nav.js picks the view and sends "fyi:route"; this file owns <main>: the home feed (built once, and only when Home
// is the view, so other pages never call /api/status, /api/launches ...) and the /w/, /status, /log pages.
let homeBuilt = false, lastPage = '';
function route() {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  const view = document.documentElement.dataset.view;
  document.querySelectorAll('[data-nav]').forEach(a => a.toggleAttribute('aria-current', false));
  const nav = document.querySelector(`[data-nav="${p.slice(1)}"]`); if (nav) nav.setAttribute('aria-current', 'page');
  const isHome = p === '/' || /^\/(recap|missed|coin|kol)\//.test(p) || /^\/t\/[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(p) || /^\/(printer|t\/printer)$/i.test(p) || ['/recap', '/missed', '/kols', '/top-kols', '/versus', '/every-kol', '/coins', '/map', '/ecosystem', '/shillrr'].includes(p);
  document.getElementById('recap')?.classList.toggle('off', !isHome);
  document.querySelector('[data-eco-head]')?.classList.toggle('off', !isHome);
  if (isHome) {
    lastPage = '';
    if (view !== 'home') return;
    if (!homeBuilt) { homeBuilt = true; return home(); }
    document.title = 'Printer.fyi | Printer Recap 2026 and the public record for Printer';
    return;
  }
  if (p === lastPage) return; // Back/Forward onto the page already showing
  lastPage = p;
  homeBuilt = false; // the pages below replace <main>
  if (p.startsWith('/w/')) return walletPage(decodeURIComponent(p.slice(3)));
  if (p === '/status') return statusPage();
  if (p === '/log') return logPage();
  document.title = 'Not found | Printer.fyi';
  main.innerHTML = `<div class="page-head"><div><h1>Nothing here yet</h1><p class="sub"><a href="/" data-link>Back to printer.fyi</a></p></div></div>`;
}
function go(path) { if (!navigate(path)) main.focus({ preventScroll: true }); } // <main> pages (view "") get the focus

document.addEventListener('click', async e => {
  const a = e.target.closest('a[data-link]');
  if (a && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); return go(a.getAttribute('href')); }
  const cp = e.target.closest('[data-copy]');
  if (cp) { copyText(cp.dataset.copy, cp.dataset.copyLabel || 'Address'); return; }
  if (e.target.closest('[data-try]')) {
    const r = await fetch('/api/top-wallet').then(r => r.ok ? r.json() : null).catch(() => null);
    if (r?.wallet) go('/w/' + r.wallet);
  }
});
// search also finds KOLs (name or @handle) and KOL coins ($ticker)
let FIND = null;
async function finder() {
  if (FIND) return FIND;
  const [g, coins] = await Promise.all([identities(), getJSON('/data/coins.json')]);
  FIND = { ids: g.data?.identities || [], coins: coins?.coins || [] };
  return FIND;
}
document.getElementById('q-top')?.addEventListener('focus', () => finder(), { once: true });
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-search]'); if (!f) return;
  e.preventDefault();
  const q = f.q.value.trim().replace(/^\$/, '');
  if (q && !B58.test(q) && q.toLowerCase() !== 'printer') {
    const { ids, coins } = await finder();
    const k = q.toLowerCase().replace(/^@/, '');
    const coin = coins.find(c => c.symbol.toLowerCase() === k);
    if (coin) { f.q.value = ''; f.q.blur(); go('/coin/' + coin.address); return; }
    const kol = ids.find(i => i.x === k || i.key === k) || ids.find(i => i.names.some(n => n.toLowerCase() === k)) || ids.find(i => i.names.some(n => n.toLowerCase().startsWith(k)) || (i.x || '').startsWith(k));
    if (kol) { f.q.value = ''; f.q.blur(); go('/kol/' + encodeURIComponent(kol.x || kol.key)); return; }
  }
  if (B58.test(q)) {
    const { ids } = await finder();
    const kol = ids.find(i => i.wallets.some(w => w.wallet === q));
    if (kol) { f.q.value = ''; f.q.blur(); go('/kol/' + encodeURIComponent(kol.x || kol.key)); return; }
  }
  f.parentElement.querySelector('.form-error')?.remove();
  if (B58.test(q)) { f.q.value = ''; f.q.blur(); const k = await fetch('/api/kind/' + q).then(r => r.json()).catch(() => ({})); return go((k.token ? '/t/' : '/w/') + q); }
  if (q.toLowerCase() === 'printer') { f.q.value = ''; return go('/printer'); }
  const msg = 'Paste a Solana wallet, a KOL name or @handle, or a $ticker (like $Printer).';
  if (f.classList.contains('lookup')) f.insertAdjacentHTML('afterend', `<p class="form-error" role="alert">${msg}</p>`);
  else { f.q.setCustomValidity(msg); f.q.reportValidity(); f.q.addEventListener('input', () => f.q.setCustomValidity(''), { once: true }); }
});
addEventListener('fyi:route', route);
route();
