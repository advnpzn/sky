<script lang="ts">
  import Toggle from "./ui/Toggle.svelte";

  import type { Aircraft } from "./data";
  import { altitude, speed, vertical, heading } from "./display.svelte";
  let {
    rows,
    select,
    metric,
  }: { rows: Aircraft[]; metric: boolean; select: (a: Aircraft) => void } =
    $props();
  const keys = [
    "hex",
    "flight",
    "reg",
    "type",
    "alt",
    "gs",
    "rate",
    "track",
    "source",
    "squawk",
    "rssi",
    "seen",
    "messages",
  ] as const;
  type Key = (typeof keys)[number];
  function cell(row: Aircraft, k: Key) {
    if (row[k] == null) return "-";
    if (k === "alt") return altitude(row.alt, metric);
    if (k === "gs") return speed(row.gs, metric);
    if (k === "track") return heading(row.track!);
    if (k === "rate") return vertical(row.rate!, metric);
    return row[k];
  }
  let columns = $state<Key[]>(
      JSON.parse(localStorage.getItem("sky.columns") || "null") ||
        keys.slice(0, 9),
    ),
    key = $state<Key>("hex"),
    asc = $state(true),
    page = $state(0);
  $effect(() => localStorage.setItem("sky.columns", JSON.stringify(columns)));
  const collator = new Intl.Collator("en", { numeric: true });
  $effect(() => {
    if (page * 50 >= rows.length && page)
      page = Math.max(0, Math.ceil(rows.length / 50) - 1);
  });
  let sorted = $derived(
    [...rows].sort(
      (a, b) =>
        collator.compare(String(a[key] ?? ""), String(b[key] ?? "")) *
        (asc ? 1 : -1),
    ),
  );
</script>

<details>
  <summary>Columns</summary>
  <div class="flex flex-wrap gap-3">
    {#each keys as k}<Toggle
        box
        label={k}
        bind:checked={
          () => columns.includes(k),
          (v) =>
            (columns = v ? [...columns, k] : columns.filter((c) => c !== k))
        }
      />{/each}
  </div>
</details>
<div class="tableScroll">
  <table>
    <thead>
      <tr>
        {#each columns as k}<th>
            <button
              onclick={() => {
                asc = key === k ? !asc : true;
                key = k;
              }}
            >
              {k}
            </button>
          </th>{/each}
      </tr>
    </thead>
    <tbody>
      {#each sorted.slice(page * 50, page * 50 + 50) as row}<tr>
          {#each columns as k}<td>
              <button onclick={() => select(row)}>{cell(row, k)}</button>
            </td>{/each}
        </tr>{/each}
    </tbody>
  </table>
</div>
<button disabled={!page} onclick={() => page--}> Previous </button><button
  disabled={(page + 1) * 50 >= rows.length}
  onclick={() => page++}
>
  Next
</button>
