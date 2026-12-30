<script lang="ts" generics="T extends string | boolean | number">
  import { Select } from "bits-ui";
  import Symbol from "./Symbol.svelte";
  let {
    label,
    value = $bindable(),
    options,
    compact = false,
  }: {
    label: string;
    value: T;
    options: [T, string][];
    compact?: boolean;
  } = $props();

  // Select uses non-empty strings. Keep the original value type, including
  // the empty Source filter, at the boundary of this component.
  const items = $derived(
    options.map(([, text], i) => ({ value: String(i), label: text })),
  );
  const index = $derived(options.findIndex(([id]) => id === value));
  function choose(key: string) {
    if (key && options[+key]) value = options[+key][0];
  }
</script>

<Select.Root
  type="single"
  disabled={items.length < 2}
  value={String(index)}
  {items}
  onValueChange={choose}
  loop
>
  <Select.Trigger aria-label={label} class={["choice", { compact }]}>
    {#if !compact}<span>{label}</span>{/if}
    <span class="choice-value">
      {options[index]?.[1]}{#if items.length > 1}<Symbol
          name="up_down"
          size={15}
        />{/if}
    </span>
  </Select.Trigger>
  <Select.Portal>
    <Select.Content
      class="choice-menu surface"
      aria-label={label}
      align={compact ? "center" : "end"}
      sideOffset={6}
      collisionPadding={10}
    >
      <Select.Viewport>
        {#snippet child({ props })}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll this named option group.) -->
          <div
            {...props}
            class="choice-items"
            role="group"
            aria-label={label}
            tabindex="0"
          >
            {#each items as item (item.value)}
              <Select.Item {...item} class="choice-item">
                {#snippet children({ selected })}
                  <span>{item.label}</span>
                  {#if selected}<Symbol name="check" size={18} />{/if}
                {/snippet}
              </Select.Item>
            {/each}
          </div>
        {/snippet}
      </Select.Viewport>
    </Select.Content>
  </Select.Portal>
</Select.Root>
