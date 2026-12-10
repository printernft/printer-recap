// Put coin logos on the cards that name a coin. get(url) is a cached CoinGecko fetcher.
export async function attachLogos(recap, get) {
  if (!recap) return recap;
  const want = [...new Set(recap.cards.map((c) => c.token).filter(Boolean))];
  if (!want.length) return recap;
  const j = await get(`/onchain/networks/solana/tokens/multi/${want.join(",")}`);
  const img = new Map();
  for (const d of j?.data || []) {
    const u = d.attributes.image_url;
    if (u && u !== "missing.png" && /^https:\/\//.test(u)) img.set(d.attributes.address, u);
  }
  for (const c of recap.cards) if (c.token && img.has(c.token)) c.logo = img.get(c.token);
  const s = recap.summary;
  if (s.bestToken && img.has(s.bestToken.address)) s.bestToken.logo = img.get(s.bestToken.address);
  return recap;
}
