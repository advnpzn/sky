import { it, expect } from "vitest";
import { positionAt, at, LiveMotion, sample } from "./motion";
const a = { ts: 100, lat: 12, lon: 78, track: 350, hex: "abc123" };
const b = { ...a, ts: 110, lon: 78.02, track: 10 };
it("uses recorded time and takes the short turn across north", () => {
  const t = at({ time: 100, start: 1000, rate: 5 }, 2000);
  const mid = positionAt([a, b], t)!;
  expect(mid.lon).toBeCloseTo(78.01);
  expect(mid.track).toBe(0);
  expect(positionAt([a, b], 110)).toBe(b);
  expect(positionAt([a, b], 99)).toBeUndefined();
  expect(positionAt([a, b], 111)).toBe(b);
  expect(positionAt([a, b], 170.1)).toBeUndefined();
});
it("skips broken fixes, gaps and session changes and handles the date line", () => {
  for (const other of [
    { ...b, ts: 131 },
    { ...b, session: 2 },
    { ...b, lon: 20 },
    { ...b, lon: null },
  ])
    expect(positionAt([a, other], 105)).toBe(a);
  expect(positionAt([a, b], 105, [{ start: 103, end: 104 }])).toBe(a);
  expect(
    Math.abs(
      positionAt(
        [
          { ...a, lon: 179.99 },
          { ...b, lon: -179.99 },
        ],
        105,
      )!.lon!,
    ),
  ).toBeCloseTo(180);
});
it("keeps live positions continuous on repeats and late messages without changing source data", () => {
  const live = new LiveMotion();
  live.update([a], 0);
  const fix = { ...b, ts: 101, lon: 78.002 };
  const leg = live.update([fix], 1000).get(a.hex)!;
  expect(sample(leg, 1500).lon).toBeCloseTo(78.001, 6);
  expect(live.update([fix], 1510).get(a.hex)).toBe(leg);
  const next = live
    .update([{ ...fix, lon: 78.004, ts: 102 }], 1600)
    .get(a.hex)!;
  expect(sample(next, 1600).lon).toBeCloseTo(sample(leg, 1600).lon!, 6);
  expect(sample(next, 5000).lon).toBe(78.004);
  expect(live.update([], 7000).size).toBe(0);
  expect(fix.lon).toBe(78.002);
});
