// Stamp a build id into the site so browsers can keep every file for a year and a deploy never mixes old and new files.
//   node tools/build-id.mjs        (wrangler.jsonc runs it before every deploy and dev)
// The id is a short hash of everything in site/ (with old stamps taken out first, so stamping twice changes nothing).
// It goes into: index.html script, stylesheet and preload URLs (?v=<id>); every module import in site/*.js, static and
// dynamic; the Geist font URL in the CSS and recap.js; BUILD in site/data.js (every /data/*.json fetch adds ?v=<id>).
// worker/build-id.mjs gets the id (only this id is served as immutable) and the hash of index.html's inline view
// script for the page's Content-Security-Policy.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const SITE = path.join(ROOT, "site");
const SKIP = /(\.bak|\.part|\.tmp|^\.assetsignore)$/;
const TEXT = /\.(js|css|html)$/;
const STAMP = /\?v=[0-9a-z]+/g;
const BUILD_LINE = /export const BUILD = "[^"]*";/;

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p)); else out.push(p);
  }
  return out;
}
// temp file then rename: never a half-written file on a full disk
function save(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return false;
  fs.writeFileSync(file + ".tmp", text);
  fs.renameSync(file + ".tmp", file);
  return true;
}

// 1. the id: a hash of site/ as it would be without any stamp
const files = walk(SITE).sort();
const h = crypto.createHash("sha256");
for (const f of files) {
  const rel = path.relative(SITE, f).replace(/\\/g, "/");
  let body = fs.readFileSync(f);
  if (TEXT.test(f)) body = Buffer.from(body.toString("utf8").replace(STAMP, "").replace(BUILD_LINE, 'export const BUILD = "";'));
  h.update(rel + "\0").update(body).update("\0");
}
const ID = h.digest("hex").slice(0, 10);
const q = `?v=${ID}`;

// 2. stamp it
const changed = [];
const font = (s) => s.replace(/\/assets\/Geist\.woff2(\?v=[0-9a-z]+)?/g, "/assets/Geist.woff2" + q);
for (const f of fs.readdirSync(SITE).map((n) => path.join(SITE, n))) {
  if (!fs.statSync(f).isFile() || SKIP.test(path.basename(f))) continue;
  let s = fs.readFileSync(f, "utf8"), t = s;
  if (f.endsWith(".js")) {
    // import x from "./a.js", export ... from "./a.js", import "./a.js", import("./a.js") and import('/a.js')
    t = t.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])((?:\.{1,2})?\/[\w./-]+\.js)(\?v=[0-9a-z]+)?\2/g, (m, pre, qt, p) => `${pre}${qt}${p}${q}${qt}`);
    t = font(t);
    if (path.basename(f) === "data.js") t = t.replace(BUILD_LINE, `export const BUILD = "${ID}";`);
  } else if (f.endsWith(".css")) {
    t = font(t);
  } else if (path.basename(f) === "index.html") {
    t = t.replace(/\b(src|href)="(\/[\w./-]+\.(?:js|css|woff2))(\?v=[0-9a-z]+)?"/g, (m, attr, p) => `${attr}="${p}${q}"`);
  }
  if (t !== s && save(f, t)) changed.push(path.basename(f));
}

// 3. the Worker learns the id and the inline script's hash
const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
const inline = html.match(/<script>([\s\S]*?)<\/script>/);
const viewHash = inline ? "sha256-" + crypto.createHash("sha256").update(inline[1], "utf8").digest("base64") : "";
const workerFile = path.join(ROOT, "worker", "build-id.mjs");
if (save(workerFile, `// Written by tools/build-id.mjs. Do not edit by hand.\nexport const BUILD = "${ID}";\nexport const VIEW_SCRIPT_HASH = "${viewHash}";\n`)) changed.push("worker/build-id.mjs");

console.log(`build ${ID}${changed.length ? ": stamped " + changed.join(", ") : ": already stamped"}`);
