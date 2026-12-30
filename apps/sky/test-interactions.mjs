import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4212, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--disable-webgl"],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: "block",
});
page.setDefaultTimeout(10000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript(() => {
  window.vibes = [];
  Object.defineProperty(navigator, "vibrate", {
    value(ms) {
      window.vibes.push(ms);
      return true;
    },
  });
});
await page.route("**/*", (r) => {
  const u = new URL(r.request().url());
  if (u.pathname.startsWith("/data/"))
    return r.fulfill({ json: { now: 12345, aircraft: [], refresh: 1000 } });
  if (u.pathname.startsWith("/api/"))
    return r.fulfill({ json: { items: [], more: false } });
  return r.continue();
});
const client = await page.context().newCDPSession(page);
const touch = async (type, pt) => {
  await client.send("Input.dispatchTouchEvent", {
    type: "touch" + type,
    touchPoints: pt ? [pt] : [],
  });
  await page.waitForTimeout(52);
};
const pt = async (el, f = 0.5) => {
  const r = await el.boundingBox();
  return { x: r.x + r.width * f, y: r.y + r.height / 2 };
};
const find = (role, name) => page.getByRole(role, { name, exact: true });
const btn = (name) => find("button", name);
const swipe = async (a, b) => {
  await touch("Start", await pt(a));
  await touch("Move", await pt(b));
  await touch("End");
};
try {
  await page.goto("http://127.0.0.1:4212/", { waitUntil: "domcontentloaded" });
  await btn("Live").waitFor();
  await touch("Start", await pt(btn("Live")));
  for (const name of ["History", "Aircraft", "Statistics"])
    await touch("Move", await pt(btn(name)));
  await expect(btn("Statistics")).toHaveAttribute("data-preview", "");
  await expect(btn("Live")).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => window.vibes)).toContain(8);
  await touch("End");
  await expect(btn("Statistics")).toHaveAttribute("aria-current", "page");
  await touch("Start", await pt(btn("Statistics")));
  await touch("Move", await pt(btn("History")));
  await touch("Cancel");
  await expect(btn("Statistics")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("nav [data-preview]")).toHaveCount(0);
  await btn("Settings").tap();
  await page.waitForTimeout(550);
  await swipe(btn("System"), btn("Dark"));
  await expect(page.locator("html")).toHaveClass(/dark/);
  const slider = find("slider", "Aircraft size");
  await slider.scrollIntoViewIfNeeded();

  await touch("Start", await pt(slider, 0.4));
  await touch("Move", await pt(slider, 0.53));
  await expect(slider).toHaveAttribute("step", "any");
  const raw = await slider.evaluate((el) => el.valueAsNumber * 10);
  expect(raw).not.toBeCloseTo(Math.round(raw), 3);
  for (const f of [0.68, 0.88, 1]) await touch("Move", await pt(slider, f));
  await touch("End");
  await expect(slider).toHaveAttribute("step", "0.1");
  await expect(slider).toHaveValue("1.6");
  const patterns = await page.evaluate(() => window.vibes);
  expect(patterns).toContain(4);
  expect(patterns).toContainEqual([8, 24, 10]);
  await slider.press("ArrowLeft");
  await expect(slider).toHaveValue("1.5");
  const units = find("combobox", "Units");
  await units.scrollIntoViewIfNeeded();
  await touch("Start", await pt(units));
  await page.waitForTimeout(450);
  await find("option", "Metric").waitFor();
  await touch("Move", await pt(find("option", "Metric")));
  await touch("End");
  await expect(units).toContainText("Metric");

  const choose = async (name, value) => {
    await find("combobox", name).tap();
    await find("option", value).tap();
    await expect(find("combobox", name)).toContainText(value);
  };
  await choose("Clock", "12-hour");
  await choose("Time", "Milliseconds");
  await choose("Speed", "2 decimals");
  await choose("Altitude", "1 decimal");
  await page.locator(".zone-trigger").tap();
  await find("searchbox", "Find time zone").fill("New York");
  await btn("America/New York").tap();
  await page.waitForTimeout(300);
  expect(
    await page.evaluate(() =>
      ["zone", "timeDigits", "hour12", "speedDigits", "altitudeDigits"].map(
        (key) => localStorage.getItem("sky." + key),
      ),
    ),
  ).toEqual(["America/New_York", "3", "yes", "2", "1"]);

  await btn("Close settings").tap();
  await btn("History").tap();
  await page.locator(".date-control").first().tap();
  await page.locator(".sky-calendar").waitFor();
  await page.waitForTimeout(350);

  await expect(find("combobox", "Period")).toBeVisible();
  await btn("Cancel").tap();
  await btn("Statistics").tap();
  await page.waitForTimeout(400);
  const a = await pt(btn("Statistics")),
    z = await pt(btn("Live"));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(z.x, z.y, { steps: 10 });
  await page.mouse.up();
  await expect(btn("Live")).toHaveAttribute("aria-current", "page");
  await page.reload({ waitUntil: "domcontentloaded" });
  await btn("Settings").tap();
  await expect(find("combobox", "Clock")).toContainText("12-hour");
  await expect(page.locator(".zone-trigger")).toContainText("America/New York");
  await expect(find("combobox", "Speed")).toContainText("2 decimals");
  expect(errors).toEqual([]);
  console.log("Touch, mouse, haptics and preferences passed");
} finally {
  await browser.close();
  await server.close();
}
