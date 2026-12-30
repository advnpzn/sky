import { it, expect } from "vitest";
import { replayAt } from "../data";
import { createSeek, packWindow } from "./index";

it("leaves ordinary windows on the JS reader", () => {
  expect(packWindow([{ ts: 10, hex: "800001" }])).toBeUndefined();
});

it("preserves time boundaries, latest sample, slot order and missing positions on reverse seeks", async () => {
  const points = Array.from({ length: 18000 }, (_, i) => ({
    ts: 4000000000 + Math.floor(i / 30),
    hex: i % 20 === 0 ? "~7501e9" : (0x800000 + (i % 73)).toString(16),
    lat: i % 5 === 0 ? null : 10,
  }));
  points.push({ ts: 4000000600, hex: "000001", lat: 0 });
  const index = packWindow(points)!;
  const seek = await createSeek(points, index);
  for (const offset of [
    0, 1, 59, 60, 61, 599, 600, 660, 661, -1, 220, 87, 600,
  ]) {
    const t = 4000000000 + offset;
    const expected = replayAt(points, t);
    const frame = seek(t);
    expect(frame).toHaveLength(expected.length);
    expect(frame.every((p, i) => p === expected[i])).toBe(true);
  }
});
