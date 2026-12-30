import { located, type Point, type Aircraft } from "./data";

export type Clock = { time: number; start: number; rate: number };
export type Replay = {
  tracks: Map<string, Point[]>;
  cursor: number;
  until: number;
  clock?: Clock;
  gaps: { start: number; end: number }[];
};
export function at(clock: Clock, now: number) {
  return clock.time + (Math.max(0, now - clock.start) * clock.rate) / 1000;
}

const delta = (a: number, b: number) => ((b - a + 540) % 360) - 180;
export function connected(a: Point, b: Point) {
  if (!located(a) || !located(b) || a.session !== b.session) return false;
  const elapsed = b.ts - a.ts;
  if (elapsed <= 0 || elapsed > 30) return false;
  // A small position allowance plus a generous aircraft speed limit keeps
  // bad fixes from drawing a flight across the map.
  const dx = delta(a.lon, b.lon) * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  return Math.hypot(dx, b.lat - a.lat) * 111_320 <= 750 + elapsed * 650;
}
function interpolate(a: Point, b: Point, f: number): Point {
  if (f <= 0 || !located(a) || !located(b)) return a;
  if (f >= 1) return b;
  const lon = a.lon + delta(a.lon, b.lon) * f;
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lon: lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon,
    track:
      a.track == null || b.track == null
        ? a.track
        : (a.track + delta(a.track, b.track) * f + 360) % 360,
    ts: a.ts,
  };
}

// Use the recorded clock, including all intermediate points at fast rates.
// Never extrapolate past the last received position.
export function positionAt(
  track: Point[],
  time: number,
  gaps: Replay["gaps"] = [],
) {
  let lo = 0,
    hi = track.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (track[mid].ts <= time) lo = mid + 1;
    else hi = mid;
  }
  const a = track[lo - 1],
    b = track[lo];
  if (!a || time - a.ts > 60) return;
  if (
    !b ||
    time === a.ts ||
    !connected(a, b) ||
    gaps.some((g) => g.start < b.ts && g.end > a.ts)
  )
    return a;
  return interpolate(a, b, (time - a.ts) / (b.ts - a.ts));
}

export function groupTracks(points: Aircraft[]) {
  const tracks = new Map<string, Point[]>();
  for (const p of points) {
    const track = tracks.get(p.hex);
    if (track) track.push(p);
    else tracks.set(p.hex, [p]);
  }
  return tracks;
}

type Leg = { from: Point; to: Point; start: number; duration: number };
export function sample(leg: Leg, time: number) {
  return leg.duration
    ? interpolate(leg.from, leg.to, (time - leg.start) / leg.duration)
    : leg.to;
}
export class LiveMotion {
  private legs = new Map<string, Leg>();
  clear() {
    this.legs.clear();
  }
  update(planes: Aircraft[], now: number) {
    const active = new Map<string, Leg>();
    for (const plane of planes) {
      if (!located(plane)) continue;
      const old = this.legs.get(plane.hex);
      if (
        old &&
        old.to.lat === plane.lat &&
        old.to.lon === plane.lon &&
        old.to.track === plane.track
      ) {
        active.set(plane.hex, old);
        continue;
      }
      const to = { ...plane, ts: plane.ts - (plane.seen_pos ?? 0) };
      const smooth = old && connected(old.to, to);
      active.set(plane.hex, {
        to,
        from: smooth ? sample(old, now) : to,
        start: now,
        duration: smooth
          ? Math.min(2500, Math.max(250, (to.ts - old.to.ts) * 1000))
          : 0,
      });
    }
    this.legs = active;
    return active;
  }
}
