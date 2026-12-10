// README screenshots from a running local server.
// node tools/screens.mjs [baseUrl]   needs Playwright (npm i -D playwright, or PLAYWRIGHT_PKG=<folder with it>)
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.env.PLAYWRIGHT_PKG ? process.env.PLAYWRIGHT_PKG + "/package.json" : import.meta.url);
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://localhost:20910";
const OUT = new URL("../docs/", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
async function shot(path, name, { el, wait = 3500, offset = 70 } = {}) {
  await page.goto(BASE + path);
  await page.waitForTimeout(wait);
  if (el) await page.evaluate(([s, o]) => { const e = document.querySelector(s); if (e) scrollTo(0, e.getBoundingClientRect().top + scrollY - o); }, [el, offset]);
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + name });
  console.log(name);
}
await shot("/kol/sh4vwty", "kol-profile.png", { el: "[data-kolpage]", wait: 5000 });
await shot("/coin/6tobGTv2DcKMiFULs5snCKJiZ59qpHwMKum4a27ppump", "coin-desk.png", { el: "[data-desk]", wait: 5000 });
await shot("/kols", "every-kol.png", { el: "#every-kol" });
await shot("/recap/5YRgrP3mjGzrzirYYN5HAQH19cTYREYwGxW6XRJQUzij", "wallet-recap.png", { el: "[data-press]", wait: 6000 });
await browser.close();
