import { packWindow } from "./replay";
import { api, type Aircraft, type Page } from "./data";
let controller: AbortController;
self.onmessage = async ({ data: { start, end, key } }) => {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const points: Aircraft[] = [];
  try {
    while (!signal.aborted) {
      const last = points.at(-1);
      const p = await api<Page<Aircraft>>(
        "playback?start=" +
          start +
          "&end=" +
          end +
          "&after=" +
          (last?.ts || 0) +
          "&sid=" +
          (last?.session || 0),
        signal,
      );
      points.push(...p.items);
      if (!p.more) break;
    }
    if (signal.aborted) return;
    const index =
      typeof WebAssembly === "object" ? packWindow(points) : undefined;
    postMessage(
      { key, points, start, end, index },
      { transfer: index ? [index.rows.buffer] : [] },
    );
  } catch {
    if (!signal.aborted) postMessage({ key, error: true });
  }
};
