<script lang="ts">
  import { watch } from "./watch.svelte";
  import Toggle from "./ui/Toggle.svelte";
  import Choice from "./ui/Choice.svelte";
  let value = $state(""),
    message = $state("");
  function add() {
    const code = value.trim().toUpperCase();
    if (!/^~?[A-Z0-9-]{2,16}$/.test(code)) {
      message = "Enter a callsign, address or registration";
      return;
    }
    if (!watch.rules.includes(code)) watch.rules.push(code);
    value = message = "";
  }
  async function permission() {
    try {
      watch.system = (await Notification.requestPermission()) === "granted";
    } catch {
      watch.system = false;
    }
    message = watch.system
      ? ""
      : "Notifications are unavailable. Sky will show alerts here.";
  }
</script>

<details>
  <summary>Watchlist and alerts</summary>
  <p>
    Watch saved aircraft and exact registrations, callsigns or ICAO addresses on
    this browser.
  </p>
  <form
    onsubmit={(e) => {
      e.preventDefault();
      add();
    }}
  >
    <input
      aria-label="Watch aircraft"
      placeholder="VT-ABC or SKY123"
      bind:value
      maxlength="16"
    /><button class="soft">Add</button>
  </form>
  {#each watch.rules as code}<button
      class="link"
      onclick={() => (watch.rules = watch.rules.filter((v) => v !== code))}
    >
      Remove {code}
    </button>{/each}
  <Toggle label="Alerts while Sky is open" bind:checked={watch.enabled} />
  {#if watch.enabled}
    <Choice
      label="Cooldown"
      options={[
        [5, "5 minutes"],
        [15, "15 minutes"],
        [30, "30 minutes"],
        [60, "1 hour"],
      ]}
      bind:value={watch.minutes}
    />
    <p>Quiet hours in device time</p>
    <div class="times">
      <label>From<input type="time" bind:value={watch.from} /></label><label>
        Until<input type="time" bind:value={watch.until} />
      </label>
    </div>
    {#if "Notification" in window}<button
        class="link"
        onclick={() => (watch.system ? (watch.system = false) : permission())}
      >
        {watch.system ? "Disable" : "Enable"} browser notifications
      </button>{/if}
  {/if}
  {#if message}<small role="status">{message}</small>{/if}
</details>

<style>
  form,
  .times {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  input {
    max-width: 100%;
    min-width: 0;
    color: var(--ink);
    background: var(--fill);
    padding: 9px;
    border-radius: 10px;
  }
  form input {
    flex: 1;
  }
  label {
    display: grid;
    gap: 4px;
  }
  p {
    margin: 8px 0;
    font-size: 13px;
  }
</style>
