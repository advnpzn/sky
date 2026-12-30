import { color, located, type Point } from "./data";
import { connected, type Replay } from "./motion";

export function upper(points: Point[], ts: number) {
  let lo = 0,
    hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].ts <= ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Only materialize a chronological array for tracks that are displayed.
export class Trail {
  private data: Point[] = [];
  private offset = 0;
  private view?: Point[];
  constructor(private readonly size = 600) {}
  append(p: Point) {
    const last = this.data[(this.offset + this.data.length - 1) % this.size];
    if (!located(p) || (p.lat === last?.lat && p.lon === last.lon)) return;
    if (this.data.length < this.size) this.data.push(p);
    else {
      this.data[this.offset] = p;
      this.offset = (this.offset + 1) % this.size;
    }
    this.view = undefined;
  }
  read() {
    return (this.view ??= this.offset
      ? [...this.data.slice(this.offset), ...this.data.slice(0, this.offset)]
      : this.data.slice());
  }
}

type Segment = {
  type: "Feature";
  properties: { color: string };
  geometry: { type: "LineString"; coordinates: number[][] };
};
const empty: Replay["gaps"] = [];
export class Lines {
  private state = new WeakMap<
    Point[],
    { through: number; parts: Segment[]; gaps: Replay["gaps"] }
  >();
  build(track: Point[], time = Infinity, gaps = empty) {
    const end = upper(track, time);
    let entry = this.state.get(track);
    if (!entry || entry.through > end || entry.gaps !== gaps) {
      entry = { through: 0, parts: [], gaps };
      this.state.set(track, entry);
    }
    const parts = entry.parts;
    let tail = parts.at(-1);
    for (let i = Math.max(1, entry.through); i < end; i++) {
      const p = track[i],
        prev = track[i - 1];
      if (
        !located(prev) ||
        !located(p) ||
        !connected(prev, p) ||
        gaps.some((g) => g.start < p.ts && g.end > prev.ts)
      ) {
        tail = undefined;
        continue;
      }
      const tint = color(p.alt),
        last = tail?.geometry.coordinates.at(-1);
      if (
        !tail ||
        tail.properties.color !== tint ||
        last?.[0] !== prev.lon ||
        last[1] !== prev.lat
      ) {
        tail = {
          type: "Feature",
          properties: { color: tint },
          geometry: { type: "LineString", coordinates: [[prev.lon, prev.lat]] },
        };
        parts.push(tail);
      }
      tail.geometry.coordinates.push([p.lon, p.lat]);
    }
    entry.through = end;
    return parts;
  }
}

export function chart(points: Point[], field: "alt" | "gs", width = 300) {
  if (points.length < 2) return "";
  let min = Infinity,
    max = -Infinity;
  const buckets = new Map<number, [number, number]>();
  const start = points[0]?.ts,
    span = Math.max(1, points.at(-1)!.ts - start);
  for (const point of points) {
    const value = point[field];
    if (typeof value !== "number") continue;
    const x = Math.round(((point.ts - start) * width) / span);
    const b = buckets.get(x);
    if (b) {
      b[0] = Math.min(b[0], value);
      b[1] = Math.max(b[1], value);
    } else buckets.set(x, [value, value]);
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const out: string[] = [];
  for (const [x, [a, b]] of buckets)
    for (const y of a === b ? [a] : [a, b])
      out.push(
        x +
          "," +
          (max === min ? 30 : Math.round(54 - ((y - min) * 45) / (max - min))),
      );
  return out.join(" ");
}
