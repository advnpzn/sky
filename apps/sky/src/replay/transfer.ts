import type { Aircraft } from "../data";
// Each session carries the same identity on most rows. Transfer those strings
// once and keep all positional samples in a contiguous, transferable buffer.
type Identity = Pick<
  Aircraft,
  | "hex"
  | "session"
  | "flight"
  | "reg"
  | "type"
  | "operator"
  | "military"
  | "source"
  | "squawk"
>;
export type Packed = {
  rows: Float64Array<ArrayBuffer>;
  identities: Identity[];
};
const width = 9;
const encode = (v: unknown) =>
  v === undefined
    ? -Infinity
    : v === null
      ? NaN
      : v === "ground"
        ? Infinity
        : Number(v);
const decode = (v: number) =>
  v === -Infinity ? undefined : Number.isNaN(v) ? null : v;
export function pack(points: Aircraft[]): Packed {
  const rows = new Float64Array(points.length * width);
  const identities: Identity[] = [];
  const slots = new Map<string, number>();
  let i = 0;
  for (const p of points) {
    let slot = slots.get(p.hex);
    const last = slot === undefined ? undefined : identities[slot];
    if (
      !last ||
      last.session !== p.session ||
      last.flight !== p.flight ||
      last.reg !== p.reg ||
      last.type !== p.type ||
      last.operator !== p.operator ||
      last.military !== p.military ||
      last.source !== p.source ||
      last.squawk !== p.squawk
    ) {
      slot = identities.length;
      const {
        hex,
        session,
        flight,
        reg,
        type,
        operator,
        military,
        source,
        squawk,
      } = p;
      identities.push({
        hex,
        session,
        flight,
        reg,
        type,
        operator,
        military,
        source,
        squawk,
      });
      slots.set(hex, slot);
    }
    rows[i++] = slot!;
    rows[i++] = p.ts;
    rows[i++] = encode(p.lat);
    rows[i++] = encode(p.lon);
    rows[i++] = encode(p.alt);
    rows[i++] = encode(p.gs);
    rows[i++] = encode(p.track);
    rows[i++] = encode(p.rate);
    rows[i++] = encode(p.rssi);
  }
  return { rows, identities };
}
export function unpack({ rows, identities }: Packed) {
  const out: Aircraft[] = new Array(rows.length / width);
  for (let i = 0; i < rows.length; i += width) {
    const id = identities[rows[i]];
    out[i / width] = {
      hex: id.hex,
      session: id.session,
      flight: id.flight,
      reg: id.reg,
      type: id.type,
      operator: id.operator,
      military: id.military,
      source: id.source,
      squawk: id.squawk,
      ts: rows[i + 1],
      lat: decode(rows[i + 2]),
      lon: decode(rows[i + 3]),
      alt: rows[i + 4] === Infinity ? "ground" : decode(rows[i + 4]),
      gs: decode(rows[i + 5]),
      track: decode(rows[i + 6]),
      rate: decode(rows[i + 7]),
      rssi: decode(rows[i + 8]),
    } as Aircraft;
  }
  return out;
}
