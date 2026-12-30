import { country } from "./country";
import { expect, it } from "vitest";
import { normalize, replayAt, located, matches } from "./data";
import { altitude as alt } from "./display.svelte";
it("preserves missing positions, zero coordinates and ground state", () => {
  const [a, b] = normalize({
    now: 8,
    aircraft: [
      {
        hex: "abc123",
        ts: 1,
        lat: 0,
        lon: 0,
        alt_baro: "ground",
        flight: "SVA822  ",
      },
      { hex: "abc125", ts: 1, lat: 2, lon: 3, seen_pos: 89 },
    ],
  });
  expect(located(a)).toBe(true);
  expect(located(b)).toBe(false);
  expect(alt(a.alt)).toBe("Ground");
  expect(matches(a, "sva")).toBe(true);
});
it("never shows future or expired positions", () => {
  const pts = [
    { hex: "abc123", ts: 80 },
    { hex: "abc123", ts: 99 },
  ];
  expect(replayAt(pts, 90)).toEqual([pts[0]]);
  expect(replayAt(pts, 100)).toEqual([pts[1]]);
  expect(replayAt(pts, 200)).toEqual([]);
});
it("identifies assigned ICAO ranges", () => {
  expect(country("8013fd")).toBe("India");
  expect(country("~8013fd")).toBeUndefined();
});
it("recognizes address prefixes and rejects unassigned and invalid addresses", () => {
  expect(country("800000")).toBe("India");
  expect(country("83FFFF")).toBe("India");
  expect(country("A0BB01")).toBe("United States");
  expect(country("0047ff")).toBe("Zimbabwe");
  expect(country("000000")).toBeUndefined();
  expect(country("8013fd-extra")).toBeUndefined();
});

it("reads receiver metadata separately from the position source", () => {
  const [a] = normalize({
    now: 8,
    aircraft: [
      {
        hex: "800012",
        ts: 8,
        r: "VT-XYZ",
        t: "A320",
        desc: "Airbus A320",
        type: "adsb_icao",
        dbFlags: 5,
        ownOp: "Example Air",
      },
    ],
  });
  expect(a).toMatchObject({
    reg: "VT-XYZ",
    type: "A320",
    model: "Airbus A320",
    military: 1,
    operator: "Example Air",
    source: "adsb_icao",
  });
});
