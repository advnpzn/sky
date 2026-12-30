<script lang="ts">
  import { ScaleControl, type Map } from "maplibre-gl";
  import { color } from "../data";

  let {
    map,
    metric,
    showAltitude,
    showScale,
  }: {
    map: Map;
    metric: boolean;
    showAltitude: boolean;
    showScale: boolean;
  } = $props();
  let ruler: HTMLDivElement;
  const distance = new ScaleControl({ maxWidth: 64 });
  $effect(() => distance.setUnit(metric ? "metric" : "nautical"));

  // Put MapLibre's native scale in the visible part of the map. On phones
  // the canvas extends under the sheet, including its default control slots.
  $effect(() => {
    if (!showScale) return;
    ruler.append(distance.onAdd(map));
    return () => distance.onRemove();
  });
</script>

<div class="map-guide surface" role="group" aria-label="Map key">
  {#if showAltitude}
    <div
      class="altitude-key"
      aria-label="Aircraft altitude colors"
      role="group"
    >
      <div class="key-label">
        <span>Altitude ({metric ? "m" : "ft"})</span>
        <span>{metric ? "10.7k+" : "35k+"}</span>
      </div>
      <div class="bands">
        {#each [0, 5000, 15000, 25000, 35000] as feet}
          <span style:background-color={color(feet)}>
            <span class="sr-only">
              {metric ? Math.round(feet * 0.3048) : feet}
            </span>
          </span>
        {/each}
      </div>
    </div>
  {/if}
  <div
    class="distance-scale"
    role="group"
    aria-label="Map distance"
    bind:this={ruler}
    hidden={!showScale}
  ></div>
</div>

<style>
  .map-guide {
    position: absolute;
    bottom: 36px;
    right: var(--pad);
    display: flex;
    align-items: center;
    padding: 6px 10px;
    border-radius: 13px;
    font: 550 11px/15px var(--body);
    letter-spacing: 0;
    pointer-events: none;
    color: var(--ink);
    white-space: nowrap;
  }
  .key-label,
  .bands {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }
  .bands {
    margin-top: 3px;
    gap: 2px;
  }
  .bands > span {
    flex: 1;
    border-radius: 2px;
    height: 5px;
    forced-color-adjust: none;
  }
  .altitude-key + .distance-scale {
    border-left: 1px solid var(--line);
    padding-left: 10px;
    margin-left: 10px;
  }
  .distance-scale:not([hidden]) {
    display: grid;
    place-items: center;
    min-width: 64px;
    box-sizing: content-box;
  }
  .distance-scale :global(.maplibregl-ctrl-scale) {
    position: relative;
    display: flex;
    justify-content: center;
    padding: 0 0 8px;
    margin: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    pointer-events: none;
  }
  .distance-scale :global(.maplibregl-ctrl-scale)::after {
    content: "";
    position: absolute;
    inset: auto 0 0;
    height: 6px;
    border: 1.5px solid currentColor;
    border-top: 0;
  }
  @media (min-width: 760px) and (height > 520px) {
    :global(.replaying) .map-guide {
      bottom: calc(var(--player) + 36px);
    }
  }
  @media (width < 560px), (width < 760px) and (height > 520px) {
    .map-guide {
      left: 8px;
      right: auto;
      bottom: 8px;
    }
    :global([data-sheet="hidden"]) .map-guide {
      bottom: 62px;
    }
  }
  @container map (height < 290px) {
    .map-guide {
      inset: auto 4px 4px auto;
      padding: 4px 6px;
    }
  }
  @media (min-width: 560px) and (max-height: 520px) {
    .map-guide {
      inset: auto auto 4px 4px;
      padding: 4px 6px;
    }
  }
  @container map ((height < 290px) and (width < 460px)) or ((width < 460px) and (aspect-ratio > 1)) {
    .altitude-key,
    .map-guide:has([hidden]) {
      display: none;
    }
    .altitude-key + .distance-scale {
      border: 0;
      margin: 0;
      padding: 0;
    }
  }
</style>
