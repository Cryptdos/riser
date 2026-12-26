<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { type DeviceType, newId } from "../../core/model";
  import { picture } from "../pdf";
  import { say } from "../ui.svelte";
  import Num from "./Num.svelte";
  import PointsEditor from "./PointsEditor.svelte";

  let { e, t }: { e: Editor; t: DeviceType } = $props();
  const p = $derived(e.project);
  const set = (f: (t: DeviceType) => void) => e.editType(t.id, f);
  const others = $derived(p.types.filter((x) => x.id !== t.id && x.kind === "device"));
  const n = $derived(p.items.filter((i) => i.typeId === t.id && i.status === "adopted").length);
  let asking = $state(false);
  let host = $state("");
  const pic = (x: DeviceType["examples"][number]) => {
    const s = p.sheets.find((s) => s.id === x.sheetId);
    return s ? picture(e.id, s, x.box, 220) : Promise.reject();
  };
</script>

<div class="row"><input type="color" value={t.colour} aria-label="Colour" onchange={(ev) => set((t) => (t.colour = ev.currentTarget.value))} /><input class="grow" style="font-weight: 600" value={t.name} aria-label="Name" onchange={(ev) => set((x) => (x.name = ev.currentTarget.value.trim() || t.name))} /></div>
<div class="two" style="margin-top: 9px">
  <label class="field">Code<input value={t.code} onchange={(ev) => set((t) => (t.code = ev.currentTarget.value.trim()))} /></label>
  <label class="field">Is
    <select value={t.kind} onchange={(ev) => set((t) => (t.kind = ev.currentTarget.value as DeviceType["kind"]))}><option value="device">A device</option><option value="panel">An outstation</option><option value="riser">A riser to an outstation on another sheet</option></select>
  </label>
</div>

{#if t.kind !== "riser"}
  <h4>Find on the drawing</h4>
  <label class="field">Tags like<input value={t.pattern} placeholder="VAV-*" onchange={(ev) => set((t) => (t.pattern = ev.currentTarget.value.trim()))} /></label>
  <div class="examples">
    {#each t.examples as x, i (x.sheetId + x.box.x + x.box.y)}
      <div class="ex">
        {#await pic(x) then src}<img {src} alt="Example {i + 1}" />{:catch}<span class="muted">?</span>{/await}
        <button class="small" aria-label="Remove example {i + 1}" onclick={() => set((t) => t.examples.splice(i, 1))}>✕</button>
      </div>
    {/each}
    <button class:on={e.tool === "example"} onclick={() => (e.tool = e.tool === "example" ? "select" : "example")}>+ Example symbol</button>
  </div>
  <p class="muted">
    {#if t.examples.length}Found by shape, with or without a tag, turned and mirrored too. Add another example where a shape is drawn another way.{:else}Draw a tight box round one symbol, without its tag, and Riser finds every shape like it. No tags are needed.{/if}
  </p>
  {#if t.examples.length}
    <label class="field">How alike: {t.strictness === undefined ? "worked out from the results" : `${Math.round(t.strictness * 100)}% or more`}
      <span class="row"><input class="grow" type="range" min="0.5" max="0.98" step="0.01" value={t.strictness ?? 0.65} disabled={!!e.busy} onchange={(ev) => { set((t) => (t.strictness = Number(ev.currentTarget.value))); void e.find([e.sheetId]); }} />{#if t.strictness !== undefined}<button class="small" disabled={!!e.busy} onclick={() => { set((t) => delete t.strictness); void e.find([e.sheetId]); }}>Auto</button>{/if}</span>
    </label>
    <label class="tick"><input type="checkbox" checked={!!t.anySize} onchange={(ev) => set((t) => (t.anySize = ev.currentTarget.checked))} />Larger and smaller too<span class="muted">, slower</span></label>
    <label class="tick"><input type="checkbox" checked={!!t.anyAngle} onchange={(ev) => set((t) => (t.anyAngle = ev.currentTarget.checked))} />At any angle<span class="muted">, slower</span></label>
  {/if}
  <div class="row wrap">
    <button class="primary" disabled={!!e.busy || (!t.pattern && !t.examples.length)} onclick={() => e.find([e.sheetId])}>Find on this sheet</button>
    {#if p.sheets.length > 1}<button disabled={!!e.busy || (!t.pattern && !t.examples.length)} onclick={() => e.find(p.sheets.map((s) => s.id))}>On every sheet</button>{/if}
  </div>
{/if}

<h4>Add what isn't drawn</h4>
<div class="row wrap">
  <button class:on={e.tool === "place"} onclick={() => (e.tool = e.tool === "place" ? "select" : "place")}>Place by hand</button>
  {#if others.length && t.kind === "device"}
    <select bind:value={host} aria-label="One beside every"><option value="">One beside every…</option>{#each others as o (o.id)}<option value={o.id}>{o.name || o.code}</option>{/each}</select>
    {#if host}<button onclick={() => { const n = e.addBeside(t.id, host); say(n ? `${n} added, tagged after their ${p.types.find((x) => x.id === host)?.code}` : "Each has one already, or none is adopted yet", n ? "good" : "plain"); host = ""; }}>Add</button>{/if}
  {/if}
</div>

{#if t.kind === "device"}
  <h4>Cables from each</h4>
  {#each t.cables as c, i (c.id)}
    <div class="cable">
      <select value={c.cableId} aria-label="Cable" onchange={(ev) => set((t) => (t.cables[i]!.cableId = ev.currentTarget.value))}>{#each p.cables as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</select>
      <select value={c.to === "nearest" ? c.targetTypeId : c.to} aria-label="Runs to" onchange={(ev) => set((t) => { const v = ev.currentTarget.value; const r = t.cables[i]!; if (v === "panel" || v === "bus") { r.to = v; delete r.targetTypeId; } else { r.to = "nearest"; r.targetTypeId = v; } })}>
        <option value="panel">back to the outstation</option><option value="bus">on a bus from the outstation</option>
        {#each others as o (o.id)}<option value={o.id}>to the nearest {o.name || o.code}</option>{/each}
      </select>
      <div class="row">
        <label class="row muted">Allow <Num value={c.allowance} width="58px" label="Allowance in metres" onset={(v) => set((t) => (t.cables[i]!.allowance = v ?? 0))} /> m a run</label>
        <label class="row muted">× <Num value={c.qty} min={1} step="1" width="48px" label="Cables side by side" onset={(v) => set((t) => (t.cables[i]!.qty = Math.max(1, Math.round(v ?? 1))))} /></label>
        <span class="grow"></span><button class="quiet small" aria-label="Remove cable" onclick={() => set((t) => t.cables.splice(i, 1))}>✕</button>
      </div>
    </div>
  {/each}
  <button class="small" disabled={!p.cables.length} onclick={() => set((t) => t.cables.push({ id: newId(), cableId: p.cables[0]!.id, to: "panel", allowance: 3, qty: 1 }))}>+ Cable</button>

  <h4>Points</h4>
  <PointsEditor {e} {t} />
{/if}
{#if t.kind !== "riser"}
  <h4>Cost of each</h4>
  <div class="two">
    <label class="field">Supply £<Num value={t.supply} onset={(v) => set((t) => (t.supply = v))} /></label>
    <label class="field">Hours to install<Num value={t.hours} onset={(v) => set((t) => (t.hours = v))} /></label>
  </div>
  <label class="field">Description for the bid<input value={t.note} onchange={(ev) => set((t) => (t.note = ev.currentTarget.value.trim()))} /></label>
{/if}
<div class="row" style="margin-top: 14px">
  {#if asking}<button class="danger" onclick={() => e.removeType(t.id)}>Delete it and its {n} adopted</button><button onclick={() => (asking = false)}>Keep</button>
  {:else}<button class="danger" onclick={() => (asking = true)}>Delete type</button>{/if}
</div>

<style>
  h4 { margin: 16px 0 6px; padding-top: 10px; border-top: 1px solid var(--line); }
  .examples { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
  .ex { position: relative; border: 1px solid var(--line-strong); border-radius: 4px; padding: 3px; background: #fff; }
  .ex img { display: block; max-width: 96px; max-height: 60px; }
  .ex button { position: absolute; right: -6px; top: -8px; padding: 0 5px; }
  .cable { display: grid; gap: 4px; padding: 7px; border: 1px solid var(--line); border-radius: 5px; margin-bottom: 6px; }
</style>
