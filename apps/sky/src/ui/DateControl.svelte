<script lang="ts">
  import { Dialog } from "bits-ui";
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
  const display = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const date = $derived(
    value ? display.format(new Date(value.slice(0, 10) + "T12:00")) : "",
  );
  function apply(next: string) {
    value = next;
    open = false;
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger
    class="date-control"
    aria-label={label +
      ", " +
      (date
        ? date + (timed ? " " + value.slice(11) : "")
        : "Choose date and time")}
  >
    <span>{label}</span>
    <span class="date-value">
      <Symbol name="calendar" size={18} />
      {#if date}
        {date}
        {#if timed}<span class="date-clock">{value.slice(11)}</span>{/if}
      {:else}
        Choose date and time
      {/if}
    </span>
  </Dialog.Trigger>
  {#if open}
    <Dialog.Portal>
      <Dialog.Overlay class="shade" />
      <Dialog.Content
        class="modal surface date-dialog"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Dialog.Title class="sr-only">{label}</Dialog.Title>
        <Dialog.Description class="sr-only">
          Choose a date{timed ? " and local time" : ""}. Use the arrow keys to
          move between days.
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
