<script lang="ts">
  import { Dialog } from "bits-ui";
  import { shortClock, epoch } from "../display.svelte";
  import Symbol from "./Symbol.svelte";

  let {
    label,
    value = $bindable(),
    timed = false,
    min,
    max,
    initial,
  }: {
    label: string;
    value: string;
    timed?: boolean;
    min?: string;
    max?: string;
    initial?: () => string;
  } = $props();
  let open = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
  let dialog = $state<HTMLDivElement | null>(null);

  // The lazy calendar, display rotation and validation messages can all
  // change the available space while the dialog is open.
  $effect(() => {
    const anchor = trigger,
      panel = dialog;
    if (!open || !anchor || !panel) return;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const left = Math.min(
        rect.right + 12,
        innerWidth - panel.offsetWidth - 12,
      );
      const top = Math.min(
        rect.top - 12,
        innerHeight - panel.offsetHeight - 12,
      );
      panel.style.setProperty("--picker-left", Math.max(12, left) + "px");
      panel.style.setProperty("--picker-top", Math.max(12, top) + "px");
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    observer.observe(anchor);
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
    };
  });
  const display = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const date = $derived(
    value ? display.format(new Date(value.slice(0, 10) + "T12:00")) : "",
  );
  const time = $derived(timed && value ? shortClock(epoch(value)) : "");
  function apply(next: string) {
    value = next;
    open = false;
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger
    bind:ref={trigger}
    class="date-control"
    aria-label={label +
      ", " +
      (date ? date + (timed ? " " + time : "") : "Choose date and time")}
  >
    <span>{label}</span>
    <span class="date-value">
      <Symbol name="calendar" size={18} />
      {#if date}
        {date}
        {#if timed}<span class="date-clock">{time}</span>{/if}
      {:else}
        Choose date and time
      {/if}
    </span>
  </Dialog.Trigger>
  {#if open}
    <Dialog.Portal>
      <Dialog.Overlay class="shade" />
      <Dialog.Content
        bind:ref={dialog}
        class="modal surface date-dialog"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Dialog.Title class="sr-only">{label}</Dialog.Title>
        <Dialog.Description class="sr-only">
          Choose a date{timed ? " and time" : ""}. Use the arrow keys to move
          between days.
        </Dialog.Description>
        {#await import("./DateEditor.svelte")}
          <p role="status">Loading calendar</p>
        {:then editor}
          <editor.default
            {label}
            {timed}
            {min}
            {max}
            {apply}
            initial={value || initial?.() || ""}
            clearable={timed && !!value}
          />
        {:catch}
          <p role="alert">Calendar unavailable. Close and try again.</p>
          <Dialog.Close>Close</Dialog.Close>
        {/await}
      </Dialog.Content>
    </Dialog.Portal>
  {/if}
</Dialog.Root>
