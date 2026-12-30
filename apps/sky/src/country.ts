import { registry } from "./icao-ranges";

const names = new Intl.DisplayNames(["en"], { type: "region" });
const widths = [4, 6, 9, 11, 12, 13];

export function country(hex: string) {
  if (!/^[a-f0-9]{6}$/i.test(hex)) return;
  const address = parseInt(hex, 16).toString(2).padStart(24, "0");
  for (const width of widths) {
    const region = registry[address.slice(0, width)];
    if (region) return names.of(region);
  }
}
