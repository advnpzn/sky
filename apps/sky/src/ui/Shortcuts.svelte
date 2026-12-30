<script lang="ts">
  const rows = [
    [["/"], "Focus search"],
    [["Ctrl", "K"], "Search on Windows or Linux"],
    [["Cmd", "K"], "Search on Mac"],
    [["W", "A", "S", "D"], "Pan the map"],
    [["Q"], "Zoom out"],
    [["E"], "Zoom in"],
    [["L"], "Toggle flight labels"],
    [["M"], "Toggle multiple selection"],
    [["T"], "Toggle all trails"],
    [["F"], "Follow or release selected aircraft"],
    [["Esc"], "Close or clear selection"],
    [["?"], "Open settings"],
  ] as const;
</script>

<details>
  <summary>Keyboard shortcuts</summary>
  <dl>
    {#each rows as [keys, action]}
      <div>
        <dt>
          {#each keys as key, i}
            {#if i && keys.length === 2}<span>+</span>{/if}
            <kbd>{key}</kbd>
          {/each}
        </dt>
        <dd>{action}</dd>
      </div>
    {/each}
  </dl>
</details>

<style>
  dl {
    margin: 0 0 10px;
    font: 450 14px/19px var(--body);
    letter-spacing: -0.1px;
  }
  dl > div {
    display: grid;
    grid-template-columns: 112px 1fr;
    gap: 12px;
    align-items: center;
    min-height: 42px;
    border-top: 1px solid var(--line);
    padding-block: 7px;
  }
  dt {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--sub);
  }
  kbd {
    min-width: 25px;
    padding: 2px 5px;
    text-align: center;
    font:
      600 13px/19px ui-monospace,
      SFMono-Regular,
      Consolas,
      monospace;
    letter-spacing: 0;
    background: var(--active-fill);
    color: var(--button-ink);
    border: 1px solid color-mix(in srgb, var(--button-ink) 24%, transparent);
    border-radius: 6px;
    box-shadow: 0 1px 0 var(--outline);
  }
  @media (width < 375px) {
    dl > div {
      grid-template-columns: 100px 1fr;
      gap: 8px;
    }
    kbd {
      min-width: 22px;
    }
  }
</style>
