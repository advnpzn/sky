<script lang="ts">
  import {
    altitude as alt,
    speed,
    vertical,
    heading,
    clock,
  } from "./display.svelte";
  import Choice from "./ui/Choice.svelte";
  import Slider from "./ui/Slider.svelte";

  import AircraftImage from "./AircraftImage.svelte";
  import { country } from "./country";
  import { type Point, type Aircraft, json } from "./data";
  import Symbol from "./ui/Symbol.svelte";
  let {
    a,
    points,
    metric,
    back,
    follow = $bindable(),
    isolate = $bindable(),
    toggle,
    saved,
    share,
    photos,
    routes,
    live,
    stale,
    profile,
  }: {
    a: Aircraft;
    points: Point[];
    metric: boolean;
    back: () => void;
    follow: boolean;
    isolate: boolean;
    toggle: () => void;
    saved: boolean;
    share: () => void;
    photos: boolean;
    routes: boolean;
    live: boolean;
    stale: boolean;
    profile: () => void;
  } = $props();
  type Airport = { iata_code: string; icao_code: string };
  let flight = $derived(a.flight);
  let route = $state<string[]>([]),
    field = $state<"alt" | "gs">("alt");
  let focus = $state<number>();
  const coords = $derived.by(() => {
    const vals = points
      .map((p) => p[field])
      .filter((v): v is number => typeof v === "number");
    if (vals.length < 2) return "";
    const min = vals.reduce((a, b) => Math.min(a, b)),
      range = vals.reduce((a, b) => Math.max(a, b)) - min;
    return vals
      .map(
        (v, i) =>
          (i * 300) / (vals.length - 1) +
          "," +
          (range ? 54 - ((v - min) * 45) / range : 30),
      )
      .join(" ");
  });
  $effect(() => {
    const c = new AbortController();
    route = [];
    if (live && routes && flight && /^[A-Z]{3}[0-9]/.test(flight)) {
      json<{
        response: { flightroute: { origin: Airport; destination: Airport } };
      }>(
        "https://api.adsbdb.com/v0/callsign/" + encodeURIComponent(flight),
        c.signal,
      )
        .then(({ response: { flightroute: r } }) => {
          route = [r.origin, r.destination].map(
            (a) => a.iata_code || a.icao_code,
          );
        })
        .catch(() => {});
    }
    return () => c.abort();
  });
</script>

<div class="detail">
  <div class="flex items-center gap-1">
    <button class="text mr-auto" onclick={back}>
      <Symbol name="arrow_back" />Back
    </button><button
      aria-label="Save aircraft"
      data-tip="Save aircraft"
      aria-pressed={saved}
      onclick={toggle}
    >
      <Symbol name="star" filled={saved} />
    </button><button
      aria-label="Copy link"
      data-tip="Copy link"
      onclick={share}
    >
      <Symbol name="share" />
    </button>
  </div>
  <AircraftImage {a} {photos} />
  <div class="flight-title flex justify-between items-center">
    <h1>{a.flight || a.reg || a.hex.toUpperCase()}</h1>
    <span class="badge">
      {live ? (stale ? "Delayed" : "Live") : "Recorded"}
    </span>
  </div>
  <p>{a.operator || a.model || "Operator unknown"}</p>
  {#if route.length > 1}<h2 class="flex items-center gap-3">
      {route[0]}<Symbol name="arrow_forward" />{route.at(-1)}
    </h2>
    <small>Reported route from ADSBdb</small>{/if}
  <button class="link" onclick={profile}>
    {a.reg || a.hex.toUpperCase()} / {a.model || a.type || "Aircraft profile"}
  </button>
  <div class="metrics">
    {#each [["Altitude", alt(a.alt, metric)], ["Ground speed", speed(a.gs, metric)], ["Vertical rate", a.rate == null ? "Unknown" : vertical(a.rate, metric)], ["Track", a.track == null ? "Unknown" : heading(a.track)]] as pair}
      <div><small>{pair[0]}</small><strong>{pair[1]}</strong></div>{/each}
  </div>
  <div class="detail-actions">
    <button
      class="soft"
      aria-pressed={follow}
      onclick={() => (follow = !follow)}
    >
      <Symbol name="my_location" size={18} />Follow
    </button>

    <button
      class="soft"
      aria-pressed={isolate}
      onclick={() => (isolate = !isolate)}
    >
      <Symbol name="center_focus_strong" size={18} />Isolate
    </button>
  </div>
  {#if points.length > 1}
    <Choice
      label="Track chart"
      options={[
        ["alt", "Altitude history"],
        ["gs", "Speed history"],
      ]}
      bind:value={field}
    />
    <svg class="chart" viewBox="0 0 300 64" aria-label="Recorded trend">
      <polyline
        points={coords}
        stroke="currentColor"
        fill="none"
        stroke-width="2"
      />
    </svg>
    <Slider
      label="Inspect track sample"
      min={0}
      max={points.length - 1}
      bind:value={
        () => Math.min(focus ?? points.length - 1, points.length - 1),
        (value) => (focus = value)
      }
    />
    {#if focus != null && points[focus]}<small>
        {clock(points[focus].ts)} / {alt(points[focus].alt, metric)} / {speed(
          points[focus].gs,
          metric,
        )}
      </small>{/if}
    <small class="flex justify-between">
      {clock(points[0].ts)}<span>{clock(points.at(-1)!.ts)}</span>
    </small>
  {/if}
  <details>
    <summary>Technical information</summary>
    {#each Object.entries( { ICAO: a.hex.toUpperCase(), Country: country(a.hex), Source: a.source, Squawk: a.squawk, Latitude: a.lat, Longitude: a.lon, Messages: a.messages, "RSSI (dBFS)": a.rssi, "Position age (s)": a.seen_pos, "Selected altitude (ft)": a.nav_altitude_mcp } ) as [k, v]}
      {#if v != null}<p class="flex justify-between">
          {k}<code>{v}</code>
        </p>{/if}{/each}
  </details>
</div>
