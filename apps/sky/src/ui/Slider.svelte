<script lang="ts">
  let {
    label,
    value = $bindable(),
    min,
    max,
    step = 1,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
  } = $props();
  const fraction = $derived(
    max <= min ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min))),
  );
</script>

<input
  class="slider"
  type="range"
  aria-label={label}
  {min}
  max={Math.max(min + step, max)}
  {step}
  disabled={max <= min}
  bind:value
  style:--progress={fraction * 100 + "%"}
/>
