<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import type { Run } from "../../core/runs";
  import Num from "./Num.svelte";

  let { e, r }: { e: Editor; r: Run } = $props();
  const p = $derived(e.project);
  const free = $derived(p.runs.find((x) => x.id === r.freeId));
  const cable = $derived(p.cables.find((c) => c.id === r.cableId));
  const set = (f: (x: NonNullable<typeof free>) => void) => e.edit((p) => f(p.runs.find((x) => x.id === r.freeId)!));
  const m = (x: number | undefined) => (x === undefined ? "No scale" : `${x.toFixed(1)} m`);
</script>

{#if free}
  <h3>Drawn run</h3>
  <label class="field" style="margin-top: 8px">Name<input value={free.name} onchange={(ev) => set((x) => (x.name = ev.currentTarget.value.trim()))} /></label>
  <label class="field">Cable<select value={free.cableId} onchange={(ev) => set((x) => (x.cableId = ev.currentTarget.value))}>{#each p.cables as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
  <div class="two">
    <label class="field">Allowance m<Num value={free.allowance} onset={(v) => set((x) => (x.allowance = v ?? 0))} /></label>
    <label class="field">Cables<Num value={free.qty} min={1} step="1" onset={(v) => set((x) => (x.qty = Math.max(1, Math.round(v ?? 1))))} /></label>
  </div>
{:else}
  <h3>{r.from} to {r.to}</h3>
  <p class="muted"><span class="dot" style:background={cable?.colour}></span> {cable?.name}{r.bus ? `, ${r.bus}` : ""}</p>
{/if}
<table class="grid" style="margin: 6px 0 10px">
  <tbody>
    <tr><td>Route, {r.drawn ? "as drawn" : "square to the building"}</td><td class="n">{m(r.routeM)}</td></tr>
    <tr><td>Allowance</td><td class="n">{r.allowanceM.toFixed(1)} m</td></tr>
    {#if r.qty > 1}<tr><td>Cables</td><td class="n">× {r.qty}</td></tr>{/if}
    <tr><td><b>Total</b></td><td class="n"><b>{m(r.totalM)}</b></td></tr>
  </tbody>
</table>
<p class="muted">Drag a blue dot to bend the route, and a square to move a corner.</p>
{#if free}<button class="danger" onclick={() => { e.edit((p) => (p.runs = p.runs.filter((x) => x.id !== r.freeId))); e.runKey = ""; }}>Delete run</button>
{:else if r.drawn}<button onclick={() => e.edit((p) => delete p.paths[r.key])}>Back to right-angle</button>{/if}
