import { it, expect, vi } from "vitest";
import { pack, unpack } from "./replay/transfer";
import { Trail, chart, Lines, upper } from "./trails";
import { api, type Point } from "./data";
import { distances, exportText } from "./flight";
import { quiet, watched, watch, arrivals } from "./watch.svelte";

const points: Point[] = Array.from({ length: 2000 }, (_, i) => ({
  ts: i + 1,
  lat: 12 + i / 10000,
  lon: 77,
  alt: 20000,
  gs: 410,
  session: 1,
}));

it("preserves input, ring order and chart extrema", () => {
  const trail = new Trail(3);
  points.forEach((p) => trail.append(p));
  trail.append(points.at(-1)!);
  expect(trail.read()).toEqual(points.slice(-3));
  expect(upper(points, 100)).toBe(100);
  const svg = chart(
    [
      ...points.slice(0, 500),
      { ...points[500], alt: 35000 },
      ...points.slice(501),
    ],
    "alt",
  );
  expect(svg.split(" ").length).toBeLessThanOrEqual(602);
  expect(svg).toContain(",9 ");
  expect(points[500].alt).toBe(20000);
});
it("groups continuous geometry, rewinds, splits gaps and never draws future tracks", () => {
  const line = new Lines();
  expect(line.build(points, 30)[0].geometry.coordinates.length).toBe(30);
  expect(line.build(points, 120)[0].geometry.coordinates.length).toBe(120);
  expect(line.build(points, 1)).toEqual([]);
  expect(line.build(points, 20, [{ start: 9, end: 11 }])).toHaveLength(2);
  expect(
    line.build([...points.slice(0, 2), { ...points[2], alt: 36000 }]),
  ).toHaveLength(2);
});
it("exports valid points, keeps null samples in CSV and splits broken tracks", () => {
  const track = [points[0], points[1], { ts: 3, source: "=TEST" }, points[3]];
  expect(JSON.parse(exportText(track, "geojson")).features.length).toBe(3);
  expect(exportText(track, "csv")).toContain("'=TEST");
  expect(exportText(track, "gpx").match(/<trkseg>/g)).toHaveLength(2);
  const d = distances(track);
  expect(d[1]).toBeGreaterThan(0);
  expect(d[3]).toBe(d[1]);
});
it("coalesces requests and cancels them only when the last reader leaves", async () => {
  const ctl = new AbortController();
  const fn = vi.fn(async (_url, init) => {
    await Promise.resolve();
    init.signal.throwIfAborted();
    return Response.json({ id: 42 });
  });
  vi.stubGlobal("fetch", fn);
  try {
    const first = api("flights/42", ctl.signal);
    const second = api("flights/42");
    ctl.abort();
    await expect(first).rejects.toThrow();
    expect(await second).toEqual({ id: 42 });
    await api("flights/42");
    expect(fn).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("handles exact local watch rules, reappearance and overnight quiet hours", () => {
  watch.rules = ["VT-A", "TST123"];
  watch.enabled = true;
  watch.minutes = 5;
  const a = { hex: "abc123", reg: "vt-a", ts: 100 };
  expect(watched(a, [])).toBe(true);
  expect(quiet("02:00", "23:00", "07:00")).toBe(true);
  expect(quiet("10:00", "23:00", "07:00")).toBe(false);
  expect(arrivals([a], [], 100)).toHaveLength(1);
  expect(arrivals([{ ...a, ts: 240 }], [], 240)).toHaveLength(0);
  expect(arrivals([{ ...a, ts: 420 }], [], 420)).toHaveLength(1);
  watch.enabled = false;
  watch.rules = [];
});
it("round trips dense samples, changed identities, ground and nulls", () => {
  const rows = points.map((point, i) => ({
    ...point,
    hex: "abc123",
    squawk: i < 100 ? "2100" : "3400",
    lat: i % 2 ? null : 0,
    alt: i % 7 ? point.alt : ("ground" as const),
  }));
  const payload = pack(rows);
  expect(payload.identities.length).toBe(2);
  const copy = structuredClone(payload, { transfer: [payload.rows.buffer] });
  expect(payload.rows.byteLength).toBe(0);
  expect(unpack(copy)).toEqual(rows);
});
