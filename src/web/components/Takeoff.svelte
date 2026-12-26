<script lang="ts">
  /** The drawing, with its browser and properties over it and a grid under it: Takeoff's items, or Runs' cables. */
  import type { Editor } from "../editor.svelte";
  import { type Pt, type Rect, ratioOf, sheetName, shortSpan } from "../../core/model";
  import { places, say } from "../ui.svelte";
  import Browser from "./Browser.svelte";
  import FloatBox from "./FloatBox.svelte";
  import ItemsGrid from "./ItemsGrid.svelte";
  import Properties from "./Properties.svelte";
  import RunsGrid from "./RunsGrid.svelte";
  import Viewer from "./Viewer.svelte";
  import { TOOLS } from "../tools";

  let { e, props = $bindable(), grid, onadd }: { e: Editor; /** The properties are showing. */ props: boolean; grid: { takeoff: boolean; runs: boolean }; onadd: () => void } = $props();
  let viewer = $state<Viewer>();
  let browserW = $state(0);
  const p = $derived(e.project);
  const open = $derived(e.tab === "runs" ? grid.runs : grid.takeoff);
  export const zoom = (by: number) => viewer?.zoom(by);
  export const fit = () => viewer?.fit();

  let scaling = $state.raw<{ a: Pt; b: Pt } | null>(null);
  let metres = $state("");
  const real = $derived(Number(metres.replace(/,/g, "")) * 1000);
  /** What it would make the scale, and what's worth a second look before it's set. */
  const would = $derived.by(() => {
    if (!scaling) return undefined;
    const pt = Math.hypot(scaling.a.x - scaling.b.x, scaling.a.y - scaling.b.y);
    const stated = Number(/1:(\d+)/.exec(e.sheet?.statedScale ?? "")?.[1]) || undefined;
    const is = real > 0 ? real / pt / (25.4 / 72) : undefined;
    return { is: real > 0 ? ratioOf(real / pt) : "", stated, atStated: stated && (pt * 25.4 * stated) / 72 / 1000, off: is && stated ? is / stated - 1 : 0, short: shortSpan((pt * 25.4) / 72) };
  });
  function setScale(ev: Event) {
    ev.preventDefault();
    if (!(real > 0) || !scaling) return;
    const { a, b } = scaling;
    const mmPerPt = real / Math.hypot(a.x - b.x, a.y - b.y);
    e.editSheet(e.sheetId, (s) => (s.scale = { mmPerPt, source: "measured", a, b, mm: real }));
    say(`Scale set: ${sheetName(e.sheet!)} is 1:${ratioOf(mmPerPt)}`, "good");
    scaling = null;
    metres = "";
    e.tool = "select";
    e.pick();
  }
  async function example(r: Rect) {
    e.tool = "select";
    if (!e.type) return;
    if (r.w < 4 || r.h < 4) return say("That's too small to look for", "error");
    e.editType(e.type.id, (t) => t.examples.push({ sheetId: e.sheetId, box: r }));
    await e.find([e.sheetId]);
  }

  // Reviewing: one at a time, the doubtful first.
  const now = $derived(e.waiting.find((i) => e.picked.includes(i.id)));
  function go(step: number) {
    const w = e.waiting;
    if (!w.length) return;
    const n = now ? w.indexOf(now) + step : 0;
    const i = w[(n + w.length) % w.length]!;
    e.picked = [i.id];
    e.runKey = e.routeId = "";
    e.look = { ids: [i.id], n: (e.look?.n ?? 0) + 1 };
  }
  function answer(yes: boolean) {
    const i = now;
    if (!i) return go(0);
    const next = e.waiting[e.waiting.indexOf(i) + 1] ?? e.waiting[0];
    e.answer([i.id], yes);
    e.picked = [];
    if (next && next.id !== i.id) {
      e.picked = [next.id];
      e.look = { ids: [next.id], n: (e.look?.n ?? 0) + 1 };
    }
  }
  const nowDoubts = $derived((now && e.doubts.get(now.id)) ?? []);
  const meant = $derived(nowDoubts.find((d) => d.meant)?.meant);
  const sure = $derived(e.waiting.filter((i) => !e.doubts.has(i.id)));
  const everywhere = $derived(p.items.filter((i) => i.status === "suggested" && !e.doubts.has(i.id) && (!e.typeId || i.typeId === e.typeId)));

  function key(ev: KeyboardEvent) {
    if (ev.target instanceof HTMLElement && ev.target.matches("input, textarea, select, [role=grid], dialog *")) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = ev.key.toLowerCase();
    const t = TOOLS.find((t) => t.key.toLowerCase() === k);
    if (t) e.tool = t.tool;
    else if (k === "p" && e.type) e.tool = "place";
    else if (k === "f") viewer?.fit();
    else if (k === "+" || k === "=") viewer?.zoom(1.25);
    else if (k === "-") viewer?.zoom(0.8);
    else if (k === "a" && e.waiting.length) answer(true);
    else if (k === "r" && e.waiting.length) answer(false);
    else if (k === "arrowright" || k === "arrowdown") go(1);
    else if (k === "arrowleft" || k === "arrowup") go(-1);
    else if (k === "delete") {
      const free = p.runs.find((r) => `free:${r.id}` === e.runKey);
      if (e.picked.length) e.removeItems(e.picked);
      else if (e.routeId) e.edit((p) => (p.routes = p.routes.filter((r) => r.id !== e.routeId)));
      else if (free) {
        e.edit((p) => (p.runs = p.runs.filter((r) => r.id !== free.id)));
        e.runKey = "";
      } else return;
    } else if (k === "escape") {
      if (e.tool !== "select") e.tool = "select";
      else if (e.picked.length || e.runKey || e.routeId) {
        e.picked = [];
        e.runKey = e.routeId = "";
      } else e.typeId = "";
    } else return;
    ev.preventDefault();
  }

  // The grid's height, its top edge dragged.
  let h = $state((places.get("bench") as unknown as { h?: number })?.h ?? 270);
  let box: HTMLDivElement;
  function size(ev: PointerEvent) {
    ev.preventDefault();
    const bottom = box.getBoundingClientRect().bottom;
    const move = (m: PointerEvent) => (h = Math.round(Math.max(120, Math.min(box.clientHeight - 140, bottom - m.clientY))));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      places.set("bench", { h } as never);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
</script>

<svelte:window onkeydown={key} />

<div class="bench" bind:this={box}>
  <div class="stage">
    {#if e.sheet}<Viewer bind:this={viewer} {e} sheet={e.sheet} left={browserW} right={props ? 326 : 0} raise={e.waiting.length && e.tab === "takeoff" ? 46 : 0} onprops={() => (props = true)} onscale={(a, b) => (scaling = { a, b })} onexample={example} />
    {:else}<div class="none"><p>Add this project's drawings to start.</p><button class="primary" onclick={onadd}>+ PDFs…</button></div>{/if}
    <Browser {e} bind:width={browserW} {onadd} />
    {#if props}<Properties {e} onclose={() => (props = false)} />{/if}
    {#if e.waiting.length && e.tab === "takeoff"}
      <div class="review" style:left="{browserW + 14}px" style:right="{props ? 330 : 10}px">
        <b>{e.waiting.length} to review</b>
        <button class="small" onclick={() => go(-1)} aria-label="Previous">‹</button><button class="small" onclick={() => go(1)} aria-label="Next">›</button>
        {#if now}
          <span class="cut">{now.tag || p.types.find((t) => t.id === now.typeId)?.name}{now.score ? `, ${Math.round(now.score * 100)}%` : ""}{nowDoubts.length ? `. ${nowDoubts.map((d) => d.text).join(". ")}` : ""}</span>
          {#if meant}<button class="small" title="Correct its tag. The drawing's is kept beside it" onclick={() => e.retag(now.id, meant)}>Make it {meant}</button>{/if}
          <button class="small primary" onclick={() => answer(true)}>Adopt (A)</button><button class="small" onclick={() => answer(false)}>Reject (R)</button>
        {/if}
        <span class="grow"></span>
        {#if sure.length}<button class="small" title="Those with nothing doubtful about them" onclick={() => { e.answer(sure.map((i) => i.id), true); e.picked = []; }}>Adopt {sure.length === e.waiting.length ? `all ${sure.length}` : `the ${sure.length} unflagged`}</button>{/if}
        {#if everywhere.length > sure.length}<button class="small" title="Those with nothing flagged, on every sheet of the project" onclick={() => { e.answer(everywhere.map((i) => i.id), true); e.picked = []; }}>Adopt {everywhere.length} on every sheet</button>{/if}
        <button class="small" onclick={() => { e.answer(e.waiting.map((i) => i.id), false); e.picked = []; }}>Reject {e.waiting.length === sure.length ? "all" : "the rest"}</button>
      </div>
    {/if}
  </div>
  {#if open}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="sizer" role="separator" aria-orientation="horizontal" title="Drag to size the grid" onpointerdown={size}></div>
    <div class="under" style:height="{h}px">{#if e.tab === "runs"}<RunsGrid {e} />{:else}<ItemsGrid {e} />{/if}</div>
  {/if}
</div>
{#if scaling}
  <FloatBox title="Set scale" store="scale" window width={330} top={180} onclose={() => (scaling = null)}>
    <form onsubmit={setScale}>
      <b>How long is that really?</b>
      <div class="row"><!-- svelte-ignore a11y_autofocus --><input bind:value={metres} autofocus inputmode="decimal" aria-label="Metres" style="width: 120px" /> metres</div>
      {#if would?.is}<p>That makes this sheet <b>1:{would.is}</b>.</p>{/if}
      {#if would && Math.abs(would.off) > 0.03}<p class="note warn">The title block says 1:{would.stated}, where this would be {would.atStated!.toFixed(2)} m. Set this way, every run is {Math.abs(would.off * 100).toFixed(0)}% {would.off < 0 ? "shorter" : "longer"}.</p>{/if}
      {#if would?.short}<p class="note warn">{would.short}</p>{:else if !would?.is}<p class="muted">The longer the dimension, the closer every run.</p>{/if}
      <div class="row"><button class="primary" disabled={!(real > 0)}>Set scale</button><button type="button" onclick={() => (scaling = null)}>Cancel</button></div>
    </form>
  </FloatBox>
{/if}

<style>
  .bench { display: flex; flex-direction: column; height: 100%; min-width: 0; }
  .stage { flex: 1; min-height: 0; position: relative; }
  .none { height: 100%; background: var(--desk); display: grid; place-content: center; justify-items: center; }
  .sizer { flex: none; height: 6px; background: var(--raised); border-top: 1px solid var(--line-strong); cursor: row-resize; touch-action: none; }
  .sizer:hover { background: var(--picked); }
  .under { flex: none; min-height: 0; }
  .review { position: absolute; bottom: 10px; z-index: 17; display: flex; align-items: center; gap: 6px; padding: 7px 10px; border: 1px solid var(--warn); border-radius: 6px; background: var(--warn-bg); box-shadow: 0 4px 16px var(--shadow); overflow: hidden; }
  form { display: grid; gap: 9px; padding: 14px; }
  form p { margin: 0; }
</style>
