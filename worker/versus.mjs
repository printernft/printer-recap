// /api/versus?p=weekly : Printers vs Drainers, whales only. What the people who bought right after a KOL's call
// made or lost 24h later (pump.fun callout stats in identities-public.json), one row per callout wallet, ranked
// by the number. Others get a teaser: how many KOLs each way, no names.
const PERIODS = new Set(["daily", "weekly", "monthly", "allTime"]);
const LABEL = { daily: "24h", weekly: "7 days", monthly: "30 days", allTime: "all time" };
const MIN_BUYERS = 25, MIN_CALLS = 3, MAX = 30;
let ids = null, idsAt = 0;

async function identities(env, req) {
  if (ids && Date.now() - idsAt < 10 * 60e3) return ids;
  const [r, t] = await Promise.all([env.ASSETS.fetch(new URL("/data/identities-public.json", req.url)), env.ASSETS.fetch(new URL("/data/tails.json", req.url))]);
  ids = (await r.json()).identities || [];
  const tails = t.ok ? (await t.json()).tails || {} : {};
  for (const i of ids) for (const [p, [h1, h24]] of Object.entries(tails[i.key] || {})) if (i.callouts?.[p]) Object.assign(i.callouts[p], { tailPnl1h: h1, tailPnl24h: h24 });
  idsAt = Date.now();
  return ids;
}

export function rank(list, p) {
  const best = new Map();
  const weight = (i) => (i.x ? 1e9 : 0) + (i.followers || 0) + (i.pfp || i.pumpPfp ? 1 : 0);
  for (const i of list) {
    const c = i.callouts?.[p];
    if (!c || c.tailPnl24h == null || (c.tailBuyers || 0) < MIN_BUYERS || (c.calls || 0) < MIN_CALLS) continue;
    const key = i.calloutWallet || [c.calls, c.tailBuyers, Math.round(c.tailPnl24h)].join(":");
    const cur = best.get(key);
    if (!cur || weight(i) > weight(cur.i)) best.set(key, { i, c });
  }
  const all = [...best.values()];
  const slim = ({ i, c }) => ({ name: i.names?.[0] || i.username || (i.x ? "@" + i.x : "unknown"), x: i.x || null, key: i.key, pfp: i.pfp || i.pumpPfp || null,
    calls: c.calls, twoX: c.twoX, buyers: c.tailBuyers, pnl1h: c.tailPnl1h, pnl24h: c.tailPnl24h });
  const printers = all.filter(({ c }) => c.tailPnl24h > 0).sort((a, b) => b.c.tailPnl24h - a.c.tailPnl24h);
  const drainers = all.filter(({ c }) => c.tailPnl24h < 0).sort((a, b) => a.c.tailPnl24h - b.c.tailPnl24h);
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  return {
    period: p, label: LABEL[p],
    totals: { printers: printers.length, drainers: drainers.length, made: sum(printers, (x) => x.c.tailPnl24h), lost: -sum(drainers, (x) => x.c.tailPnl24h),
      buyersP: sum(printers, (x) => x.c.tailBuyers), buyersD: sum(drainers, (x) => x.c.tailBuyers), net: sum(all, (x) => x.c.tailPnl24h), buyers: sum(all, (x) => x.c.tailBuyers) },
    printers: printers.slice(0, MAX).map(slim), drainers: drainers.slice(0, MAX).map(slim),
  };
}

export async function versus(req, env, tier) {
  const p = new URL(req.url).searchParams.get("p") || "weekly";
  if (!PERIODS.has(p)) return Response.json({ error: "unknown period" }, { status: 400 });
  const r = rank(await identities(env, req), p);
  const headers = { "cache-control": "private, no-store" };
  // the preview: how many each way and the top 3 names on each side, no numbers
  // free: the counts only; holders: the top 10 names each way (no numbers); whales: everything
  const peek = (arr) => arr.slice(0, 10).map(({ name, x, key, pfp }) => ({ name, x, key, pfp }));
  const counts = { printers: r.totals.printers, drainers: r.totals.drainers };
  if (tier === "holder") return Response.json({ locked: "whale", period: p, label: r.label, teaser: { ...counts, top: { print: peek(r.printers), drain: peek(r.drainers) } } }, { headers });
  if (tier !== "whale") return Response.json({ locked: "holder", period: p, label: r.label, teaser: counts }, { headers });
  return Response.json(r, { headers });
}
