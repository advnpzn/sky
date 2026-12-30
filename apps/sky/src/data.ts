export interface Point {
  ts: number;
  session?: number;
  lat?: number | null;
  lon?: number | null;
  alt?: number | "ground" | null;
  gs?: number;
  track?: number;
  rate?: number;
  squawk?: string;
  source?: string;
  rssi?: number;
}
export interface Aircraft extends Point {
  hex: string;
  flight?: string;
  operator?: string;
  type?: string;
  reg?: string;
  model?: string;
  military?: number;
  seen?: number;
  seen_pos?: number;
  messages?: number;
  emergency?: string;
  nav_altitude_mcp?: number;
}
export interface Flight extends Aircraft {
  id: number;
  first: number;
  last: number;
  positions: number;
  sightings: number;
  highest?: number;
  fastest?: number;
  longest?: number;
  frequency?: { ts: number; count: number }[];
  events?: { ts: number; kind: string; detail?: string }[];
}
export interface Page<T> {
  items: T[];
  more: boolean;
}
export interface Frame {
  now: number;
  aircraft: (Aircraft & {
    r?: string;
    t?: string;
    desc?: string;
    dbFlags?: number;
    ownOp?: string;
    alt_baro?: number | "ground";
    alt_geom?: number;
    baro_rate?: number;
    mlat?: string[];
    tisb?: string[];
  })[];
}
export type Located = { lat: number; lon: number };
export function located(p: Point): p is Point & Located {
  return (
    p.lat != null &&
    p.lon != null &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lon) <= 180
  );
}
export const now = () => Math.floor(Date.now() / 1000);
export const fmt = (v?: number | null) =>
  v == null ? "N/A" : Math.round(v).toLocaleString("en-US");
export function matches(a: Aircraft, q: string) {
  const s = q.trim().toLowerCase();
  return (
    !s ||
    [a.hex, a.flight, a.reg, a.type, a.model, a.operator].some((v) =>
      v?.toLowerCase().includes(s),
    )
  );
}
export function normalize(f: Frame): Aircraft[] {
  return f.aircraft
    .filter((a) => a.hex && (a.seen ?? 0) < 60)
    .map((a) => ({
      ...a,
      flight: a.flight?.trim(),
      ts: Math.floor(f.now),
      alt: a.alt_baro ?? a.alt_geom,
      rate: a.baro_rate,
      source: a.mlat?.includes("lat")
        ? "mlat"
        : a.tisb?.includes("lat")
          ? "tisb"
          : a.type || "adsb",
      reg: a.r || a.reg,
      type: a.t,
      model: a.desc || a.model,
      operator: a.ownOp || a.operator,
      military: a.dbFlags == null ? a.military : a.dbFlags & 1,
      ...((a.seen_pos ?? 0) > 60 ? { lat: null, lon: null } : {}),
    }));
}
export class HttpError extends Error {
  constructor(readonly status: number) {
    super("Unavailable " + status);
  }
}
export async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(9000)])
      : AbortSignal.timeout(9000),
    cache: "no-store",
  });
  if (!r.ok) throw new HttpError(r.status);
  return r.json();
}
type RequestJob = {
  controller: AbortController;
  count: number;
  result: Promise<unknown>;
};
const requests = new Map<string, RequestJob>();
const recentResponses = new Map<string, { until: number; value: unknown }>();
async function request<T>(url: string, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await json<T>("/api/v1/" + url, signal);
    } catch (e) {
      if (!(
        e instanceof HttpError &&
        e.status === 503 &&
        attempt < 2 &&
        /^(playback|statistics|flights\/\d+\/track)/.test(url)
      ))
        throw e;
      await new Promise((r) => setTimeout(r, 1000));
      signal.throwIfAborted();
    }
  }
}
export function api<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const cached = recentResponses.get(url);
  if (cached && cached.until > Date.now())
    return Promise.resolve(cached.value as T);
  recentResponses.delete(url);
  let job = requests.get(url);
  if (!job) {
    const controller = new AbortController();
    const result = request<T>(url, controller.signal)
      .then((value) => {
        // Cache only small, repeatable detail lookups. Never retain live snapshots.
        if (
          /^(flights\/\d+|aircraft\/~?[\da-f]{6})$/.test(url) &&
          !controller.signal.aborted
        ) {
          if (recentResponses.size >= 32)
            recentResponses.delete(recentResponses.keys().next().value!);
          recentResponses.set(url, { value, until: Date.now() + 3000 });
        }
        return value;
      })
      .finally(() => {
        if (requests.get(url)?.controller === controller) requests.delete(url);
      });
    job = { controller, count: 0, result };
    requests.set(url, job);
  }
  const current = job;
  current.count++;
  return new Promise<T>((resolve, reject) => {
    function abort() {
      if (--current.count === 0 && requests.get(url) === current) {
        requests.delete(url);
        current.controller.abort();
      }
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
    current.result
      .then((v) => resolve(v as T), reject)
      .finally(() => signal?.removeEventListener("abort", abort));
  });
}
export async function fullTrack(id: number, signal: AbortSignal) {
  const points: Point[] = [];
  do {
    const p = await api<Page<Point>>(
      "flights/" + id + "/track?after=" + (points.at(-1)?.ts || 0),
      signal,
    );
    points.push(...p.items);
    if (!p.more) break;
  } while (!signal.aborted);
  return points;
}
export function color(a: Point["alt"]) {
  if (a == null || a === "ground") return "#64748b";
  return a < 5000
    ? "#d97706"
    : a < 15000
      ? "#069769"
      : a < 25000
        ? "#0395bd"
        : a < 35000
          ? "#1265ea"
          : "#8544da";
}
export function replayAt(points: Aircraft[], ts: number) {
  const m = new Map<string, Aircraft>();
  // /playback returns points ordered by timestamp, then session.
  let low = 0,
    high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (points[mid].ts < ts - 60) low = mid + 1;
    else high = mid;
  }
  for (let i = low; i < points.length && points[i].ts <= ts; i++) {
    const p = points[i];
    m.set(p.hex, p);
  }
  return [...m.values()];
}
