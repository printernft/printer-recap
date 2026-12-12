// Turn CoinGecko wallet responses into Printer Recap stats and cards.
// Pure functions: input is the raw JSON CoinGecko returned, output is plain numbers and card lines.

const STABLE = new Set([
  "So11111111111111111111111111111111111111112", // wSOL
  "11111111111111111111111111111111", // native SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
const MONEY = new Set(["SOL", "USDC", "USDT", "WSOL"]);
// Coin names with slurs are never printed on a card.
export const BLOCK = new RegExp(["n[i1!]gg", "f[a@]gg?[o0]t", "r[e3]t[a@]rd", "k[i1]ke", "ch[i1]nk", "sp[i1]c", "tr[a@]nn"].join("|"), "i");
// Big caps and wrapped majors: true data, but not what a meme card is about.
export const MAJOR = new Set(["USDC", "USDT", "SOL", "WSOL", "BTC", "WBTC", "CBBTC", "ZBTC", "ETH", "WETH", "LTC", "XRP", "BNB", "JUP", "JTO", "PYTH", "RAY", "JLP", "MSOL", "JITOSOL", "BSOL", "INF", "USD1", "PYUSD", "USDS", "EURC"]);
const num = (v) => (v === null || v === undefined || v === "" ? 0 : Number(v));

export function tokenStats(pnlJson) {
  const a = pnlJson?.data?.attributes;
  if (!a) return null;
  const rows = (a.token_stats || [])
    .filter((t) => !STABLE.has(t.address))
    .map((t) => ({
      address: t.address,
      symbol: String(t.symbol || "?").replace(/^\$+/, ""),
      name: t.name || "",
      realized: num(t.realized_pnl_usd),
      unrealized: num(t.unrealized_pnl_usd),
      buys: num(t.total_buy_count),
      sells: num(t.total_sell_count),
      boughtUsd: num(t.total_buy_usd),
      soldUsd: num(t.total_sell_usd),
      avgBuy: num(t.average_buy_price_usd),
      avgSell: num(t.average_sell_price_usd),
    }));
  return {
    realized: num(a.total_realized_pnl_usd),
    unrealized: num(a.total_unrealized_pnl_usd),
    tokens: num(a.total_tokens),
    rows,
  };
}

export function holdings(balJson) {
  const a = balJson?.data?.attributes;
  if (!a) return null;
  const bal = a.balances || [];
  const dead = bal.filter((b) => !STABLE.has(b.address) && num(b.total_reserve_in_usd) < 1000).length;
  const sol = bal.find((b) => b.address === "11111111111111111111111111111111");
  const printer = bal.find((b) => b.address === "3e6to4qrHByU19Sij9DVKPB4AQD5RuyhH2Sj2ESLpump");
  return {
    valueUsd: num(a.total_value_usd),
    count: num(a.total_holdings),
    deadInTop50: dead,
    sol: num(sol?.balance),
    printerHolder: !!printer && num(printer.balance) > 0,
    printerBalance: num(printer?.balance),
  };
}

// What the wallet holds now, biggest first (no SOL or stables), with the paper profit or loss when token_stats has it
const NOT_BAGS = new Set(["11111111111111111111111111111111", "So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
export function heldOf(balJson, rows = []) {
  const un = new Map(rows.map((r) => [r.address, r.unrealized]));
  return (balJson?.data?.attributes?.balances || [])
    .map((b) => ({ address: b.address, symbol: String(b.symbol || "").replace(/^\$+/, ""), name: b.name || "", usd: num(b.value_usd), unrealized: un.has(b.address) ? un.get(b.address) : null }))
    .filter((b) => b.usd >= 1 && !NOT_BAGS.has(b.address) && !MAJOR.has(b.symbol.toUpperCase()) && !BLOCK.test(`${b.name} ${b.symbol}`))
    .sort((a, b) => b.usd - a.usd).slice(0, 6);
}

// Trades: newest first, one page per call. Find the fastest buy -> sell round trip per token.
export function tradeStats(tradePages, owner) {
  const trades = tradePages.flatMap((p) => p?.data || []).map((t) => t.attributes);
  const pools = new Set(trades.map((t) => t.pool_address));
  let fastest = null;
  const sells = []; // every sell; the biggest one is the "one clip"
  const lastBuy = new Map(); // token -> buy time (walk oldest first)
  const sorted = [...trades].sort((x, y) => x.block_timestamp.localeCompare(y.block_timestamp));
  let volumeUsd = 0;
  let sizes = [];
  for (const t of sorted) {
    const usd = num(t.volume_in_usd) || num(t.from_token_amount) * num(t.price_from_in_usd);
    volumeUsd += usd;
    if (usd > 0) sizes.push(usd);
    const at = Date.parse(t.block_timestamp);
    if (t.kind === "buy") {
      if (!lastBuy.has(t.to_token_address)) lastBuy.set(t.to_token_address, { at, t });
    } else if (t.kind === "sell") {
      if (usd > 0) sells.push({ usd, token: t.from_token_address, tx: t.tx_hash, at: t.block_timestamp });
      const b = lastBuy.get(t.from_token_address);
      if (b) {
        const secs = Math.max(1, Math.round((at - b.at) / 1000));
        if (!fastest || secs < fastest.secs) fastest = { secs, token: t.from_token_address, tx: t.tx_hash };
        lastBuy.delete(t.from_token_address);
      }
    }
  }
  sizes.sort((a, b) => a - b);
  const median = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
  const first = sorted[0]?.block_timestamp;
  const last = sorted.at(-1)?.block_timestamp;
  const hours = first && last ? Math.max(1, (Date.parse(last) - Date.parse(first)) / 3.6e6) : 0;
  const dexes = {};
  for (const t of trades) dexes[t.pool_dex] = (dexes[t.pool_dex] || 0) + 1;
  const topDex = Object.entries(dexes).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return {
    sampled: trades.length,
    window: { first, last },
    tradesPerHour: hours ? trades.length / hours : 0,
    medianTradeUsd: median,
    volumeUsd,
    fastest,
    bigSells: sells.sort((a, b) => b.usd - a.usd).slice(0, 12),
    topDex,
    pools,
  };
}

// Transfers: who moves money with this wallet. "Possible side wallet" = SOL/USDC both ways, 2+ times,
// and not a pool the wallet traded through. Also counts free tokens sent in (airdrops from devs).
export function transferStats(transferPages, owner, pools = new Set()) {
  const rows = transferPages.flatMap((p) => p?.data || []).map((t) => t.attributes);
  const peers = new Map();
  const freebies = new Set();
  for (const r of rows) {
    const other = r.direction === "in" ? r.from_address : r.to_address;
    if (!other || other === owner || pools.has(other)) continue;
    const isMoney = MONEY.has((r.symbol || "").toUpperCase()) || STABLE.has(r.token_address);
    if (!isMoney) {
      if (r.direction === "in") freebies.add(r.token_address);
      continue;
    }
    const p = peers.get(other) || { address: other, in: 0, out: 0, n: 0, usdIn: 0, usdOut: 0, first: r.block_timestamp, last: r.block_timestamp, txs: [] };
    p.n++;
    const amount = num(r.amount);
    if (r.direction === "in") { p.in++; p.usdIn += amount; } else { p.out++; p.usdOut += amount; }
    if (r.block_timestamp < p.first) p.first = r.block_timestamp;
    if (r.block_timestamp > p.last) p.last = r.block_timestamp;
    if (p.txs.length < 6) p.txs.push({ tx: r.tx_hash, dir: r.direction, symbol: r.symbol, amount, at: r.block_timestamp });
    peers.set(other, p);
  }
  // A swap moves money both ways with the same address inside one transaction (SOL out, USDC in).
  // That address is a pool or router, not a person. Keep only peers whose transfers are plain one-way sends.
  const txDirs = new Map();
  for (const r of rows) {
    const other = r.direction === "in" ? r.from_address : r.to_address;
    const k = other + "|" + r.tx_hash;
    txDirs.set(k, (txDirs.get(k) || "") + r.direction[0]);
  }
  for (const p of peers.values()) {
    let swaps = 0, sends = 0;
    for (const [k, d] of txDirs) {
      if (!k.startsWith(p.address + "|")) continue;
      if (d.includes("i") && d.includes("o")) swaps++; else sends++;
    }
    p.swapLike = swaps > 0 && swaps >= sends;
    p.sends = sends;
  }
  const all = [...peers.values()].filter((p) => !p.swapLike);
  const linked = all
    .filter((p) => p.sends >= 2 && p.in > 0 && p.out > 0)
    .sort((a, b) => b.n - a.n);
  const funders = all.filter((p) => p.in >= 2 && p.out === 0).sort((a, b) => b.n - a.n);
  return {
    sampled: rows.length,
    window: { first: rows.at(-1)?.block_timestamp, last: rows[0]?.block_timestamp },
    linked,
    funders: funders.slice(0, 5),
    peers: all,
    freebies: freebies.size,
  };
}

export function winRate(ts) {
  const closed = ts.rows.filter((r) => r.sells > 0);
  if (!closed.length) return null;
  return closed.filter((r) => r.realized > 0).length / closed.length;
}

// Style vector for "KOL twin": coins touched, win rate, trade size, speed. All log or 0..1 scaled.
export function styleVector(s) {
  const l = (x) => Math.log10(1 + Math.max(0, x));
  return [
    l(s.tokens) / 5,
    l(Math.abs(s.realized) / Math.max(1, s.tokens)) / 5,
    l(s.medianTradeUsd) / 5,
    l(s.tradesPerHour) / 3,
    s.fastestSecs ? 1 - Math.min(1, l(s.fastestSecs) / 5) : 0.3,
  ];
}

export function similarity(a, b) {
  const d = Math.sqrt(a.reduce((acc, v, i) => acc + (v - b[i]) ** 2, 0));
  return Math.max(0, Math.round((1 - d / Math.sqrt(a.length)) * 100));
}

const usd = (v) => {
  const s = Math.abs(v);
  const t = s >= 1e6 ? (s / 1e6).toFixed(s >= 1e7 ? 1 : 2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(s >= 1e5 ? 0 : 1) + "K" : s.toFixed(0);
  return (v < 0 ? "-$" : "$") + t;
};
export const fmtUsd = usd;
const secsText = (s) => (s < 60 ? `${s} second${s === 1 ? "" : "s"}` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} hours`);

// The recap: a summary object and the ordered card list. Only cards with something true to say.
export function buildRecap({ name, address, pnl, bal, tradePages, transferPages, kols = [] }) {
  const ts = tokenStats(pnl);
  const hd = holdings(bal);
  const tr = tradeStats(tradePages, address);
  const tf = transferStats(transferPages, address, tr.pools);
  if (!ts) return null;
  const wr = winRate(ts);
  const meme = ts.rows.filter((r) => !MAJOR.has(String(r.symbol).toUpperCase()) && !BLOCK.test(`${r.name} ${r.symbol}`));
  const wins = meme.filter((r) => r.realized > 0).sort((a, b) => b.realized - a.realized);
  const losses = meme.filter((r) => r.realized < 0).sort((a, b) => a.realized - b.realized);
  const bag = meme.filter((r) => r.unrealized < 0).sort((a, b) => a.unrealized - b.unrealized)[0];
  const summary = {
    name,
    address,
    realized: ts.realized,
    unrealized: ts.unrealized,
    tokens: ts.tokens,
    winRate: null, // token_stats holds only the top 100 tokens by profit, so a win rate from it would lie
    perCoin: ts.realized / Math.max(1, ts.tokens),
    medianTradeUsd: tr.medianTradeUsd,
    tradesPerHour: tr.tradesPerHour,
    fastestSecs: tr.fastest?.secs || null,
    holdingsUsd: hd?.valueUsd ?? null,
    holdingsCount: hd?.count ?? null,
    printerHolder: hd?.printerHolder ?? false,
    bestToken: wins[0] ? { symbol: wins[0].symbol, usd: wins[0].realized, address: wins[0].address } : null,
    worstToken: losses[0] ? { symbol: losses[0].symbol, usd: losses[0].realized, address: losses[0].address } : null,
    bag: bag ? { symbol: bag.symbol, usd: bag.unrealized, address: bag.address } : null,
    topWins: wins.slice(0, 5).map((r) => ({ symbol: r.symbol, usd: r.realized, address: r.address })),
    topLosses: losses.slice(0, 5).map((r) => ({ symbol: r.symbol, usd: r.realized, address: r.address })),
    held: heldOf(bal, ts.rows),
    printerBalance: hd?.printerBalance ?? 0,
    freebies: tf.freebies,
    linked: tf.linked.slice(0, 12).map(({ address, n, in: i, out, first, last, txs }) => ({ address, n, in: i, out, first, last, txs })),
    sample: { trades: tr.sampled, tradesWindow: tr.window, transfers: tf.sampled, transfersWindow: tf.window },
  };
  summary.style = styleVector(summary);
  summary.persona = persona(summary, tr);

  const who = name || "you";
  const cards = [];
  cards.push({ kind: "cover", big: name ? `${name}'s year, printed.` : "your year, printed.", label: "fresh off Lil Printer. brrr." });
  const P = PERSONAS[summary.persona];
  cards.push({ kind: "persona", big: `${name ? name + " is" : "you are"} the`, stat: P.name.replace("The ", ""), label: P.line, scene: P.scene });
  if (ts.realized >= 0) cards.push({ kind: "pnl", tone: "up", big: "money printer go brrr", stat: "+" + usd(ts.realized), label: "realized profit, all time" });
  else cards.push({ kind: "pnl", tone: "down", big: "printer jammed.", stat: usd(ts.realized), label: "realized loss, all time" });
  if (ts.tokens >= 300) cards.push({ kind: "coins", big: "bro wyd", stat: ts.tokens.toLocaleString("en-US"), label: "different coins traded" });
  if (wins[0]) cards.push({ kind: "best", big: "the one that printed", stat: "+" + usd(wins[0].realized), label: `on $${wins[0].symbol}`, token: wins[0].address, symbol: wins[0].symbol });
  if (bag && bag.unrealized < -100) cards.push({ kind: "bag", tone: "down", big: "brrr plz hold", stat: usd(bag.unrealized), label: `still down on $${bag.symbol}`, token: bag.address, symbol: bag.symbol });
  if (losses[0] && losses[0].realized < -100) cards.push({ kind: "worst", tone: "down", big: "brrr y u sell", stat: usd(losses[0].realized), label: `sold $${losses[0].symbol} at a loss`, token: losses[0].address, symbol: losses[0].symbol });
  // biggest one clip: the largest single sell of a memecoin, in one transaction
  const memeBy = new Map(meme.map((r) => [r.address, r]));
  // token_stats only lists the top 100 coins by profit, so a coin it doesn't list still counts; its name is filled in with the logos
  const known = new Set(ts.rows.map((r) => r.address));
  const STABLE = new Set(["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "So11111111111111111111111111111111111111112"]);
  // two exact sources: a coin sold in exactly one sell all year (from token_stats), and single sells in the trades we read
  const oneSellCoins = meme.filter((r) => r.sells === 1 && r.soldUsd > 0).map((r) => ({ usd: r.soldUsd, token: r.address, tx: null, at: null }));
  const sampled = (tr.bigSells || []).filter((x) => !STABLE.has(x.token) && (memeBy.has(x.token) || !known.has(x.token)));
  const clip = [...oneSellCoins, ...sampled].sort((x, y) => y.usd - x.usd)[0];
  if (clip && clip.usd >= 500) {
    const row = memeBy.get(clip.token) || { symbol: null, realized: 0 };
    summary.clip = { usd: clip.usd, symbol: row.symbol, address: clip.token, tx: clip.tx, at: clip.at, coinProfit: row.realized };
    cards.push({ kind: "clip", tone: "up", big: "one clip.", stat: usd(clip.usd), label: `out of $${row.symbol} in a single sell${row.realized > 0 ? `, +${usd(row.realized)} on the coin` : ""}`, token: clip.token, symbol: row.symbol, tx: clip.tx, needsName: !row.symbol });
  }
  if (tf.freebies >= 3) cards.push({ kind: "free", big: `devs sent ${name || "you"} free coins`, stat: String(tf.freebies), label: `coins sent in, unasked${tf.window?.first ? ", since " + new Date(tf.window.first).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}` });
  if (kols.length) {
    const twin = kols
      .filter((k) => k.address !== address && k.style)
      .map((k) => ({ k, score: similarity(summary.style, k.style) }))
      .sort((a, b) => b.score - a.score)[0];
    if (twin) {
      summary.twin = { name: twin.k.name, address: twin.k.address, score: twin.score };
      cards.push({ kind: "twin", big: `${who} trade${name ? "s" : ""} like ${twin.k.name}`, stat: `${twin.score}%`, label: "style match with a top KOL" });
    }
  }
  cards.push({ kind: "final", big: "idek what to say.", label: "printed at printer.fyi/recap" });
  return { summary, cards };
}

// Your Printer type: one per wallet, from its own numbers. Order matters: the most telling first.
export const PERSONAS = {
  speedrunner: { name: "The Speedrunner", scene: "breathless", line: "in, out, gone. Lil Printer can't keep up." },
  whale: { name: "The Whale", scene: "whale", line: "when you buy, the chart notices." },
  fisherman: { name: "The Fisherman", scene: "fishing", line: "you wait. and wait. the bag will bite back." },
  degen: { name: "The Degen", scene: "coinrain", line: "if it launched, you touched it." },
  diamond: { name: "The Diamond", scene: "diamond", line: "selling is not in your vocabulary." },
  discoverer: { name: "The Discoverer", scene: "explorer", line: "first in. every time." },
  builder: { name: "The Builder", scene: "builder", line: "one block at a time. brrr." },
};
export function persona(s, tr = {}) {
  const bag = s.bag?.usd ?? 0, fast = s.fastestSecs, tph = s.tradesPerHour || 0, tokens = s.tokens || 0;
  // the big, telling traits first (these sort the KOLs), then the everyday versions for normal wallets
  if (s.realized >= 3e6 || (s.medianTradeUsd || 0) >= 5000) return "whale";
  if (tokens >= 20000) return "degen";
  if (bag <= -10000) return "fisherman";
  if (fast && fast <= 3 && tph >= 10) return "speedrunner";
  if (s.realized >= 1e6 || (s.medianTradeUsd || 0) >= 2000) return "whale";
  if (fast && fast <= 10 && tph >= 5) return "speedrunner";
  if (bag <= -1000) return "fisherman";
  if (tokens >= 1000) return "degen";
  if ((s.holdingsUsd || 0) > 0 && s.realized >= 0 && (tr.sampled || 0) > 0 && tph < 0.5) return "diamond";
  if (tokens >= 100) return "discoverer";
  return "builder";
}

export const short = (a) => (a ? a.slice(0, 4) + "..." + a.slice(-4) : "");
