import type { Aircraft } from "./data";
const defaults = {
  enabled: false,
  system: false,
  minutes: 15,
  from: "",
  until: "",
  rules: [] as string[],
};
function read() {
  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem("sky.watch") || "{}"),
    } as typeof defaults;
  } catch {
    return defaults;
  }
}
export const watch = $state(read());
const seen = new Map<string, { ts: number; alert: number }>();
export function quiet(time: string, from: string, until: string) {
  return (
    !!(from && until) &&
    (from < until
      ? time >= from && time < until
      : from > until && (time >= from || time < until))
  );
}
export function watched(a: Aircraft, saved: string[]) {
  return (
    saved.includes(a.hex) ||
    [a.reg, a.flight, a.hex].some(
      (v) => v && watch.rules.includes(v.toUpperCase()),
    )
  );
}
export function arrivals(frame: Aircraft[], saved: string[], now: number) {
  const messages: string[] = [];
  if (!watch.enabled) return messages;
  const d = new Date(now * 1000),
    time =
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0");
  for (const a of frame) {
    if (!watched(a, saved) || now - a.ts > 15 || (a.seen ?? 0) > 10) continue;
    const last = seen.get(a.hex);
    const emit =
      !last || (now - last.ts > 60 && now - last.alert >= watch.minutes * 60);
    seen.set(a.hex, { ts: now, alert: emit ? now : last.alert });
    if (!emit || quiet(time, watch.from, watch.until)) continue;
    const text =
      (a.flight || a.reg || a.hex.toUpperCase()) +
      (last ? " is back in range" : " entered range");
    messages.push(text);
    if (
      watch.system &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification("Sky", { body: text, tag: "sky-" + a.hex });
      } catch {
        navigator.serviceWorker
          ?.getRegistration()
          .then((r) =>
            r?.showNotification("Sky", { body: text, tag: "sky-" + a.hex }),
          )
          .catch(() => {});
      }
    }
  }
  return messages;
}
