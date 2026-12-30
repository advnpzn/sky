import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import AxeBuilder from "@axe-core/playwright";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4189, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--disable-webgl"],
});
try {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const p = await context.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  let frame = 0,
    count = 50,
    started = Math.floor(Date.now() / 1000);
  await context.route("**/*", (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== "127.0.0.1") return route.abort();
    if (pathname.endsWith("sky-config.json"))
      return route.fulfill({ json: { photos: false, routes: false } });
    if (pathname === "/data/receiver.json")
      return route.fulfill({ json: { refresh: 1000 } });
    if (pathname === "/data/aircraft.json") {
      frame++;
      return route.fulfill({
        json: {
          now: started + frame,
          aircraft: Array.from({ length: count }, (_, i) => ({
            hex: (0x800001 + i).toString(16),
            lat: 12 + i / 1000,
            lon: 79,
            alt_baro: 30000 + frame,
            gs: 400,
            flight: "TST" + (100 + i),
            type: i ? "adsb_icao" : "modeS",
            track: 150,
          })),
        },
      });
    }
    if (pathname === "/api/v1/playback") {
      const start = 1800000000;
      const items = Array.from({ length: 18000 }, (_, i) => ({
        ts: start + Math.floor(i / 30),
        hex: (0x800000 + (i % 30)).toString(16),
      }));
      // The extra observation expires when the visitor steps forward once.
      items.splice(240 * 30, 0, { ts: start + 240, hex: "7501e9" });
      return route.fulfill({ json: { items, more: false } });
    }
    if (pathname === "/api/v1/history/availability")
      return route.fulfill({ json: { gaps: [] } });
    if (pathname.startsWith("/api/v1/statistics/")) {
      if (pathname.endsWith("/summary"))
        return route.fulfill({
          json: {
            sessions: 84,
            aircraft: 29,
            highest: 35000,
            fastest: 510,
            types: [],
            operators: [],
            registrations: [],
            altitudes: [],
          },
        });
      if (pathname.endsWith("/traffic"))
        return route.fulfill({
          json: Array.from({ length: 700 }, (_, i) => ({
            ts: started - i * 3600,
            peak: i === 99 ? 19 : 3,
          })),
        });
      return route.fulfill({ json: [] });
    }
    if (pathname.startsWith("/api/"))
      return route.fulfill({ status: 503, json: { detail: "Offline" } });
    return route.continue();
  });
  // A preference saved by an older build at the same origin must not override blue.
  await p.addInitScript(() => localStorage.setItem("sky.palette", "Rose"));
  await p.goto("http://127.0.0.1:4189/");
  await expect(p).toHaveTitle("Sky");
  await expect(p.locator("header")).not.toContainText(
    /Receiver online|by advnpzn/i,
  );
  await expect(p.locator(".count")).toHaveText("50");
  await expect(p.getByText(/Map unavailable/)).toBeVisible();
  const sidebar = p.locator(".panel");
  const mainNav = p.getByRole("navigation");
  const go = (name) =>
    mainNav.getByRole("button", { name, exact: true }).click();
  const mapHost = await p.locator(".map").elementHandle();
  const before = await sidebar.evaluate((node) => node.clientWidth);
  await go("Statistics");
  await expect(
    sidebar.getByRole("heading", { name: "Receiver statistics" }),
  ).toBeVisible();
  await expect(sidebar.locator(".bars div")).toHaveCount(72);
  await expect(sidebar.getByText("19 aircraft")).toBeVisible();
  await expect(sidebar).toHaveCSS("width", before + 136 + "px");
  expect(await mapHost.evaluate((node) => node.isConnected)).toBe(true);
  expect(
    await sidebar.evaluate((node) => getComputedStyle(node).transitionProperty),
  ).toContain("width");
  await sidebar.getByRole("button", { name: "Month" }).click();
  const fold = p.getByRole("button", { name: "Toggle side panel" });
  await fold.click();
  await expect(sidebar).toBeHidden();
  await fold.click();
  await expect(sidebar.getByRole("button", { name: "Month" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sidebar.getByRole("button", { name: "Custom" }).click();
  const select = async (control, name) => {
    await control.click();
    await p.getByRole("option", { name, exact: true }).click();
    await expect(control).toContainText(name);
  };
  const from = sidebar.getByRole("button", { name: /^From,/ });
  const calendar = p.getByRole("dialog", { name: "From" });
  const oldDay = await from.textContent();
  await from.click();
  const chosen = calendar.locator(".calendar-day[data-selected]");
  await expect(chosen).toBeVisible();
  await expect(calendar.getByRole("combobox", { name: "Hour" })).toHaveCount(0);
  await chosen.press("ArrowLeft");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Escape");
  await expect(calendar).toBeHidden();
  await expect(from).toHaveText(oldDay);
  await expect(from).toBeFocused();
  await from.click();
  await chosen.press("ArrowLeft");
  await p.keyboard.press("Enter");
  await calendar.getByRole("button", { name: "Done" }).click();
  await expect(from).not.toHaveText(oldDay);
  await go("History");
  await from.click();
  await calendar.getByRole("button", { name: "Previous month" }).click();
  await calendar.locator('.calendar-day[data-value$="-12"]:visible').click();
  await select(calendar.getByRole("combobox", { name: "Hour" }), "07");
  await select(calendar.getByRole("combobox", { name: "Minute" }), "23");
  await calendar.getByRole("button", { name: "Done" }).click();
  await expect(from).toContainText("07:23");
  await expect(from).toContainText("12 ");
  await from.click();
  await calendar.getByRole("button", { name: "Clear" }).click();
  await expect(
    sidebar.getByRole("button", { name: "Replay last hour" }),
  ).toBeVisible();
  await go("Live");
  await expect(sidebar).toHaveCSS("width", before + "px");
  await p.getByRole("button", { name: "Filters", exact: true }).click();
  const filters = p.locator(".filters");
  await select(filters.getByRole("combobox", { name: "Source" }), "ADS-B");
  await expect(p.locator(".count")).toHaveText("49");
  await filters.getByRole("spinbutton").first().fill("40000");
  await expect(p.locator(".count")).toHaveText("0");
  await filters.getByRole("button", { name: "Clear filters" }).click();
  await expect(p.locator(".count")).toHaveText("50");
  await p.getByRole("button", { name: "Filters", exact: true }).click();
  await p.getByText("TST100", { exact: true }).click();
  const value = await p.locator(".metrics strong").first().innerText();
  await expect(p.locator(".metrics strong").first()).not.toHaveText(value);
  await p.getByRole("button", { name: "Save aircraft", exact: true }).click();
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Saved", exact: true }).click();
  await expect(p.locator(".count")).toHaveText("1");
  await p.getByRole("button", { name: "All aircraft", exact: true }).click();
  await p.getByRole("button", { name: "Aircraft table", exact: true }).click();
  await expect(p.locator("tbody tr")).toHaveCount(50);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = p.getByRole("dialog", { name: "Settings" });
  await expect(settings.getByText("Keyboard shortcuts")).toBeVisible();
  await expect(
    p.getByRole("dialog", { name: "Tracked aircraft" }),
  ).toBeHidden();
  await expect(settings.getByRole("radio")).toHaveCount(0);
  await expect(settings.getByText("Theme color")).toHaveCount(0);
  const accent = () =>
    p
      .locator("html")
      .evaluate((el) =>
        getComputedStyle(el).getPropertyValue("--accent").trim(),
      );
  expect(await accent()).toBe("#0064d2");
  const shortcuts = settings.getByText("Keyboard shortcuts");
  await shortcuts.click();
  await expect(settings.locator("dl kbd")).toHaveText([
    "/",
    "Ctrl",
    "K",
    "Cmd",
    "K",
    "W",
    "A",
    "S",
    "D",
    "Q",
    "E",
    "L",
    "M",
    "T",
    "F",
    "Esc",
    "?",
  ]);
  await expect(
    settings.locator("dl > div").filter({ hasText: "Zoom out" }).locator("kbd"),
  ).toHaveText("Q");
  await shortcuts.click();
  await expect(sidebar).toHaveCSS("backdrop-filter", /blur/);
  await expect(mainNav).toHaveCSS("backdrop-filter", /blur/);
  const transparency = p.getByRole("switch", { name: "Reduce transparency" });
  await transparency.click();
  await expect(p.locator("html")).toHaveClass(/opaque/);
  await expect(mainNav).toHaveCSS("backdrop-filter", "none");
  await expect(sidebar).toHaveCSS("backdrop-filter", "none");
  await transparency.click();
  await expect(p.locator("html")).not.toHaveClass(/opaque/);
  const labels = settings.getByRole("switch", { name: "Flight labels" });
  const wasSelected = await labels.isChecked();
  await labels.click();
  await expect(labels).toBeChecked({ checked: !wasSelected });
  const units = settings.getByRole("combobox", { name: "Units" });
  await select(units, "Metric");
  await expect
    .poll(() => p.evaluate(() => localStorage.getItem("sky.units")))
    .toBe("m");
  await select(units, "Feet and knots");
  const scale = settings.getByRole("slider", { name: "Aircraft size" });
  const size = await scale.inputValue();
  await scale.press("ArrowRight");
  await expect(scale).not.toHaveValue(size);
  await settings.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(p.locator("html")).toHaveClass(/dark/);
  expect(await accent()).toBe("#66b0ff");
  await expect(sidebar).toHaveCSS("backdrop-filter", /blur/);
  await expect(p.locator("html")).toHaveCSS("--veil", "58%");
  await p.emulateMedia({ contrast: "more" });
  await expect(p.locator("html")).toHaveCSS("--veil", "100%");
  await expect(sidebar).toHaveCSS("backdrop-filter", "none");
  await p.emulateMedia({ contrast: "no-preference" });
  await p.keyboard.press("Escape");
  await p.reload();
  await expect.poll(accent).toBe("#66b0ff");
  await expect(p.locator("html")).toHaveClass(/dark/);
  await expect(p.locator(".count")).toHaveText("50");
  const result = await new AxeBuilder({ page: p })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  console.log(
    result.violations.map((v) => [
      v.id,
      v.nodes[0]?.target,
      v.nodes[0]?.failureSummary,
    ]),
  );
  expect(result.violations.filter((v) => v.impact === "critical")).toEqual([]);
  for (const size of [500, 2000]) {
    count = size;
    await expect(p.locator(".count")).toHaveText(String(size), {
      timeout: 12000,
    });
    await p.getByRole("searchbox").fill("TST101");
    await expect(p.locator(".count")).not.toHaveText(String(size));
    await p.getByRole("searchbox").clear();
  }
  for (const [width, height] of [
    [390, 844],
    [568, 320],
  ]) {
    await p.setViewportSize({ width, height });
    expect(
      await p.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const area = await p.locator(".mapWindow").boundingBox();
    const message = await p.locator(".mapError").boundingBox();
    expect(message.x).toBeGreaterThanOrEqual(area.x);
    expect(message.y).toBeGreaterThanOrEqual(area.y);
    expect(message.x + message.width).toBeLessThanOrEqual(area.x + area.width);
    expect(message.y + message.height).toBeLessThanOrEqual(
      area.y + area.height,
    );
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.addInitScript(() => {
    const instantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async (...args) => {
      if (location.search.includes("blocked")) {
        window.reader = "blocked";
        throw new WebAssembly.CompileError("Blocked for fallback test");
      }
      const module = await instantiate(...args);
      if (module.exports?.seek) window.reader = "ready";
      return module;
    };
  });
  for (const mode of ["ready", "blocked"]) {
    await p.goto("http://127.0.0.1:4189/?at=1800000300&mode=" + mode);
    await expect
      .poll(() => p.evaluate(() => window.reader), { timeout: 12000 })
      .toBe(mode);
    const tally = p.locator(".playback-actions small");
    await expect(tally).toHaveText("31 aircraft");
    await p.getByRole("slider", { name: "Replay time" }).press("ArrowRight");
    await expect(tally).toHaveText("30 aircraft");
  }
  expect(errors).toEqual([]);
  console.log(
    "Live updates, filters, archive failure, table, saved aircraft, appearance and mobile passed",
  );
} finally {
  await browser.close();
  await server.close();
}
