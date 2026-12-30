// Measure time to the first visible aircraft row with a cold browser context.
import { chromium } from "@playwright/test";
import { preview } from "vite";
const server = process.env.SKY_URL
  ? undefined
  : await preview({
      preview: { host: "127.0.0.1", port: 4187, strictPort: true },
    });
const url = process.env.SKY_URL || "http://127.0.0.1:4187/";
if (new URL(url).hostname !== "127.0.0.1")
  throw new Error("Benchmark the local server only");
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--disable-webgl"],
});
try {
  for (const count of [2, 50, 500, 2000]) {
    const results = [],
      layout = [];
    for (let i = 0; i < 3; i++) {
      const p = await b.newPage({ serviceWorkers: "block" });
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
        if (pathname === "/data/receiver.json")
          return r.fulfill({ json: { refresh: 1000 } });
        if (pathname.endsWith("sky-config.json"))
          return r.fulfill({ json: { photos: false, routes: false } });
        if (pathname.startsWith("/api/"))
          return r.fulfill({
            json: { state: "recording", items: [], more: false },
          });
        return r.continue();
      });
      // Browser-local measurement separates the first laid-out row from
      // Playwright locator latency. Keep the original series for comparison.
      await p.addInitScript(() => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector(".panel .row")) return;
          observer.disconnect();
          requestAnimationFrame(() => {
            const el = document.querySelector(".panel .row");
            if (
              el?.getBoundingClientRect().height &&
              getComputedStyle(el).visibility === "visible"
            )
              performance.mark("sky-row-layout");
          });
        });
        observer.observe(document, { subtree: true, childList: true });
      });
      await p.goto(url, { waitUntil: "domcontentloaded" });
      try {
        await p
          .locator('.panel .row:has-text("TST100")')
          .first()
          .waitFor({ timeout: 9000 });
        results.push(await p.evaluate(() => Math.round(performance.now())));
        await p.waitForFunction(
          () => performance.getEntriesByName("sky-row-layout").length > 0,
        );
        layout.push(
          await p.evaluate(() =>
            Math.round(
              performance.getEntriesByName("sky-row-layout")[0].startTime,
            ),
          ),
        );
      } catch {
        console.log(
          "no row",
          (await p.locator("body").innerText()).slice(0, 110),
        );
        await p.close();
        throw new Error("Aircraft row missing");
      }
      await p.close();
    }
    console.log(
      JSON.stringify({ count, ms: results, first_layout_ms: layout }),
    );
  }
} finally {
  await b.close();
  server?.httpServer.close();
}
