<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { type Flag, byTag } from "../../core/model";
  import { resolver } from "../../core/runs";
  import Num from "./Num.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const items = $derived(p.items.filter((i) => e.picked.includes(i.id)));
  const one = $derived(items.length === 1 ? items[0] : undefined);
  const type = $derived(one && p.types.find((t) => t.id === one.typeId));
  const R = $derived(resolver(p));
  const same = $derived(items.every((i) => i.typeId === items[0]?.typeId) ? items[0]?.typeId : "");
  const ids = $derived(items.map((i) => i.id));
  const each = (f: (i: (typeof items)[number]) => void) => e.edit((p) => { for (const i of p.items) if (ids.includes(i.id)) f(i); });
  const says: Record<Flag, string> = {
    "no-tag": "The drawing gives this symbol no tag. Worth asking the designer whether it's in the job.",
    "no-symbol": "No symbol was found beside this tag.",
    gone: "It isn't on the new revision.",
    "check-position": "Its tag moved with the new revision. See it's still on its symbol.",
  };
  const panelId = $derived(items.every((i) => i.panelId === items[0]?.panelId) ? (items[0]?.panelId ?? "") : "");
</script>

{#if one && type}
  <div class="row"><span class="dot" style:background={type.colour}></span><h3 class="grow">{type.name || type.code}</h3><span class="pill" class:wait={one.status === "suggested"}>{one.status === "suggested" ? "To review" : "Adopted"}</span></div>
  <p class="muted" style="margin-top: 4px">{one.source === "tag" ? "Found by its tag" : one.source === "match" ? `Found by its symbol, ${Math.round((one.score ?? 0) * 100)}% alike` : "Added by hand"}{one.autoTag ? ", numbered by Riser" : ""}</p>
  {#each one.flags ?? [] as f (f)}
    <div class="note warn">{says[f]} {#if one.status === "adopted"}<button class="small" onclick={() => e.item(one.id, (i) => (i.flags = i.flags?.filter((x) => x !== f)))}>Settled</button>{/if}</div>
  {/each}
  <label class="field">Tag<input value={one.tag} onchange={(ev) => { const v = ev.currentTarget.value.trim(); if (v) e.item(one.id, (i) => { i.tag = v; delete i.autoTag; }); else ev.currentTarget.value = one.tag; }} /></label>
{:else}
  <h3>{items.length} picked</h3>
{/if}
{#if items.some((i) => i.status === "suggested")}
  <div class="row" style="margin: 8px 0"><button class="primary" onclick={() => e.answer(ids, true)}>Adopt</button><button onclick={() => { e.answer(ids, false); e.picked = []; }}>Reject</button></div>
{/if}
<label class="field">Type<select value={same} onchange={(ev) => each((i) => (i.typeId = ev.currentTarget.value))}>{#if !same}<option value="">Several</option>{/if}{#each p.types as t (t.id)}<option value={t.id}>{t.name || t.code}</option>{/each}</select></label>
{#if type?.kind !== "panel"}
  <label class="field">{type?.kind === "riser" ? "Leads to" : "Outstation"}
    <select value={panelId} onchange={(ev) => each((i) => { if (ev.currentTarget.value) i.panelId = ev.currentTarget.value; else delete i.panelId; })}>
      <option value="">{type?.kind === "riser" ? (R.panels.length === 1 ? R.panels[0]!.tag : "Pick one") : `Nearest${one && R.panelOf(one) && !one.panelId ? ` (${R.panelOf(one)!.tag})` : ""}`}</option>
      {#each [...R.panels].sort(byTag) as x (x.id)}<option value={x.id}>{x.tag}</option>{/each}
    </select>
  </label>
{/if}
{#if one && type}
  {#if type.kind === "riser"}<label class="field">Metres from here to it<Num value={one.extraM} onset={(v) => e.item(one.id, (i) => (i.extraM = v))} /></label>{/if}
  {#if one.status === "adopted"}
    {#each type.cables.filter((c) => c.to === "nearest") as c (c.id)}
      {@const list = R.all.filter((x) => x.typeId === c.targetTypeId && x.sheetId === one.sheetId).sort(byTag)}
      <label class="field">Wired to
        <select value={one.from?.[c.id] ?? ""} onchange={(ev) => e.item(one.id, (i) => { i.from = { ...i.from }; if (ev.currentTarget.value) i.from[c.id] = ev.currentTarget.value; else delete i.from[c.id]; })}>
          <option value="">Nearest ({R.parent({ ...one, from: undefined }, c)?.tag ?? "none"})</option>
          {#each list as x (x.id)}<option value={x.id}>{x.tag}</option>{/each}
        </select>
      </label>
    {/each}
  {/if}
  <label class="field">Note<textarea rows="2" value={one.note} onchange={(ev) => e.item(one.id, (i) => (i.note = ev.currentTarget.value.trim()))}></textarea></label>
  {#if one.source === "manual"}<label class="tick"><input type="checkbox" checked={!one.added} onchange={(ev) => e.item(one.id, (i) => (i.added = !ev.currentTarget.checked))} />It's shown on the drawing</label>{/if}
{/if}
<div class="row" style="margin-top: 10px"><button class="danger" onclick={() => e.removeItems(ids)}>Delete{one ? "" : ` ${items.length}`}</button></div>
