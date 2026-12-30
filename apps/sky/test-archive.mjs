import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4193, strictPort: true },
});
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--disable-webgl"],
});
try {
  const p = await b.newPage({ serviceWorkers: "block" });
  const errors = [],
    calls = [];
  let fail = true;
  const start = Math.floor(Date.now() / 86400000) * 86400;
  const flights = [1, 2].map((id) => ({
    id,
    hex: "abc12" + id,
    first: start + id * 100,
    last: start + id * 100 + 90,
    flight: "SKY" + id,
    positions: 91,
  }));
  p.on("pageerror", (e) => errors.push(e.message));
  await p.context().route("**/*", (r) => {
    const { hostname, pathname: q } = new URL(r.request().url());
    const send = (json) => r.fulfill({ json });
    if (hostname !== "127.0.0.1") return r.abort();
    calls.push(q);
    if (q.endsWith("sky-config.json"))
      return send({ photos: false, routes: false });
    if (q.endsWith("aircraft.json"))
      return send({ now: Date.now() / 1000, aircraft: [] });
    if (q.endsWith("receiver.json")) return send({ refresh: 1000 });
    if (!q.startsWith("/api/")) return r.continue();
    if (q.endsWith("/flights")) return send({ items: flights, more: false });
    if (q.endsWith("/playback")) return send({ items: [], more: false });
    if (q.endsWith("/days")) return send([{ ts: start, sessions: 2 }]);
    if (q.endsWith("/availability")) return send({ gaps: [] });
    if (q.endsWith("/summary"))
      return send({
        sessions: 15,
        aircraft: 6,
        types: [],
        registrations: [],
        operators: [],
        altitudes: [],
      });
    if (q.endsWith("/receiver") && fail)
      return r.fulfill({ status: 500, json: {} });
    if (q.endsWith("/outages"))
      return send({
        span: 600,
        gaps: 1,
        seconds: 24,
        recent: [{ start, end: start + 24 }],
      });
    if (q.includes("statistics")) return send([]);
    const f = flights.find((t) => q.includes("/flights/" + t.id));
    if (f && q.endsWith("/track"))
      return send({
        items: Array.from({ length: 91 }, (_, i) => ({
          session: f.id,
          ts: f.first + i,
          lat: 12 + i / 10000,
          lon: 79,
          alt: 30000 + i,
          gs: 410,
        })),
        more: false,
      });
    if (f) return send(f);
    return send({ state: "recording" });
  });
  const url = "http://127.0.0.1:4193/";
  await p.goto(url + "?session=1");
  const button = (name) => p.getByRole("button", { name, exact: true });
  await expect(button("Export GPX")).toBeVisible();
  const downloaded = p.waitForEvent("download");
  await button("Export GeoJSON").click();
  expect((await downloaded).suggestedFilename()).toBe("sky-1.geojson");
  expect(calls.filter((u) => u.endsWith("/flights/1"))).toHaveLength(1);
  expect(calls.filter((u) => u.endsWith("/track"))).toHaveLength(1);
  expect(
    calls.filter(
      (u) =>
        u.endsWith("/aircraft.json") ||
        u.endsWith("/flights") ||
        u.includes("playback.worker"),
    ),
  ).toHaveLength(0);
  await button("Back").click();
  await button("Recorded days").click();
  await p.getByRole("button", { name: /, 2 flights$/ }).click();
  await button("Compare flights").click();
  for (const f of flights) await p.getByText(f.flight, { exact: true }).click();
  await button("Compare selected (2)").click();
  await expect(p.getByText("Flight comparison")).toBeVisible();
  await expect(p.locator(".comparison svg")).toHaveCount(3);
  await p.getByRole("slider", { name: "Replay time" }).press("ArrowRight");
  await button("Statistics").click();
  await expect(p.getByText("Recording uptime")).toBeVisible();
  await expect(p.locator(".statCards")).toBeVisible();
  fail = false;
  await button("Retry samples").click();
  await expect(
    p.getByRole("region", { name: "Receiver samples" }),
  ).toBeVisible();
  await button("Settings").click();
  await p.getByText("Watchlist and alerts").click();
  await p.getByLabel("Watch aircraft").fill("vt-abc");
  await button("Add").click();
  await expect(button("Remove VT-ABC")).toBeVisible();
  await button("Close settings").click();
  calls.length = 0;
  await p.goto(url + "?at=" + (start - 7200));
  await expect(p.locator(".panel .row")).toHaveCount(2);
  const slider = p.getByRole("slider", { name: "Replay time" });
  await slider.press("ArrowRight");
  await p.waitForTimeout(300);
  await slider.press("ArrowLeft");
  await p.waitForTimeout(300);
  expect(calls.filter((q) => q.endsWith("/flights"))).toHaveLength(1);
  expect(calls.filter((q) => q.endsWith("/playback"))).toHaveLength(1);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url);
  await expect(button("Show panel")).toBeVisible();
  await expect(p.locator(".row")).toHaveCount(0);
  await button("Show panel").click();
  await expect(p.locator(".row")).toHaveCount(2);
  expect(errors).toEqual([]);
  console.log(
    "Shared flight requests, export, discovery, comparison, independent retries, watches and phone list passed",
  );
} finally {
  await b.close();
  server.httpServer.close();
}
