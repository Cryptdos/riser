<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { newId, nextColour, sheetName } from "../../core/model";
  import { cableTotals } from "../../core/runs";
  import { at, downloadFrom } from "../api";
  import { trying } from "../ui.svelte";
  import Num from "./Num.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const totals = $derived(new Map(cableTotals(p, e.runs.runs).map((t) => [t.cableId, t])));
  let only = $state("");
  const list = $derived(e.runs.runs.filter((r) => !only || r.cableId === only));
  const used = (id: string) => p.types.some((t) => t.cables.some((c) => c.cableId === id)) || p.runs.some((r) => r.cableId === id);
  const m = (x: number | undefined) => (x === undefined ? "No scale" : x.toFixed(1));
</script>

<div class="page">
  <div class="block">
    <div class="row">
      <h2 class="grow">Cables</h2>
      <label class="row muted">Wastage <Num value={p.rates.wastePct} width="64px" label="Wastage" onset={(v) => e.edit((p) => (p.rates.wastePct = v ?? 0))} /> %</label>
      <button onclick={() => e.edit((p) => p.cables.push({ id: newId(), name: "New cable", colour: nextColour(p.cables.map((c) => c.colour)), busMax: 0 }))}>+ Cable</button>
    </div>
    <table class="grid">
      <thead><tr><th></th><th style="width: 34%">Cable</th><th class="n">Most on a bus</th><th class="n">Supply £/m</th><th class="n">Hours per 100 m</th><th class="n">Runs</th><th class="n">Measured m</th><th class="n">With wastage m</th><th></th></tr></thead>
      <tbody>
        {#each p.cables as c, n (c.id)}
          {@const t = totals.get(c.id)}
          <tr>
            <td><input type="color" value={c.colour} aria-label="Colour" onchange={(ev) => e.edit((p) => (p.cables[n]!.colour = ev.currentTarget.value))} /></td>
            <td><input value={c.name} aria-label="Cable" onchange={(ev) => e.edit((p) => (p.cables[n]!.name = ev.currentTarget.value.trim() || c.name))} /></td>
            <td class="n"><Num value={c.busMax || undefined} step="1" width="80px" label="Most on a bus" placeholder="any" onset={(v) => e.edit((p) => (p.cables[n]!.busMax = Math.round(v ?? 0)))} /></td>
            <td class="n"><Num value={c.supply} width="90px" label="Supply a metre" onset={(v) => e.edit((p) => (p.cables[n]!.supply = v))} /></td>
            <td class="n"><Num value={c.hours} width="90px" label="Hours for 100 metres" onset={(v) => e.edit((p) => (p.cables[n]!.hours = v))} /></td>
            <td class="n">{t?.runs ?? 0}</td>
            <td class="n">{t ? t.netM.toFixed(1) : ""}{#if t?.unscaled}<div class="muted">{t.unscaled} not measured</div>{/if}</td>
            <td class="n"><b>{t ? t.orderM : ""}</b></td>
            <td class="n"><button class="quiet small" disabled={used(c.id)} title={used(c.id) ? "In use" : ""} onclick={() => e.edit((p) => p.cables.splice(n, 1))}>Remove</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="block">
    <div class="row">
      <h2 class="grow">Cable schedule</h2>
      <select bind:value={only} aria-label="Cable shown"><option value="">Every cable</option>{#each p.cables as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select>
      <button disabled={!e.runs.runs.length} onclick={() => trying(async () => { await e.flush(); await downloadFrom(at(e.id, "/csv/runs")); })}>Export CSV</button>
    </div>
    {#each e.runs.problems as x, i (i)}<div class="note stop">{x.text} <button class="small" onclick={() => e.show([x.itemId])}>Show</button></div>{/each}
    {#if list.length}
      <table class="grid">
        <thead><tr><th>From</th><th>To</th><th>Cable</th><th>Bus</th><th>Drawing</th><th>Route</th><th class="n">Route m</th><th class="n">Allowance m</th><th class="n">Cables</th><th class="n">Total m</th></tr></thead>
        <tbody>
          {#each list as r (r.key)}
            <tr class="go" onclick={() => { e.sheetId = r.sheetId; e.picked = []; e.typeId = ""; e.runKey = r.key; e.tab = "takeoff"; }}>
              <td>{r.from}</td><td>{r.to}</td><td><span class="dot" style:background={p.cables.find((c) => c.id === r.cableId)?.colour}></span> {p.cables.find((c) => c.id === r.cableId)?.name}</td><td>{r.bus ?? ""}</td>
              <td class="muted">{sheetName(p.sheets.find((s) => s.id === r.sheetId)!)}</td><td class="muted">{r.drawn ? "Drawn" : "Right-angle"}</td>
              <td class="n">{m(r.routeM)}</td><td class="n">{r.allowanceM.toFixed(1)}</td><td class="n">{r.qty}</td><td class="n">{m(r.totalM)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}<p class="muted">No runs yet. Give a device type a cable, in Takeoff, and each one gets its run.</p>{/if}
  </div>
</div>

<style>
  .go { cursor: pointer; }
  .go:hover { background: var(--hover); }
</style>
