<script lang="ts" generics="T extends string | boolean | number">
  import Symbol from "./Symbol.svelte";
  let {
    label,
    value = $bindable(),
    options,
  }: { label: string; value: T; options: [T, string][] } = $props();
</script>

<label class="choice">
  <span>{label}</span>
  <select aria-label={label} bind:value>
    {#each options as [id, text]}<option value={id}>{text}</option>{/each}
  </select>
  <Symbol name="up_down" size={15} />
</label>
