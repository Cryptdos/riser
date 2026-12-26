<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { at, downloadFrom } from "../api";
  import { trying } from "../ui.svelte";
  import { pointRows, pointTotals } from "../../core/points";
  import PointsEditor from "./PointsEditor.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const rows = $derived(pointRows(p));
  const totals = $derived(pointTotals(rows));
  const types = $derived(p.types.filter((t) => t.kind === "device"));
  const count = (id: string) => p.items.filter((i) => i.typeId === id && i.status === "adopted").length;
  const get = (what: string) => trying(async () => { await e.flush(); await downloadFrom(at(e.id, `/csv/${what}`)); });
</script>

<div class="split">
  <div class="page left">
    <h3>Points on each type</h3>
    <p class="muted">Every adopted device takes its type's points.</p>
    {#each types as t (t.id)}
      <section>
        <div class="row"><span class="dot" style:background={t.colour}></span><b class="grow cut">{t.name || t.code}</b><span class="pill">{count(t.id)}</span></div>
        <label class="field">System<input value={t.system} placeholder="Ventilation" onchange={(ev) => e.editType(t.id, (x) => (x.system = ev.currentTarget.value.trim()))} /></label>
        <PointsEditor {e} {t} />
      </section>
    {:else}<p class="muted">Take something off first.</p>{/each}
  </div>
  <div class="page">
    <div class="block">
      <div class="row"><h2 class="grow">Points list</h2><button disabled={!rows.length} onclick={() => get("points")}>Export CSV</button><button disabled={!rows.length} title="In Ferrule's own points layout, for Design > Import" onclick={() => get("ferrule")}>Export for Ferrule</button></div>
      <table class="grid">
        <thead><tr><th>Outstation</th>{#each ["AI", "DI", "DO", "AO", "Wired", "Network"] as h (h)}<th class="n">{h}</th>{/each}</tr></thead>
        <tbody>
          {#each totals as t (t.panel)}<tr><td>{t.panel || "None yet"}</td>{#each [t.AI, t.DI, t.DO, t.AO, t.wired, t.net] as n, i (i)}<td class="n">{n}</td>{/each}</tr>
          {:else}<tr><td colspan="7" class="muted">No points yet.</td></tr>{/each}
        </tbody>
      </table>
    </div>
    {#if rows.length}
      <table class="grid">
        <thead><tr><th>Outstation</th><th>Tag</th><th>Device</th><th>Point</th><th>Type</th><th>Signal</th></tr></thead>
        <tbody>
          {#each rows as r, i (i)}
            <tr><td>{r.panel}</td><td><button class="quiet small" onclick={() => e.show([r.itemId])}>{r.tag}</button></td><td>{r.description}</td><td>{r.point}</td><td>{r.io}</td><td>{r.net ? r.protocol || "Network" : r.signal}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<style>
  .split { display: grid; grid-template-columns: 380px 1fr; height: 100%; }
  .left { border-right: 1px solid var(--line); }
  section { border: 1px solid var(--line); border-radius: 6px; padding: 10px; margin-bottom: 10px; display: grid; gap: 6px; }
</style>
