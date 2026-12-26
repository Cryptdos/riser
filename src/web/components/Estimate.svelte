<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { newId } from "../../core/model";
  import { type Section, estimate } from "../../core/estimate";
  import { at, downloadFrom, send } from "../api";
  import { say, trying } from "../ui.svelte";
  import Num from "./Num.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const est = $derived(estimate(p));
  const sections: Section[] = ["Devices", "Cables", "Points"];
  const money = (x: number | undefined) => (x === undefined ? "" : x.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const rates = [["labour", "Labour £/hour"], ["pointWired", "Wired point £ each"], ["pointNet", "Network point £ each"], ["wastePct", "Cable wastage %"], ["overheadPct", "Overheads %"], ["markupPct", "Mark-up %"]] as const;
</script>

<div class="page">
  <div class="block">
    <div class="row">
      <h2 class="grow">Estimate</h2>
      <button title="New projects start with these types, points, cables and rates" onclick={() => trying(async () => { await e.flush(); await send("POST", at(e.id, "/library")); say("New projects will start with these types, points, cables and rates", "good"); })}>Use for new projects</button>
      <button onclick={() => trying(async () => { await e.flush(); await downloadFrom(at(e.id, "/csv/estimate")); })}>Export CSV</button>
    </div>
    <div class="rates">
      {#each rates as [k, name] (k)}
        <label class="field">{name}<Num value={p.rates[k]} onset={(v) => e.edit((p) => { if (k === "wastePct" || k === "overheadPct" || k === "markupPct") p.rates[k] = v ?? 0; else if (v === undefined) delete p.rates[k]; else p.rates[k] = v; })} /></label>
      {/each}
    </div>
    <p class="muted">Leave a rate empty until you have it: an empty line is flagged, and 0 is free issue.</p>
  </div>
  <table class="grid">
    <thead><tr><th style="width: 36%">Item</th><th class="n">Quantity</th><th>Unit</th><th class="n">Supply £</th><th class="n">Hours</th><th class="n">Cost £</th><th class="n">Price each £</th><th class="n">Price £</th><th></th></tr></thead>
    <tbody>
      {#each sections as s (s)}
        {@const ls = est.lines.filter((l) => l.section === s)}
        {#if ls.length}
          <tr class="head"><td colspan="9">{s}</td></tr>
          {#each ls as l (l.key)}
            {@const t = p.types.find((t) => t.id === l.key)}
            {@const c = p.cables.find((c) => c.id === l.key)}
            <tr class:short={l.cost === undefined}>
              <td>{l.description}<div class="muted">{l.detail}</div></td>
              <td class="n">{l.qty.toLocaleString("en-GB")}</td><td>{l.unit}</td>
              <td class="n">
                {#if t}<Num value={t.supply} width="96px" label="Supply" onset={(v) => e.editType(t.id, (x) => (x.supply = v))} />
                {:else if c}<Num value={c.supply} width="96px" label="Supply a metre" onset={(v) => e.edit((p) => (p.cables.find((x) => x.id === c.id)!.supply = v))} />
                {:else}{money(l.supply)}{/if}
              </td>
              <td class="n">
                {#if t}<Num value={t.hours} width="80px" label="Hours each" onset={(v) => e.editType(t.id, (x) => (x.hours = v))} />
                {:else if c}<div class="row" style="justify-content: end"><Num value={c.hours} width="80px" label="Hours for 100 metres" onset={(v) => e.edit((p) => (p.cables.find((x) => x.id === c.id)!.hours = v))} /></div><div class="muted">per 100 m</div>{/if}
              </td>
              <td class="n">{money(l.costTotal)}</td><td class="n">{money(l.sell)}</td><td class="n">{l.cost === undefined ? "Not priced" : money(l.sellTotal)}</td><td></td>
            </tr>
          {/each}
        {/if}
      {/each}
      <tr class="head"><td colspan="9">Other items <button class="small" onclick={() => e.edit((p) => p.extras.push({ id: newId(), description: "New item", qty: 1, unit: "item" }))}>+ Item</button></td></tr>
      {#each p.extras as x, n (x.id)}
        {@const l = est.lines.find((l) => l.key === x.id)}
        <tr class:short={x.rate === undefined}>
          <td><input value={x.description} aria-label="Description" onchange={(ev) => e.edit((p) => (p.extras[n]!.description = ev.currentTarget.value.trim()))} /></td>
          <td class="n"><Num value={x.qty} width="76px" label="Quantity" onset={(v) => e.edit((p) => (p.extras[n]!.qty = v ?? 0))} /></td>
          <td><input style="width: 60px" value={x.unit} aria-label="Unit" onchange={(ev) => e.edit((p) => (p.extras[n]!.unit = ev.currentTarget.value.trim()))} /></td>
          <td class="n"><Num value={x.rate} width="96px" label="Cost each" onset={(v) => e.edit((p) => (p.extras[n]!.rate = v))} /></td>
          <td></td><td class="n">{money(l?.costTotal)}</td><td class="n">{money(l?.sell)}</td><td class="n">{x.rate === undefined ? "Not priced" : money(l?.sellTotal)}</td>
          <td><button class="quiet small" aria-label="Remove {x.description}" onclick={() => e.edit((p) => p.extras.splice(n, 1))}>✕</button></td>
        </tr>
      {/each}
      <tr class="total"><td>Total, excluding VAT</td><td></td><td></td><td></td><td class="n">{est.hours.toFixed(1)}</td><td class="n">{money(est.cost)}</td><td></td><td class="n">{money(est.sell)}</td><td></td></tr>
    </tbody>
  </table>
  {#if est.unpriced.length}<p class="note warn" style="margin-top: 12px">{est.unpriced.length} {est.unpriced.length === 1 ? "line isn't" : "lines aren't"} priced, so the total is short.</p>{/if}
</div>

<style>
  .rates { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 0 12px; max-width: 980px; }
  .head td { font-weight: 600; background: var(--raised); }
  .total td { font-weight: 700; border-top: 2px solid var(--text-3); }
  .short td:nth-child(8) { color: var(--warn); }
</style>
