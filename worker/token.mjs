// Search and token pages.
//   /api/pump-user/<username>    exact pump.fun username -> wallet, followers, picture, X (pump.fun has no partial search)
//   /api/token-search?q=         Solana tokens by ticker or name (CoinGecko onchain search), busiest pool first
//   /api/token/<mint>            the token for everyone: price, market cap, pool, holder count and spread, candles
//   /api/token/<mint>/holders    whales only: the top traders with faces, which KOLs and likely linked wallets are in
//                                it, profit and loss, who is still holding (CoinGecko top traders + our KOL directory)
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const json = (o, status = 200, maxAge = 0) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });
const num = (v) => (v == null || v === "" ? null : Number(v));

export async function pumpUser(name) {
  const isAddr = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(name);
  if (!isAddr && !/^[A-Za-z0-9_.]{2,32}$/.test(name)) return json({ error: "not a username" }, 400);
  try {
    const r = await fetch(`https://frontend-api-v3.pump.fun/users/${encodeURIComponent(name)}`, { headers: { "user-agent": "Mozilla/5.0", accept: "*/*" }, cf: { cacheTtl: 300, cacheEverything: true } });
    if (!r.ok) return json({ user: null }, 200, 120);
    const u = await r.json();
    if (!u?.address || u.is_banned || !u.username || (isAddr ? u.address !== name : String(u.username).toLowerCase() !== name.toLowerCase())) return json({ user: null }, 200, 120);
    return json({ user: { u: u.username, a: u.address, f: u.followers || 0, p: u.profile_image ? `/api/img?u=${encodeURIComponent(u.profile_image)}` : null, x: u.x_username || null, bio: u.bio ? String(u.bio).slice(0, 280) : null } }, 200, 300);
  } catch { return json({ user: null }, 200, 30); }
}

export async function tokenSearch(cg, q) {
  q = String(q || "").trim().replace(/^\$/, "").slice(0, 40);
  if (q.length < 2) return json({ tokens: [] });
  const j = await cg(`/onchain/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token`);
  const inc = new Map((j?.included || []).map((t) => [t.id, t.attributes]));
  const seen = new Map();
  for (const p of j?.data || []) {
    const b = inc.get(p.relationships?.base_token?.data?.id);
    if (!b?.address || seen.has(b.address)) continue;
    seen.set(b.address, { mint: b.address, symbol: String(b.symbol || "").replace(/^\$+/, ""), name: b.name, image: b.image_url && b.image_url !== "missing.png" ? b.image_url : null, liquidity: Math.round(num(p.attributes.reserve_in_usd) || 0), volume24: Math.round(num(p.attributes.volume_usd?.h24) || 0), fdv: Math.round(num(p.attributes.fdv_usd) || 0) });
  }
  const tokens = [...seen.values()].sort((a, b) => b.liquidity + b.volume24 - (a.liquidity + a.volume24)).slice(0, 8);
  return json({ tokens }, 200, 120);
}

export async function tokenBasic(cg, mint) {
  if (!MINT.test(mint)) return json({ error: "not a token address" }, 400);
  const [t, info] = await Promise.all([cg(`/onchain/networks/solana/tokens/${mint}?include=top_pools`), cg(`/onchain/networks/solana/tokens/${mint}/info`)]);
  if (!t?.data) return json({ error: "CoinGecko does not know this token yet." }, 404);
  const a = t.data.attributes, i = info?.data?.attributes || {};
  const pool = t.data.relationships?.top_pools?.data?.[0]?.id?.replace("solana_", "") || null;
  let candles = [];
  if (pool) {
    const o = await cg(`/onchain/networks/solana/pools/${pool}/ohlcv/hour?limit=168&currency=usd&token=base`);
    candles = [...(o?.data?.attributes?.ohlcv_list || [])].sort((x, y) => x[0] - y[0]).map(([tt, op, h, l, c, v]) => [tt, op, h, l, c, Math.round(v)]);
  }
  return json({
    mint, pool, name: a.name, symbol: String(a.symbol || "").replace(/^\$+/, ""), image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
    price: num(a.price_usd), fdv: num(a.fdv_usd), mcap: num(a.market_cap_usd), liquidity: num(a.total_reserve_in_usd), volume24: num(a.volume_usd?.h24),
    holders: i.holders?.count ?? null, distribution: i.holders?.distribution_percentage || null,
    launchpad: a.launchpad_details ? { completed: !!a.launchpad_details.completed, at: a.launchpad_details.completed_at || null } : null,
    candles, checkedAt: new Date().toISOString(),
  }, 200, 60);
}

// The coin's people, from CoinGecko's top traders labelled with the KOL directory, cut by the visitor's tier:
//   free:    the counts, and how much the biggest winner and the biggest loser made or lost (no wallets)
//   holder:  the KOLs in it, the top 10 winners and the top 10 losers, with faces
//   whale:   also the connections (likely linked wallets grouped with their KOL) and every top trader
export async function tokenHolders(cg, mint, idsByWallet, pumpProfile, tier = "free") {
  if (!MINT.test(mint)) return json({ error: "not a token address" }, 400);
  // the dev: the wallet that created the coin on pump.fun (cached a day)
  const devP = fetch(`https://frontend-api-v3.pump.fun/coins/${mint}`, { headers: { "user-agent": "Mozilla/5.0", accept: "*/*" }, cf: { cacheTtl: 86400, cacheEverything: true } })
    .then((r) => (r.ok ? r.json() : null)).then((c) => (c?.creator && MINT.test(c.creator) ? c.creator : null)).catch(() => null);
  const [j, devWallet] = await Promise.all([cg(`/onchain/networks/solana/tokens/${mint}/top_traders?traders=max`), devP]);
  const traders = j?.data?.attributes?.traders || [];
  if (!traders.length) return json({ tier, traders: [], note: "No trader data from CoinGecko for this token yet." }, 200, 0);
  const rows = traders.map((t) => {
    const id = idsByWallet.get(t.address);
    const w = id?.wallets.find((x) => x.wallet === t.address);
    const kind = !id ? null : (w?.sources || []).some((s) => ["kolscan", "cabalspy", "pump_profile", "self_post", "tracker_report"].includes(s)) ? "kol" : "linked";
    const realized = Math.round(num(t.realized_pnl_usd) || 0), unrealized = Math.round(num(t.unrealized_pnl_usd) || 0);
    return {
      wallet: t.address,
      who: id ? { name: id.names?.[0] || id.username || (id.x ? "@" + id.x : null), x: id.x || null, key: id.x || id.key, pfp: id.pfp || id.pumpPfp || null, kind, match: w?.match ?? null } : null,
      bought: Math.round(num(t.total_buy_usd) || 0), sold: Math.round(num(t.total_sell_usd) || 0),
      realized, unrealized, total: realized + unrealized,
      buys: num(t.total_buy_count) || 0, sells: num(t.total_sell_count) || 0,
      holding: num(t.token_balance) > 0, balance: num(t.token_balance) || 0,
      bot: (num(t.total_buy_count) || 0) + (num(t.total_sell_count) || 0) > 150,
    };
  });
  // the dev's wallet, and any top trader tied to the same person as the dev (their KOL entry or linked wallets)
  const devId = devWallet ? idsByWallet.get(devWallet) : null;
  for (const r of rows) {
    if (r.wallet === devWallet) r.dev = "dev";
    else if (devId && r.who?.key === (devId.x || devId.key)) r.dev = "linked";
  }
  const devRow = rows.find((r) => r.dev === "dev");
  const dev = devWallet ? { wallet: devWallet, inTop: !!devRow, total: devRow?.total ?? null, holding: devRow?.holding ?? null, sold: devRow?.sold ?? null,
    who: devId ? { name: devId.names?.[0] || devId.username || (devId.x ? "@" + devId.x : null), x: devId.x || null, key: devId.x || devId.key } : null, linked: rows.filter((r) => r.dev === "linked").length } : null;
  if (dev && !dev.who) { const p = await pumpProfile(devWallet).catch(() => null); if (p?.username) dev.pump = { name: p.username, pfp: p.pfp, x: p.x }; }
  const winners = rows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
  const losers = rows.filter((r) => r.total < 0).sort((a, b) => a.total - b.total);
  const kols = rows.filter((r) => r.who?.kind === "kol");
  const linked = rows.filter((r) => r.who?.kind === "linked");
  // connections: every KOL identity with more than one wallet in this coin (their own plus likely linked ones)
  const groups = new Map();
  for (const r of rows) if (r.who) { const g = groups.get(r.who.key) || { key: r.who.key, name: r.who.name, x: r.who.x, pfp: r.who.pfp, wallets: [] }; g.wallets.push(r); groups.set(r.who.key, g); }
  const connections = [...groups.values()].filter((g) => g.wallets.length > 1 || g.wallets.some((w) => w.who.kind === "linked"))
    .map((g) => ({ ...g, total: g.wallets.reduce((s, w) => s + w.total, 0), bought: g.wallets.reduce((s, w) => s + w.bought, 0), sold: g.wallets.reduce((s, w) => s + w.sold, 0) }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const counts = {
    traders: rows.length, holdingNow: rows.filter((r) => r.holding).length, kols: kols.length, linked: linked.length, connections: connections.length,
    winners: winners.length, losers: losers.length, won: winners.reduce((s, r) => s + r.total, 0), lost: losers.reduce((s, r) => s + r.total, 0),
  };
  const base = { tier, counts, dev, checkedAt: new Date().toISOString() };
  if (tier === "free") return json({ ...base, preview: { topWin: winners[0]?.total ?? null, topLoss: losers[0]?.total ?? null } });
  // faces for the unnamed ones that will be shown (pump.fun profile), a few at a time
  const unnamed = [...winners.slice(0, 15), ...losers.slice(0, 10), ...rows].filter((r, i, a) => !r.who && a.indexOf(r) === i).slice(0, 30);
  await Promise.all(unnamed.map(async (r) => { const p = await pumpProfile(r.wallet).catch(() => null); if (p?.username) r.pump = { name: p.username, pfp: p.pfp, x: p.x }; }));
  // holders: every top trader, but the likely linked labels are whale data
  const out = { ...base, traders: tier === "whale" ? rows : rows.map((r) => (r.who?.kind === "linked" ? { ...r, who: null } : r)) };
  if (tier === "whale") out.connections = connections;
  return json(out);
}

// is this address a token? (cached both ways by the caller)
export async function isToken(cg, addr) {
  if (!MINT.test(addr)) return { token: false };
  const t = await cg(`/onchain/networks/solana/tokens/${addr}`).catch(() => null);
  const a = t?.data?.attributes;
  return a ? { token: true, symbol: String(a.symbol || "").replace(/^\$+/, ""), name: a.name || "", image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null } : { token: false };
}
