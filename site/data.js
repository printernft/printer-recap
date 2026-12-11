// One fetch and one parse per data file per page life, and every data URL carries the build id
// (tools/build-id.mjs writes BUILD), so a deploy never mixes old and new files and browsers can keep them.
export const BUILD = "58664ceab1";
export const v = (u) => (BUILD && u.startsWith("/data/") ? u + (u.includes("?") ? "&" : "?") + "v=" + BUILD : u);
const seen = new Map();
// shared and read-only: callers copy before sorting or editing
export function getJSON(u) {
  if (!seen.has(u)) seen.set(u, fetch(v(u)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { if (j == null) seen.delete(u); return j; }));
  return seen.get(u);
}
// x handle -> the small local profile picture from kols.json (/assets/pfp/<wallet>.webp), instead of big IPFS originals
let pfpsP = null;
export const localPfps = () => (pfpsP ||= getJSON("/data/kols.json").then((k) => new Map((k?.recaps || []).filter((r) => r.summary.x && r.summary.pfp).map((r) => [r.summary.x.toLowerCase(), r.summary.pfp]))));
