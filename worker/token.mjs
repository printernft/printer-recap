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

// whales only (checked by the caller)
export async function tokenHolders(cg, mint, idsByWallet, pumpProfile) {
  if (!MINT.test(mint)) return json({ error: "not a token address" }, 400);
  const j = await cg(`/onchain/networks/solana/tokens/${mint}/top_traders?traders=max`);
  const traders = j?.data?.attributes?.traders || [];
  if (!traders.length) return json({ traders: [], kols: [], note: "No trader data from CoinGecko for this token yet." }, 200, 120);
  const rows = traders.map((t) => {
    const id = idsByWallet.get(t.address);
    const w = id?.wallets.find((x) => x.wallet === t.address);
    const kind = !id ? null : (w?.sources || []).some((s) => ["kolscan", "cabalspy", "pump_profile", "self_post", "tracker_report"].includes(s)) ? "kol" : "linked";
    return {
      wallet: t.address,
      who: id ? { name: id.names?.[0] || id.username || (id.x ? "@" + id.x : null), x: id.x || null, key: id.x || id.key, pfp: id.pfp || id.pumpPfp || null, kind, match: w?.match ?? null } : null,
      bought: Math.round(num(t.total_buy_usd) || 0), sold: Math.round(num(t.total_sell_usd) || 0),
      realized: Math.round(num(t.realized_pnl_usd) || 0), unrealized: Math.round(num(t.unrealized_pnl_usd) || 0),
      buys: num(t.total_buy_count) || 0, sells: num(t.total_sell_count) || 0,
      holding: num(t.token_balance) > 0, balance: num(t.token_balance),
      bot: (num(t.total_buy_count) || 0) + (num(t.total_sell_count) || 0) > 150,
    };
  });
  // faces for the unnamed ones (pump.fun profile), a few at a time
  const unnamed = rows.filter((r) => !r.who).slice(0, 20);
  await Promise.all(unnamed.map(async (r) => { const p = await pumpProfile(r.wallet).catch(() => null); if (p?.username) r.pump = { name: p.username, pfp: p.pfp, x: p.x }; }));
  const kols = rows.filter((r) => r.who?.kind === "kol");
  const linked = rows.filter((r) => r.who?.kind === "linked");
  return json({ traders: rows, kols: kols.length, linked: linked.length, holdingNow: rows.filter((r) => r.holding).length, checkedAt: new Date().toISOString() }, 200, 120);
}
