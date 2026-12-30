import { it, expect, afterEach } from "vitest";
import {
  display,
  clock,
  local,
  epoch,
  altitude,
  speed,
  vertical,
  heading,
} from "./display.svelte";
const original = { ...display };
afterEach(() => {
  Object.assign(display, original);
});
it("preserves time across 12-hour formatting, midnight and a half-hour offset", () => {
  display.zone = "Asia/Kolkata";
  const date = Date.parse("2026-12-29T18:30:00Z") / 1000;
  expect(local(date)).toBe("2026-12-30T00:00");
  expect(epoch(local(date))).toBe(date);
  display.hour12 = true;
  display.timeDigits = 3;
  expect(clock(date + 0.125)).toMatch(/12:00:00\.125\s*am/i);
  display.zone = "UTC";
  expect(local(date)).toBe("2026-12-29T18:30");
  display.hour12 = false;
  display.timeDigits = -1;
  expect(clock(date)).toBe("18:30");
});
it("uses local day boundaries at daylight saving changes", () => {
  display.zone = "America/New_York";
  expect(epoch("2026-03-09T00:00") - epoch("2026-03-08T00:00")).toBe(23 * 3600);
  expect(epoch("2026-11-02T00:00") - epoch("2026-11-01T00:00")).toBe(25 * 3600);
  expect(local(epoch("2026-03-08T02:30"))).not.toBe("2026-03-08T02:30");
});
it("rounds only after unit conversion and preserves unknown and ground", () => {
  display.speedDigits = 2;
  display.altitudeDigits = 1;
  display.trackDigits = 1;
  expect(speed(1, true)).toBe("1.85 km/h");
  expect(altitude(100, true)).toBe("30.5 m");
  expect(vertical(1000, true)).toBe("5.08 m/s");
  expect(heading(123.456)).toBe("123.5 deg");
  expect(altitude("ground", true)).toBe("Ground");
  expect(speed()).toBe("Unknown");
});
