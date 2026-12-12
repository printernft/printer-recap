// Put coin logos on the cards that name a coin. get(url) is a cached CoinGecko fetcher.
// Also names the "one clip" coin when token_stats did not list it, and drops it if it is a major or has a slur in its name.
import { MAJOR, BLOCK } from "./stats.mjs";
export async function attachLogos(recap, get) {
  if (!recap) return recap;
  const s0 = recap.summary || {};
  const want = [...new Set([...recap.cards.map((c) => c.token), ...(s0.topWins || []).map((w) => w.address), ...(s0.topLosses || []).map((w) => w.address), ...(s0.held || []).map((h) => h.address)].filter(Boolean))].slice(0, 30);
  if (!want.length) return recap;
  const j = await get(`/onchain/networks/solana/tokens/multi/${want.join(",")}`);
  const img = new Map();
  const meta = new Map();
  for (const d of j?.data || []) {
    const u = d.attributes.image_url;
    meta.set(d.attributes.address, { symbol: String(d.attributes.symbol || "").replace(/^\$+/, ""), name: d.attributes.name || "" });
    if (u && u !== "missing.png" && /^https:\/\//.test(u)) img.set(d.attributes.address, u);
  }
  for (const c of recap.cards) if (c.token && img.has(c.token)) c.logo = img.get(c.token);
  const clip = recap.cards.find((c) => c.kind === "clip" && c.needsName);
  if (clip) {
    const m = meta.get(clip.token);
    if (!m?.symbol || MAJOR.has(m.symbol.toUpperCase()) || BLOCK.test(`${m.name} ${m.symbol}`)) { recap.cards = recap.cards.filter((c) => c !== clip); delete recap.summary.clip; }
    else { clip.symbol = m.symbol; clip.label = `out of $${m.symbol} in a single sell`; delete clip.needsName; if (recap.summary.clip) recap.summary.clip.symbol = m.symbol; }
  }
  const s = recap.summary;
  if (s.bestToken && img.has(s.bestToken.address)) s.bestToken.logo = img.get(s.bestToken.address);
  for (const t of [...(s.topWins || []), ...(s.topLosses || []), ...(s.held || [])]) if (img.has(t.address)) t.logo = img.get(t.address);
  return recap;
}
