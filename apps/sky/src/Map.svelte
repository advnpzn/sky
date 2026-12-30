<script lang="ts">
  import { Lines } from "./trails";
  import { MediaQuery } from "svelte/reactivity";
  import { LiveMotion, sample, at, positionAt, type Replay } from "./motion";
  import { Popover } from "bits-ui";
  import MapGuide from "./ui/MapGuide.svelte";
  import Toggle from "./ui/Toggle.svelte";
  import { pulse } from "./ui/haptics.svelte";

  import { onMount, untrack } from "svelte";
  import {
    Map as GLMap,
    LngLatBounds,
    setWorkerUrl,
    type GeoJSONSource,
    type StyleSpecification,
  } from "maplibre-gl";
  import worker from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
  import "maplibre-gl/dist/maplibre-gl.css";
  import { color, located, type Point, type Aircraft, api } from "./data";
  import Symbol from "./ui/Symbol.svelte";
  let {
    planes,
    playback,
    paths,
    selection,
    select,
    follow = $bindable(),
    labels = $bindable(),
    menu = $bindable(),
    base = $bindable(),
    dark,
    accent,
    center,
    zoom,
    phone,
    mapVisible,
    compact,
    covered,
    scale,
    metric,
    showAltitude,
    showScale,
    overview,
  }: {
    planes: Aircraft[];
    playback?: Replay;
    paths: Point[][];
    selection: string[];
    select: (a: Aircraft) => void;
    follow: boolean;
    labels: boolean;
    menu: boolean;
    base: string;
    dark: boolean;
    accent: string;
    center: [number, number];
    zoom: number;
    phone: boolean;
    mapVisible: boolean;
    compact: boolean;
    covered: number;
    scale: number;
    metric: boolean;
    showAltitude: boolean;
    showScale: boolean;
    overview: Point[];
  } = $props();
  let host: HTMLDivElement,
    map: GLMap,
    ready = $state(false),
    loadingStyle = $state(true),
    mountedMap = $state.raw<GLMap>(),
    failed = $state(false),
    raster = $state(false),
    heat = $state(false),
    error = $state("");
  type Pose = {
    lat: number;
    lon: number;
    angle: number;
    active: boolean;
    name: string;
    icon: string;
  };
  let fitted = false,
    previous = new Map<string, Pose>();
  let pending: Promise<void> | undefined;
  let hidden = $state(document.hidden);
  let interval = 1000 / 30;
  let range = $state("");
  export function coverage(start: number, end: number) {
    heat = true;
    range = "?start=" + start + "&end=" + end;
  }
  export function view() {
    if (!map) return;
    const c = map.getCenter();
    return [c.lng, c.lat, map.getZoom()].map((v) => +v.toFixed(5));
  }
  export function bounds() {
    if (!map) return "";
    const b = map.getBounds();
    const wrap = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
    const world = b.getEast() - b.getWest() >= 360;
    return [
      world ? -180 : wrap(b.getWest()),
      Math.max(-90, b.getSouth()),
      world ? 180 : wrap(b.getEast()),
      Math.min(90, b.getNorth()),
    ]
      .map((n) => n.toFixed(6))
      .join(",");
  }
  // Count the startup credit only while the map is exposed. The links
  // remain available at any time in Settings > About Sky.
  let creditExpired = $state(false);
  $effect(() => {
    if (!mountedMap || !mapVisible || creditExpired) return;
    let timer: ReturnType<typeof setTimeout>;
    const start = () => {
      clearTimeout(timer);
      if (!document.hidden)
        timer = setTimeout(() => (creditExpired = true), 5500);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  });

  let bearing = $state(0);
  let needle = $state<SVGGElement>();
  function resetBearing() {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    needle?.getAnimations().forEach((animation) => animation.cancel());
    if (Math.abs(bearing) < 0.1 && !reduced) {
      needle?.animate(
        {
          transform: [
            "rotate(0deg)",
            "rotate(-18deg)",
            "rotate(6deg)",
            "rotate(0deg)",
          ],
        },
        { duration: 360, easing: "ease-out" },
      );
    }
    map.resetNorth({ duration: reduced ? 0 : 480 });
  }
  const styles = [
    {
      id: "positron",
      name: "Positron",
      land: "#f2f3f0",
      water: "#c8d4dc",
      road: "#fff",
    },
    {
      id: "bright",
      name: "Bright",
      land: "#e5f1c9",
      water: "#80c6ee",
      road: "#efb54e",
    },
    {
      id: "liberty",
      name: "Liberty",
      land: "#f8f4f0",
      water: "#9dc0fb",
      road: "#f7d395",
    },
    {
      id: "dark",
      name: "Dark",
      land: "#101011",
      water: "#28282c",
      road: "#555559",
    },
    {
      id: "fiord",
      name: "Fiord",
      land: "#45516e",
      water: "#283750",
      road: "#8b9db8",
    },
  ] as const;
  const style = $derived(
    styles.find((s) => s.id === base)?.id ?? (dark ? "dark" : "liberty"),
  );
  const nightMap = $derived(style === "dark" || style === "fiord");
  const source = (id: string) => map.getSource(id) as GeoJSONSource;
  function icon(fill: string, big: boolean) {
    const c = document.createElement("canvas");
    c.width = 88;
    c.height = 88;
    const ctx = c.getContext("2d")!;
    ctx.scale(2, 2);
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "white";
    ctx.fillStyle = fill;
    const shape = new Path2D(
      big
        ? "M22 2 Q25 3 25 10 L25 16 42 26 42 30 25 25 24 35 30 39 30 41 22 40 14 41 14 39 20 35 19 25 2 30 2 26 19 16 19 10 Q19 3 22 2Z"
        : "M22 3 Q25 5 24 16 L39 24 39 27 24 23 23 34 28 38 28 40 22 39 16 40 16 38 21 34 20 23 5 27 5 24 20 16 Q19 5 22 3Z",
    );
    ctx.shadowColor = "#15264699";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.stroke(shape);
    ctx.shadowBlur = 0;
    ctx.fill(shape);
    return ctx.getImageData(0, 0, 88, 88);
  }
  function setup() {
    if (map.getSource("traffic")) return;
    previous.clear();
    for (const id of ["coverage", "trails", "traffic"])
      map.addSource(id, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
    for (const a of [0, 10000, 20000, 30000, 40000, null])
      for (const big of [true, false])
        map.addImage(color(a) + big, icon(color(a), big), { pixelRatio: 2 });
    map.addLayer({
      id: "density",
      type: "heatmap",
      source: "coverage",
      paint: {
        "heatmap-radius": 24,
        "heatmap-opacity": 0.65,
        "heatmap-weight": [
          "interpolate",
          ["linear"],
          ["get", "hits"],
          0,
          0,
          30,
          1,
        ],
      },
    });
    map.addLayer({
      id: "lines",
      type: "line",
      source: "trails",
      paint: {
        "line-color": ["get", "color"],
        "line-width": 3,
        "line-opacity": 0.86,
      },
      layout: { "line-cap": "round" },
    });
    map.addLayer({
      id: "ring",
      type: "circle",
      source: "traffic",
      filter: ["==", ["get", "active"], true],
      paint: {
        "circle-color": accent,
        "circle-opacity": 0.16,
        "circle-radius": 23,
        "circle-stroke-color": accent,
        "circle-stroke-width": 1.5,
      },
    });
    map.addLayer({
      id: "planes",
      source: "traffic",
      type: "symbol",
      layout: {
        "icon-image": ["get", "icon"],
        "icon-rotate": ["get", "angle"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-size": 0.88,
      },
    });
    map.addLayer({
      id: "labels",
      type: "symbol",
      source: "traffic",
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 12,
        "text-offset": [0, 2],
        "text-padding": 5,
      },
      paint: {
        "text-color": nightMap ? "#fff" : "#142947",
        "text-halo-color": nightMap ? "#101923" : "#fff",
        "text-halo-width": 2,
      },
    });
    ready = true;
  }
  $effect(() => {
    if (!mountedMap) return;
    const theme = style,
      ctl = new AbortController();
    ready = false;
    loadingStyle = true;
    error = "";
    fetch("https://tiles.openfreemap.org/styles/" + theme, {
      signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(9000)]),
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (data.version !== 8 || !Array.isArray(data.layers)) throw Error();
        return data;
      })
      .then((s: StyleSpecification) => {
        if (!ctl.signal.aborted) {
          s.layers = s.layers.filter(
            (layer) => !layer.id.startsWith("highway-shield"),
          );
          raster = false;
          map.setStyle(s, { diff: false });
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) {
          raster = true;
          map.setStyle(
            {
              version: 8,
              glyphs:
                "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
              sources: {
                osm: {
                  type: "raster",
                  tileSize: 256,
                  tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                  attribution: "&copy; OpenStreetMap contributors",
                },
              },
              layers: [
                {
                  id: "base",
                  type: "raster",
                  source: "osm",
                  // Invert only the fallback tiles. Rotate the hues back so
                  // water stays blue and aircraft keep their original colors.
                  paint:
                    theme === "dark" || theme === "fiord"
                      ? {
                          "raster-brightness-min": 0.86,
                          "raster-brightness-max": 0.035,
                          "raster-hue-rotate": 180,
                          "raster-saturation": -0.55,
                        }
                      : {},
                },
              ],
            },
            { diff: false },
          );
        }
      });
    return () => ctl.abort();
  });
  $effect(() => {
    if (!ready) return;
    map.setPaintProperty("ring", "circle-color", accent);
    map.setPaintProperty("ring", "circle-stroke-color", accent);
  });
  $effect(() => {
    if (!ready) return;
    map.setLayoutProperty("labels", "visibility", labels ? "visible" : "none");
    map.setLayoutProperty("planes", "icon-size", 0.88 * scale);
  });
  const reducedMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
  const motion = new LiveMotion();
  $effect(() => {
    if (!ready || !mapVisible || hidden) {
      motion.clear();
      return;
    }
    const frames = playback;
    const smooth = !reducedMotion.current && !loadingStyle;
    if (frames || !smooth) motion.clear();
    const liveLegs =
      !frames && smooth ? motion.update(planes, performance.now()) : undefined;
    const targets = planes.filter(located).map((p) => ({
      p,
      leg: liveLegs?.get(p.hex),
      track: frames?.tracks.get(p.hex),
      properties: {
        // Keep the original hex string when MapLibre coerces numeric feature IDs.
        hex: p.hex,
        active: selection.includes(p.hex),
        name: p.flight || p.hex.toUpperCase(),
        icon: color(p.alt) + /^(B7[478]|A3[3458])/.test(p.type || ""),
      },
    }));
    const followed = follow ? selection.at(-1) : undefined;
    const pad = followed ? padding() : undefined;
    let centerOnFollow = !!followed;
    let stopped = false,
      request = 0,
      last = -Infinity;
    const draw = (time: number) => {
      if (stopped) return;
      if (pending) {
        pending.then(() => {
          if (!stopped) request = requestAnimationFrame(draw);
        });
        return;
      }
      if (time - last < interval - 1) {
        request = requestAnimationFrame(draw);
        return;
      }
      last = time;
      const playTime =
        frames?.clock && smooth
          ? Math.min(frames.until, at(frames.clock, time))
          : frames?.cursor;
      let moving = false;
      const next = new Map<string, Pose>();
      const update: NonNullable<
        Parameters<GeoJSONSource["updateData"]>[0]["update"]
      > = [];
      const add = targets.flatMap(({ p, track, leg, properties }) => {
        const pose =
          track && playTime != null
            ? positionAt(track, playTime, frames?.gaps)
            : leg
              ? sample(leg, time)
              : p;
        if (!pose || !located(pose)) return [];
        if (leg && time < leg.start + leg.duration) moving = true;
        if (
          smooth &&
          frames?.clock &&
          track &&
          playTime != null &&
          playTime < Math.min(frames.until, track.at(-1)!.ts)
        )
          moving = true;
        const coords: [number, number] = [pose.lon, pose.lat];
        const props = { ...properties, angle: pose.track ?? 0 };
        const prev = previous.get(p.hex);
        const stamp = {
          lat: pose.lat,
          lon: pose.lon,
          angle: props.angle,
          active: props.active,
          name: props.name,
          icon: props.icon,
        };
        next.set(p.hex, stamp);
        const moved = !prev || prev.lon !== pose.lon || prev.lat !== pose.lat;
        const changed =
          moved ||
          prev.angle !== stamp.angle ||
          prev.active !== stamp.active ||
          prev.name !== stamp.name ||
          prev.icon !== stamp.icon;
        if (pad && p.hex === followed && (changed || centerOnFollow)) {
          centerOnFollow = false;
          map.easeTo({
            center: coords,
            duration: 0,
            offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
          });
        }
        if (!changed) return [];
        if (prev) {
          const attrs = [];
          if (prev.angle !== props.angle)
            attrs.push({ key: "angle", value: props.angle });
          if (prev.active !== props.active)
            attrs.push({ key: "active", value: props.active });
          if (prev.name !== props.name)
            attrs.push({ key: "name", value: props.name });
          if (prev.icon !== props.icon)
            attrs.push({ key: "icon", value: props.icon });
          update.push({
            id: p.hex,
            newGeometry: moved
              ? { type: "Point", coordinates: coords }
              : undefined,
            addOrUpdateProperties: attrs,
          });
          return [];
        }
        return [
          {
            type: "Feature" as const,
            id: p.hex,
            properties: props,
            geometry: { type: "Point" as const, coordinates: coords },
          },
        ];
      });
      const remove = [...previous.keys()].filter((id) => !next.has(id));
      previous = next;
      const again = () => {
        if (!stopped && moving) request = requestAnimationFrame(draw);
      };
      // Hold at most one frame in the map worker. Slow devices skip frames.
      if (add.length || remove.length || update.length) {
        const started = performance.now();
        pending = source("traffic")
          .updateData({ add, remove, update })
          .then(
            () => {
              const cost = performance.now() - started;
              interval = Math.min(
                100,
                Math.max(1000 / 30, 0.8 * interval + 0.2 * cost),
              );
            },
            () => {
              previous.clear();
            },
          )
          .finally(() => {
            pending = undefined;
            again();
          });
      } else again();
    };
    draw(performance.now());
    return () => {
      stopped = true;
      cancelAnimationFrame(request);
    };
  });
  const lines = new Lines();
  const trailTime = $derived(playback ? Math.floor(playback.cursor) : Infinity);
  const trailGaps = $derived(playback?.gaps);
  $effect(() => {
    if (!ready || !mapVisible || hidden) return;
    const features = paths.flatMap((path) =>
      lines.build(path, trailTime, trailGaps),
    );
    source("trails").setData({ type: "FeatureCollection", features });
  });
  $effect(() => {
    if (!ready) return;
    const c = new AbortController();
    if (heat)
      api<{ lat: number; lon: number; hits: number }[]>(
        "statistics/coverage" + range,
        c.signal,
      )
        .then((rows) => {
          if (!c.signal.aborted)
            source("coverage").setData({
              type: "FeatureCollection",
              features: rows.map((p) => ({
                type: "Feature",
                properties: { hits: p.hits },
                geometry: { type: "Point", coordinates: [p.lon, p.lat] },
              })),
            });
        })
        .catch(() => {
          if (!c.signal.aborted) error = "Coverage unavailable";
        });
    else
      source("coverage").setData({ type: "FeatureCollection", features: [] });
    return () => c.abort();
  });
  function padding() {
    const workspace = host.closest(".workspace")!;
    const layout = getComputedStyle(workspace);
    const topInset = Math.max(0, -host.offsetTop);
    const windowHeight = host.parentElement!.clientHeight;
    if (layout.display === "grid" || layout.getPropertyValue("--available")) {
      const height = windowHeight;
      const bottomInset = Math.max(0, host.clientHeight - height - topInset);
      const horizontal = height < 290;
      return {
        top: topInset + Math.min(60, height * 0.4),
        bottom: bottomInset + Math.min(horizontal ? 50 : 32, height * 0.33),
        left: 30,
        right: horizontal ? 30 : 78,
      };
    }
    return {
      top: topInset + 42,
      left: compact
        ? 50
        : (parseInt(getComputedStyle(host).getPropertyValue("--wide")) || 360) +
          55,
      right: 75,
      bottom: 80,
    };
  }
  export function fit(
    points: Point[] = [...planes, ...paths.flat(), ...overview],
  ) {
    if (!map) return;
    fitted = true;
    const good = points.filter(located);
    if (!good.length) {
      map.easeTo({ center, zoom });
      return;
    }
    const b = new LngLatBounds();
    good.forEach((p) => b.extend([p.lon, p.lat]));
    map.fitBounds(b, { maxZoom: 8.5, padding: padding(), duration: 0 });
  }
  export function move(key: string) {
    if (!map) return;
    if (key === "q") map.zoomOut();
    else if (key === "e") map.zoomIn();
    else
      map.panBy([
        key === "d" ? 100 : key === "a" ? -100 : 0,
        key === "s" ? 100 : key === "w" ? -100 : 0,
      ]);
  }
  $effect(() => {
    if (!mountedMap) return;
    const pts = planes.some(located) ? planes : overview;
    if (!fitted && pts.some(located)) untrack(() => fit(pts));
  });
  $effect(() => {
    if (!ready || !covered) return;
    // Recenter a selected flight when its card opens, preserving the zoom
    // and any manual pan when the user slides the card away.
    untrack(() => {
      const target = planes.find((a) => a.hex === selection.at(-1));
      if (!target || !located(target) || follow) return;
      const pad = padding();
      map.easeTo({
        center: [target.lon, target.lat],
        offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
        duration: 300,
      });
    });
  });
  onMount(() => {
    try {
      setWorkerUrl(worker);
      fitted = new URLSearchParams(location.search).has("camera");
      map = new GLMap({
        container: host,
        center,
        zoom,
        attributionControl: false,
        locale: { "ScaleControl.NauticalMiles": "NM" },
        maxPitch: 0,
      });
      map.on("error", (e) => console.warn("Map resource", e.error?.message));
      map.on("rotate", () => (bearing = map.getBearing()));
      map.on("style.load", setup);
      map.on("idle", () => {
        if (ready) loadingStyle = false;
      });
      map.on("resize", () => {
        const p = planes.find((a) => a.hex === selection.at(-1));
        if (p && located(p)) fit([p]);
      });
      map.on("dragstart", () => {
        follow = false;
        fitted = true;
      });
      map.on("zoomstart", (e) => {
        if (e.originalEvent) fitted = true;
      });
      map.on("click", (e) => {
        if (!ready) return;
        const { x, y } = e.point;
        const f = map.queryRenderedFeatures(
          [
            [x - 13, y - 13],
            [x + 13, y + 13],
          ],
          { layers: ["planes"] },
        )[0];
        const p = planes.find((a) => a.hex === f?.properties.hex);
        if (p) {
          pulse(e.originalEvent);
          select(p);
        }
      });
      map.on("mousemove", (e) => {
        if (ready)
          map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, {
            layers: ["planes"],
          }).length
            ? "pointer"
            : "";
      });
      mountedMap = map;
      return () => {
        map.remove();
      };
    } catch {
      failed = true;
    }
  });
</script>

<svelte:document onvisibilitychange={() => (hidden = document.hidden)} />
<div class="map" aria-busy={!failed && loadingStyle} bind:this={host}></div>
{#if failed}<p class="mapError">
    Map unavailable. Use the aircraft list or enable WebGL.
  </p>
{:else}
  {#if loadingStyle}
    <progress class="mapProgress" aria-label="Loading map"></progress>
  {/if}
  {#if error}<span class="mapError">{error}</span>{/if}
  <div class="map-key">
    {#if mountedMap && (showAltitude || showScale)}
      <MapGuide map={mountedMap} {metric} {showAltitude} {showScale} />
    {/if}
    <div class="map-credit" data-expired={creditExpired || undefined}>
      {#if raster}<span>Fallback map</span>{:else}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
          &copy; OpenMapTiles
        </a>
      {/if}
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        &copy; OpenStreetMap
      </a>
    </div>
  </div>
  <aside class="tools">
    <div class="stack">
      <button
        aria-label="Zoom in"
        data-tip="Zoom in"
        onclick={() => map.zoomIn()}
      >
        <Symbol name="add" />
      </button><button
        aria-label="Zoom out"
        data-tip="Zoom out"
        onclick={() => map.zoomOut()}
      >
        <Symbol name="remove" />
      </button>
    </div>
    <div class="stack">
      <button
        aria-label="Fit traffic"
        data-tip="Fit traffic"
        onclick={() => {
          follow = false;
          fit();
        }}
      >
        <Symbol name="my_location" />
      </button><button
        aria-label="Reset bearing"
        data-tip="Reset bearing"
        onclick={resetBearing}
      >
        <svg
          class="compass"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="9.3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          />
          <g transform={`rotate(${-bearing} 12 12)`}>
            <g bind:this={needle} style="transform-origin:12px 12px">
              <path d="M12 4.4 15.6 12H8.4Z" fill="#e14442" />
              <path d="M12 19.6 8.4 12H15.6Z" fill="currentColor" />
              <circle cx="12" cy="12" r="1.3" fill="var(--surface)" />
            </g>
          </g>
        </svg>
      </button>
      <Popover.Root bind:open={menu}>
        <Popover.Trigger
          aria-label="Map layers"
          data-tip="Map layers"
          class={{ active: menu }}
        >
          <Symbol name="layers" filled={menu} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            class="layers surface"
            aria-label="Map layers"
            side="left"
            align="center"
            sideOffset={10}
            collisionPadding={{
              top: phone ? 68 : 76,
              bottom: phone ? 88 : 8,
              left: 10,
              right: 10,
            }}
            trapFocus={false}
            onInteractOutside={(event) => {
              // The navigation handler closes this popup and opens the requested panel.
              if (
                event.target instanceof Element &&
                event.target.closest("header nav")
              )
                event.preventDefault();
            }}
          >
            <h3>Map style</h3>
            {#each styles as item}
              <button
                aria-pressed={style === item.id}
                onclick={() => {
                  base = item.id;
                  menu = false;
                }}
              >
                <svg class="map-swatch" aria-hidden="true" viewBox="0 0 44 32">
                  <rect width="44" height="32" fill={item.land} />
                  <path
                    d="M0 27Q13 13 18 17T35 5L44 0V32H0Z"
                    fill={item.water}
                  />
                  <path
                    d="M0 12L28 0M9 0L18 18M21 0L33 12M0 22L28 9"
                    stroke={item.road}
                    stroke-width="1.8"
                  />
                </svg>
                {item.name}
                {#if style === item.id}<Symbol name="check" size={18} />{/if}
              </button>
            {/each}
            <Toggle
              label="Match theme"
              bind:checked={
                () => base === "auto",
                (match) => (base = match ? "auto" : style)
              }
            />
            <Toggle label="Flight labels" bind:checked={labels} />
            {#if range}<button onclick={() => (range = "")}>
                Use all-time coverage
              </button>{/if}
            <Toggle
              label={range ? "Selected period coverage" : "All-time coverage"}
              bind:checked={heat}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  </aside>
{/if}
