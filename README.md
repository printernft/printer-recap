# Printer Recap: KOL intelligence for Solana memecoins

**Who are the pump.fun KOLs, which wallets trade with them, and what happened to the people who bought their calls?** Printer Recap reads the public on-chain record and turns it into pages people can check in five seconds and share in one tap.

Built for the Long Tail hackathon (CoinGecko API x Superteam), **Analytics, Data & Media** track. It lives inside printer.fyi, the public record for the Printer ecosystem on Solana.

**Live:** https://printer.fyi · **Demo video:** _link added after recording_

![KOL profile: report card, twin, card maker](docs/kol-profile.png)

## What it finds

- **Every KOL, cross-checked.** 1,028 people and 1,165 wallets, starting from each KOL's own pump.fun profile, then cross-checked against public KOL lists (Kolscan and others) and on-chain links. Every wallet gets a **% match** that says how sure we are it belongs to that person, and why (hover it): its own pump.fun profile counts 90%, Kolscan 85%, other public lists 75% (CabalSpy's leaderboard page), money moving both ways 45%, trading like them up to 80%. Agreeing sources stack; conflicting claims split and are flagged.
- **Likely linked wallets.** For each KOL we list the top traders of the coins they bought and score the wallets that keep showing up: share of the KOL's coins, how much of the wallet's own trading is the KOL's coins, buying in the same block, selling right after, shared funding. Sniper bots, copy-trade bots and other KOLs are scored down. Every link is an **estimate** with its % and the transactions behind it.
- **"Sold after the KOL bought."** Followers see a KOL's main wallet buy on Kolscan. This adds up what that KOL's likely linked wallets sold within 30 minutes afterwards, on the same coins, with 24h / 7 days / 30 days / 2026 filters.
- **The KOL coins.** pump.fun coins that two or more top KOLs traded, how far each fell from its peak (14 of 24 down 90%+, median -92% when built), who bought first, who sold first while others were still buying, and a **coin desk**: 5 minute candles with every KOL and linked-wallet trade as a dot you can hover and click to the transaction, the tape, the top wallets with labels, and a who-is-connected map.
- **KOL profiles** (`/kol/<x handle>`): their wallets mapped as a small bubble map with a plain summary (how many wallets, how they were found, what the linked ones sold after the KOL bought, same-block buys), a "FOLLOWERS REKT" stamp when pump.fun's own numbers show the people who bought their calls were down $50K+ a day later (about $5+ each), a report card with letter grades from public numbers (how often calls hit 2x; how people who bought after the calls did 24h later, from pump.fun's public callout stats), every wallet with its %, every social we can find, their **KOL twin** (the KOL with the closest trading style), and a **card maker** to share any of it as an animated card.
- **Bubble map** of KOLs and the wallets they move money with, pools, apps and swaps filtered out.
- **$Printer** (`/printer`): the coin's chart with holders' trades on it, every holder we can see (from Printer's public reward record, CoinGecko's top traders and the KOL directory) with faces from pump.fun and X, sorted by biggest holders, most rewards earned, diamond hands, day one, biggest buyers and who left, plus the KOLs who traded it.
- **And your own recap.** Paste any Solana wallet and Lil Printer prints your year as meme cards, each with its own scene and animation, including your **biggest one clip** (the largest single sell of a memecoin).

## Sign in and access

Sign-in is the same wallet sign-in as printerlaunch.com: the wallet signs a message that names this site (free, no transaction). The Worker checks the signature (Ed25519) and keeps a signed session cookie; challenges are stateless, so signing in writes nothing to the database. Your name and picture come from your pump.fun profile.

| Tier | Who | What it opens |
|---|---|---|
| Free | everyone | recaps and cards, every KOL with their callout stats and stamps, report cards, $Printer, comments (signed in) |
| Holder | 1M+ $Printer | the wallets we found for each KOL, profile wallet maps, the bubble map, linked-wallet trades on coin charts |
| Whale | 10M+ $Printer | everything, including the raw hidden-wallet scan and data downloads |

The balance is read live from CoinGecko's wallet balances endpoint. Locked files are enforced by the Worker, not hidden in the page: free visitors get versions with the found wallets' addresses removed (`data/public.mjs`). Cutoffs are Worker variables (`HOLDER_MIN`, `WHALE_MIN`).

![Coin desk with KOL and linked-wallet trades](docs/coin-desk.png)
![Every KOL with % matches](docs/every-kol.png)
![A printed wallet recap](docs/wallet-recap.png)

## How CoinGecko API is used

CoinGecko data drives every number on the page. The browser never calls CoinGecko and never sees a key; the Worker (or the local server) calls it with the key and caches results.

| Endpoint | Used for |
|---|---|
| `/onchain/wallets/{address}/pnl?networks=solana` | KOL and wallet realized/unrealized PnL per token, best coin, bags held, PnL cards |
| `/onchain/wallets/{address}/balances?networks=solana` | Holdings, coins held under $1K liquidity, $Printer holder check |
| `/onchain/networks/solana/wallets/{address}/trades` | Every KOL's trades: who bought first, who sold first, fastest flips, same-block buys, trading style for the KOL twin |
| `/onchain/networks/solana/wallets/{address}/transfers` | Money moving between wallets (SOL/USDC both ways), free coins sent in, funding links |
| `/onchain/networks/solana/tokens/{address}/top_traders` | The wallets that keep showing up in a KOL's coins: the start of the linked-wallet search |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Logos, price, FDV, liquidity, pump.fun launchpad status, top pool |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute`, `/hour`, `/day` | 5 minute candles for the coin desk, hourly and daily $Printer candles, peaks for "down X% from peak" |
| `/onchain/networks/solana/tokens/{address}/holders_chart` and `/info` | $Printer holder count over 30 days and how concentrated it is |
| `/onchain/wallets/{address}/balances` (again, live) | each signed-in wallet's $Printer balance, which sets its access tier |

"Data by CoinGecko API" is shown on every section and inside every exported card.

## How Solana is used

All of it is Solana on-chain data: wallets, swaps on pump.fun and other DEXs, SOL and USDC transfers, block slots (same-block buys are the strongest linked-wallet signal), and account owners (a Solana RPC `getAccountInfo` check drops program-owned accounts so pools and app vaults are never called anyone's wallet). Any Solana address can be pasted to print a live recap, and $Printer holders get a gold card.

## Fair use of the findings

These are real, named people. Every linked wallet is labelled an estimate and shows its % and the transactions it is based on; the page says it is not a claim about who owns a wallet or why it traded. Coin names containing slurs are never printed. KOL lists come from public directories where KOLs list themselves. Not financial advice.

## Run it

Requires Node 20+.

```bash
cp .env.example .env          # add COINGECKO_API_KEY
node server.mjs               # http://localhost:20910
```

The repository ships with the free data snapshot (`site/data`, with the found wallets' addresses removed), so every page works offline; the holder-only files (`identities.json`, `graph.json`, `hidden.json`, `coin/`) come from running the pipeline below with your own key. The live wallet recap needs the key.

Cloudflare Workers (how the live site runs):

```bash
npx wrangler d1 create printer-recap-community   # put its id in wrangler.jsonc
npx wrangler secret put COINGECKO_API_KEY
npx wrangler secret put SESSION_SECRET            # any long random string
npx wrangler secret put OWNER_WALLETS             # moderator wallets, comma separated
npx wrangler deploy
```

`wrangler deploy` (and `wrangler dev`) first runs `node tools/build-id.mjs` (the `build` step in `wrangler.jsonc`). It stamps a short content hash of `site/` into every script, stylesheet, module import and data URL as `?v=<id>`, so the Worker can tell browsers to keep those files for a year (`immutable`) and a deploy never mixes old and new files. The HTML is served `no-cache`. Run it yourself after editing `site/` if you serve the folder some other way; `node server.mjs` works with or without the stamps.

Rebuild the data (with the key in `.env`):

```bash
node data/pull.mjs              # KOL wallets: pnl, balances, trades, transfers
node data/profiles.mjs          # pump.fun profile pictures, X handles, followers
MIN_KOLS=2 TOP=24 node data/coins.mjs
node data/roster.mjs            # KOL roster + pump.fun callout stats (slow: pump.fun rate-limits)
MAX_AGE_H=1 node data/refresh-callouts.mjs   # just the callout stats, busiest KOLs first
node data/crossref.mjs          # % matches
POOL=5 node data/hidden.mjs --all
node data/styles.mjs            # trading style and KOL twin
node data/crossref.mjs && node data/build.mjs && node data/coindetail.mjs
node data/printer.mjs           # the $Printer page
node data/public.mjs            # free versions of the holder-only files
```

## Built from Dec 1

Everything here was built for this hackathon. printer.fyi itself (the header, footer and "Printer ecosystem" section: `site/fyi.js`, `site/fyi.css`) was first released on Dec 9, 2026; Printer Recap, the KOL directory, linked-wallet scoring, coin desks, profiles and card maker were built from Dec 10. Lil Printer is the Printer mascot; its 14 scene images were made for this project.

## Project layout

```
worker/index.mjs   Cloudflare Worker: site, /api/recap, /api/img, sign-in, comments, holder-gated data (D1)
server.mjs         the same for local development (node:sqlite; TEST_PRINTER=<amount> fakes a balance)
lib/commune.mjs    wallet sign-in, access tiers and comments, shared by both
lib/stats.mjs      recap maths, Printer types, KOL twin vector (pure, no network)
lib/logos.mjs      coin logos for cards
lib/community.mjs  comments (local build)
data/*.mjs         data pipeline (see Run it)
site/              the page: recap.js (cards and animation), desk.js (coin desk), directory.js,
                   kolpage.js (profiles, wallet map, report card, card maker), printerpage.js ($Printer),
                   access.js (sign-in and tiers), community.js, stamp.js, nav.js (one section at a time)
```
