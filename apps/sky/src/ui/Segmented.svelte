<script lang="ts" generics="T extends number | string | boolean">
  import type { ComponentProps } from "svelte";
  import { sliding } from "./slide";
  import Symbol from "./Symbol.svelte";
  let {
    label,
    options,
    value = $bindable(),
  }: {
    label: string;
    options: [T, string, ComponentProps<typeof Symbol>["name"]?][];
    value: T;
  } = $props();
  const index = $derived(options.findIndex(([id]) => id === value));
</script>

<div
  {...sliding}
  class={["selector", { wrap: options.length === 6 }]}
  role="group"
  aria-label={label}
  style:--parts={options.length}
  style:--index={index}
  style:--column={index % 3}
  style:--row={Math.floor(index / 3)}
>
  {#each options as [id, title, icon]}
    <button aria-pressed={id === value} onclick={() => (value = id)}>
      {#if icon}<Symbol name={icon} filled={value === id} size={16} />{/if}
      {title}
    </button>
  {/each}
</div>
