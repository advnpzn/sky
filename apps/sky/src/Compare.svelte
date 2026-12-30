<script lang="ts">
  import { distances, type Comparison } from "./flight";
  import { upper } from "./trails";
  import { altitude, speed } from "./display.svelte";
  import { connected } from "./motion";
  let {
    flights,
    elapsed,
    metric,
  }: { flights: Comparison[]; elapsed: number; metric: boolean } = $props();
  const colors = ["var(--accent)", "#c57000", "#079374"];
  const duration = $derived(
    Math.max(1, ...flights.map((f) => f.flight.last - f.flight.first)),
  );
  const tracks = $derived(
    flights.map(({ flight, points }) => ({
      flight,
      points,
      dist: distances(points),
    })),
  );
  const series = $derived.by(() => {
    return (["alt", "gs", "distance"] as const).map((field) => {
      let max = 1;
      const paths = tracks.map(({ points, flight, dist }) => {
        const bins = new Map<number, { y: number; move: boolean }>();
        let gap = true;
        points.forEach((p, i) => {
          const value = field === "distance" ? dist[i] : p[field];
          if (typeof value !== "number") {
            gap = true;
            return;
          }
          if (i && !connected(points[i - 1], p)) gap = true;
          const x = Math.round((300 * (p.ts - flight.first)) / duration);
          max = Math.max(max, value);
          const prior = bins.get(x);
          bins.set(x, {
            y: Math.max(prior?.y ?? -Infinity, value),
            move: gap || !!prior?.move,
          });
          gap = false;
        });
        return bins;
      });
      return {
        field,
        lines: paths.map((bins) =>
          [...bins]
            .map(
              ([x, b]) =>
                (b.move ? "M" : "L") +
                x +
                " " +
                (58 - (b.y * 54) / max).toFixed(1),
            )
            .join(" "),
        ),
      };
    });
  });
  const positions = $derived(
    tracks.map((t) => {
      const idx = upper(t.points, t.flight.first + elapsed) - 1;
      return { t, idx, p: t.points[idx] };
    }),
  );
</script>

<section class="comparison">
  <h2>Flight comparison</h2>
  <small>Aligned by time since first detection</small>
  {#each positions as { t, idx, p }, i}
    <div style:border-color={colors[i]}>
      <strong>{t.flight.flight || t.flight.hex}</strong>
      <small>
        {p &&
        elapsed <= t.flight.last - t.flight.first &&
        t.flight.first + elapsed - p.ts <= 60
          ? [
              altitude(p.alt, metric),
              speed(p.gs, metric),
              (t.dist[idx] * (metric ? 1 : 1 / 1.852)).toFixed(1) +
                (metric ? " km" : " NM"),
            ].join(" / ")
          : "No observation"}
      </small>
    </div>
  {/each}
  {#each series as s}
    <h3>
      {s.field === "alt"
        ? "Altitude"
        : s.field === "gs"
          ? "Speed"
          : "Distance travelled"}
    </h3>
    <svg viewBox="0 0 300 60" role="img" aria-label={"Compared " + s.field}>
      {#each s.lines as d, i}<path
          {d}
          fill="none"
          stroke={colors[i]}
          stroke-width="2"
        />{/each}
      <line
        x1={(300 * elapsed) / duration}
        x2={(300 * elapsed) / duration}
        y1="0"
        y2="60"
        stroke="currentColor"
      />
    </svg>
  {/each}
</section>

<style>
  .comparison div {
    border-left: 4px solid;
    padding-left: 8px;
    margin: 10px 0;
  }
  .comparison small {
    display: block;
  }
  .comparison svg {
    width: 100%;
    background: var(--fill);
    border-radius: 10px;
  }
  .comparison h3 {
    margin: 12px 0 5px;
  }
</style>
