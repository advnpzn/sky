import { located, type Point, type Flight } from "./data";
import { connected } from "./motion";
export type Comparison = { flight: Flight; points: Point[] };
export function distances(points: Point[]) {
  let distance = 0;
  return points.map((p, i) => {
    const a = points[i - 1];
    if (a && located(a) && located(p) && connected(a, p)) {
      const rad = Math.PI / 180;
      const h =
        Math.sin(((p.lat - a.lat) * rad) / 2) ** 2 +
        Math.cos(a.lat * rad) *
          Math.cos(p.lat * rad) *
          Math.sin(((p.lon - a.lon) * rad) / 2) ** 2;
      distance += 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    return distance;
  });
}
export function exportText(points: Point[], format: string) {
  const valid = points.filter(located);
  if (format === "geojson")
    return JSON.stringify({
      type: "FeatureCollection",
      features: valid.map(({ lat, lon, ...properties }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties,
      })),
    });
  if (format === "gpx") {
    let xml =
      '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Sky" xmlns="http://www.topografix.com/GPX/1/1"><trk>';
    let previous: Point | undefined;
    for (const p of points) {
      if (!located(p)) {
        if (previous) xml += "</trkseg>";
        previous = undefined;
        continue;
      }
      if (!previous) xml += "<trkseg>";
      else if (!connected(previous, p)) xml += "</trkseg><trkseg>";
      xml +=
        '<trkpt lat="' +
        Number(p.lat) +
        '" lon="' +
        Number(p.lon) +
        '">' +
        (typeof p.alt === "number"
          ? "<ele>" + (p.alt * 0.3048).toFixed(2) + "</ele>"
          : "") +
        "<time>" +
        new Date(p.ts * 1000).toISOString() +
        "</time></trkpt>";
      previous = p;
    }
    return xml + (previous ? "</trkseg>" : "") + "</trk></gpx>";
  }
  const keys: (keyof Point)[] = [
    "session",
    "ts",
    "lat",
    "lon",
    "alt",
    "gs",
    "track",
    "rate",
    "squawk",
    "rssi",
    "source",
  ];
  return [
    keys.join(","),
    ...points.map((p) =>
      keys
        .map((k) => {
          const v = p[k],
            s = String(v ?? "");
          return (
            '"' +
            (typeof v === "string" && /^[\s]*[=+@-]/.test(s) ? "'" : "") +
            s.replaceAll('"', '""') +
            '"'
          );
        })
        .join(","),
    ),
  ].join("\r\n");
}
export function download(f: Flight, points: Point[], format: string) {
  const blob = new Blob([exportText(points, format)], {
    type:
      format === "csv"
        ? "text/csv"
        : format === "gpx"
          ? "application/gpx+xml"
          : "application/geo+json",
  });
  const a = document.createElement("a");
  a.download = "sky-" + f.id + "." + format;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
