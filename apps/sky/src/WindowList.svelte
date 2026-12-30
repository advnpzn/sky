<script lang="ts" generics="T">
  import { tick, type Snippet } from "svelte";
  let {
    rows,
    identify,
    children,
    hidden = false,
  }: {
    rows: T[];
    identify: (row: T) => string | number;
    children: Snippet<[T]>;
    hidden?: boolean;
  } = $props();
  let host = $state<HTMLDivElement>(),
    start = $state(0),
    limit = $state(20);
  const first = $derived(Math.min(start, Math.max(0, rows.length - limit)));
  const end = $derived(Math.min(first + limit, rows.length));
  const height = 86;
  $effect(() => {
    if (!host) return;
    const el = host;
    const panel = el.closest(".scroll")!;
    function measure() {
      const y =
        panel.getBoundingClientRect().top - el.getBoundingClientRect().top;
      start = Math.max(0, Math.floor(y / height) - 4);
      limit = Math.ceil(panel.clientHeight / height) + 9;
    }
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(panel);
    obs.observe(el);
    panel.addEventListener("scroll", measure, { passive: true });
    return () => {
      obs.disconnect();
      panel.removeEventListener("scroll", measure);
    };
  });
  async function keys(e: KeyboardEvent) {
    if (e.key !== "Tab" || !(e.target instanceof Element) || !host) return;
    const buttons = host.querySelectorAll("button,a");
    const before = e.shiftKey && first > 0 && e.target === buttons[0];
    const after =
      !e.shiftKey &&
      end < rows.length &&
      e.target === buttons[buttons.length - 1];
    if (!before && !after) return;
    e.preventDefault();
    const i = before ? first - 1 : end;
    start = Math.max(0, i - 4);
    await tick();
    const row = host.querySelectorAll(".row")[i - first];
    const targets = row?.querySelectorAll<HTMLElement>("button,a");
    targets?.[before ? targets.length - 1 : 0]?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (delegated keyboard paging from child buttons) -->
<div
  class="windowed"
  role="group"
  bind:this={host}
  onkeydown={keys}
  style:padding-top={height * (hidden ? rows.length : first) + "px"}
  style:padding-bottom={hidden ? "0px" : height * (rows.length - end) + "px"}
>
  {#if !hidden}
    {#each rows.slice(first, end) as item (identify(item))}
      {@render children(item)}
    {/each}
  {/if}
</div>

<style>
  .windowed {
    padding-block-start: 8px;
    margin-top: 8px;
  }
  .windowed :global(.row) {
    margin-top: 0;
    min-height: 86px;
  }
</style>
