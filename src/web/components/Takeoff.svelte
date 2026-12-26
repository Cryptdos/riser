<script lang="ts">
  import type { Editor, Tool } from "../editor.svelte";
  import { type Pt, type Rect, newType, sheetName } from "../../core/model";
  import { type Family, families, patternTest } from "../../core/text";
  import { sheetText } from "../pdf";
  import { say } from "../ui.svelte";
  import { at, downloadFrom } from "../api";
  import { trying } from "../ui.svelte";
  import Viewer from "./Viewer.svelte";
  import TypePanel from "./TypePanel.svelte";
  import ItemPanel from "./ItemPanel.svelte";
  import SheetPanel from "./SheetPanel.svelte";
  import RunPanel from "./RunPanel.svelte";

  let { e }: { e: Editor } = $props();
  let viewer = $state<Viewer>();
  const p = $derived(e.project);
  const run = $derived(e.runs.runs.find((r) => r.key === e.runKey));
  const tools: [Tool, string, string, string][] = [["select", "Select", "V", "Click to pick, Ctrl+click for more, Shift+drag for a box. Drag the sheet to move it, scroll to zoom"], ["scale", "Set scale", "C", "Click both ends of a dimension you know. Shift keeps it straight"], ["measure", "Measure", "M", "Click along what you're measuring. Esc clears it"], ["run", "Draw run", "L", "Click along the route, double-click to end. Backspace takes back a corner, Shift keeps it straight"]];
  const hint = $derived(e.tool === "example" ? `Draw a tight box round one ${e.type?.name ?? "symbol"}, without its tag. Esc to stop` : e.tool === "exclude" ? "Draw a box round what to leave out" : e.tool === "place" ? `Click where each ${e.type?.name ?? "one"} goes. Esc to stop` : tools.find((t) => t[0] === e.tool)![3]);

  // The tags on this sheet that no type covers yet.
  let found = $state.raw<{ key: string; list: Family[]; words: number }>({ key: "", list: [], words: 0 });
  $effect(() => {
    const s = e.sheet;
    if (!s) return;
    const key = `${s.id}/${s.fileId}`;
    const zones = s.exclude;
    void sheetText(e.id, s).then((t) => {
      if (e.sheetId === s.id) found = { key, list: families(t.words, zones), words: t.words.length };
    }, () => {});
  });
  const fresh = $derived(found.list.filter((f) => !p.types.some((t) => t.pattern.split(",").some((x) => x.trim() === f.pattern) || patternTest(t.pattern)(f.sample[0] ?? ""))));

  let scaling = $state.raw<{ a: Pt; b: Pt } | null>(null);
  let metres = $state("");
  function setScale(ev: Event) {
    ev.preventDefault();
    const mm = Number(metres.replace(/,/g, "")) * 1000;
    if (!(mm > 0) || !scaling) return;
    const { a, b } = scaling;
    e.editSheet(e.sheetId, (s) => (s.scale = { mmPerPt: mm / Math.hypot(a.x - b.x, a.y - b.y), source: "measured", a, b, mm }));
    scaling = null;
    metres = "";
    e.tool = "select";
    e.typeId = "";
    e.picked = [];
    say("Scale set", "good");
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
    e.runKey = "";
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
  const sure = $derived(e.waiting.filter((i) => !i.flags?.length));

  function key(ev: KeyboardEvent) {
    if (ev.target instanceof HTMLElement && ev.target.matches("input, textarea, select")) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = ev.key.toLowerCase();
    const t = tools.find((t) => t[2].toLowerCase() === k);
    if (t) e.tool = t[0];
    else if (k === "p" && e.type) e.tool = "place";
    else if (k === "f") viewer?.fit();
    else if (k === "+" || k === "=") viewer?.zoom(1.25);
    else if (k === "-") viewer?.zoom(0.8);
    else if (k === "a") answer(true);
    else if (k === "r") answer(false);
    else if (k === "arrowright" || k === "arrowdown") go(1);
    else if (k === "arrowleft" || k === "arrowup") go(-1);
    else if (k === "delete" && e.picked.length) e.removeItems(e.picked);
    else if (k === "escape") {
      if (e.tool !== "select") e.tool = "select";
      else if (e.picked.length || e.runKey) { e.picked = []; e.runKey = ""; }
      else e.typeId = "";
    } else return;
    ev.preventDefault();
  }
  const counts = $derived.by(() => {
    const m = new Map<string, { on: number; here: number; wait: number }>();
    for (const i of p.items) {
      const c = m.get(i.typeId) ?? { on: 0, here: 0, wait: 0 };
      if (i.status === "adopted") { c.on++; if (i.sheetId === e.sheetId) c.here++; }
      else if (i.status === "suggested") c.wait++;
      m.set(i.typeId, c);
    }
    return m;
  });
  function add(kind: "device" | "panel" | "riser") {
    const t = newType({ kind, name: kind === "device" ? "New device" : kind === "panel" ? "BMS outstation" : "Riser", code: kind === "device" ? "" : kind === "panel" ? "OS" : "RISER" }, p.types);
    e.edit((p) => p.types.push(t));
    e.typeId = t.id;
    e.picked = [];
    if (kind !== "device") e.tool = "place";
  }
  const hide = (id: string) => (e.hidden = e.hidden.includes(id) ? e.hidden.filter((x) => x !== id) : [...e.hidden, id]);
  let dialog = $state<HTMLDialogElement>();
  $effect(() => {
    if (scaling) dialog?.showModal();
  });
</script>

<svelte:window onkeydown={key} />

{#if e.sheet}
  <div class="takeoff">
    <aside class="left">
      <select class="sheets" value={e.sheetId} aria-label="Sheet" onchange={(ev) => { e.sheetId = ev.currentTarget.value; e.picked = []; e.runKey = ""; }}>
        {#each p.sheets as s (s.id)}<option value={s.id}>{sheetName(s)}{s.rev ? ` ${s.rev}` : ""}{s.number && s.title ? `, ${s.title}` : ""}</option>{/each}
      </select>
      <button class="link" class:on={!e.typeId && !e.picked.length && !run} onclick={() => { e.typeId = ""; e.picked = []; e.runKey = ""; }}>
        <span class="grow">Scale and sheet</span>{#if e.sheet.scale?.source === "measured"}<span class="pill">set</span>{:else}<span class="pill wait">{e.sheet.scale ? "unchecked" : "no scale"}</span>{/if}
      </button>
      <div class="row head"><h4 class="grow">Taking off</h4><button class="quiet small" disabled={!p.items.length} onclick={() => trying(async () => { await e.flush(); await downloadFrom(at(e.id, "/csv/takeoff")); })}>CSV</button></div>
      {#each p.types as t (t.id)}
        {@const c = counts.get(t.id)}
        <div class="type" class:on={e.typeId === t.id}>
          <button class="link" onclick={() => { e.typeId = t.id; e.picked = []; e.runKey = ""; }}>
            <span class="dot" style:background={t.colour}></span><span class="grow cut">{t.name || t.code}</span>
            {#if c?.wait}<span class="pill wait" title="To review">{c.wait}?</span>{/if}
            <span class="pill" title="{c?.here ?? 0} on this sheet">{c?.on ?? 0}</span>
          </button>
          <button class="quiet small eye" aria-pressed={!e.hidden.includes(t.id)} title={e.hidden.includes(t.id) ? "Show" : "Hide"} aria-label="{e.hidden.includes(t.id) ? 'Show' : 'Hide'} {t.name}" onclick={() => hide(t.id)}>{e.hidden.includes(t.id) ? "○" : "●"}</button>
        </div>
      {/each}
      <div class="row wrap" style="padding: 4px 8px">
        <button class="small" onclick={() => add("device")}>+ Device</button><button class="small" onclick={() => add("panel")}>+ Outstation</button><button class="small" onclick={() => add("riser")}>+ Riser</button>
      </div>
      {#if fresh.length}
        <div class="row head"><h4>Tags on this sheet</h4></div>
        {#each fresh as f (f.pattern)}
          <button class="link" disabled={!!e.busy} title="Such as {f.sample.join(', ')}" onclick={() => e.takeOff(f)}><span class="grow cut">{f.pattern}</span><span class="pill">{f.count}</span><span class="go">Take off</span></button>
        {/each}
      {:else if found.key && !found.words}
        <p class="muted" style="padding: 8px">This sheet has no text to read, as a scan has none. Add a device and find it by an example symbol.</p>
      {/if}
      {#if e.runs.runs.some((r) => r.sheetId === e.sheetId)}
        <div class="row head"><h4>Cables shown</h4></div>
        {#each p.cables.filter((c) => e.runs.runs.some((r) => r.cableId === c.id && r.sheetId === e.sheetId)) as c (c.id)}
          <label class="link"><input type="checkbox" checked={!e.hidden.includes(c.id)} onchange={() => hide(c.id)} /><span class="dot" style:background={c.colour}></span><span class="cut">{c.name}</span></label>
        {/each}
      {/if}
    </aside>
    <section>
      <div class="tools">
        {#each tools as [t, name, k] (t)}<button class:on={e.tool === t} title="{name} ({k})" onclick={() => (e.tool = t)}>{name}</button>{/each}
        <span class="muted cut grow">{hint}</span>
        <button class="quiet" onclick={() => viewer?.zoom(0.8)} aria-label="Zoom out">−</button><button class="quiet" onclick={() => viewer?.fit()} title="F">Fit</button><button class="quiet" onclick={() => viewer?.zoom(1.25)} aria-label="Zoom in">+</button>
      </div>
      <div class="stage"><Viewer bind:this={viewer} {e} sheet={e.sheet} onscale={(a, b) => (scaling = { a, b })} onexample={example} /></div>
      {#if e.waiting.length}
        <div class="review">
          <b>{e.waiting.length} to review</b>
          <button onclick={() => go(-1)} aria-label="Previous">‹</button><button onclick={() => go(1)} aria-label="Next">›</button>
          {#if now}
            <span class="cut">{now.tag || p.types.find((t) => t.id === now.typeId)?.name}{now.score ? `, ${Math.round(now.score * 100)}%` : ""}{now.flags?.includes("no-tag") ? ", no tag" : ""}{now.flags?.includes("no-symbol") ? ", no symbol" : ""}</span>
            <button class="primary" onclick={() => answer(true)}>Adopt (A)</button><button onclick={() => answer(false)}>Reject (R)</button>
          {/if}
          <span class="grow"></span>
          {#if sure.length}<button title="Those with nothing flagged" onclick={() => { e.answer(sure.map((i) => i.id), true); e.picked = []; }}>Adopt {sure.length === e.waiting.length ? `all ${sure.length}` : `the ${sure.length} unflagged`}</button>{/if}
          <button onclick={() => { e.answer(e.waiting.map((i) => i.id), false); e.picked = []; }}>Reject {e.waiting.length === sure.length ? "all" : "the rest"}</button>
        </div>
      {/if}
    </section>
    <aside class="right">
      {#if e.picked.length}<ItemPanel {e} />
      {:else if run}<RunPanel {e} r={run} />
      {:else if e.type}{#key e.typeId}<TypePanel {e} t={e.type} />{/key}
      {:else}<SheetPanel {e} s={e.sheet} />{/if}
    </aside>
  </div>
  {#if scaling}
    <dialog bind:this={dialog} onclose={() => (scaling = null)}>
      <form onsubmit={setScale}>
        <h3>How long is that really?</h3>
        <div class="row" style="margin: 10px 0"><!-- svelte-ignore a11y_autofocus --><input bind:value={metres} autofocus inputmode="decimal" aria-label="Metres" style="width: 120px" /> metres</div>
        <p class="muted">The longer the dimension, the closer every run.</p>
        <div class="row"><button class="primary" disabled={!(Number(metres.replace(/,/g, "")) > 0)}>Set scale</button><button type="button" onclick={() => (scaling = null)}>Cancel</button></div>
      </form>
    </dialog>
  {/if}
{:else}
  <div class="page"><p class="muted">Add a drawing first.</p><button class="primary" onclick={() => (e.tab = "drawings")}>Drawings</button></div>
{/if}

<style>
  .takeoff { display: grid; grid-template-columns: 250px minmax(0, 1fr) 310px; height: 100%; }
  aside { overflow: auto; min-height: 0; }
  .left { border-right: 1px solid var(--line); padding-bottom: 16px; }
  .right { border-left: 1px solid var(--line); padding: 12px; }
  .sheets { width: calc(100% - 16px); margin: 8px; }
  .head { padding: 12px 8px 4px 10px; }
  .link { display: flex; width: 100%; align-items: center; gap: 7px; border: 0; border-radius: 0; background: none; padding: 5px 10px; text-align: left; font-size: 13px; }
  .link:hover:not(:disabled) { background: var(--hover); }
  .link.on { background: var(--picked); }
  .go { color: var(--accent); font-size: 12px; }
  .type { display: flex; align-items: center; }
  .type.on { background: var(--picked); }
  .eye { color: var(--text-3); }
  section { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .tools, .review { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); }
  .review { border: 0; border-top: 1px solid var(--line); background: var(--warn-bg); }
  .stage { flex: 1; min-height: 0; }
  dialog { border: 1px solid var(--line-strong); border-radius: 8px; background: var(--panel); color: var(--text); padding: 18px 20px; }
</style>
