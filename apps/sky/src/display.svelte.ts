import { parseDateTime } from "@internationalized/date";
import type { Point } from "./data";

// Some browser time zone lists still use the legacy identifier for Kolkata.
export const zoneName = (id: string) =>
  id === "Asia/Calcutta" ? "Asia/Kolkata" : id;
const deviceZone = zoneName(
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
);
function stored(key: string, fallback: string) {
  return typeof localStorage === "undefined"
    ? fallback
    : (localStorage.getItem("sky." + key) ?? fallback);
}
function readZone() {
  const zone = zoneName(stored("zone", "device"));
  try {
    if (zone !== "device") new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return "device";
  }
}
function digits(key: string, defaultValue = 0) {
  const n = Number(stored(key, String(defaultValue)));
  return [0, 1, 2].includes(n) ? n : defaultValue;
}
export const display = $state({
  zone: readZone(),
  hour12: stored("hour12", "no") === "yes",
  timeDigits: [-1, 0, 1, 2, 3].includes(+stored("timeDigits", "0"))
    ? +stored("timeDigits", "0")
    : 0,
  altitudeDigits: digits("altitudeDigits"),
  speedDigits: digits("speedDigits"),
  trackDigits: digits("trackDigits"),
});
export const zone = () =>
  display.zone === "device" ? deviceZone : display.zone;
const formats = [0, 1, 2].map(
  (n) =>
    new Intl.NumberFormat("en-US", {
      maximumFractionDigits: n,
      minimumFractionDigits: n,
    }),
);
export function measure(v: number, n: number) {
  return formats[n].format(v);
}
export function altitude(a: Point["alt"], metric = false) {
  return a === "ground"
    ? "Ground"
    : a == null
      ? "Unknown"
      : measure(metric ? a * 0.3048 : a, display.altitudeDigits) +
        (metric ? " m" : " ft");
}
export function speed(v?: number, metric = false) {
  return v == null
    ? "Unknown"
    : measure(metric ? v * 1.852 : v, display.speedDigits) +
        (metric ? " km/h" : " kt");
}
export function vertical(v: number, metric = false) {
  return (
    measure(metric ? v * 0.00508 : v, display.speedDigits) +
    (metric ? " m/s" : " ft/min")
  );
}
export const heading = (v: number) => measure(v, display.trackDigits) + " deg";

const dateParts = { day: "numeric", month: "short", year: "numeric" } as const;
let dateFormat = $derived(
  new Intl.DateTimeFormat("en-GB", { timeZone: zone(), ...dateParts }),
);
function makeClock(date: boolean, short: boolean) {
  const n = short ? -1 : display.timeDigits;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone(),
    ...(date ? dateParts : {}),
    hourCycle: display.hour12 ? "h12" : "h23",
    hour: "2-digit",
    minute: "2-digit",
    ...(n >= 0 ? { second: "2-digit" as const } : {}),
    ...(n > 0 ? { fractionalSecondDigits: n as 1 | 2 | 3 } : {}),
  });
}
let timeFormat = $derived(makeClock(false, false));
let fullFormat = $derived(makeClock(true, false));
let shortFormat = $derived(makeClock(false, true));
export function clock(ts: number, date = false) {
  return (date ? fullFormat : timeFormat).format(Math.round(ts * 1000));
}
export const dateLabel = (ts: number) =>
  dateFormat.format(Math.round(ts * 1000));
export const shortClock = (ts: number) =>
  shortFormat.format(ts * 1000).toUpperCase();

// Calendar values stay in ISO order and 24-hour time regardless of presentation.
let civil = $derived(
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone(),
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }),
);
export function local(ts: number) {
  return civil.format(ts * 1000).replace(" ", "T");
}
export const day = (ts: number) => local(ts).slice(0, 10);
export function epoch(dateTime: string) {
  return parseDateTime(dateTime).toDate(zone(), "compatible").getTime() / 1000;
}
