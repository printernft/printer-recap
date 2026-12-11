// The judgment stamp: only when pump.fun's own numbers say the people who bought a KOL's calls got hurt.
// It states the outcome (followers down big), never intent.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => { const s = Math.abs(v); const t = s >= 1e6 ? (s / 1e6).toFixed(2) + "M" : s >= 1e3 ? (s / 1e3).toFixed(1) + "K" : s.toFixed(0); return (v < 0 ? "-$" : "$") + t; };
export function rekt(id) {
  const c = id?.callouts?.allTime;
  if (c && c.tailPnl24h == null && c.rekt && c.tailBuyers) return { total: null, buyers: c.tailBuyers, each: null, why: `pump.fun's public stats: the ${c.tailBuyers.toLocaleString("en-US")} people who bought after their calls were down big a day later. Whales see how much.` };
  if (!c || c.tailPnl24h == null || !c.tailBuyers) return null;
  const each = c.tailPnl24h / c.tailBuyers;
  if (c.tailPnl24h > -50000 || each > -5) return null;
  return { total: c.tailPnl24h, buyers: c.tailBuyers, each, why: `pump.fun's public stats: the ${c.tailBuyers.toLocaleString("en-US")} people who bought after their calls were down ${usd(c.tailPnl24h)} a day later, about ${usd(each)} each.` };
}
export const rektStamp = (r, small = false) => r ? `<span class="rekt${small ? " sm" : ""}" title="${esc(r.why)}"><b>FOLLOWERS REKT</b>${small ? "" : r.total == null ? `<i>in 24h</i>` : `<i>${usd(r.total)} in 24h</i>`}</span>` : "";
