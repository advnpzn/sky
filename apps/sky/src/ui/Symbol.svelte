<script module lang="ts">
  // Centerlines on a 24-unit grid. Filled paths are used for active tabs
  // and the symbols whose outlines have a distinct selected state.
  const paths = {
    calendar:
      "M7 3v4m10-4v4M3 10h18M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z M7 14h1m4 0h1m4 0h.1M7 17h1m4 0h1",
    add: "M12 4v16M4 12h16",
    remove: "M4 12h16",
    arrow_back: "M15.5 3.5 7 12l8.5 8.5",
    arrow_forward: "M3 12h17m-7-7 7 7-7 7",
    chevron_left: "M15 5.5 8.5 12l6.5 6.5",
    chevron_right: "m9 5.5 6.5 6.5L9 18.5",
    check: "m4 12 5.2 5.5L20 5.7",
    close: "m5 5 14 14M19 5 5 19",
    expand_circle_down: "m5.5 9 6.5 6.5L18.5 9",
    radar:
      "M18.2 6A8.6 8.6 0 1 1 12 3.4M15.3 8.8A4.65 4.65 0 1 1 12 7.35M12 12 20.8 3.2M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2",
    history: "M2 4v5h5M2.4 8.8a9.5 9.5 0 1 1 .3 7.1M12 6.5V12l4.2 2.5",
    bar_chart:
      "M3 20v-8q0-1 1-1h1.5q1 0 1 1v8ZM10.25 20V4q0-1 1-1h1.5q1 0 1 1v16ZM17.5 20V9q0-1 1-1H20q1 0 1 1v11Z",
    flight:
      "M10.35 9.3V4.8C10.35 2.8 11.3 1 12 1s1.65 1.8 1.65 3.8v4.5l8.25 5.25v2.1l-8.25-2.85v5l2.65 2.1v1.45L12 21.25l-4.3 1.1V20.9l2.65-2.1v-5L2.1 16.65v-2.1Z",
    flight_takeoff:
      "M2.5 21h19M3.5 10.5 7.6 12l3.1-1.3L5 5l2.1-.9 8.1 4.6 4-1.6c3-.95 4.1 1.5 1.5 2.9L6 16.35 2 11Z",
    speed:
      "M4.8 18.7a9.6 9.6 0 1 1 14.4 0M6.3 8.3l1 1M12 6v1.5m6.6 5.1H20M4 12.6h1.4M12 14l5-6M12 12.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3",
    altitude:
      "m2.3 18.8 6.5-11 3.1 5.1 4.8-8 5.2 13.9Zm9.6-5.9-3.6 5.9m5.7-9.4 2.3 1.8 2.2-1.8",
    cell_tower:
      "M12 21V10m0 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 1 0 0 3m-4-6a6 6 0 0 0 0 9m8-9a6 6 0 0 1 0 9M5 1.7a9.6 9.6 0 0 0 0 13.6M19 1.7a9.6 9.6 0 0 1 0 13.6",
    center_focus_strong:
      "M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3m5-4a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
    dark_mode: "M10 2.7a9.45 9.45 0 1 0 11.25 11.5A8.3 8.3 0 0 1 10 2.7Z",
    light_mode:
      "M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0ZM12 1v2.5M12 20.5V23M1 12h2.5M20.5 12H23M4.2 4.2l1.75 1.75m12.1 12.1 1.75 1.75m0-15.6-1.75 1.75M5.95 18.05 4.2 19.8",
    fullscreen: "M3 9V3h6M15 3h6v6M3 15v6h6m6 0h6v-6",
    layers:
      "M2 7.4 12 2l10 5.4-10 5.3Zm0 4.7 10 5.3 10-5.3M2 16.8l10 5.3 10-5.3",
    left_panel_open:
      "M5.5 3.5h13q3 0 3 3v11q0 3-3 3h-13q-3 0-3-3v-11q0-3 3-3ZM9 4v16M5 8h1.5M5 11h1.5",
    location_off:
      "M8 4.6a7 7 0 0 1 10.7 7.8M5.1 8C4.3 13 8 17.5 12 21l3-3.3M3 3l18 18",
    my_location: "m2.6 11.1 18-8-7.8 18-2.05-8Z",
    pause: "M6 4.5h3v15H6Zm9 0h3v15h-3Z",
    play_arrow: "M6.4 4.6Q6.4 3 8 3.8L20 11q1.5 1 0 2L8 20.2q-1.6.8-1.6-.8Z",
    search: "M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M15 15l6 6",
    settings:
      "M10 2h4l.7 2.5 2 .9 2.3-1.2L21.8 7l-1.2 2.3.9 2 1.1.3v1.2l-1.1.3-.9 2 1.2 2.1-2.8 2.7-2.3-1.2-2 .9L14 22h-4l-.7-2.4-2-.9L5 19.9l-2.8-2.7 1.2-2.1-.9-2-1.1-.3v-1.2l1.1-.3.9-2L2.2 7 5 4.2l2.3 1.2 2-.9ZM8.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0",
    share:
      "M8 9H6q-2.5 0-2.5 2.5v8Q3.5 22 6 22h12q2.5 0 2.5-2.5v-8Q20.5 9 18 9h-2m-4 5V1.8M8 5.8l4-4 4 4",
    star: "m12 2.2 3 6.3 7 1-5.1 4.9 1.3 7-6.2-3.35-6.2 3.35 1.3-7L2 9.5l7-1Z",
    table_rows:
      "M5 3.5h14q2.5 0 2.5 2.5v12q0 2.5-2.5 2.5H5q-2.5 0-2.5-2.5V6q0-2.5 2.5-2.5ZM3 9h18M3 14.5h18M9 4v16",
    tune: "M2 5h9m4 0h7M2 12h4m4 0h12M2 19h12m4 0h4M11 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    up_down: "m7 9 5-5 5 5m-10 6 5 5 5-5",
  };
  const solid = new Set([
    "bar_chart",
    "flight",
    "star",
    "play_arrow",
    "pause",
    "my_location",
  ]);
</script>

<script lang="ts">
  let {
    name,
    filled = false,
    size = 22,
    style = "",
  }: {
    name: keyof typeof paths;
    filled?: boolean;
    size?: number;
    style?: string;
  } = $props();
</script>

<span
  class="symbol"
  aria-hidden="true"
  style:width={size + "px"}
  style:height={size + "px"}
  {style}
>
  <svg
    viewBox="0 0 24 24"
    fill={filled && solid.has(name) ? "currentColor" : "none"}
    stroke="currentColor"
    stroke-width={filled && !solid.has(name) ? 2.2 : 1.75}
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <path d={paths[name]} />
  </svg>
</span>
