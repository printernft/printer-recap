// pump.fun public profiles: username, picture, X handle, followers. Pictures saved locally so cards
// can embed them (same origin, exportable). node data/profiles.mjs [address ...]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { boardKols as kols } from "./pull.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const FILE = path.join(HERE, "profiles.json");
const PFP = path.join(HERE, "..", "site", "assets", "pfp");
fs.mkdirSync(PFP, { recursive: true });
const profiles = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {};
const UA = { "user-agent": "Mozilla/5.0", accept: "*/*" };

export async function profile(address) {
  if (profiles[address] !== undefined) return profiles[address];
  let p = null;
  // pump.fun's edge refuses Node's fetch but serves curl, so go through curl here.
  try {
    const body = execFileSync("curl", ["-s", "-m", "15", "-A", "Mozilla/5.0", "-w", "\n%{http_code}", `https://frontend-api-v3.pump.fun/users/${address}`], { encoding: "utf8" });
    const code = body.slice(body.lastIndexOf("\n") + 1);
    if (code === "200") {
      const j = JSON.parse(body.slice(0, body.lastIndexOf("\n")));
      p = { username: j.username || null, x: j.x_username || null, followers: j.followers ?? null, pfp: null };
      if (j.profile_image) {
        const tmp = path.join(PFP, `${address}.src`);
        execFileSync("curl", ["-s", "-m", "20", "-A", "Mozilla/5.0", "-o", tmp, j.profile_image]);
        // square 160 px webp, small enough to embed in every card
        execFileSync("python", ["-c", "import sys;from PIL import Image,ImageOps;im=Image.open(sys.argv[1]).convert('RGBA');im=ImageOps.fit(im,(160,160));im.save(sys.argv[2],quality=86)", tmp, path.join(PFP, `${address}.webp`)]);
        fs.rmSync(tmp, { force: true });
        p.pfp = `/assets/pfp/${address}.webp`;
      }
    } else if (code !== "404") console.log("  status", code);
  } catch (e) { console.log("  err", e.message.slice(0, 120)); }
  profiles[address] = p;
  fs.writeFileSync(FILE, JSON.stringify(profiles, null, 1));
  await new Promise((r) => setTimeout(r, 300));
  return p;
}

if (process.argv[1]?.endsWith("profiles.mjs")) {
  const list = process.argv.length > 2 ? process.argv.slice(2) : kols.map((k) => k.address);
  for (const a of list) {
    const p = await profile(a);
    console.log(a.slice(0, 6), p ? `${p.username} @${p.x} ${p.followers} ${p.pfp ? "pfp" : "-"}` : "no profile");
  }
}
