// Export every card of a few recaps as PNGs (the same pipeline the Save PNG button uses).
// node tools/export-samples.mjs [wallet ...]   (server must be running on PORT, default 20910)
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.env.PLAYWRIGHT_PKG ? process.env.PLAYWRIGHT_PKG + "/package.json" : import.meta.url);
const { chromium } = require("playwright");

const PORT = process.env.PORT || 20910;
const OUT = new URL("../samples/", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
fs.mkdirSync(OUT, { recursive: true });
const wallets = process.argv.slice(2);
if (!wallets.length) wallets.push("5YRgrP3mjGzrzirYYN5HAQH19cTYREYwGxW6XRJQUzij", "sj675Yum4YrD9kmDw9pzuh6RhojymY7ABtry5aq5roA");

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
for (const w of wallets) {
  await page.goto(`http://localhost:${PORT}${w.startsWith("/") ? w : "/recap/" + w}`);
  await page.waitForSelector("[data-press][data-ready]", { timeout: 60000 });
  const total = await page.evaluate(() => +document.querySelector("[data-count]").textContent.split(" of ")[1]);
  for (let i = 0; i < total; i++) {
    if (i) {
      await page.evaluate(() => document.querySelector("[data-press]").removeAttribute("data-ready"));
      await page.click("[data-next]");
      await page.waitForSelector("[data-press][data-ready]");
    }
    const png = await page.evaluate(async () => {
      const svg = document.querySelector(".feed .sheet")._svg;
      const i2 = new Image();
      i2.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await i2.decode();
      await new Promise((r) => setTimeout(r, 80));
      const c = document.createElement("canvas");
      c.width = 2400; c.height = 1350;
      c.getContext("2d").drawImage(i2, 0, 0, 2400, 1350);
      return c.toDataURL("image/png");
    });
    const name = `${w.replace("/coin/", "coin-").slice(0, 11)}-${String(i + 1).padStart(2, "0")}.png`;
    fs.writeFileSync(OUT + name, Buffer.from(png.split(",")[1], "base64"));
    console.log(name);
  }
}
await page.goto(`http://localhost:${PORT}/#map`);
await page.waitForTimeout(4000);
await page.locator(".map").screenshot({ path: OUT + "bubble-map.png" });
await page.goto(`http://localhost:${PORT}/`);
await page.waitForTimeout(1500);
await page.screenshot({ path: OUT + "home.png" });
await browser.close();
