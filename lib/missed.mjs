// Missed Brrr: what a wallet left on the table by selling before the top.
// For every coin sold in the trades we read: the tokens sold, the price they were sold at, and the highest price the
// coin traded at AFTER that sell (pool candles). Missed = tokens x (peak after the sell - sell price).
// Kept honest on purpose:
//   - a later buy of the same coin closes that many sold tokens: the "what if" stops at the moment they got back in
//   - the peak is a candle's open or close (never a wick), in a candle that starts after the sell and traded at least
//     a tenth of what the sold tokens would have been worth there (a price nobody could sell into does not count)
//   - only runs of 25%+ count; majors, stables and coin-for-coin swaps are left out
// Pure except for get(url): a cached CoinGecko fetcher (same one the recap uses).
import { MAJOR, BLOCK } from "./stats.mjs";

const STABLE = new Set([
  "So11111111111111111111111111111111111111112",
  "11111111111111111111111111111111",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);
const num = (v) => (v === null || v === undefined || v === "" ? 0 : Number(v));
const MAX_COINS = 24; // coins checked per wallet, biggest sells first
const MIN_RUN = 1.25; // the coin must trade 25%+ above the sell price to count
const MIN_CANDLE_USD = 100; // a candle needs this much volume to set a peak...
const MIN_DEPTH = 0.1; // ...and at least this share of what the sold tokens would be worth at its price
const HOUR = 3600;

// candle size by how long ago the oldest sell was: 1000 candles must reach back to it
export function timeframe(ageSecs) {
  if (ageSecs <= 16 * HOUR) return { path: "minute", agg: 1, secs: 60 };
  if (ageSecs <= 80 * HOUR) return { path: "minute", agg: 5, secs: 300 };
  if (ageSecs <= 240 * HOUR) return { path: "minute", agg: 15, secs: 900 };
  if (ageSecs <= 40 * 24 * HOUR) return { path: "hour", agg: 1, secs: HOUR };
  if (ageSecs <= 160 * 24 * HOUR) return { path: "hour", agg: 4, secs: 4 * HOUR };
  return { path: "day", agg: 1, secs: 24 * HOUR };
}

// Walk the trades oldest first. Returns per coin: pieces sold { amount, price, at, until, tx, pool } where `until` is
// the time the wallet bought those tokens back (null = never, in the trades we read).
export function soldPieces(tradePages) {
  const trades = tradePages.flatMap((p) => p?.data || []).map((t) => t.attributes).filter((t) => t && !t.is_anomalous);
  trades.sort((x, y) => x.block_timestamp.localeCompare(y.block_timestamp));
  const coins = new Map();
  const coin = (mint) => coins.get(mint) || coins.set(mint, { mint, open: [], pieces: [], soldUsd: 0, sells: 0 }).get(mint);
  for (const t of trades) {
    const at = Math.floor(Date.parse(t.block_timestamp) / 1000);
    // the bought side first: getting back in closes the newest sold tokens
    if (!STABLE.has(t.to_token_address)) {
      const c = coin(t.to_token_address);
      let left = num(t.to_token_amount);
      while (left > 0 && c.open.length) {
        const lot = c.open[c.open.length - 1];
        const q = Math.min(lot.amount, left);
        c.pieces.push({ ...lot, amount: q, until: at });
        lot.amount -= q; left -= q;
        if (lot.amount <= lot.start * 1e-9) c.open.pop();
      }
    }
    // a sell counts when the coin went out for SOL or a dollar coin (coin-for-coin swaps carry unreliable prices)
    // and the price agrees with the dollars the trade moved
    if (!STABLE.has(t.from_token_address) && STABLE.has(t.to_token_address)) {
      const amount = num(t.from_token_amount), price = num(t.price_from_in_usd), usd = num(t.volume_in_usd);
      if (amount > 0 && price > 0 && usd > 0 && Math.abs(amount * price - usd) <= usd * 0.2) {
        const c = coin(t.from_token_address);
        c.open.push({ amount, start: amount, price, at, until: null, tx: t.tx_hash, pool: t.pool_address });
        c.soldUsd += amount * price; c.sells++;
      }
    }
  }
  for (const c of coins.values()) { c.pieces.push(...c.open); delete c.open; }
  return {
    coins: [...coins.values()].filter((c) => c.sells > 0),
    trades: trades.length,
    window: { first: trades[0]?.block_timestamp || null, last: trades.at(-1)?.block_timestamp || null },
  };
}

// highest tradeable price in [from, until): candle open or close, candles that start at or after `from`
function peakIn(candles, from, until, tokens) {
  let best = null;
  for (const [t, o, , , c, v] of candles) {
    if (t < from || (until && t >= until) || v < MIN_CANDLE_USD) continue;
    const p = Math.max(o, c);
    if (v < MIN_DEPTH * tokens * p) continue;
    if (!best || p > best.price) best = { price: p, at: t };
  }
  return best;
}

// What someone without $Printer gets: the total and how far each coin ran, never which coin, its market caps or the
// transactions. `need` is the $Printer a signed-in wallet must hold to see the rest.
export function teaser(r, need) {
  return { ...r, coins: [], locked: true, need, rows: r.coins.map((c) => ({ missed: c.missed, mult: c.mult })) };
}

export async function buildMissed({ address, tradePages, get, now = Date.now() }) {
  const sold = soldPieces(tradePages);
  const picked = sold.coins.sort((a, b) => b.soldUsd - a.soldUsd).slice(0, MAX_COINS);
  const base = { wallet: address, trades: sold.trades, window: sold.window, coinsSold: sold.coins.length, coinsChecked: 0, total: 0, got: 0, ran: 0, coins: [], checkedAt: new Date(now).toISOString() };
  if (!picked.length) return base;

  // names, logos, supply and the busiest pool of each coin
  const meta = new Map();
  for (let i = 0; i < picked.length; i += 30) {
    const j = await get(`/onchain/networks/solana/tokens/multi/${picked.slice(i, i + 30).map((c) => c.mint).join(",")}?include=top_pools`);
    for (const d of j?.data || []) {
      const a = d.attributes;
      const price = num(a.price_usd);
      meta.set(a.address, {
        symbol: String(a.symbol || "").replace(/^\$+/, ""), name: a.name || "",
        logo: a.image_url && a.image_url !== "missing.png" && /^https:\/\//.test(a.image_url) ? a.image_url : null,
        price, supply: num(a.normalized_total_supply) || (price ? num(a.fdv_usd) / price : 0),
        pool: d.relationships?.top_pools?.data?.[0]?.id?.replace(/^solana_/, "") || null,
      });
    }
  }
  const nowSecs = Math.floor(now / 1000);
  const rows = await Promise.all(picked.map(async (c) => {
    const m = meta.get(c.mint);
    if (!m?.symbol || MAJOR.has(m.symbol.toUpperCase()) || BLOCK.test(`${m.name} ${m.symbol}`)) return null;
    const oldest = Math.min(...c.pieces.map((p) => p.at));
    const tf = timeframe(nowSecs - oldest);
    // the busiest pool now, plus the pool most of the selling went through (a pump.fun coin changes pool when it graduates)
    const byPool = new Map();
    for (const p of c.pieces) byPool.set(p.pool, (byPool.get(p.pool) || 0) + p.amount * p.price);
    const sellPool = [...byPool].sort((a, b) => b[1] - a[1])[0]?.[0];
    const pools = [...new Set([m.pool, sellPool].filter(Boolean))];
    const lists = await Promise.all(pools.map((pool) => get(`/onchain/networks/solana/pools/${pool}/ohlcv/${tf.path}?aggregate=${tf.agg}&limit=1000&currency=usd&token=${c.mint}`).catch(() => null)));
    const candles = lists.flatMap((o) => o?.data?.attributes?.ohlcv_list || []);
    const soldTokens = c.pieces.reduce((s, p) => s + p.amount, 0);
    let missed = 0, amount = 0, value = 0, top = null, lastSell = 0, bigTx = null, bigUsd = 0;
    for (const p of c.pieces) {
      const peak = peakIn(candles, p.at, p.until, soldTokens);
      if (!peak || peak.price < p.price * MIN_RUN) continue;
      if (p.at > lastSell) lastSell = p.at;
      missed += p.amount * (peak.price - p.price);
      amount += p.amount; value += p.amount * p.price;
      if (!top || peak.price > top.price) top = peak;
      if (p.amount * p.price > bigUsd) { bigUsd = p.amount * p.price; bigTx = p.tx; }
    }
    if (!top || missed < 1) return { checked: true };
    const sellPrice = value / amount;
    return {
      checked: true, mint: c.mint, symbol: m.symbol, name: m.name, logo: m.logo,
      missed, got: value, couldHave: value + missed, tokens: amount,
      sellPrice, peakPrice: top.price, peakAt: new Date(top.at * 1000).toISOString(), soldAt: new Date(lastSell * 1000).toISOString(),
      mult: top.price / sellPrice, sellMc: m.supply ? sellPrice * m.supply : null, peakMc: m.supply ? top.price * m.supply : null,
      nowPrice: m.price || null, nowMult: m.price ? m.price / sellPrice : null, sells: c.sells, tx: bigTx,
    };
  }));
  const coins = rows.filter((r) => r?.mint).sort((a, b) => b.missed - a.missed);
  return {
    ...base,
    coinsChecked: rows.filter((r) => r?.checked).length,
    total: coins.reduce((s, r) => s + r.missed, 0),
    got: coins.reduce((s, r) => s + r.got, 0),
    ran: coins.length,
    coins,
  };
}
