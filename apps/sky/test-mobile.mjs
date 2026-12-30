import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

const server = await preview({
  preview: { host: "127.0.0.1", port: 4190, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader",
  ],
});
const sizes = [
  [320, 568],
  [360, 640],
  [375, 667],
  [390, 844],
  [430, 932],
  [568, 320],
  [667, 375],
  [844, 390],
  [932, 430],
];

try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  const errors = [];
  let photos = false;
  const requests = [];
  await page.addInitScript(() => {
    // Exercise the longest replay time on small screens.
    if (location.search.includes("session=1")) {
      localStorage.setItem("sky.hour12", "yes");
      localStorage.setItem("sky.timeDigits", "3");
    }
    window.pulses = [];
    Object.defineProperty(navigator, "vibrate", {
      value(ms) {
        window.pulses.push(ms);
        return true;
      },
    });
  });
  page.on("pageerror", (err) => errors.push(err.message));
  const flight = {
    id: 1,
    hex: "800001",
    flight: "SKY123",
    first: 100,
    last: 200,
    positions: 2,
  };
  // Keep the real map controls and player, with no external tiles or receiver dependency.
  await page.route("**/*", (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    const respond = (json) => route.fulfill({ json });
    if (pathname.startsWith("/styles/"))
      return respond({
        version: 8,
        sources: {},
        layers: [],
        glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      });
    if (hostname === "photos.test")
      return route.fulfill({ path: "public/sky-flight-192.png" });
    if (hostname !== "127.0.0.1") return route.abort();
    if (pathname === "/sky-config.json")
      return respond({ photos, routes: false });
    if (pathname.endsWith("/photo")) {
      requests.push(pathname);
      return respond({
        photos: [
          {
            thumbnail: { src: "https://photos.test/flight.png" },
            photographer: "Test photographer",
            link: "https://photos.test/source",
          },
        ],
      });
    }
    if (pathname === "/data/receiver.json") return respond({ refresh: 1000 });
    if (pathname === "/data/aircraft.json")
      return respond({ now: Date.now() / 1000, aircraft: [] });
    if (pathname === "/api/v1/statistics/summary")
      return respond({
        sessions: 42,
        aircraft: 27,
        highest: 42400,
        fastest: 520,
        types: [],
        operators: [],
        registrations: [],
        altitudes: [],
      });
    if (pathname.startsWith("/api/v1/statistics/")) return respond([]);
    if (pathname === "/api/v1/aircraft")
      return respond({ items: [], more: false });
    if (pathname === "/api/v1/history/availability")
      return respond({ gaps: [] });
    if (pathname === "/api/v1/health") return respond({ state: "recording" });
    if (pathname === "/api/v1/flights/1") return respond(flight);
    if (pathname === "/api/v1/flights/1/track")
      return respond({
        items: [
          { ts: 100, lat: 12, lon: 78 },
          { ts: 200, lat: 12.1, lon: 78.1 },
        ],
        more: false,
      });
    if (pathname === "/api/v1/flights")
      return respond({ items: [flight], more: false });
    return route.continue();
  });
  await page.goto("http://127.0.0.1:4190/?session=1&at=100");
  await page.locator(".tools").waitFor();
  await page.locator(".timeline").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  const workspace = page.locator(".workspace");
  const panel = page.locator(".panel");
  const timeline = page.locator(".timeline");
  await expect(timeline.locator("b span").last()).toHaveText(/\.000\s*[ap]m/i);
  async function settle() {
    await workspace.evaluate(async (node) => {
      // Rotation changes the measured player height after the first layout.
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      await Promise.all(
        node
          .getAnimations({ subtree: true })
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished.catch(() => {})),
      );
    });
  }

  async function checkClosed() {
    await expect(workspace).toHaveAttribute("data-sheet", "hidden");
    await expect(panel).toBeHidden();
    await expect(timeline).toBeHidden();
    await expect(page.locator(".show-sheet")).toBeVisible();
    expect(await page.locator(".mapWindow").boundingBox()).toEqual(
      await workspace.boundingBox(),
    );
  }

  async function checkLayout(width, height) {
    await page.setViewportSize({ width, height });
    await settle();
    // A visible button may still be covered by a different overlay.
    const blocked = await page.evaluate(() => {
      const problems = [];
      for (const node of document.querySelectorAll(
        "header button, .tools button, .map-credit a, .timeline button, .timeline input[type=range], .grip, .hide-sheet, .show-sheet, .collapseBtn",
      )) {
        const r = node.getBoundingClientRect();
        if (!r.width || getComputedStyle(node).visibility === "hidden")
          continue;
        const hit = document.elementFromPoint(
          r.x + r.width / 2,
          r.y + r.height / 2,
        );
        if (
          !node.contains(hit) ||
          r.left < -1 ||
          r.right > innerWidth + 1 ||
          r.top < -1 ||
          r.bottom > innerHeight + 1
        )
          problems.push({
            control: node.ariaLabel || node.innerText.trim(),
            hit: hit?.className,
            x: r.x,
            y: r.y,
          });
      }
      for (const node of document.querySelectorAll(
        "body, .scroll, .timeline, nav",
      ))
        if (node.scrollWidth > node.clientWidth + 1)
          problems.push(node.className + " overflow");
      const guide = document.querySelector(".map-guide");
      if (guide && getComputedStyle(guide).visibility === "visible") {
        const key = guide.getBoundingClientRect();
        for (const node of document.querySelectorAll(
          ".map-credit, .stack, .timeline, .show-sheet, .panel",
        )) {
          if (getComputedStyle(node).visibility !== "visible") continue;
          const r = node.getBoundingClientRect();
          if (
            key.left < r.right - 1 &&
            key.right > r.left + 1 &&
            key.bottom > r.top + 1 &&
            key.top < r.bottom - 1
          )
            problems.push(["map key overlaps", node.className, key, r]);
        }
      }
      if (guide && getComputedStyle(guide).visibility === "visible") {
        const area = document
          .querySelector(".mapWindow")
          .getBoundingClientRect();
        const box = guide.getBoundingClientRect();
        if (
          area.width < 560 &&
          innerWidth < 560 &&
          area.height >= 290 &&
          (box.left > area.left + 16 || box.top > area.top + 16)
        )
          problems.push("Map key is outside the top left corner");
        if (
          box.left < area.left ||
          box.top < area.top ||
          box.right > area.right ||
          box.bottom > area.bottom
        )
          problems.push("Map key outside visible map");
        if (
          !guide.querySelector(".altitude-key").offsetWidth ||
          !guide.querySelector(".distance-scale").offsetWidth
        )
          problems.push("One of the map guides is missing");
      }
      const clock = document.querySelector(".timeline b span:last-child");
      if (clock && clock.getClientRects().length > 1)
        problems.push("Clock split across lines");
      const count = document.querySelector(".playback-actions small");
      if (count && count.clientHeight > 32)
        problems.push("Aircraft count wraps");
      return problems;
    });
    expect(blocked, `Controls at ${width}x${height}`).toEqual([]);
  }
  // Tapping a sheet handle must never also select a marker underneath it.
  await page.locator(".map canvas").evaluate((canvas) => {
    window.mapClicks = 0;
    canvas.addEventListener("click", () => window.mapClicks++, true);
  });
  for (const [width, height] of sizes) {
    await checkLayout(width, height);
    if (width < height) {
      await tap("Expand panel");
      await expect(page.locator(".tools")).toBeHidden();
      await checkLayout(width, height);
      await tap("Show map");
      await checkClosed();
      await checkLayout(width, height);
      await tap("Show panel");
      await expect(timeline).toBeVisible();
      await expect(workspace).toHaveAttribute("data-sheet", "peek");
    } else {
      await tap("Toggle side panel");
      await expect(page.locator(".panel")).toHaveCount(0);
      await checkLayout(width, height);
      await tap("Toggle side panel");
    }
    await expect(page.locator(".tools")).toBeVisible();
  }
  expect(await page.evaluate(() => window.mapClicks)).toBe(0);
  await checkLayout(320, 568);
  const speed = timeline.getByRole("combobox", { name: "Replay speed" });
  await speed.tap();
  await page.getByRole("option", { name: "10x", exact: true }).tap();
  await expect(speed).toHaveText("10x");
  await tap("Play");
  await tap("Pause");
  const slider = timeline.locator("input[type=range]");
  const time = await slider.evaluate((node) => node.value);
  await tap("Hide panel");
  await checkClosed();
  await tap("Show panel");
  await expect(slider).toHaveJSProperty("value", time);
  await settle();
  await tap("Map layers");
  await expect(page.getByText("Map style")).toBeVisible();
  await tap("Map layers");
  await tap("Return live");
  await expect(page.locator(".timeline")).toHaveCount(0);
  await checkClosed();
  await expect(page.locator(".show-sheet")).toContainText("Live aircraft");
  const client = await page.context().newCDPSession(page);
  async function drag(selector, dy) {
    const rect = await page.locator(selector).boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const top = () =>
      panel.evaluate((node) => node.getBoundingClientRect().top);
    const before = await top();
    const touch = (type, delta) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: y + delta }],
      });
    await touch("touchStart", 0);
    await touch("touchMove", dy);
    await expect(workspace).toHaveAttribute("data-dragging", "");
    expect((await top()) - before).toBeCloseTo(dy, 0);
    await touch("touchEnd", dy);
    await settle();
  }
  await drag(".show-sheet", -80);
  await expect(workspace).toHaveAttribute("data-sheet", "peek");
  await drag(".grip", 80);
  await checkClosed();
  await drag(".show-sheet", -80);
  await tap("Hide panel");
  await checkClosed();
  await tap("Show panel");
  await expect(workspace).toHaveAttribute("data-sheet", "full");
  await expect(panel).toHaveCSS("transition-duration", /0\.32s/);
  await settle();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap("Show map");
  await checkClosed();
  await expect(panel).toHaveCSS("transition-duration", "0s");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const size of sizes) await checkLayout(...size);
  expect(requests).toEqual([]);
  photos = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:4190/");
  await expect(page.locator(".map")).toHaveAttribute("aria-busy", "false", {
    timeout: 30000,
  });
  await checkClosed();
  const ruler = page.locator(".distance-scale .maplibregl-ctrl-scale");
  await expect(ruler).toHaveText(/NM$/);
  await expect(page.locator(".altitude-key .bands > span")).toHaveCount(5);
  await expect(page.locator(".stack").first()).toHaveCSS(
    "backdrop-filter",
    /blur/,
  );
  const brand = page.locator("header .brand");
  await expect(brand).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(brand).toHaveCSS("background-image", "none");
  await expect(brand).toHaveCSS("backdrop-filter", "none");
  await expect(brand).toHaveCSS("box-shadow", "none");
  expect(
    await brand.evaluate((el) => getComputedStyle(el, "::after").content),
  ).toBe("none");
  expect(requests).toEqual([]);
  await expect(page.locator(".map-credit")).toBeHidden({ timeout: 8500 });
  const bearing = page.locator(".compass > g");
  await page.locator(".map canvas").press("Shift+ArrowRight");
  await expect(bearing).toHaveAttribute(
    "transform",
    /rotate\(-15(\.0+)? 12 12\)/,
  );
  await tap("Reset bearing");
  await expect(bearing).toHaveAttribute("transform", "rotate(0 12 12)");
  expect(await page.evaluate(() => window.pulses)).toEqual([10]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const initialDistance = parseFloat(await ruler.textContent());
  await tap("Zoom in");
  await expect
    .poll(async () => parseFloat(await ruler.textContent()))
    .toBeLessThan(initialDistance);
  await tap("Zoom out");
  await expect
    .poll(async () => parseFloat(await ruler.textContent()))
    .toBe(initialDistance);
  // The full-size map has room for both keys. Short replay layouts
  // prioritize the ruler when the credits need the rest of the row.
  await tap("Settings");
  const units = page.getByRole("combobox", { name: "Units" });
  await units.tap();
  await page.getByRole("option", { name: "Metric" }).tap();
  await expect(ruler).toHaveText(/(km|m)$/);
  await expect(page.locator(".altitude-key")).toContainText("Altitude (m)");
  for (const label of ["Altitude key", "Distance scale"]) {
    const control = page.getByRole("switch", { name: label });
    const item =
      label === "Altitude key" ? page.locator(".altitude-key") : ruler;
    await control.tap();
    await expect(item).toBeHidden();
    await control.tap();
    await expect(item).toBeVisible();
  }
  await tap("Close settings");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await tap("History");
  const image = page.locator(".row .tile-image img").first();
  await expect(image).toBeVisible();
  await image.evaluate((img) => img.decode());
  await expect(page.locator(".tile-credit").first()).toHaveAttribute(
    "href",
    "https://photos.test/source",
  );
  await page.locator(".tile-open").first().tap();
  await expect(page.locator(".photo img")).toBeVisible();
  expect(requests).toEqual(["/api/v1/aircraft/800001/photo"]);
  await tap("Settings");
  const transparency = page.getByRole("switch", {
    name: "Reduce transparency",
  });
  await transparency.tap();
  await expect(page.locator(".stack").first()).toHaveCSS(
    "backdrop-filter",
    "none",
  );
  await transparency.tap();
  await expect(page.locator(".stack").first()).toHaveCSS(
    "backdrop-filter",
    /blur/,
  );
  await page.getByRole("switch", { name: "Haptic feedback" }).tap();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("sky.haptics")))
    .toBe("no");
  const n = await page.evaluate(() => window.pulses.length);
  await page.getByText("About Sky", { exact: true }).tap();
  await expect(page.locator(".credits a").first()).toHaveText("OpenFreeMap");
  for (const [label, url] of [
    ["OpenMapTiles", "https://openmaptiles.org/"],
    ["OpenStreetMap contributors", "https://www.openstreetmap.org/copyright"],
  ]) {
    await expect(
      page.getByRole("link", { name: label, exact: true }),
    ).toHaveAttribute("href", url);
  }
  await expect(
    page.getByRole("button", { name: "Close settings" }),
  ).toBeInViewport();
  await tap("Close settings");
  await tap("Reset bearing");
  expect(await page.evaluate(() => window.pulses.length)).toBe(n);
  const canvas = await page.locator(".map canvas").elementHandle();
  await tap("Statistics");
  await expect(panel.locator(".statCards")).toBeVisible();
  await tap("Custom");
  await panel.getByRole("button", { name: /^From,/ }).tap();
  const picker = page.locator(".date-dialog");
  await expect(picker.locator(".calendar-day[data-selected]")).toBeVisible();
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await settle();
    // The calendar is portaled outside the workspace. Its sheet animation
    // can still be running after a rotation has settled the map and panel.
    await picker.evaluate(async (el) => {
      await Promise.all(
        el.getAnimations().map((animation) => animation.finished.catch(() => {})),
      );
    });
    const rect = await picker.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(height);
    expect(
      await picker.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await tap("Cancel");
  for (const size of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
    [390, 844],
  ]) {
    await checkLayout(...size);
    await expect(panel.locator(".date-control")).toHaveCount(2);
  }
  await tap("Show map");
  await checkClosed();
  await expect(page.locator(".show-sheet")).toContainText("Statistics");
  await tap("Show panel");
  await expect(panel.locator(".statCards")).toBeVisible();
  expect(await canvas.evaluate((node) => node.isConnected)).toBe(true);
  // Mixed hex addresses can become truncated numeric feature IDs in vector tiles.
  // Test the actual symbol hit area with the Statistics sheet retracted.
  await page.route("**/data/aircraft.json", (r) =>
    r.fulfill({
      json: {
        now: Date.now() / 1000,
        aircraft: [
          {
            hex: "7501e9",
            flight: "SKY701",
            lat: 12.1,
            lon: 78.8,
            alt_baro: 34000,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/flights?*", (r) =>
    r.fulfill({ json: { items: [], more: false } }),
  );
  await page.addInitScript(() => localStorage.setItem("sky.labels", "no"));
  await page.goto("http://127.0.0.1:4190/?view=statistics");
  await expect(page.locator(".map")).toHaveAttribute("aria-busy", "false", {
    timeout: 30000,
  });
  await tap("Show map");
  await checkClosed();
  await tap("Fit traffic");
  const mapArea = await page.locator(".mapWindow").boundingBox();
  // Fit uses 30/78 horizontal and 60/32 vertical insets around the unobscured map.
  const x = mapArea.x + (mapArea.width + 30 - 78) / 2;
  const y = mapArea.y + (mapArea.height + 60 - 32) / 2;
  await expect
    .poll(
      async () => {
        await page.mouse.move(x, y);
        return page.locator(".map canvas").evaluate((el) => el.style.cursor);
      },
      { timeout: 15000 },
    )
    .toBe("pointer");
  await page.touchscreen.tap(x, y);
  await expect(panel.locator(".flight-title h1")).toHaveText("SKY701", {
    timeout: 8000,
  });
  await expect(page).toHaveURL(/icao=7501e9/);
  // A panel can be present and visible to the accessibility tree but
  // covered by the map canvas after Layers opens. Verify the actual hit.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap("Live");
  const layers = page.locator(".layers");
  for (const [width, height] of [
    [900, 660],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await settle();
    for (const name of ["History", "Aircraft", "Statistics", "Live"]) {
      if (width < 560 && (await panel.isVisible())) await tap("Show map");
      await tap("Map layers");
      await expect(layers.getByRole("button")).toHaveText([
        "Positron",
        "Bright",
        "Liberty",
        "Dark",
        "Fiord",
      ]);
      await page
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .tap();
      await expect(layers).toHaveCount(0);
      await expect(panel.locator("h1")).toBeVisible();
      await settle();
      expect(
        await panel.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + 80),
          );
        }),
        name + " panel at " + width,
      ).toBe(true);
      if (name === "History") {
        const trigger = panel.locator(".date-control").first();
        const field = await trigger.boundingBox();
        await trigger.tap();
        await expect(picker.locator(".sky-calendar")).toBeVisible();
        const date = await picker.boundingBox();
        if (width < 560) expect(date.y + date.height).toBeCloseTo(height, 0);
        else expect(date.x).toBeGreaterThanOrEqual(field.x + field.width);
        await tap("Cancel");
        await tap("Settings");
        const settings = page.locator(".modal.settings");
        const box = await settings.boundingBox();
        if (width < 560) expect(box.y + box.height).toBeCloseTo(height, 0);
        else expect(box.x + box.width).toBeGreaterThan(width - 30);
        await settings.getByText("About Sky", { exact: true }).tap();
        await settings
          .locator(".repository img")
          .evaluate((img) => img.decode());
        await tap("Close settings");
      }
    }
  }
  expect(errors).toEqual([]);
  console.log(
    "Live and replay controls passed at",
    sizes.length,
    "phone sizes",
  );
} finally {
  await browser.close();
  await server.close();
}
