// Measure time to the first visible aircraft row with a cold browser context.
import { chromium } from "@playwright/test";
const url = process.env.SKY_URL || "http://127.0.0.1:8787/";
if (new URL(url).hostname !== "127.0.0.1")
  throw new Error("Benchmark the local server only");
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--disable-webgl"],
});
try {
  for (const count of [50, 500, 2000]) {
    const results = [];
    for (let i = 0; i < 3; i++) {
      const p = await b.newPage();
      const aircraft = Array.from({ length: count }, (_, i) => ({
        hex: (0x800001 + i).toString(16),
        lat: 12 + i / 10000,
        lon: 79,
        alt_baro: 30000,
        gs: 400,
        flight: "TST" + (100 + i),
        track: 150,
        seen: 0,
        seen_pos: 0.1,
        messages: 5,
        rssi: -22,
        mlat: [],
        tisb: [],
      }));
      await p.route("**/*", (r) => {
        const { hostname, pathname } = new URL(r.request().url());
        if (hostname !== "127.0.0.1") return r.abort();
        if (pathname.endsWith("/data/aircraft.json"))
          return r.fulfill({
            json: { now: Date.now() / 1000, messages: 5000, aircraft },
          });
        return r.continue();
      });
      await p.goto(url, { waitUntil: "domcontentloaded" });
      try {
        await p
          .locator('.panel .row:has-text("TST100")')
          .first()
          .waitFor({ timeout: 9000 });
        results.push(await p.evaluate(() => Math.round(performance.now())));
      } catch {
        console.log(
          "no row",
          (await p.locator("body").innerText()).slice(0, 110),
        );
        await p.close();
        break;
      }
      await p.close();
    }
    console.log(count, "aircraft, milliseconds", results);
  }
} finally {
  await b.close();
}
