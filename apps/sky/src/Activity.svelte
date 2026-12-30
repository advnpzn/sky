<script lang="ts">
  import { api } from "./data";
  let { choose }: { choose: (ts: number) => void } = $props();
  const today = new Date();
  let month = $state(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1) / 1000,
  );
  function shift(ts: number, n: number) {
    const d = new Date(ts * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) / 1000;
  }
  const next = $derived(shift(month, 1));
  let entries = $state.raw<{ ts: number; sessions: number }[]>([]),
    busy = $state(true),
    failed = $state(false),
    retry = $state(0);
  const label = new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  $effect(() => {
    void retry;
    const ctl = new AbortController();
    busy = true;
    failed = false;
    api<typeof entries>(
      "history/days?start=" + month + "&end=" + next,
      ctl.signal,
    )
      .then((v) => {
        if (!ctl.signal.aborted) entries = v;
      })
      .catch(() => {
        if (!ctl.signal.aborted) failed = true;
      })
      .finally(() => {
        if (!ctl.signal.aborted) busy = false;
      });
    return () => ctl.abort();
  });
  const dates = $derived(
    Array.from({ length: (next - month) / 86400 }, (_, i) => ({
      t: month + i * 86400,
      n: entries.find((e) => e.ts === month + i * 86400)?.sessions ?? 0,
    })),
  );
</script>

<div class="month">
  <button
    class="link"
    disabled={month <= 0}
    onclick={() => (month = shift(month, -1))}
  >
    Earlier
  </button>
  <strong>{label.format(month * 1000)}</strong>
  <button
    class="link"
    disabled={next > Date.now() / 1000}
    onclick={() => (month = next)}
  >
    Later
  </button>
</div>
{#if failed}<button class="link" onclick={() => retry++}>Retry calendar</button>
{:else if busy}<progress aria-label="Loading recorded days"></progress>
{:else}
  <div class="days">
    {#each ["S", "M", "T", "W", "T", "F", "S"] as day}<small>
        {day}
      </small>{/each}
    {#each dates as { t, n }, i}
      <button
        disabled={!n}
        aria-label={new Date(t * 1000).toISOString().slice(0, 10) +
          ", " +
          n +
          " flights"}
        style:grid-column-start={i
          ? undefined
          : new Date(month * 1000).getUTCDay() + 1}
        onclick={() => choose(t)}
      >
        {i + 1}
      </button>
    {/each}
  </div>
  <small>Days with flight starts in UTC</small>
{/if}

<style>
  .month {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    text-align: center;
    gap: 3px;
  }
  .days button {
    min-width: 0;
    padding: 6px 0;
    border-radius: 12px;
  }
  .days button:enabled {
    background: var(--fill);
    color: var(--accent);
    font-weight: 650;
  }
</style>
