<script lang="ts">
  import { dragFeedback } from "./haptics.svelte";
  let {
    label,
    value = $bindable(),
    min,
    max,
    step = 1,
    onDrag,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onDrag?: (dragging: boolean) => void;
  } = $props();

  // A pointer can land between two steps. Keep this position separate
  // from the discrete value used by the map, time reader or settings.
  let raw = $state<number>();
  let pointer: PointerEvent | undefined;
  let detent = 0;
  const ratio = (v: number) =>
    max <= min ? 0 : Math.max(0, Math.min(1, (v - min) / (max - min)));
  const tick = (v: number) =>
    Math.round(ratio(v) * Math.min(40, Math.round((max - min) / step)));
  function begin(event: PointerEvent & { currentTarget: HTMLInputElement }) {
    if (!event.isPrimary || event.button !== 0 || max <= min) return;
    pointer = event;
    detent = tick(value);
    raw = value;
    // The browser still owns track geometry, keyboard steps and focus.
    event.currentTarget.step = "any";
    onDrag?.(true);
  }
  function change(input: HTMLInputElement) {
    const n = input.valueAsNumber;
    if (!pointer) {
      value = n;
      return;
    }
    raw = n;
    const snapped = Number(
      (min + Math.round((n - min) / step) * step).toFixed(8),
    );
    value = Math.max(min, Math.min(max, snapped));
    const next = tick(value);
    if (next !== detent) {
      dragFeedback(pointer, value === min || value === max ? "stop" : "step");
      detent = next;
    }
  }
  function finish(input: HTMLInputElement) {
    if (!pointer) return;
    pointer = undefined;
    raw = undefined;
    input.step = String(step);
    input.value = String(value);
    onDrag?.(false);
  }
</script>

<span
  class="slider"
  data-dragging={raw !== undefined || undefined}
  style:--progress={ratio(raw ?? value)}
>
  <input
    type="range"
    aria-label={label}
    {min}
    max={Math.max(min + step, max)}
    {step}
    value={raw ?? value}
    disabled={max <= min}
    onpointerdown={begin}
    oninput={(e) => change(e.currentTarget)}
    onpointerup={(e) => finish(e.currentTarget)}
    onpointercancel={(e) => finish(e.currentTarget)}
    onchange={(e) => finish(e.currentTarget)}
    onblur={(e) => finish(e.currentTarget)}
  />
</span>
