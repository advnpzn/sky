<script lang="ts">
  import Shortcuts from "./ui/Shortcuts.svelte";
  import type { Comparison } from "./flight";
  import { Trail, upper } from "./trails";
  import WindowList from "./WindowList.svelte";
  import {
    display,
    altitude as alt,
    speed,
    clock,
    local,
    epoch,
    dateLabel,
  } from "./display.svelte";
  import { sliding } from "./ui/slide";
  import Segmented from "./ui/Segmented.svelte";
  import githubMark from "./ui/github.svg";
  import Choice from "./ui/Choice.svelte";
  import DateControl from "./ui/DateControl.svelte";
  import Toggle from "./ui/Toggle.svelte";
  import Slider from "./ui/Slider.svelte";
  import Tip from "./ui/Tip.svelte";

  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { dragSheet, type SheetPosition } from "./ui/sheet";
  import {
    feedback,
    hasHaptics,
    nativeSwitch,
    tapFeedback,
  } from "./ui/haptics.svelte";
  import { get, set } from "idb-keyval";
  import { Dialog } from "bits-ui";
  import Symbol from "./ui/Symbol.svelte";
  import {
    type Flight,
    type Frame,
    type Aircraft,
    type Page,
    type Point,
    api,
    now,
    json,
    normalize,
    fmt,
    located,
    matches,
    fullTrack,
    replayAt,
  } from "./data";
  import { at, groupTracks, type Clock, type Replay } from "./motion";
  import { unpack, type Packed } from "./replay/transfer";
  import { createSeek } from "./replay";
  import Playback from "./playback.worker?worker";
  import type SkyMap from "./Map.svelte";
  import AircraftImage from "./AircraftImage.svelte";
  import AircraftTile from "./AircraftTile.svelte";
  import { country } from "./country";

  let firstFrame = (
    window as Window & { skyFirstFrame?: Promise<Frame | undefined> }
  ).skyFirstFrame;
  delete (window as Window & { skyFirstFrame?: Promise<Frame | undefined> })
    .skyFirstFrame;
  let beginMap: (() => void) | undefined;
  // On desktop give the list its first paint while the data is already arriving.
  // Never block map startup on a slow or unavailable decoder.
  const deferMap =
    firstFrame && innerWidth >= 760 && !location.search.includes("kiosk");
  const mapModule =
    "WebGL2RenderingContext" in window
      ? deferMap
        ? new Promise<void>((resolve) => {
            beginMap = resolve;
            setTimeout(resolve, 350);
          }).then(() => import("./Map.svelte"))
        : import("./Map.svelte")
      : undefined;
  const tabs = [
    { name: "Live", icon: "radar" },
    { name: "History", icon: "history" },
    { name: "Aircraft", icon: "flight" },
    { name: "Statistics", icon: "bar_chart" },
  ] as const;
  const params = new URLSearchParams(location.search);
  const camera = params.get("camera")?.split(",").map(Number);
  const fixedView =
    camera?.length === 3 &&
    camera.every(Number.isFinite) &&
    Math.abs(camera[0]) <= 180 &&
    Math.abs(camera[1]) < 86 &&
    camera[2] >= 0 &&
    camera[2] <= 22
      ? camera
      : undefined;
  const initial = params.get("icao")?.toLowerCase().split(",") || [];
  const pref = (k: string, d: string) => localStorage.getItem("sky." + k) ?? d;
  let config = $state({
    name: "Sky",
    photos: false,
    routes: false,
    center: [78.8, 12.1] as [number, number],
    zoom: 6.6,
  });
  let tab = $state(0),
    theme = $state(pref("theme", "system")),
    systemDark = $state(matchMedia("(prefers-color-scheme: dark)").matches),
    dark = $derived(theme === "system" ? systemDark : theme === "dark");
  const accent = $derived(dark ? "#66b0ff" : "#0064d2");
  let metric = $state(pref("units", "ft") === "m"),
    labels = $state(
      params.has("enableLabels") || pref("labels", "yes") === "yes",
    ),
    base = $state(pref("base", "auto")),
    scale = $state(+pref("scale", "1")),
    showAltitude = $state(pref("showAltitude", "yes") === "yes"),
    showScale = $state(pref("showScale", "yes") === "yes"),
    reduceGlass = $state(pref("reduceGlass", "no") === "yes"),
    external = $state(pref("external", "yes") === "yes");
  const phone = new MediaQuery(
    "(width < 560px), (width < 760px) and (height > 520px)",
  );
  const initiallyCompact = params.has("hideSideBar") || params.has("kiosk");
  let compact = $state(initiallyCompact),
    sideHidden = $derived(compact && !phone.current),
    sheet = $state<SheetPosition>(
      initial.length && !initiallyCompact ? "peek" : "hidden",
    ),
    expanded = $derived(sheet === "full"),
    filters = $state(false),
    settings = $state(false),
    layersOpen = $state(false),
    savedOnly = $state(false),
    table = $state(false);
  let saved = $state<string[]>([]),
    selection = $state(initial),
    multi = $state(initial.length > 1),
    follow = $state(false),
    isolate = $state(initial.length > 0 && !params.has("noIsolation")),
    allTracks = $state(params.has("allTracks"));
  let search = $state<HTMLInputElement>(),
    query = $state(
      params.get("reg") ||
        params.get("filterCallSign") ||
        params.get("filterType") ||
        "",
    ),
    minimum = $state<number | undefined>(
      params.has("filterAltMin")
        ? Number(params.get("filterAltMin"))
        : undefined,
    ),
    maximum = $state<number | undefined>(
      params.has("filterAltMax")
        ? Number(params.get("filterAltMax"))
        : undefined,
    );
  let military = $state(params.has("mil")),
    source = $state(""),
    squawk = $state(""),
    toast = $state(""),
    notice: ReturnType<typeof setTimeout>;

  import { watch, arrivals, watched } from "./watch.svelte";
  $effect(() => localStorage.setItem("sky.watch", JSON.stringify(watch)));
  function checkWatch(frame: Aircraft[]) {
    for (const msg of arrivals(frame, saved, now())) notify(msg);
  }
  let live = $state.raw<Aircraft[]>([]),
    lastUpdate = $state(0),
    wall = $state(Date.now() / 1000),
    connected = $state(false),
    archive = $state("starting"),
    recent = $state.raw<Flight[]>([]),
    overview = $state.raw<Point[]>([]);
  let status = $derived(
    !lastUpdate && !connected
      ? "Connecting"
      : !connected
        ? "Disconnected"
        : wall - lastUpdate > 12
          ? "Delayed"
          : "Connected",
  );
  let list = $state.raw<Flight[]>([]),
    profile = $state<Flight>(),
    more = $state(false),
    loading = $state(false),
    failure = $state(false);
  let start = $state(0),
    end = $state(0),
    session = $state<Flight>(),
    historyPoints = $state.raw<Point[]>([]),
    buffer = $state.raw<Aircraft[]>([]),
    seek = $state.raw<((ts: number) => Aircraft[]) | undefined>(),
    playhead = $state(0),
    cursor = $derived(Math.floor(playhead)),
    readout = $state<number>(),
    playing = $state(false),
    scrubbing = $state(false),
    playbackClock = $state.raw<Clock>(),
    seekVersion = $state(0),
    rate = $state(5),
    loadingTrack = $state(false),
    playError = $state(false);
  let bounds = $state(""),
    calendar = $state(false),
    comparing = $state(false);
  let picks = $state.raw<number[]>([]),
    comparison = $state.raw<Comparison[]>([]);
  const comparingFlights = $derived(comparison.length > 0);
  const aligned = $derived.by(() => {
    if (!comparison.length) return [];
    const origin = comparison[0].flight.first;
    return comparison
      .flatMap(({ flight, points }) =>
        points.map((p) => ({
          ...p,
          ts: origin + p.ts - flight.first,
          hex: flight.hex + "-" + flight.id,
          flight: flight.flight || flight.hex,
          session: flight.id,
        })),
      )
      .sort((a, b) => a.ts - b.ts);
  });
  let gaps = $state<{ start: number; end: number }[]>([]);
  const stamps = $derived([
    ...(session?.events?.map((e) => ({ ts: e.ts, title: e.kind })) ?? []),
    ...gaps.flatMap((g) => [
      { ts: g.start, title: "Recording gap" },
      { ts: g.end, title: "Reception resumed" },
    ]),
  ]);
  let minTime = $derived(session?.first || start),
    maxTime = $derived(session?.last || end || Math.floor(wall));
  let map = $state<ReturnType<typeof SkyMap>>(),
    trails = $state.raw<Record<string, Trail>>({}),
    metadata = $state.raw<Record<string, Flight>>({});
  let current = $derived.by(() => {
    if (tab === 1) {
      if (comparingFlights) return replayAt(aligned, cursor);
      if (session) {
        const p = historyPoints[upper(historyPoints, cursor) - 1];
        return p && cursor - p.ts <= 60 ? [{ ...session, ...p }] : [];
      }
      if (!cursor) return [];
      return seek ? seek(cursor) : replayAt(buffer, cursor);
    }
    if (tab !== 0 && tab !== 3) return [];
    return live.map((a) => {
      const m = metadata[a.hex];
      if (!m) return a;
      return {
        ...a,
        operator: a.operator ?? m?.operator,
        reg: a.reg ?? m?.reg,
        type: a.type ?? m?.type,
        model: a.model ?? m?.model,
        military: a.military ?? m?.military,
      };
    });
  });
  let visible = $derived(
    tab !== 0
      ? current.filter((a) => !isolate || selection.includes(a.hex))
      : current.filter(
          (a) =>
            matches(a, query) &&
            (!savedOnly || watched(a, saved)) &&
            (!military || a.military) &&
            (!source || a.source?.split("_")[0] === source) &&
            (!squawk || a.squawk === squawk) &&
            (minimum == null || Number(a.alt) >= minimum) &&
            (maximum == null || Number(a.alt) <= maximum) &&
            (!isolate || selection.includes(a.hex)),
        ),
  );
  let selected = $derived(current.find((a) => a.hex === selection.at(-1)));

  const replayTracks = $derived(
    session
      ? new Map([[session.hex, historyPoints]])
      : groupTracks(comparingFlights ? aligned : buffer),
  );

  const playback = $derived<Replay | undefined>(
    tab === 1 && cursor
      ? {
          tracks: replayTracks,
          cursor: playhead,
          until: maxTime,
          clock: playbackClock,
          gaps,
        }
      : undefined,
  );
  let paths = $derived.by(() => {
    if (tab === 1) {
      return [...replayTracks]
        .filter(([hex]) => !isolate || selection.includes(hex))
        .map(([, track]) => track);
    }
    return visible
      .filter((a) => allTracks || selection.includes(a.hex))
      .map((a) => trails[a.hex]?.read() || []);
  });
  function pastPoints(hex: string, time: number) {
    const track = replayTracks.get(hex) ?? [];
    return track.slice(0, upper(track, time));
  }
  function notify(msg: string) {
    toast = msg;
    clearTimeout(notice);
    notice = setTimeout(() => (toast = ""), 3500);
  }
  function toggleSaved(code: string) {
    saved = saved.includes(code)
      ? saved.filter((c) => c !== code)
      : [...saved, code];
    set("favorites", saved.slice()).catch(() =>
      notify("Unable to save favourites"),
    );
  }
  function clearSelection() {
    selection = [];
    follow = false;
    isolate = false;
  }
  function resetFilters() {
    minimum = maximum = undefined;
    source = squawk = query = "";
    military = savedOnly = isolate = false;
  }
  let sessionRequest: AbortController | undefined;
  function navigate(t: number, push = true) {
    sessionRequest?.abort();
    gapsController?.abort();
    trailController?.abort();
    worker?.terminate();
    worker = undefined;
    windows.clear();
    fetching = -1;
    gaps = [];
    session = undefined;
    if (comparison.length) {
      start = end = 0;
    }
    comparison = [];
    comparing = false;
    picks = [];
    calendar = false;
    if (t !== 1) bounds = "";
    requested = -1;
    rangeFitted = false;
    playhead = 0;
    playing = scrubbing = false;
    buffer = [];
    seek = undefined;
    historyPoints = [];
    profile = undefined;
    playError = false;
    loadingTrack = false;
    clearSelection();
    filters = false;
    // A direct Live request from Layers should reveal the list too.
    sheet = t === 0 && !layersOpen ? "hidden" : "full";
    layersOpen = false;
    compact = false;
    table = false;
    if (scroller) scroller.scrollTop = 0;
    tab = t;
    resetFilters();
    if (push)
      history.pushState(null, "", "?view=" + tabs[t].name.toLowerCase());
  }
  async function openProfile(code: string, push = true) {
    if (!/^~?[a-f0-9]{6}$/i.test(code)) return;
    navigate(2, push);
    history.replaceState(null, "", "?aircraft=" + code);
    try {
      const ctl = (sessionRequest = new AbortController());
      const p = await api<Flight>(
        "aircraft/" + encodeURIComponent(code),
        ctl.signal,
      );
      if (!ctl.signal.aborted && tab === 2) profile = p;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      notify("No sightings for this aircraft yet");
    }
  }
  function select(a: Aircraft) {
    if (comparingFlights) {
      notify(a.flight || a.hex);
      return;
    }
    if (tab === 3) navigate(0, false);
    if (tab === 2) {
      openProfile(a.hex);
      return;
    }
    if (multi && selection.includes(a.hex)) {
      selection = selection.filter((c) => c !== a.hex);
      return;
    }
    selection = multi ? [...selection, a.hex] : [a.hex];
    compact = table = filters = false;
    sheet = "peek";
    if (located(a)) map?.fit([a]);
    if (tab === 0)
      history.pushState(
        null,
        "",
        "?icao=" + selection.join(",") + "&noIsolation",
      );
  }
  function close() {
    if (tab === 1 && session) {
      navigate(1);
      return;
    }
    if (tab === 2 && profile) {
      navigate(2);
      return;
    }
    clearSelection();
    if (tab === 0) history.replaceState(null, "", location.pathname);
  }
  async function share() {
    const state = session
      ? "session=" + session.id + "&at=" + cursor
      : cursor
        ? "at=" + cursor
        : profile
          ? "aircraft=" + profile.hex
          : "icao=" + selection.join(",");
    const link = new URLSearchParams(state);
    if (comparingFlights)
      link.set("compare", comparison.map((c) => c.flight.id).join(","));
    if (cursor && !session && !comparingFlights) {
      link.set("from", String(start));
      link.set("until", String(end));
      if (selection.length) link.set("selected", selection.join(","));
      if (bounds) link.set("bounds", bounds);
      if (query) link.set("q", query);
    }
    if (isolate) link.set("isolate", "1");
    else if (!cursor) link.set("noIsolation", "1");
    const view = map?.view();
    if (view) link.set("camera", view.join(","));
    try {
      await navigator.clipboard.writeText(
        location.origin + location.pathname + "?" + link,
      );
      notify("Link copied");
    } catch {
      notify("Clipboard unavailable");
    }
  }
  async function compare(ids: number[], at?: number, push = true) {
    const unique = [
      ...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
    ].slice(0, 3);
    if (unique.length < 2) return;
    navigate(1, push);
    const ctl = (sessionRequest = new AbortController());
    loadingTrack = true;
    sheet = "peek";
    try {
      const result = await Promise.all(
        unique.map(async (id) => ({
          flight: await api<Flight>("flights/" + id, ctl.signal),
          points: await fullTrack(id, ctl.signal),
        })),
      );
      if (ctl.signal.aborted) return;
      if (result.some((c) => !c.points.some(located))) throw Error();
      comparison = result;
      start = result[0].flight.first;
      end =
        start + Math.max(...result.map((c) => c.flight.last - c.flight.first));
      playhead = Math.min(end, Math.max(start, at || start));
      if (push)
        history.replaceState(
          null,
          "",
          "?compare=" + unique.join(",") + "&at=" + cursor,
        );
      if (!fixedView || push) map?.fit(aligned);
    } catch {
      if (!ctl.signal.aborted)
        notify("Comparison requires recorded positions for every flight");
    } finally {
      if (!ctl.signal.aborted) loadingTrack = false;
    }
  }
  async function openFlight(
    f: Flight,
    at?: number,
    push = true,
    complete = false,
  ) {
    navigate(1, push);
    session = f;
    playhead = at ? Math.min(Math.max(at, f.first), f.last) : f.last;
    if (push)
      history.replaceState(null, "", "?session=" + f.id + "&at=" + cursor);
    loadingTrack = true;
    sheet = "peek";
    const c = (sessionRequest = new AbortController());
    try {
      const [points, details] = await Promise.all([
        fullTrack(f.id, c.signal),
        complete ? f : api<Flight>("flights/" + f.id, c.signal),
      ]);
      if (c.signal.aborted) return;
      if (f.last > f.first)
        api<{ gaps: typeof gaps }>(
          "history/availability?start=" + f.first + "&end=" + f.last,
          c.signal,
        )
          .then((r) => {
            if (!c.signal.aborted) gaps = r.gaps ?? [];
          })
          .catch(() => {});
      session = details;
      historyPoints = points;
      selection = [f.hex];
      if (!fixedView || push) map?.fit(points);
    } catch {
      if (!c.signal.aborted) playError = true;
    } finally {
      if (!c.signal.aborted) loadingTrack = false;
    }
  }
  function playRange(at?: number) {
    if (!start) start = Math.max(1, (at || end || now()) - 3600);
    if (!end) end = (at || now()) + 60;
    if (!(maxTime > minTime)) {
      notify("Choose an end after the start");
      return;
    }
    seekTo(at || minTime);
    sheet = "peek";
    playing = !at;
  }
  async function skip() {
    const t = comparingFlights
      ? aligned[upper(aligned, cursor)]?.ts
      : session
        ? historyPoints[upper(historyPoints, cursor)]?.ts
        : (
            await api<{ ts?: number }>("history/next?after=" + cursor).catch(
              () => ({ ts: undefined }),
            )
          ).ts;
    if (t && t <= maxTime) seekTo(t);
    else notify("No later observations in range");
  }
  function play() {
    if (playing && playbackClock)
      playhead = Math.min(maxTime, at(playbackClock, performance.now()));
    else if (cursor >= maxTime) playhead = minTime;
    playing = !playing;
  }
  function route() {
    const p = new URLSearchParams(location.search);
    const id = Number(p.get("session")),
      at = Math.floor(Number(p.get("at")));
    if (
      p.has("at") &&
      (!Number.isSafeInteger(at) || at < 0 || at > 4102444800)
    ) {
      notify("Invalid replay time");
      return;
    }
    if (p.has("compare")) {
      void compare(p.get("compare")!.split(",").map(Number), at, false);
    } else if (id) {
      navigate(1, false);
      const ctl = (sessionRequest = new AbortController());
      loadingTrack = true;
      api<Flight>("flights/" + id, ctl.signal)
        .then((f) => {
          if (!ctl.signal.aborted) return openFlight(f, at, false, true);
        })
        .catch(() => {
          if (!ctl.signal.aborted) {
            loadingTrack = false;
            notify("Recording unavailable");
          }
        });
    } else if (p.has("aircraft")) openProfile(p.get("aircraft")!, false);
    else if (at) {
      navigate(1, false);
      const from = Number(p.get("from")),
        until = Number(p.get("until"));
      start = from > 0 && from <= at ? Math.floor(from) : 0;
      end = until >= at && until <= 4102444800 ? Math.floor(until) : 0;
      query = (p.get("q") ?? "").slice(0, 64);
      bounds = p.get("bounds") ?? "";
      selection = (p.get("selected") ?? "")
        .split(",")
        .filter((k) => /^~?[a-f0-9]{6}$/i.test(k));
      isolate = selection.length > 0 && p.has("isolate");
      playRange(at);
    } else if (p.has("view"))
      navigate(
        Math.max(
          0,
          tabs.findIndex((t) => t.name.toLowerCase() === p.get("view")),
        ),
        false,
      );
    else if (!p.has("icao") && !p.toString()) {
      if (tab !== 0 || selection.length) navigate(0, false);
    } else if (p.has("icao")) {
      if (tab !== 0) navigate(0, false);
      selection = p.get("icao")!.toLowerCase().split(",");
      isolate = !p.has("noIsolation");
      if (!compact) sheet = "peek";
    }
  }
  const openingSession = $derived(!cursor && loadingTrack);
  let pageController: AbortController;
  async function loadPage(append = false) {
    pageController?.abort();
    const ctl = (pageController = new AbortController());
    failure = false;
    loading = true;
    if (!append) list = [];
    const path =
      tab === 1
        ? "flights"
        : profile
          ? "aircraft/" + profile.hex + "/sessions"
          : "aircraft";
    const ps = new URLSearchParams({ q: query, limit: "50" });
    if (tab === 1 && bounds) ps.set("bounds", bounds);
    if (tab === 1 && start) ps.set("start", String(minTime));
    if (tab === 1 && end) ps.set("end", String(maxTime));
    if (append && list.length) ps.set("before", String(list.at(-1)!.id));
    try {
      const r = await api<Page<Flight>>(path + "?" + ps, ctl.signal);
      if (!ctl.signal.aborted) {
        list = [...list, ...r.items];
        more = r.more;
      }
    } catch {
      if (!ctl.signal.aborted) failure = true;
    } finally {
      if (!ctl.signal.aborted) loading = false;
    }
  }
  $effect(() => {
    if (
      (tab !== 1 && tab !== 2) ||
      session ||
      comparingFlights ||
      (tab === 1 && openingSession)
    )
      return;
    void bounds;
    void query;
    void start;
    void end;
    void profile;
    const timer = setTimeout(() => loadPage(), 160);
    return () => {
      clearTimeout(timer);
      pageController?.abort();
    };
  });
  $effect(() => {
    if (tab !== 1 || session || comparingFlights || !cursor) return;
    const chunk = Math.floor(cursor / 600) * 600;
    untrack(() => {
      if (chunk !== requested) requestChunk(chunk);
    });
  });
  type WindowData = {
    key: number;
    points: Aircraft[];
    error?: boolean;
    index?: import("./replay").ReplayIndex;
  };
  let worker: Worker | undefined,
    requested = -1,
    fetching = -1,
    gapsController: AbortController | undefined;
  const windows = new Map<number, WindowData>();
  function useWindow(data: WindowData) {
    loadingTrack = false;
    playError = !!data.error;
    const points = data.points || [];
    buffer = points;
    seek = undefined;
    if (data.index)
      createSeek(points, data.index)
        .then((reader) => {
          if (buffer === points) seek = reader;
        })
        .catch(() => {});
    if (
      !data.error &&
      !fixedView &&
      !selection.length &&
      points.some(located) &&
      !rangeFitted
    ) {
      map?.fit(points);
      rangeFitted = !!map;
    }
  }
  let rangeFitted = false;
  function fetchWindow(chunk: number) {
    if (fetching === chunk) return;
    if (!worker) {
      worker = new Playback();
      worker.onmessage = ({
        data,
      }: {
        data: WindowData & { packed?: Packed };
      }) => {
        if (data.packed) {
          data.points = unpack(data.packed);
          delete data.packed;
        }
        fetching = -1;
        if (!data.error) {
          windows.set(data.key, data);
          for (const key of windows.keys())
            if (Math.abs(key - requested) > 600) windows.delete(key);
          // Avoid retaining multiple unusually dense windows.
          if (data.points.length > 100000)
            for (const key of windows.keys())
              if (key !== data.key) windows.delete(key);
        }
        if (data.key === requested) useWindow(data);
      };
      worker.onerror = () => {
        worker?.terminate();
        worker = undefined;
        fetching = -1;
        if (loadingTrack) {
          loadingTrack = false;
          playError = true;
        }
      };
    }
    fetching = chunk;
    worker.postMessage({
      key: chunk,
      start: Math.max(0, chunk - 60),
      end: chunk + 660,
    });
  }
  function requestChunk(chunk: number) {
    requested = chunk;
    gapsController?.abort();
    const ctl = (gapsController = new AbortController());
    gaps = [];
    api<{ gaps: typeof gaps }>(
      "history/availability?start=" +
        Math.max(0, chunk - 60) +
        "&end=" +
        (chunk + 660),
      ctl.signal,
    )
      .then((r) => {
        if (!ctl.signal.aborted) gaps = r.gaps;
      })
      .catch(() => {});
    loadingTrack = true;
    playError = false;
    const cached = windows.get(chunk);
    if (cached && chunk + 660 < now()) useWindow(cached);
    else fetchWindow(chunk);
  }
  $effect(() => {
    if (
      tab !== 1 ||
      session ||
      comparingFlights ||
      !playing ||
      loadingTrack ||
      !cursor ||
      playError
    )
      return;
    const next = (Math.floor(cursor / 600) + 1) * 600;
    if (
      next < maxTime &&
      next + 660 < now() &&
      next - cursor <= Math.max(15, rate * 4) &&
      !windows.has(next)
    )
      fetchWindow(next);
  });
  function seekTo(time: number) {
    playhead = time;
    seekVersion++;
  }
  $effect(() => {
    void seekVersion;
    if (!playing || scrubbing || loadingTrack || playError) {
      playbackClock = undefined;
      return;
    }
    const clock = {
      time: untrack(() => playhead),
      start: performance.now(),
      rate,
    };
    playbackClock = clock;
    // The map samples this clock directly. Bound list and trail work to
    // four updates per second even at the fastest playback rate.
    const timer = setInterval(() => {
      playhead = Math.min(maxTime, at(clock, performance.now()));
      if (cursor >= maxTime) playing = false;
    }, 250);
    return () => clearInterval(timer);
  });
  // Keep fractional clock text independent of map, list and archive updates.
  $effect(() => {
    const timer = playbackClock;
    if (!timer || display.timeDigits < 1) {
      readout = undefined;
      return;
    }
    const update = () => {
      readout = Math.min(maxTime, at(timer, performance.now()));
    };
    update();
    const id = setInterval(update, 50);
    return () => clearInterval(id);
  });
  $effect(() => {
    for (const [key, value] of Object.entries({
      ...display,
      hour12: display.hour12 ? "yes" : "no",
      theme,
      base,
      units: metric ? "m" : "ft",
      labels: labels ? "yes" : "no",
      scale: String(scale),
      external: external ? "yes" : "no",
      showAltitude: showAltitude ? "yes" : "no",
      showScale: showScale ? "yes" : "no",
      reduceGlass: reduceGlass ? "yes" : "no",
      haptics: feedback.enabled ? "yes" : "no",
    }))
      localStorage.setItem("sky." + key, String(value));
  });
  $effect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.classList.toggle("opaque", reduceGlass);
    root.style.setProperty("--accent", accent);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        getComputedStyle(document.body).backgroundColor,
      );
  });
  let archiveRequest: AbortController | undefined;
  async function refreshArchive() {
    if (archiveRequest || document.hidden || !(tab === 0 || settings)) return;
    const ctl = (archiveRequest = new AbortController());
    try {
      const [health, flights] = await Promise.all([
        api<{ state: string }>("health", ctl.signal),
        api<Page<Flight>>("flights?limit=30", ctl.signal),
      ]);
      archive = health.state;
      recent = flights.items;
      const m: Record<string, Flight> = {};
      for (const f of recent) m[f.hex] ??= f;
      metadata = m;
      if (
        tab === 0 &&
        connected &&
        !fixedView &&
        !overview.length &&
        !live.some(located)
      ) {
        const f = recent.find((f) => f.positions);
        if (f)
          overview = (
            await api<Page<Point>>(
              "flights/" + f.id + "/track?after=0",
              ctl.signal,
            )
          ).items;
      }
    } catch {
      if (!ctl.signal.aborted) archive = "offline";
    } finally {
      if (archiveRequest === ctl) archiveRequest = undefined;
    }
  }
  function updateTrail(frame: Aircraft[]) {
    const next: Record<string, Trail> = {};
    for (const a of frame) {
      const path = trails[a.hex] ?? new Trail();
      path.append(a);
      next[a.hex] = path;
    }
    trails = next;
  }
  let trailController: AbortController | undefined;
  const trailId = $derived(
    tab === 0 ? metadata[selection.at(-1) ?? ""]?.id : undefined,
  );
  $effect(() => {
    if (!trailId) return;
    const f = untrack(() => metadata[selection.at(-1)!]);
    if (!f.positions || now() - f.last > 900) return;
    const ctl = (trailController = new AbortController());
    fullTrack(f.id, ctl.signal)
      .then((points) => {
        if (ctl.signal.aborted) return;
        const trail = new Trail();
        for (const p of points.slice(-600))
          trail.append({ ...p, session: undefined });
        for (const p of trails[f.hex]?.read() ?? [])
          if (p.ts > f.last) trail.append(p);
        trails = { ...trails, [f.hex]: trail };
      })
      .catch(() => {});
    return () => ctl.abort();
  });
  let wake: (() => void) | undefined;
  const wantsLive = $derived(
    tab === 0 || tab === 3 || settings || watch.enabled,
  );
  $effect(() => {
    const liveView = wantsLive,
      archiveView = tab === 0 || settings;
    untrack(() => {
      if (!archiveView) {
        archiveRequest?.abort();
        archiveRequest = undefined;
      }
      if (liveView) wake?.();
    });
  });
  onMount(() => {
    get<string[]>("favorites")
      .then((v) => (saved = v || []))
      .catch(() => {});
    const workspace = document.querySelector(".workspace")!;
    const observeDrag = new MutationObserver(
      () => (draggingSheet = workspace.hasAttribute("data-dragging")),
    );
    observeDrag.observe(workspace, {
      attributes: true,
      attributeFilter: ["data-dragging"],
    });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    function changed() {
      systemDark = mq.matches;
    }
    mq.addEventListener("change", changed);
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      interval = 1000,
      busy = false;
    json<typeof config>("./sky-config.json")
      .then((c) => (config = { ...config, ...c }))
      .catch(() => {});
    json<{ refresh: number }>("/data/receiver.json")
      .then((r) => (interval = Math.max(1000, r.refresh || 1000)))
      .catch(() => {});
    async function poll() {
      if (stopped || busy || !wantsLive) return;
      clearTimeout(timer);
      busy = true;
      const before = performance.now();
      try {
        const frame = firstFrame
          ? await firstFrame
          : await json<Frame>("/data/aircraft.json");
        if (
          !frame ||
          !Array.isArray(frame.aircraft) ||
          !Number.isFinite(frame.now)
        )
          throw Error();
        if (frame.now > lastUpdate || frame.now < lastUpdate - 60) {
          lastUpdate = frame.now;
          live = normalize(frame);
          updateTrail(live);
          checkWatch(live);
        }
        connected = true;
      } catch {
        connected = false;
      } finally {
        if (beginMap) {
          const load = beginMap;
          beginMap = undefined;
          requestAnimationFrame(() => requestAnimationFrame(load));
        }
        firstFrame = undefined;
        busy = false;
        if (!stopped)
          timer = setTimeout(
            poll,
            document.hidden
              ? 30000
              : connected
                ? Math.max(100, interval - performance.now() + before)
                : 5000,
          );
      }
    }
    function resume() {
      if (!document.hidden) {
        void poll().then(() => refreshArchive());
      }
    }
    document.addEventListener("visibilitychange", resume);
    wake = resume;
    const refresh = setInterval(() => {
      if (!document.hidden) refreshArchive();
    }, 15000);
    const tick = setInterval(() => {
      wall = Date.now() / 1000;
    }, 1000);
    route();
    resume();
    return () => {
      archiveRequest?.abort();
      sessionRequest?.abort();
      gapsController?.abort();
      stopped = true;
      observeDrag.disconnect();
      worker?.terminate();
      clearInterval(tick);
      clearInterval(refresh);
      clearTimeout(timer);
      mq.removeEventListener("change", changed);
      document.removeEventListener("visibilitychange", resume);
    };
  });
  async function focusSearch() {
    if (tab === 3) navigate(0);
    compact = false;
    if (phone.current) sheet = "full";
    await tick();
    search?.focus();
  }
  function shortcuts(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    if (
      settings ||
      layersOpen ||
      table ||
      document.querySelector(".date-dialog, .choice-menu")
    )
      return;
    if ((e.metaKey || e.ctrlKey) && key === "k") {
      e.preventDefault();
      void focusSearch();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.defaultPrevented) return;
    if (key === "escape") {
      if (filters) filters = false;
      else if (phone.current && sheet !== "hidden") setSheet("hidden", true);
      else close();
      return;
    }
    if ((e.target as Element)?.matches("input,select,textarea")) return;
    if (key === "/") {
      e.preventDefault();
      void focusSearch();
    }
    if (key === "l") labels = !labels;
    if (key === "m") multi = !multi;
    if (key === "f" && selected) follow = !follow;
    if (key === "t") allTracks = !allTracks;
    if (key === "?") settings = true;
    if (["q", "e", "w", "a", "s", "d"].includes(key)) map?.move(key);
  }
  let workspaceHeight = $state(0),
    playerHeight = $state(0);
  const player = $derived(cursor ? playerHeight + 8 : 0);
  const peek = $derived(
    Math.min(
      workspaceHeight * 0.38,
      Math.max(128, workspaceHeight - player - 190),
    ),
  );
  const covered = $derived(
    phone.current && sheet === "peek" ? peek + player : 0,
  );
  let draggingSheet = $state(false);
  const tilesHidden = $derived(
    phone.current && sheet === "hidden" && !draggingSheet,
  );
  const tilePhotos = $derived(
    config.photos && external && !(phone.current && sheet === "hidden"),
  );
  let opener = $state<HTMLButtonElement>(),
    grip = $state<HTMLButtonElement>(),
    hideButton = $state<HTMLButtonElement>();
  $effect(() => {
    if (phone.current && grip) return dragSheet(grip, setSheet, toggleSheet);
  });
  $effect(() => {
    if (phone.current && opener)
      return dragSheet(opener, setSheet, toggleSheet);
  });
  $effect(() => {
    if (phone.current && hideButton)
      return dragSheet(hideButton, setSheet, () => setSheet("hidden"));
  });
  function toggleSheet(focus = false) {
    if (expanded) setSheet("hidden", focus);
    else if (sheet === "hidden" && (cursor || selected))
      setSheet("peek", focus);
    else setSheet("full", focus);
  }
  async function setSheet(position: SheetPosition, focus = false) {
    sheet = position;
    if (focus) {
      await tick();
      (position === "hidden" ? opener : grip)?.focus({ preventScroll: true });
    }
  }
  let width = $state(
    Math.max(300, Math.min(520, Number(pref("width", "360")))),
  );
  let scroller = $state<HTMLDivElement>();
  let resizing = $state(false);
  let statsWidth = $state(Number(pref("statsWidth", "0")));
  const panelWidth = $derived(
    tab === 3 ? Math.min(600, Math.max(420, statsWidth || width + 136)) : width,
  );
  function setWidth(value: number) {
    if (tab === 3) {
      statsWidth = Math.max(420, Math.min(600, value));
      localStorage.setItem("sky.statsWidth", String(statsWidth));
    } else {
      width = Math.max(300, Math.min(520, value));
      localStorage.setItem("sky.width", String(width));
    }
  }
  function resize(e: PointerEvent) {
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    resizing = true;
  }
  function drag(e: PointerEvent) {
    if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId))
      return;
    setWidth(e.clientX - 20);
  }
</script>

<svelte:window
  onkeydown={shortcuts}
  onpopstate={route}
  onclickcapture={tapFeedback}
/>
<Tip />
<header>
  <button class="brand" onclick={() => navigate(0)}>
    <img alt="" src="./sky-flight.svg?v=blue" /><b>{config.name}</b>
  </button>
  <nav
    {...sliding}
    class="surface"
    aria-label="Main navigation"
    style:--tab={tab}
  >
    {#each tabs as item, i}
      <button
        class={{ active: tab === i }}
        aria-current={tab === i ? "page" : undefined}
        onclick={() => navigate(i)}
      >
        <span class="tab-icon">
          <Symbol name={item.icon} filled={tab === i} />
        </span>{item.name}
      </button>
    {/each}
  </nav>
  <div class="actions surface">
    <button
      aria-label="Toggle theme"
      data-tip="Toggle theme"
      onclick={() => (theme = dark ? "light" : "dark")}
    >
      {#if dark}<Symbol name="light_mode" />{:else}<Symbol
          name="dark_mode"
        />{/if}
    </button>
    <button
      aria-label="Settings"
      data-tip="Settings"
      aria-expanded={settings}
      aria-haspopup="dialog"
      onclick={() => (settings = true)}
    >
      <Symbol name="settings" />
    </button>
  </div>
</header>

<main
  class={[
    "workspace",
    { replaying: !!cursor, statistics: tab === 3, resizing },
  ]}
  bind:clientHeight={workspaceHeight}
  data-sheet={sheet}
  style:--covered={covered + "px"}
  style:--player={player + "px"}
  style:--peek={peek + "px"}
  style:--wide={panelWidth + "px"}
>
  <div class="mapWindow" inert={phone.current && expanded}>
    {#if mapModule}{#await mapModule}
        <progress class="mapProgress" aria-label="Loading map"></progress>
      {:then mod}
        <mod.default
          bind:this={map}
          planes={visible}
          {playback}
          {paths}
          {selection}
          {select}
          bind:follow
          bind:labels
          bind:menu={layersOpen}
          bind:base
          {scale}
          {metric}
          {showAltitude}
          {showScale}
          {dark}
          {accent}
          phone={phone.current}
          mapVisible={!phone.current || !expanded}
          compact={sideHidden}
          {covered}
          center={fixedView ? [fixedView[0], fixedView[1]] : config.center}
          zoom={fixedView?.[2] ?? (Number(params.get("zoom")) || config.zoom)}
          {overview}
        />
      {:catch}<p class="mapError">Map unavailable</p>{/await}
    {:else}<div class="map"></div>
      <p class="mapError">
        Map unavailable. Use the aircraft list or enable WebGL.
      </p>{/if}
  </div>
  {#if !sideHidden || tab === 3}
    <section
      hidden={sideHidden}
      id="flight-panel"
      class={["panel surface", { expanded }]}
      inert={phone.current && sheet === "hidden"}
    >
      <button
        class="resizer"
        aria-label={tab === 3
          ? "Resize statistics panel"
          : "Resize aircraft panel"}
        data-tip="Resize panel"
        onpointerdown={resize}
        onpointermove={drag}
        onlostpointercapture={() => (resizing = false)}
        ondblclick={() => setWidth(tab === 3 ? width + 136 : 360)}
        onkeydown={(e) => {
          if (e.key === "ArrowLeft") setWidth(panelWidth - 20);
          if (e.key === "ArrowRight") setWidth(panelWidth + 20);
        }}
      ></button>
      <div class="sheet-bar">
        <button
          class="grip"
          bind:this={grip}
          aria-label={expanded ? "Show map" : "Expand panel"}
          aria-expanded={expanded}
          onclick={(e) => toggleSheet(e.detail === 0)}
        >
          {#if expanded}<Symbol name="expand_circle_down" size={20} />Show map
          {:else}<span class="handle"></span>{/if}
        </button>
        {#if !expanded}
          <button
            class="hide-sheet"
            bind:this={hideButton}
            aria-label="Hide panel"
            onclick={(e) => setSheet("hidden", e.detail === 0)}
          >
            <Symbol name="expand_circle_down" size={22} />
          </button>
        {/if}
      </div>
      <div bind:this={scroller} class={["scroll", { hasDetail: !!selected }]}>
        {#if tab === 3}
          {#await import("./Stats.svelte")}
            <progress aria-label="Opening statistics"></progress>
          {:then mod}
            <mod.default
              {metric}
              showCoverage={(a, b) => {
                map?.coverage(a, b);
                if (phone.current) sheet = "hidden";
              }}
            />
          {:catch}
            <p role="alert">Statistics could not load. Refresh to try again.</p>
          {/await}
        {:else if comparingFlights}
          <button
            class="link"
            onclick={() => {
              start = end = 0;
              navigate(1);
            }}
          >
            Back to history
          </button>
          {#await import("./Compare.svelte") then charts}<charts.default
              flights={comparison}
              elapsed={playhead - start}
              {metric}
            />{/await}
        {:else if selected}
          {#key selected.hex}
            {#await import("./Detail.svelte") then detail}
              <detail.default
                a={selected}
                points={tab === 0
                  ? (trails[selected.hex]?.read() ?? [])
                  : pastPoints(selected.hex, cursor)}
                {metric}
                back={close}
                bind:follow
                bind:isolate
                toggle={() => toggleSaved(selected!.hex)}
                saved={saved.includes(selected.hex)}
                {share}
                photos={config.photos && external}
                routes={config.routes && external}
                live={tab === 0}
                stale={tab === 0 && status !== "Connected"}
                profile={() => openProfile(selected!.hex)}
              />
            {/await}
          {/key}
          {#if session && historyPoints.length}
            <div class="export-row">
              {#each ["CSV", "GeoJSON", "GPX"] as format}
                <button
                  class="link"
                  onclick={async () => {
                    const { download } = await import("./flight");
                    if (session)
                      download(session, historyPoints, format.toLowerCase());
                  }}
                >
                  Export {format}
                </button>
              {/each}
            </div>{/if}
          {#if session?.events?.length}<details>
              <summary>Recorded events</summary>{#each session.events as e}<p>
                  {clock(e.ts)} / {e.kind}
                  {e.detail || ""}
                </p>{/each}
            </details>{/if}
        {:else if session}
          <button class="text" onclick={close}>
            <Symbol name="arrow_back" />History
          </button>
          <h1>{session.flight || session.hex}</h1>
          <p>
            {loadingTrack
              ? "Loading track..."
              : playError
                ? "Recording unavailable"
                : !session.positions
                  ? "No position received"
                  : "No observation at this time"}
          </p>
        {:else if profile}
          <div class="flex items-center justify-between">
            <button class="text" onclick={close}>
              <Symbol name="arrow_back" />Directory
            </button><button
              aria-label="Copy link"
              data-tip="Copy link"
              onclick={share}
            >
              <Symbol name="share" />
            </button><button
              aria-label="Save aircraft"
              data-tip="Save aircraft"
              onclick={() => toggleSaved(profile!.hex)}
            >
              <Symbol name="star" filled={saved.includes(profile.hex)} />
            </button>
          </div>
          <AircraftImage a={profile} photos={config.photos && external} />
          <h1>{profile.reg || profile.hex.toUpperCase()}</h1>
          <p>{profile.model || profile.type} / {profile.hex.toUpperCase()}</p>
          <p>
            {[profile.operator, country(profile.hex)]
              .filter(Boolean)
              .join(" / ")}
          </p>
          <div class="metrics">
            {#each [["Sightings", profile.sightings], ["Longest session", fmt(profile.longest) + " s"], ["Highest altitude", alt(profile.highest, metric)], ["Fastest speed", speed(profile.fastest, metric)]] as pair}<div>
                <small>{pair[0]}</small><strong>{pair[1]}</strong>
              </div>{/each}
          </div>
          <p>First seen {clock(profile.first, true)}</p>
          <p>Last seen {clock(profile.last, true)}</p>
          <h3>Sessions per active day</h3>
          <div class="bars mini">
            {#each [...(profile.frequency || [])].reverse() as d}<div
                title={new Date(d.ts * 1000).toISOString().slice(0, 10) +
                  " / " +
                  d.count}
                style:height={(100 * d.count) /
                  Math.max(...profile.frequency!.map((x) => x.count)) +
                  "%"}
              ></div>{/each}
          </div>
          <h2>Sightings</h2>
        {:else}
          <div class="panelHeading">
            <h1>
              {["Live aircraft", "Flight history", "Aircraft directory"][tab]}
            </h1>
            {#if tab === 0}<span class="count">{visible.length}</span><button
                class="ml-auto"
                aria-label="Aircraft table"
                data-tip="Aircraft table"
                onclick={() => (table = true)}
              >
                <Symbol name="table_rows" />
              </button>{/if}
          </div>
          <div class="search-row">
            <div class="search">
              <Symbol name="search" /><input
                type="search"
                aria-label="Search aircraft"
                bind:this={search}
                bind:value={query}
                placeholder={tab === 2 ? "Search aircraft" : "Search flights"}
                onfocus={() => (sheet = "full")}
              />{#if !query}<kbd>/</kbd>{/if}
            </div>
            {#if tab === 0}<button
                class={[
                  "soft",
                  {
                    active:
                      filters ||
                      military ||
                      minimum != null ||
                      maximum != null ||
                      !!source ||
                      !!squawk,
                  },
                ]}
                aria-label="Filters"
                data-tip="Filters"
                aria-expanded={filters}
                onclick={() => {
                  filters = !filters;
                  sheet = "full";
                }}
              >
                <Symbol name="tune" filled={filters} />
              </button>{/if}
          </div>
          {#if tab === 0}
            {#if filters}<div class="filters">
                <div class="flex gap-2">
                  <label>
                    Min ft<input
                      type="number"
                      aria-label="Minimum altitude in feet"
                      placeholder="Any"
                      bind:value={minimum}
                    />
                  </label>
                  <label>
                    Max ft<input
                      type="number"
                      aria-label="Maximum altitude in feet"
                      placeholder="Any"
                      bind:value={maximum}
                    />
                  </label>
                </div>
                <div class="flex gap-2">
                  <Choice
                    label="Source"
                    bind:value={source}
                    options={[
                      ["", "All"],
                      ["adsb", "ADS-B"],
                      ["mlat", "MLAT"],
                      ["tisb", "TIS-B"],
                      ["modeS", "Mode S"],
                    ]}
                  />
                  <label>
                    Squawk<input
                      type="text"
                      inputmode="numeric"
                      maxlength={4}
                      placeholder="Any"
                      bind:value={squawk}
                    />
                  </label>
                </div>
                <Toggle box label="Military only" bind:checked={military} />
                <Toggle box label="Select multiple" bind:checked={multi} />
                <Toggle box label="Show all trails" bind:checked={allTracks} />
                <button class="link" onclick={resetFilters}>
                  Clear filters
                </button>
              </div>{/if}
            <Segmented
              label="Aircraft list"
              bind:value={savedOnly}
              options={[
                [false, "All aircraft"],
                [true, "Saved", "star"],
              ]}
            />
            {#if status === "Disconnected" || status === "Delayed"}<p
                role="alert"
                class="alert"
              >
                Waiting for fresh receiver data. Last update {lastUpdate
                  ? clock(lastUpdate)
                  : "unavailable"}.
              </p>{/if}
            {#if selection.length}<button class="link" onclick={clearSelection}>
                Clear selection ({selection.length})
              </button>{/if}
            {#if visible.length}
              <WindowList
                rows={visible}
                identify={(a) => a.hex}
                hidden={tilesHidden}
              >
                {#snippet children(a)}
                  <AircraftTile
                    {a}
                    kind="live"
                    photos={tilePhotos}
                    open={() => select(a)}
                    title={a.flight || a.hex.toUpperCase()}
                    subtitle={[a.reg || a.hex.toUpperCase(), a.type]
                      .filter(Boolean)
                      .join(" ")}
                    primary={alt(a.alt, metric)}
                    secondary={speed(a.gs, metric)}
                  />
                {/snippet}
              </WindowList>
            {:else}
              <div class="empty">
                <div class="radar"><Symbol name="radar" size={26} /></div>
                {#if !live.length && !savedOnly && !query}<h2>
                    {status === "Connected"
                      ? "All quiet right now"
                      : "Waiting for aircraft"}
                  </h2>
                  <p>
                    {status === "Connected"
                      ? "New flights will appear here as soon as the receiver picks them up."
                      : "Checking your local receiver."}
                  </p>
                {:else}<h2>
                    {savedOnly ? "No saved aircraft in range" : "No matches"}
                  </h2>
                  <button class="link" onclick={resetFilters}>
                    Show all aircraft
                  </button>{/if}
              </div>
            {/if}
            {#if savedOnly && !tilesHidden}{#each saved as code (code)}
                <AircraftTile
                  a={{ hex: code, ts: 0 }}
                  kind="saved"
                  photos={tilePhotos}
                  open={() => openProfile(code)}
                  title={code.toUpperCase()}
                  subtitle="Saved aircraft"
                  primary=""
                  secondary=""
                />
              {/each}{/if}
            <div class="sectionBar">
              <h2><Symbol name="history" />Recent flights</h2>
              <button class="link" onclick={() => navigate(1)}>
                View all
              </button>
            </div>
            {#if !tilesHidden}{#each recent
                .filter((f) => matches(f, query))
                .slice(0, 5) as f (f.id)}{@render flightRow(f)}{:else}<p>
                  {archive === "offline"
                    ? "Archive unavailable"
                    : "No recent recordings"}
                </p>{/each}{/if}
          {:else if tab === 1}
            <div class="dateRange">
              <DateControl
                label="From"
                timed
                bind:value={
                  () => (start ? local(start) : ""),
                  (v) => (start = v ? epoch(v) : 0)
                }
                max={end ? local(end) : undefined}
                initial={() => local((end || now()) - 3600)}
              />
              <DateControl
                label="Until"
                timed
                bind:value={
                  () => (end ? local(end) : ""), (v) => (end = v ? epoch(v) : 0)
                }
                min={start ? local(start) : undefined}
                initial={() => local(now())}
              />
            </div>

            <button class="primary w-full" onclick={() => playRange()}>
              <Symbol name="play_arrow" filled size={18} />Replay {start || end
                ? "time range"
                : "last hour"}
            </button>
            <div class="history-tools">
              <button
                class="link"
                aria-expanded={calendar}
                onclick={() => (calendar = !calendar)}
              >
                Recorded days
              </button>
              <button
                class="link"
                aria-pressed={!!bounds}
                onclick={() => {
                  bounds = bounds ? "" : (map?.bounds() ?? "");
                }}
              >
                {bounds ? "Clear map area" : "Search map area"}
              </button>
              <button
                class="link"
                aria-pressed={comparing}
                onclick={() => {
                  comparing = !comparing;
                  picks = [];
                }}
              >
                {comparing ? "Cancel comparison" : "Compare flights"}
              </button>
            </div>
            {#if calendar}
              {#await import("./Activity.svelte") then days}<days.default
                  choose={(t) => {
                    start = t;
                    end = t + 86400;
                    calendar = false;
                  }}
                />{/await}
            {/if}
            {#if comparing}<p>Choose two or three flights.</p>
              <button
                class="soft w-full"
                disabled={picks.length < 2}
                onclick={() => compare(picks)}
              >
                Compare selected ({picks.length})
              </button>{/if}
            <h3>Recorded flights</h3>
          {:else}
            <p>Aircraft detected by this receiver, newest first.</p>
          {/if}
        {/if}

        {#if (tab === 2 || tab === 1) && !session && !selected && !comparingFlights}
          {#if list.length}<WindowList
              rows={list}
              identify={(f) => f.id}
              hidden={tilesHidden}
            >
              {#snippet children(f)}
                {#if tab === 2 && !profile}
                  <AircraftTile
                    a={f}
                    kind="directory"
                    photos={tilePhotos}
                    open={() => openProfile(f.hex)}
                    title={f.reg || f.hex.toUpperCase()}
                    subtitle={(f.type || "Unknown type") +
                      " / " +
                      f.hex.toUpperCase()}
                    primary={String(f.sightings)}
                    secondary={f.sightings === 1 ? "Session" : "Sessions"}
                  />
                {:else}{@render flightRow(f)}{/if}
              {/snippet}
            </WindowList>{:else}
            {#if !loading && !failure}<div class="empty">
                <Symbol name="search" />
                <h2>No matching records</h2>
              </div>{/if}
          {/if}
          {#if failure}<button class="link" onclick={() => loadPage()}>
              Archive unavailable. Retry
            </button>
          {:else if loading}<progress aria-label="Loading archive"></progress>
          {:else if more}<button
              class="soft w-full"
              onclick={() => loadPage(true)}
            >
              Load more
            </button>{/if}
        {/if}
      </div>
    </section>
  {/if}
  <button
    class="show-sheet surface"
    bind:this={opener}
    aria-label="Show panel"
    aria-controls="flight-panel"
    aria-expanded="false"
    onclick={(e) => toggleSheet(e.detail === 0)}
  >
    {#if cursor}
      <Symbol name={playing ? "play_arrow" : "history"} size={20} />
      Playback {clock(readout ?? playhead)}
    {:else if selected}
      <Symbol name="flight" size={20} />{selected.flight ||
        selected.reg ||
        selected.hex.toUpperCase()}
    {:else if tab === 0}
      Live aircraft <span class="badge">{visible.length}</span>
    {:else}
      {tab === 1
        ? "Flight history"
        : tab === 3
          ? "Statistics"
          : "Aircraft directory"}
    {/if}
    <Symbol name="chevron_right" size={20} style="transform:rotate(-90deg)" />
  </button>
  <button
    aria-label="Toggle side panel"
    data-tip="Toggle side panel"
    class={["surface collapseBtn", { closed: compact }]}
    onclick={() => (compact = !compact)}
  >
    {#if compact}<Symbol name="left_panel_open" />{:else}<Symbol
        name="chevron_left"
      />{/if}
  </button>
  {#if cursor}
    <div
      class="timeline surface"
      bind:offsetHeight={playerHeight}
      inert={phone.current && sheet === "hidden"}
    >
      <div class="flex justify-between items-center gap-2">
        <span class="badge recorded">Playback</span>
        <b>
          <span>{dateLabel(readout ?? playhead)},</span>
          <span>{clock(readout ?? playhead)}</span>
        </b>
        <button class="link" onclick={() => navigate(0)}> Return live </button>
      </div>
      {#if stamps.length && maxTime > minTime}<div class="event-marks">
          {#each stamps.filter((s) => s.ts >= minTime && s.ts <= maxTime) as stamp}
            <span
              style:left={(100 * (stamp.ts - minTime)) / (maxTime - minTime) +
                "%"}
              title={stamp.title + " / " + clock(stamp.ts)}
            ></span>
          {/each}
        </div>{/if}
      <Slider
        label="Replay time"
        onDrag={(active) => (scrubbing = active)}
        min={minTime}
        max={maxTime}
        bind:value={() => cursor, seekTo}
      />
      <div class="playback-actions">
        <button
          aria-label={playing ? "Pause" : "Play"}
          data-tip={playing ? "Pause" : "Play"}
          class="primary"
          disabled={loadingTrack || playError}
          onclick={play}
        >
          {#if playing}<Symbol name="pause" filled />{:else}<Symbol
              name="play_arrow"
              filled
            />{/if}
        </button>
        <Choice
          compact
          label="Replay speed"
          bind:value={
            () => rate,
            (v) => {
              if (playbackClock)
                playhead = Math.min(
                  maxTime,
                  at(playbackClock, performance.now()),
                );
              rate = v;
            }
          }
          options={[
            [1, "1x"],
            [5, "5x"],
            [10, "10x"],
            [60, "60x"],
          ]}
        />
        <small>
          {playError
            ? "Unavailable"
            : loadingTrack
              ? "Loading"
              : !session && gaps.some((g) => g.start < cursor && cursor < g.end)
                ? "Recording gap"
                : !current.length
                  ? "No observations"
                  : current.length + " aircraft"}
        </small>
        {#if playError}<button
            class="link"
            onclick={() =>
              session
                ? openFlight(session, cursor, false)
                : requestChunk(Math.floor(cursor / 600) * 600)}
          >
            Retry
          </button>{/if}
        <button
          aria-label="Next observation"
          data-tip="Next observation"
          onclick={skip}
        >
          <Symbol name="chevron_right" />
        </button>
        <button
          aria-label="Copy replay link"
          data-tip="Copy replay link"
          onclick={share}
        >
          <Symbol name="share" />
        </button>
      </div>
    </div>
  {/if}
</main>
{#snippet flightRow(f: Flight)}
  <AircraftTile
    a={f}
    kind="flight"
    photos={tilePhotos}
    open={() => {
      if (!comparing) openFlight(f);
      else if (picks.includes(f.id)) picks = picks.filter((k) => k !== f.id);
      else if (picks.length < 3) picks = [...picks, f.id];
      else notify("Choose up to three flights");
    }}
    title={(comparing && picks.includes(f.id) ? "Selected / " : "") +
      (f.flight || f.hex.toUpperCase())}
    subtitle={[f.reg || f.hex.toUpperCase(), f.type].filter(Boolean).join(" ")}
    primary={clock(f.last)}
    secondary={dateLabel(f.last)}
  />
{/snippet}
<Dialog.Root bind:open={settings}>
  <Dialog.Portal>
    <Dialog.Overlay class="shade settings-shade" />
    <Dialog.Content class="modal settings surface">
      <div class="settings-heading">
        <Dialog.Title>Settings</Dialog.Title>
        <Dialog.Close aria-label="Close settings">
          <Symbol name="close" size={17} />
        </Dialog.Close>
      </div>
      <Dialog.Description class="sr-only">
        Personalize Sky on this device.
      </Dialog.Description>
      <div class="settings-content">
        <h3>Appearance</h3>
        <div class="settings-group">
          <Segmented
            label="Appearance"
            bind:value={theme}
            options={[
              ["system", "System"],
              ["light", "Light"],
              ["dark", "Dark"],
            ]}
          />
          <Toggle label="Reduce transparency" bind:checked={reduceGlass} />
        </div>
        {#await import("./ui/TimeSettings.svelte") then time}<time.default
            bind:metric
            {wall}
          />{/await}
        <h3>Map</h3>
        <div class="settings-group">
          <div class="size-control">
            Aircraft size<Slider
              label="Aircraft size"
              min={0.6}
              max={1.6}
              step={0.1}
              bind:value={scale}
            />
          </div>
          <Toggle label="Flight labels" bind:checked={labels} />
          <Toggle label="Altitude key" bind:checked={showAltitude} />
          <Toggle label="Distance scale" bind:checked={showScale} />
          {#if document.fullscreenEnabled}
            <button
              class="fullscreen"
              onclick={() =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen()}
            >
              <Symbol name="fullscreen" size={19} />Fullscreen
            </button>
          {/if}
        </div>
        <h3>Interaction and data</h3>
        <div class="settings-group">
          {#if hasHaptics}
            <Toggle
              label={nativeSwitch ? "Switch haptics" : "Haptic feedback"}
              bind:checked={feedback.enabled}
            />
          {/if}
          <Toggle label="Aircraft photos and routes" bind:checked={external} />
        </div>
        <small>
          Sky looks up visible aircraft photos on Planespotters. Selecting a
          live flight can send its callsign to ADSBdb for route details.
        </small>
        <h3>Receiver</h3>
        <div class="settings-group">
          <div class="diagnostic">
            <span>Live feed</span><span>{status}</span>
          </div>
          <div class="diagnostic">
            <span>Archive</span><span>{archive}</span>
          </div>
        </div>
        <div class="settings-group disclosures">
          {#await import("./Watch.svelte") then module}<module.default
            />{/await}
          <Shortcuts />
          <details>
            <summary>About Sky</summary>
            <p>
              Sky is a self-hosted ADS-B flight tracker. Source code is
              available under the <a
                href="https://github.com/advnpzn/sky/blob/master/LICENSE"
              >
                GNU GPL v3
              </a>.
            </p>
            <p class="credits">
              Maps by <a href="https://openfreemap.org/">OpenFreeMap</a>,
              rendered with
              <a href="https://maplibre.org/">MapLibre</a>. Tiles &copy;
              <a href="https://openmaptiles.org/">OpenMapTiles</a>. Data &copy;
              <a href="https://www.openstreetmap.org/copyright">
                OpenStreetMap contributors
              </a>
              under the Open Database License.
            </p>
            <a class="link repository" href="https://github.com/advnpzn/sky">
              <img src={githubMark} width="22" height="22" alt="" />
              Project repository on GitHub
            </a>
          </details>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
<Dialog.Root bind:open={table}>
  <Dialog.Portal>
    <Dialog.Overlay class="shade" /><Dialog.Content class="surface modal wide">
      <div class="flex items-center justify-between">
        <Dialog.Title>Tracked aircraft</Dialog.Title><Dialog.Close
          aria-label="Close table"
        >
          <Symbol name="close" />
        </Dialog.Close>
      </div>
      <Dialog.Description>Choose a row to inspect a flight.</Dialog.Description>
      {#await import("./TrafficTable.svelte") then module}<module.default
          rows={visible}
          {metric}
          {select}
        />{/await}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
{#if toast}<div class="toast" role="status">
    {toast}<button aria-label="Dismiss" onclick={() => (toast = "")}>
      <Symbol name="close" />
    </button>
  </div>{/if}
