<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import type { Sheet } from "../../core/model";
  import { ratioOf } from "../../core/model";

  let { e, s }: { e: Editor; s: Sheet } = $props();
  const stated = $derived(Number(/1:(\d+)/.exec(s.statedScale ?? "")?.[1]) || undefined);
  // Measured on this PDF against what the title block says: far apart, one of them is wrong.
  const off = $derived(s.scale?.source === "measured" && stated ? s.scale.mmPerPt / ((stated * 25.4) / 72) - 1 : 0);
</script>

<h3>{s.number || s.title}</h3>
<p class="muted">{s.title}{s.rev ? `, rev ${s.rev}` : ""}</p>
<h4>Scale</h4>
{#if s.scale?.source === "measured"}
  <div class="note good">Measured: {((s.scale.mm ?? 0) / 1000).toLocaleString("en-GB")} m on the drawing, so 1:{ratioOf(s.scale.mmPerPt)} on this PDF.</div>
  {#if Math.abs(off) > 0.03}<div class="note warn">The title block says {s.statedScale}, which is {Math.abs(off * 100).toFixed(0)}% {off > 0 ? "smaller" : "larger"}. Measure a second dimension to be sure.</div>{/if}
{:else if s.scale}
  <div class="note warn">Using 1:{s.scale.ratio} as stated. Measure a known dimension to check it.</div>
{:else}
  <div class="note warn">Not set, so nothing on this sheet can be measured.</div>
{/if}
<div class="row wrap">
  <button class:primary={s.scale?.source !== "measured"} class:on={e.tool === "scale"} onclick={() => (e.tool = "scale")}>Measure a known dimension</button>
  {#if stated && !s.scale}<button onclick={() => e.editSheet(s.id, (s) => (s.scale = { mmPerPt: (stated * 25.4) / 72, source: "stated", ratio: stated }))}>Use 1:{stated} for now</button>{/if}
  {#if s.scale}<button class="quiet" onclick={() => e.editSheet(s.id, (s) => delete s.scale)}>Clear</button>{/if}
</div>
{#if s.statedScale}<p class="muted" style="margin-top: 6px">The title block says {s.statedScale}. This PDF is {Math.round((s.w * 25.4) / 72)} × {Math.round((s.h * 25.4) / 72)} mm.</p>{/if}
<h4>Left out of the search</h4>
<p class="muted">The title block and legend, so their symbols aren't counted.</p>
{#each s.exclude as z, i (i)}
  <div class="row" style="margin-bottom: 4px"><span class="grow">Area {i + 1} <span class="muted">{Math.round((z.w / s.w) * 100)}% × {Math.round((z.h / s.h) * 100)}%</span></span><button class="quiet small" onclick={() => e.editSheet(s.id, (s) => s.exclude.splice(i, 1))}>Remove</button></div>
{/each}
<button class:on={e.tool === "exclude"} onclick={() => (e.tool = "exclude")}>+ Area</button>

<style>
  h4 { margin: 16px 0 6px; padding-top: 10px; border-top: 1px solid var(--line); }
</style>
