<script lang="ts">
  import { Popover } from "bits-ui";
  import { display, zone, zoneName, clock } from "../display.svelte";
  import Choice from "./Choice.svelte";
  import Symbol from "./Symbol.svelte";
  let { metric = $bindable(), wall }: { metric: boolean; wall: number } =
    $props();
  const precision: [number, string][] = [
    [0, "Whole numbers"],
    [1, "1 decimal"],
    [2, "2 decimals"],
  ];
  const zones = [
    ...new Set([
      "device",
      "UTC",
      "Asia/Kolkata",
      zone(),
      ...(Intl.supportedValuesOf?.("timeZone") ?? []).map(zoneName),
    ]),
  ];
  const label = (id: string) =>
    id === "device" ? "Device time" : id.replaceAll("_", " ");
  let search = $state(""),
    open = $state(false);
  const results = $derived(
    zones.filter((id) =>
      (id === "Asia/Kolkata" ? "Asia/Kolkata Asia/Calcutta" : label(id))
        .toLowerCase()
        .includes(search.trim().toLowerCase().replaceAll("_", " ")),
    ),
  );
  function choose(id: string) {
    display.zone = id;
    open = false;
  }
</script>

<h3>Time and units</h3>
<div class="settings-group">
  <Choice
    label="Units"
    bind:value={metric}
    options={[
      [false, "Feet and knots"],
      [true, "Metric"],
    ]}
  />
  <Choice
    label="Clock"
    bind:value={display.hour12}
    options={[
      [false, "24-hour"],
      [true, "12-hour"],
    ]}
  />
  <Popover.Root bind:open onOpenChange={() => (search = "")}>
    <Popover.Trigger class="zone-trigger">
      Time zone<span>{label(display.zone)}</span><Symbol
        name="chevron_right"
        size={15}
      />
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content
        class="zone-menu surface"
        aria-label="Time zone"
        align="end"
        collisionPadding={10}
        sideOffset={4}
      >
        <div class="search">
          <Symbol name="search" size={18} />
          <input
            type="search"
            aria-label="Find time zone"
            placeholder="City or region"
            bind:value={search}
            onkeydown={(e) => {
              if (e.key === "Enter" && results[0]) choose(results[0]);
            }}
          />
        </div>
        <div class="zone-options">
          {#each results as id}
            <button
              aria-pressed={display.zone === id}
              onclick={() => choose(id)}
            >
              {label(id)}
              {#if display.zone === id}<Symbol name="check" size={17} />{/if}
            </button>
          {:else}<p role="status">No matching time zone</p>{/each}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
</div>
<small>{clock(wall)} in {label(zone())}</small>
<h3>Precision</h3>
<div class="settings-group">
  <Choice
    label="Altitude"
    bind:value={display.altitudeDigits}
    options={precision}
  />
  <Choice label="Speed" bind:value={display.speedDigits} options={precision} />
  <Choice
    label="Track angle"
    bind:value={display.trackDigits}
    options={precision}
  />
  <Choice
    label="Time"
    bind:value={display.timeDigits}
    options={[
      [-1, "Minutes"],
      [0, "Seconds"],
      [1, "Tenths"],
      [2, "Hundredths"],
      [3, "Milliseconds"],
    ]}
  />
</div>
