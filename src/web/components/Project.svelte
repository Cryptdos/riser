<script lang="ts">
  import type { Editor, Tab } from "../editor.svelte";
  import { trying } from "../ui.svelte";
  import Settings from "./Settings.svelte";
  import Drawings from "./Drawings.svelte";
  import Takeoff from "./Takeoff.svelte";
  import Runs from "./Runs.svelte";
  import Points from "./Points.svelte";
  import Estimate from "./Estimate.svelte";
  import Bid from "./Bid.svelte";

  let { editor: e }: { editor: Editor } = $props();
  const tabs: [Tab, string][] = [["drawings", "Drawings"], ["takeoff", "Takeoff"], ["runs", "Runs"], ["points", "Points"], ["estimate", "Estimate"], ["bid", "Bid"]];
  let checksOpen = $state(false);
  let settings = $state(false);
  const worst = $derived(e.checks.find((c) => c.level !== "note")?.level);
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches("input:not([type=checkbox]), textarea, select") || t.isContentEditable);

  function key(ev: KeyboardEvent) {
    if (!(ev.ctrlKey || ev.metaKey) || typing(ev.target)) return;
    const k = ev.key.toLowerCase();
    if (k === "z") {
      ev.preventDefault();
      if (ev.shiftKey) e.redo();
      else e.undo();
    } else if (k === "y") {
      ev.preventDefault();
      e.redo();
    }
  }
  function drop(ev: DragEvent) {
    ev.preventDefault();
    const files = [...(ev.dataTransfer?.files ?? [])].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (files.length && !e.busy) void e.addPdfs(files);
  }
  const saved = { saved: "Saved", waiting: "Saving…", saving: "Saving…", failed: "Not saved", clash: "Not saved" };
</script>

<svelte:window onkeydown={key} ondragover={(ev) => ev.preventDefault()} ondrop={drop} />

<div class="shell">
  <header>
    <a href="#/" title="All projects"><img src="/riser.svg" alt="All projects" width="24" /></a>
    <input class="name" value={e.project.name} aria-label="Project name" onchange={(ev) => { const v = ev.currentTarget.value.trim(); if (v) e.edit((p) => (p.name = v)); else ev.currentTarget.value = e.project.name; }} />
    <nav>
      {#each tabs as [t, name] (t)}<button class="tab" class:on={e.tab === t} aria-current={e.tab === t ? "page" : undefined} onclick={() => (e.tab = t)}>{name}</button>{/each}
    </nav>
    <span class="grow"></span>
    <button class="quiet" disabled={!e.canUndo} onclick={() => e.undo()} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
    <button class="quiet" disabled={!e.canRedo} onclick={() => e.redo()} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
    <span class="muted" class:bad={e.saving === "failed" || e.saving === "clash"}>{saved[e.saving]}</span>
    <button class:on={checksOpen} onclick={() => (checksOpen = !checksOpen)}>Check <span class="pill {worst === 'stop' ? 'stop' : worst === 'warn' ? 'wait' : ''}">{e.checks.filter((c) => c.level !== "note").length}</span></button>
    <button class="quiet" onclick={() => (settings = true)}>Settings</button>
  </header>
  {#if e.saving === "clash"}
    <div class="bar">
      This project was changed somewhere else while you had changes here.
      <button onclick={() => trying(() => e.reload())}>Load theirs, losing mine</button>
      <button onclick={() => trying(() => e.keepMine())}>Keep mine, replacing theirs</button>
    </div>
  {/if}
  {#if e.busy}<div class="busy" role="status">{e.busy}</div>{/if}
  <main>
    {#if e.tab === "drawings"}<Drawings {e} />
    {:else if e.tab === "takeoff"}<Takeoff {e} />
    {:else if e.tab === "runs"}<Runs {e} />
    {:else if e.tab === "points"}<Points {e} />
    {:else if e.tab === "estimate"}<Estimate {e} />
    {:else}<Bid {e} />{/if}
    {#if checksOpen}
      <aside class="checks">
        <div class="row"><h3 class="grow">Check</h3><button class="quiet small" onclick={() => (checksOpen = false)} aria-label="Close">✕</button></div>
        {#each e.checks as c (c.text)}
          <button
            class="note {c.level === 'stop' ? 'stop' : c.level === 'warn' ? 'warn' : ''}"
            onclick={() => {
              if (c.itemIds?.length) e.show(c.itemIds);
              else if (c.sheetId) { e.sheetId = c.sheetId; e.typeId = ""; e.picked = []; e.tab = "takeoff"; }
              else if (c.tab) e.tab = c.tab;
            }}>{c.text}</button>
        {:else}
          <div class="note good">Nothing to look at.</div>
        {/each}
      </aside>
    {/if}
  </main>
</div>
{#if settings}<Settings onclose={() => (settings = false)} />{/if}

<style>
  .shell { height: 100%; display: flex; flex-direction: column; }
  header { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-bottom: 1px solid var(--line); }
  header a { display: flex; }
  .name { border-color: transparent; background: none; font-weight: 600; font-size: 14px; width: 210px; }
  .name:hover, .name:focus { border-color: var(--line-strong); background: var(--field); }
  nav { display: flex; gap: 2px; }
  .tab { border-color: transparent; background: none; font-size: 13.5px; padding: 5px 11px; }
  .tab.on { background: var(--picked); color: var(--text); font-weight: 600; }
  .bad { color: var(--error); font-weight: 600; }
  .pill.stop { background: var(--error-bg); color: var(--error); }
  .bar { display: flex; gap: 10px; align-items: center; padding: 7px 14px; background: var(--warn-bg); color: var(--warn); }
  .busy { padding: 6px 14px; background: var(--picked); font-size: 13px; font-variant-numeric: tabular-nums; }
  main { flex: 1; min-height: 0; position: relative; }
  .checks { position: absolute; right: 12px; top: 10px; width: 360px; max-height: calc(100% - 24px); overflow: auto; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 6px; padding: 10px 12px; box-shadow: 0 8px 28px var(--shadow); z-index: 20; }
  .checks .note { display: block; width: 100%; text-align: left; white-space: normal; margin: 6px 0 0; border-color: transparent; }
</style>
