import { replayAt, type Aircraft } from "../data";

export type ReplayIndex = { rows: Uint32Array<ArrayBuffer>; slots: number };

// Pack off the UI thread. Small windows are cheaper to search directly.
// Limit the maximum extra table size to 16 MiB, even with all unique IDs.
export function packWindow(points: Aircraft[]): ReplayIndex | undefined {
  if (points.length < 16384 || points.length > 1048576) return;
  const rows = new Uint32Array(points.length * 2);
  const ids = new Map<string, number>();
  for (let i = 0; i < points.length; i++) {
    const { ts, hex } = points[i];
    if (ts >>> 0 !== ts) return;
    let slot = ids.get(hex);
    if (slot === undefined) {
      slot = ids.size;
      ids.set(hex, slot);
    }
    rows[2 * i] = ts;
    rows[2 * i + 1] = slot;
  }
  return { rows, slots: ids.size };
}

// One instance per dense playback window. The caller can already display
// the first frame while the optional module loads or if CSP blocks Wasm.
export async function createSeek(points: Aircraft[], index: ReplayIndex) {
  const { rows, slots } = index;
  const { default: init } = await import("./seek.wasm?init");
  const { exports } = await init();
  const memory = exports.memory as WebAssembly.Memory;
  const seek = exports.seek as (
    n: number,
    slots: number,
    since: number,
    ts: number,
  ) => number;
  const bytes = rows.byteLength + slots * 8;
  const pages = Math.ceil((bytes - memory.buffer.byteLength) / 65536);
  if (pages > 0) memory.grow(pages);
  new Uint32Array(memory.buffer).set(rows);
  const output = new Uint32Array(
    memory.buffer,
    rows.byteLength + slots * 4,
    slots,
  );
  return (ts: number) => {
    if (ts >>> 0 !== ts) return replayAt(points, ts);
    const length = seek(points.length, slots, Math.max(0, ts - 60), ts);
    const frame: Aircraft[] = [];
    for (let i = 0; i < length; i++) frame.push(points[output[i]]);
    return frame;
  };
}
