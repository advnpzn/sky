<script lang="ts" generics="T extends string | boolean | number">
  import { onDestroy } from "svelte";
  import { dragFeedback } from "./haptics.svelte";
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
  // Bits UI already supports press-drag-release with a mouse. Touch
  // normally opens on pointerup, so allow holding the trigger first.
  let open = $state(false);
  let menu = $state<HTMLDivElement | null>(null);
  let hover = $state<string>();
  let cancel: (() => void) | undefined;
  onDestroy(() => cancel?.());
  function hold(start: PointerEvent) {
    if (
      start.pointerType !== "touch" ||
      !start.isPrimary ||
      open ||
      items.length < 2
    )
      return;
    cancel?.();
    const controller = new AbortController();
    const opts = { capture: true, signal: controller.signal };
    let held = false;
    const timer = setTimeout(() => {
      held = true;
      open = true;
      dragFeedback(start, "option");
    }, 220);
    cancel = () => {
      clearTimeout(timer);
      controller.abort();
      hover = undefined;
    };
    function over(e: PointerEvent) {
      const option = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>("[role=option]");
      return option && menu?.contains(option)
        ? option.dataset.value
        : undefined;
    }
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== start.pointerId || !held) return;
        const key = over(e);
        if (key !== undefined && key !== hover) dragFeedback(e, "option");
        hover = key;
      },
      opts,
    );
    function end(e: PointerEvent) {
      if (e.pointerId !== start.pointerId) return;
      cancel?.();
      if (!held) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      const key = over(e);
      if (e.type === "pointerup" && key !== undefined) choose(key);
      if (
        key !== undefined ||
        e.type === "pointercancel" ||
        Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 10
      )
        open = false;
    }
    window.addEventListener("pointerup", end, opts);
    window.addEventListener("pointercancel", end, opts);
  }
</script>

<Select.Root
  type="single"
  bind:open
  disabled={items.length < 2}
  value={String(index)}
  {items}
  onValueChange={choose}
  loop
>
  <Select.Trigger
    onpointerdowncapture={hold}
    aria-label={label}
    class={["choice", { compact }]}
  >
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
      bind:ref={menu}
      data-sliding={hover !== undefined || undefined}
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
              <Select.Item
                {...item}
                class="choice-item"
                data-preview={hover === item.value || undefined}
              >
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
