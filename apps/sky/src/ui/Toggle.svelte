<script lang="ts">
  import { feedback, nativeSwitch } from "./haptics.svelte";
  let {
    label,
    checked = $bindable(),
    box = false,
  }: { label: string; checked: boolean; box?: boolean } = $props();
</script>

<label class={["toggle", { box }]}>
  <input
    type="checkbox"
    role="switch"
    aria-label={label}
    bind:checked
    {...nativeSwitch && feedback.enabled ? { switch: true } : {}}
  />
  <span>{label}</span>
</label>
