<script lang="ts">
  import DateControl from "./ui/DateControl.svelte";
  import Segmented from "./ui/Segmented.svelte";

  import { untrack } from "svelte";
  import { api, now, fmt } from "./data";
  import {
    altitude as alt,
    speed,
    clock,
    day,
    epoch,
    zone,
    display,
  } from "./display.svelte";
  import { parseDate } from "@internationalized/date";
  import Symbol from "./ui/Symbol.svelte";
  let {
    metric,
    showCoverage,
  }: { metric: boolean; showCoverage: (a: number, b: number) => void } =
    $props();
  type Row = { ts: number; peak: number; rate: number };
  type Sample = {
    messages: number | null;
    noise: number | null;
    signal: number | null;
    ts: number;
  };
  type Summary = {
    sessions: number;
    aircraft: number;
    highest: number;
    fastest: number;
    longest: number;
  } & Record<
    "types" | "operators" | "registrations" | "altitudes",
    { name: string; count: number }[]
  >;
  let from = $state(day(now() - 7 * 86400)),
    until = $state(day(now()));
  type Outages = {
    span: number;
    seconds: number;
    gaps: number;
    recent: { start: number; end: number }[];
  };
  let outage = $state.raw<Outages>(),
    previous = $state.raw<Row[]>([]);
  let firstTime = $state(0),
    lastTime = $state(0);
  let failures = $state<string[]>([]),
    loading = $state<string[]>([]);
  const reload = new Map<string, () => void>();
  const priorPeak = $derived(Math.max(0, ...previous.map((t) => t.peak)));
  let traffic = $state.raw<Row[]>([]);
  const rates = $derived(traffic.filter((t) => t.rate != null));
  const maxRate = $derived(Math.max(0, ...rates.map((t) => t.rate)));
  const rateBars = $derived(
    Array.from({ length: Math.min(72, rates.length) }, (_, i) => {
      const n = Math.min(72, rates.length);
      return rates
        .slice(
          Math.floor((i * rates.length) / n),
          Math.floor(((i + 1) * rates.length) / n),
        )
        .reduce((a, b) => (a.rate > b.rate ? a : b));
    }),
  );
  let days = $state(7),
    summary = $state<Summary>(),
    samples = $state.raw<Sample[]>([]),
    error = $state(false);
  $effect(() => {
    const ctl = new AbortController();
    const first = days
      ? Math.max(0, now() - days * 86400)
      : epoch(from + "T00:00");
    const last = days
      ? now() + 1
      : epoch(parseDate(until).add({ days: 1 }).toString() + "T00:00");
    if (!(first < last)) {
      error = true;
      return;
    }
    const query = "?start=" + first + "&end=" + last;
    summary = outage = undefined;
    firstTime = first;
    lastTime = last;
    samples = [];
    traffic = [];
    previous = [];
    error = false;
    failures = [];
    loading = [];
    reload.clear();
    function load<T>(label: string, url: string, apply: (v: T) => void) {
      const run = async () => {
        failures = failures.filter((k) => k !== label);
        loading = [...loading, label];
        try {
          const v = await api<T>("statistics/" + url, ctl.signal);
          if (!ctl.signal.aborted) apply(v);
        } catch {
          if (!ctl.signal.aborted) failures = [...failures, label];
        } finally {
          if (!ctl.signal.aborted) loading = loading.filter((k) => k !== label);
        }
      };
      reload.set(label, run);
      untrack(() => void run());
    }
    load<Summary>("summary", "summary" + query, (v) => (summary = v));
    load<Row[]>(
      "traffic",
      "traffic" + query,
      (v) => (traffic = [...v].reverse()),
    );
    load<Sample[]>("samples", "receiver" + query, (v) => (samples = v));
    load<Outages>("outages", "outages" + query, (v) => (outage = v));
    if (first > 0)
      load<Row[]>(
        "comparison",
        "traffic?start=" +
          Math.max(0, first - (last - first)) +
          "&end=" +
          first,
        (v) => (previous = v),
      );
    return () => ctl.abort();
  });
  let daily = $derived.by(() => {
    const peakByDay = new Map<number, number>();
    for (const r of traffic) {
      const t = Math.floor(r.ts / 86400) * 86400;
      peakByDay.set(t, Math.max(r.peak, peakByDay.get(t) || 0));
    }
    if (!traffic.length) return [];
    const last = Math.floor(traffic.at(-1)!.ts / 86400) * 86400;
    const first = Math.max(
      last - 363 * 86400,
      Math.floor(traffic[0].ts / 86400) * 86400,
    );
    return Array.from({ length: (last - first) / 86400 + 1 }, (_, i) => ({
      label: new Date((first + i * 86400) * 1000).toISOString().slice(0, 10),
      peak: peakByDay.get(first + i * 86400),
    }));
  });
  const maximum = $derived(Math.max(0, ...traffic.map((t) => t.peak)));
  const peak = $derived(Math.max(1, maximum));
  const stamp = $derived(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone(),
      hourCycle: display.hour12 ? "h12" : "h23",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }),
  );
  const dayStamp = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  // Keep narrow plots readable for long periods by preserving each bin's peak.
  let bars = $derived.by(() => {
    const count = Math.min(72, traffic.length);
    return Array.from({ length: count }, (_, i) => {
      const group = traffic.slice(
        Math.floor((i * traffic.length) / count),
        Math.floor(((i + 1) * traffic.length) / count),
      );
      return group.reduce((a, b) => (a.peak >= b.peak ? a : b));
    });
  });
</script>

<div class="stats">
  <div class="stats-head">
    <h1>Receiver statistics</h1>
    <Segmented
      label="Statistics period"
      bind:value={days}
      options={[
        [1, "Day"],
        [7, "Week"],
        [30, "Month"],
        [365, "Year"],
        [100000, "All time"],
        [0, "Custom"],
      ]}
    />
    {#if !days}<div class="stats-dates">
        <DateControl label="From" bind:value={from} max={until} />
        <DateControl label="Through" bind:value={until} min={from} />
      </div>{/if}
  </div>
  {#if error}<p class="alert" role="alert">
      Statistics unavailable. Try another date range.
    </p>{:else}
    {#each failures as section}<button
        class="link"
        onclick={() => reload.get(section)?.()}
      >
        Retry {section}
      </button>{/each}
    {#if loading.length}<progress aria-label={"Loading " + loading.join(", ")}
      ></progress>{/if}
    {#if summary}
      <div class="statCards">
        {#each [["Flight sessions", fmt(summary.sessions), "flight_takeoff"], ["Unique aircraft", fmt(summary.aircraft), "flight"], ["Highest altitude", alt(summary.highest, metric), "altitude"], ["Top speed", speed(summary.fastest, metric), "speed"]] as const as pair}
          <section>
            <p><Symbol name={pair[2]} size={17} /> {pair[0]}</p>
            <strong>{pair[1]}</strong>
          </section>{/each}
      </div>{/if}
    <button
      class="soft w-full"
      onclick={() => showCoverage(firstTime, lastTime)}
    >
      Map coverage for this period
    </button>
    {#if !loading.includes("traffic") && !failures.includes("traffic")}
      <section>
        <div class="peak-title">
          <h2><Symbol name="bar_chart" size={20} />Peak traffic</h2>
          {#if traffic.length}<span class="badge">{maximum} aircraft</span>{/if}
        </div>
        {#if previous.length}<small>
            Previous period peak {priorPeak} / Change {maximum - priorPeak}
          </small>{/if}
        <p>
          Most aircraft detected at once {days
            ? days <= 30
              ? "each hour"
              : "each day"
            : "per interval"}
        </p>
        {#if bars.length}<div class="bars">
            {#each bars as t}<div
                title={clock(t.ts, true) + " / " + t.peak + " aircraft"}
                style:height={Math.max(2, (t.peak / peak) * 100) + "%"}
              ></div>{/each}
          </div>
          <small class="flex justify-between gap-4">
            <span>{stamp.format(traffic[0].ts * 1000)}</span><span
              class="text-right"
            >
              {stamp.format(traffic.at(-1)!.ts * 1000)}
            </span>
          </small>{:else}<p class="stats-empty">
            No samples for this period
          </p>{/if}
      </section>
      {#if daily.length > 1}
        <section>
          <h2>Daily activity</h2>
          <p>Peak aircraft per day (UTC)</p>
          {#if daily.length <= 7}
            {#each daily as d}
              <div class="day-peak">
                <span>{dayStamp.format(new Date(d.label))}</span>
                <div>
                  <i style:width={(100 * (d.peak ?? 0)) / peak + "%"}></i>
                </div>
                <b>{d.peak ?? "N/A"}</b>
              </div>
            {/each}
          {:else}
            <div class="calendar">
              {#each daily as d}
                <span
                  style:background={d.peak == null
                    ? "var(--raised)"
                    : "color-mix(in srgb,var(--accent) " +
                      (14 + (86 * d.peak) / peak) +
                      "%,var(--raised))"}
                  title={d.label + " / " + (d.peak ?? "No samples")}
                ></span>
              {/each}
            </div>
            <small>{daily[0].label} to {daily.at(-1)!.label}</small>
          {/if}
        </section>
      {/if}
      {#if rateBars.length}<section>
          <h2>Message rate</h2>
          <small>Peak interval average {maxRate.toFixed(1)} messages/s</small>
          <div class="rate-trend">
            {#each rateBars as r}<span
                style:height={Math.max(2, (r.rate / (maxRate || 1)) * 100) +
                  "%"}
                title={clock(r.ts, true) + " / " + r.rate + " messages/s"}
              ></span>{/each}
          </div>
        </section>{/if}
    {/if}
    {#if outage?.span}<section>
        <h2>Recording uptime</h2>
        <p>
          {(100 * (1 - outage.seconds / outage.span)).toFixed(2)}% / {outage.gaps}
          interruptions
        </p>
        <small>
          Within recorded history. Gaps longer than 20 seconds count as
          downtime.
        </small>
        {#if outage.recent.length}<details>
            <summary>Recent gaps</summary>{#each outage.recent as gap}<p>
                {clock(gap.start, true)} / {fmt(gap.end - gap.start)} s
              </p>{/each}
          </details>{/if}
      </section>{/if}
    {#if summary}
      <div class="rank-grid">
        {#each ["types", "operators", "registrations", "altitudes"] as key}
          <section>
            <h2>
              {key === "altitudes"
                ? "Peak altitude bands (ft)"
                : key === "types"
                  ? "Aircraft types"
                  : key === "registrations"
                    ? "Registrations"
                    : "Operators"}
            </h2>
            {#each summary[key as "types"] as r}<div class="rank">
                <div
                  style:width={(r.count / summary[key as "types"][0].count) *
                    100 +
                    "%"}
                ></div>
                <span>
                  {r.name}{key === "altitudes" ? " to " + (+r.name + 4999) : ""}
                </span><b>{r.count}</b>
              </div>{:else}<p>No observations yet</p>{/each}
          </section>
        {/each}
      </div>
    {/if}
    {#if !loading.includes("samples") && !failures.includes("samples")}
      <section>
        <h2><Symbol name="cell_tower" />Receiver samples</h2>
        <p>
          Last hour in range. Recorded every 10 seconds. Network feeds omit
          receiver signal and noise levels.
        </p>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Scrollable table needs keyboard access.) -->
        <div
          class="tableScroll"
          role="region"
          aria-label="Receiver samples"
          tabindex="0"
        >
          <table>
            <thead>
              <tr>
                <th>Time</th><th>Messages/s</th><th>Signal dBFS</th><th>
                  Noise dBFS
                </th>
              </tr>
            </thead><tbody>
              {#each samples as t}<tr>
                  <td>{clock(t.ts)}</td><td>
                    {t.messages?.toFixed(1) ?? "N/A"}
                  </td><td>{t.signal ?? "N/A"}</td><td>{t.noise ?? "N/A"}</td>
                </tr>{/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}
  {/if}
</div>

<style>
  .rate-trend {
    height: 72px;
    display: flex;
    align-items: end;
    gap: 2px;
    margin-top: 12px;
  }
  .rate-trend span {
    flex: 1;
    background: var(--accent);
    border-radius: 4px;
  }
</style>
