<script lang="ts">
  import { untrack } from "svelte";
  import { Calendar, Dialog } from "bits-ui";
  import { parseDate, type DateValue } from "@internationalized/date";
  import { now } from "../data";
  import { day, local, epoch, display, zone } from "../display.svelte";
  import Symbol from "./Symbol.svelte";
  import Choice from "./Choice.svelte";

  let {
    label,
    initial,
    timed,
    clearable,
    min,
    max,
    apply,
  }: {
    label: string;
    initial: string;
    timed: boolean;
    clearable: boolean;
    min?: string;
    max?: string;
    apply: (value: string) => void;
  } = $props();

  // Keep a private draft. Only Done or Clear may change an archive query.
  const seed = untrack(() => initial || local(now()));
  let date = $state.raw<DateValue>(parseDate(seed.slice(0, 10)));
  let month = $state.raw<DateValue>(parseDate(seed.slice(0, 10)));
  let hour = $state(Number(seed.slice(11, 13)));
  let minute = $state(Number(seed.slice(14, 16)));
  const two = (i: number) => String(i).padStart(2, "0");
  const numbers = (length: number) =>
    Array.from({ length }, (_, i): [number, string] => [i, two(i)]);
  const hours = $derived(
    display.hour12
      ? numbers(12).map(([i]): [number, string] => [i, two(i || 12)])
      : numbers(24),
  );
  const minutes = numbers(60);
  const monthOptions = Array.from({ length: 12 }, (_, i): [number, string] => [
    i + 1,
    new Date(2020, i, 1).toLocaleString("en-GB", { month: "long" }),
  ]);
  const today = day(now());
  const first = $derived(parseDate(min?.slice(0, 10) || "1970-01-01"));
  const last = $derived(parseDate(max?.slice(0, 10) || today));
  const years = $derived(
    Array.from(
      { length: last.year - first.year + 1 },
      (_, i): [number, string] => [last.year - i, String(last.year - i)],
    ),
  );
  const monthsInYear = $derived(
    monthOptions.filter(
      ([id]) =>
        (month.year !== first.year || id >= first.month) &&
        (month.year !== last.year || id <= last.month),
    ),
  );
  function jump(target: DateValue) {
    month =
      target.compare(first) < 0
        ? first
        : target.compare(last) > 0
          ? last
          : target;
  }
  const next = $derived(
    date.toString() + (timed ? "T" + two(hour) + ":" + two(minute) : ""),
  );
  const browsing = $derived(
    month.month !== date.month || month.year !== date.year,
  );
  const error = $derived.by(() => {
    if (timed && local(epoch(next)) !== next)
      return "This time does not exist in your time zone.";
    if (min && (timed ? next <= min : next < min)) return "Choose a later end.";
    if (max && (timed ? next >= max : next > max))
      return "Choose an earlier start.";
    return "";
  });
  function jumpToToday() {
    const stamp = local(now());
    date = month = parseDate(stamp.slice(0, 10));
    hour = Number(stamp.slice(11, 13));
    minute = Number(stamp.slice(14, 16));
  }
</script>

<div class="date-actions">
  <Dialog.Close>Cancel</Dialog.Close>
  <strong>{label}</strong>
  <button
    class="date-done"
    disabled={!!error || browsing}
    onclick={() => apply(next)}
  >
    Done
  </button>
</div>
<div class="date-layout">
  <Calendar.Root
    type="single"
    value={date}
    onValueChange={(v) => {
      if (v) date = v;
    }}
    bind:placeholder={month}
    class="sky-calendar"
    calendarLabel={label}
    locale="en-GB"
    weekdayFormat="short"
    weekStartsOn={1}
    fixedWeeks
    preventDeselect
    initialFocus
    minValue={first}
    maxValue={last}
  >
    {#snippet children({ months, weekdays })}
      <div class="month-bar">
        <Choice
          compact
          label="Month"
          options={monthsInYear}
          bind:value={() => month.month, (m) => jump(month.set({ month: m }))}
        />
        <Choice
          compact
          label="Year"
          options={years}
          bind:value={() => month.year, (y) => jump(month.set({ year: y }))}
        />
        <Calendar.PrevButton aria-label="Previous month">
          <Symbol name="chevron_left" size={19} />
        </Calendar.PrevButton>
        <Calendar.NextButton aria-label="Next month">
          <Symbol name="chevron_right" size={19} />
        </Calendar.NextButton>
      </div>
      {#each months as page}
        <Calendar.Grid
          aria-label={monthOptions[page.value.month - 1][1] +
            " " +
            page.value.year}
        >
          <Calendar.GridHead>
            <Calendar.GridRow>
              {#each weekdays as weekday}<Calendar.HeadCell>
                  {weekday}
                </Calendar.HeadCell>{/each}
            </Calendar.GridRow>
          </Calendar.GridHead>
          <Calendar.GridBody>
            {#each page.weeks as week}
              <Calendar.GridRow>
                {#each week as d}
                  <Calendar.Cell date={d} month={page.value}>
                    <Calendar.Day class="calendar-day" />
                  </Calendar.Cell>
                {/each}
              </Calendar.GridRow>
            {/each}
          </Calendar.GridBody>
        </Calendar.Grid>
      {/each}
    {/snippet}
  </Calendar.Root>
  <div class="date-tools">
    {#if timed}
      <div class="time-row">
        <span class="zone-label" title={zone()}>
          {zone().split("/").at(-1)?.replaceAll("_", " ")}
        </span>
        <Choice
          label="Hour"
          compact
          options={hours}
          bind:value={
            () => (display.hour12 ? hour % 12 : hour),
            (h) => (hour = h + (display.hour12 && hour >= 12 ? 12 : 0))
          }
        />
        <span aria-hidden="true">:</span>
        <Choice label="Minute" compact options={minutes} bind:value={minute} />
        {#if display.hour12}
          <Choice
            label="Period"
            compact
            options={[
              [0, "AM"],
              [12, "PM"],
            ]}
            bind:value={
              () => (hour >= 12 ? 12 : 0), (v) => (hour = (hour % 12) + v)
            }
          />
        {/if}
      </div>
    {/if}
    {#if browsing}<p class="date-hint" role="status">
        Select a day to continue
      </p>{:else if error}<p class="date-error" role="alert">{error}</p>{/if}
    <div class="date-links">
      <button disabled={today > last.toString()} onclick={jumpToToday}>
        {timed ? "Now" : "Today"}
      </button>
      {#if clearable}<button onclick={() => apply("")}>Clear</button>{/if}
    </div>
  </div>
</div>
