<script lang="ts">
  /** The floating browser over the left of the drawing, as Ferrule's: the project's sheets, and what's being taken off. */
  import type { Editor } from "../editor.svelte";
  import { newType, sheetName } from "../../core/model";
  import { type Family, families, isGeneric, patternTest } from "../../core/text";
  import { oneOut } from "../../core/tags";
  import { sheetText } from "../pdf";
  import { places } from "../ui.svelte";
  import Icon from "./Icon.svelte";

  let { e, width = $bindable(0), onadd }: { e: Editor; width?: number; onadd: () => void } = $props();
  const p = $derived(e.project);
  const kept = (places.get("browser") as unknown as { shut?: string[]; away?: boolean }) ?? {};
  let shut = $state.raw(new Set<string>(kept.shut));
  let away = $state(!!kept.away);
  let find = $state("");
  let open = $state.raw(new Set<string>());
  const look = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    open = next;
  };
  const words = $derived(find.trim().toLowerCase());
  const sheets = $derived(p.sheets.map((s, i) => ({ s, i })).filter(({ s }) => !words || `${s.number} ${s.title} ${s.rev}`.toLowerCase().includes(words)));
  /** What's on a sheet, a line to a type. */
  const on = (id: string) => p.types.flatMap((t) => { const mine = p.items.filter((i) => i.sheetId === id && i.typeId === t.id && i.status !== "rejected"); return mine.length ? [{ t, n: mine.filter((i) => i.status === "adopted").length, wait: mine.filter((i) => i.status === "suggested").length }] : []; });
  $effect(() => {
    places.set("browser", { shut: [...shut], away } as never);
    width = away ? 0 : 256;
  });
  const fold = (k: string) => {
    const next = new Set(shut);
    if (!next.delete(k)) next.add(k);
    shut = next;
  };

  const counts = $derived.by(() => {
    const m = new Map<string, { on: number; here: number; wait: number }>();
    for (const i of p.items) {
      for (const k of [i.typeId, i.sheetId]) {
        const c = m.get(k) ?? { on: 0, here: 0, wait: 0 };
        if (i.status === "adopted") {
          c.on++;
          if (i.sheetId === e.sheetId) c.here++;
        } else if (i.status === "suggested") c.wait++;
        m.set(k, c);
      }
    }
    return m;
  });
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
  /** A type its code is a letter away from: probably that, misspelt. */
  const likely = (f: Family) => (isGeneric(f.pattern) ? undefined : p.types.find((t) => t.code.length >= 3 && oneOut(f.code.toUpperCase(), t.code.toUpperCase())));
  function add(kind: "device" | "panel" | "riser") {
    const t = newType({ kind, name: kind === "device" ? "New device" : kind === "panel" ? "BMS outstation" : "Riser", code: kind === "device" ? "" : kind === "panel" ? "OS" : "RISER" }, p.types);
    e.edit((p) => p.types.push(t));
    e.pick({ type: t.id });
    if (kind !== "device") e.tool = "place";
  }
  const hide = (id: string) => (e.hidden = e.hidden.includes(id) ? e.hidden.filter((x) => x !== id) : [...e.hidden, id]);
  const cables = $derived(p.cables.filter((c) => e.runs.runs.some((r) => r.cableId === c.id && r.sheetId === e.sheetId)));
  const laid = $derived(p.containment.filter((c) => p.routes.some((r) => r.kindId === c.id && r.sheetId === e.sheetId)));
</script>

{#snippet eye(id: string, name: string)}
  <button class="quiet small eye" aria-pressed={!e.hidden.includes(id)} title={e.hidden.includes(id) ? "Show" : "Hide"} aria-label="{e.hidden.includes(id) ? 'Show' : 'Hide'} {name}" onclick={() => hide(id)}>{e.hidden.includes(id) ? "○" : "●"}</button>
{/snippet}
{#snippet sec(k: string, name: string, n?: number)}
  <button class="sec" aria-expanded={!shut.has(k)} onclick={() => fold(k)}>{shut.has(k) ? "▸" : "▾"} {name}{#if n !== undefined}<span class="n">{n}</span>{/if}</button>
{/snippet}

{#if away}
  <button class="tab" title="Show the browser: sheets and what's taken off" onclick={() => (away = false)}><Icon name="expand" size={14} /> Browser</button>
{:else}
  <div class="browser">
    <div class="head"><span class="grow">Browser</span><button class="icon" title="Fold the browser away" aria-label="Fold the browser away" onclick={() => (away = true)}><Icon name="collapse" size={14} /></button></div>
    <div class="body">
      {@render sec("sheets", "Sheets", p.sheets.length)}
      {#if !shut.has("sheets")}
        {#if p.sheets.length > 5}<input class="find" type="search" placeholder="Find a sheet…" aria-label="Find a sheet" bind:value={find} />{/if}
        <div class="sheets">
          {#each sheets as { s, i } (s.id)}
            {@const c = counts.get(s.id)}
            <div class="pair" class:on={s.id === e.sheetId}><button class="quiet tri" aria-expanded={open.has(s.id)} aria-label="What's on {sheetName(s)}" title="Show what's on it" onclick={() => look(s.id)}>{open.has(s.id) ? "▾" : "▸"}</button>
            <button class="srow" class:on={s.id === e.sheetId} title="{sheetName(s)}{s.title ? `, ${s.title}` : ''}{s.rev ? `, rev ${s.rev}` : ''}" onclick={() => e.pick({ sheet: s.id, ...(e.typeId ? { type: e.typeId } : {}) })}>
              <span class="n no">{i + 1}</span><span class="grow cut">{s.title || sheetName(s)}</span>
              {#if s.scale?.source !== "measured"}<span class="pill wait" title={s.scale ? "Its scale is only as stated" : "No scale yet"}>{s.scale ? "scale?" : "no scale"}</span>{/if}
              {#if c?.wait}<span class="pill wait" title="To review">{c.wait}?</span>{/if}<span class="n">{c?.on ?? 0}</span>
            </button></div>
            {#if open.has(s.id)}
              {#each on(s.id) as x (x.t.id)}<button class="srow what" onclick={() => e.pick({ sheet: s.id, type: x.t.id })}><span class="dot" style:background={x.t.colour}></span><span class="grow cut">{x.t.name || x.t.code}</span>{#if x.wait}<span class="pill wait" title="To review">{x.wait}?</span>{/if}<span class="n">{x.n}</span></button>{:else}<p class="muted what">Nothing taken off yet</p>{/each}
            {/if}
          {:else}<p class="muted what">No sheet's called that</p>{/each}
          <button class="srow add" disabled={!!e.busy} onclick={onadd}>+ Sheets from PDFs…</button>
        </div>
      {/if}
      {@render sec("types", "Taking off")}
      {#if !shut.has("types")}
        {#each p.types as t (t.id)}
          {@const c = counts.get(t.id)}
          <div class="pair" class:on={e.typeId === t.id}>
            <button class="srow" class:on={e.typeId === t.id} onclick={() => e.pick({ type: t.id })}>
              <span class="dot" style:background={t.colour}></span><span class="grow cut">{t.name || t.code}</span>
              {#if c?.wait}<span class="pill wait" title="To review">{c.wait}?</span>{/if}<span class="n" title="{c?.here ?? 0} on this sheet">{c?.on ?? 0}</span>
            </button>{@render eye(t.id, t.name)}
          </div>
        {/each}
        <div class="row wrap" style="padding: 5px 8px"><button class="small" onclick={() => add("device")}>+ Device</button><button class="small" onclick={() => add("panel")}>+ Outstation</button><button class="small" onclick={() => add("riser")}>+ Riser</button></div>
      {/if}
      {#if fresh.length}
        {@render sec("tags", "Tags on this sheet", fresh.length)}
        {#if !shut.has("tags")}
          {#each fresh as f (f.pattern)}
            {@const as = likely(f)}
            <div class="pair"><button class="srow" disabled={!!e.busy} title="Such as {f.sample.join(', ')}" onclick={() => { e.tab = "takeoff"; void e.takeOff(f); }}><span class="grow cut">{f.pattern}</span><span class="n">{f.count}</span><span class="go">Take off</span></button>{#if as}<button class="quiet small go" disabled={!!e.busy} title="Take them off as {as.name || as.code}, misspelt on the drawing" onclick={() => { e.tab = "takeoff"; void e.takeOff(f, as.id); }}>as {as.code}</button>{/if}</div>
          {/each}
        {/if}
      {:else if found.key && !found.words}
        <p class="muted" style="padding: 8px">This sheet has no text to read, as a scan has none. Add a device and find it by an example symbol.</p>
      {/if}
      {#if cables.length || laid.length}
        {@render sec("shown", "Cables and containment")}
        {#if !shut.has("shown")}
          {#each [...laid, ...cables] as c (c.id)}<div class="pair"><span class="srow"><span class="dot" style:background={c.colour}></span><span class="grow cut">{c.name}</span></span>{@render eye(c.id, c.name)}</div>{/each}
        {/if}
      {/if}
    </div>
  </div>
{/if}

<style>
  .browser { position: absolute; top: 8px; left: 8px; max-height: calc(100% - 16px); width: 246px; z-index: 18; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px var(--shadow); }
  .head { display: flex; align-items: center; padding: 3px 3px 3px 10px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-2); border-bottom: 1px solid var(--line); background: var(--raised); border-radius: 6px 6px 0 0; }
  .body { overflow: hidden auto; min-height: 0; padding-bottom: 6px; }
  .sec { display: flex; gap: 5px; width: 100%; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: none; text-align: left; padding: 5px 8px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-2); }
  .sec:first-child { border-top: 0; }
  .sec .n { color: var(--text-3); }
  .sec:hover { background: var(--hover); }
  .sheets { max-height: 34vh; overflow: auto; }
  .find { display: block; width: calc(100% - 16px); margin: 0 8px 5px; padding: 2px 6px; font-size: 12.5px; }
  .tri { flex: none; width: 18px; padding: 2px 0 2px 5px; font-size: 11px; color: var(--text-3); }
  .tri + .srow { padding-left: 2px; }
  .tri + .srow.on { box-shadow: none; }
  .sheets .pair.on { box-shadow: inset 3px 0 0 var(--accent); }
  .what { padding: 2px 8px 2px 42px; margin: 0; font-size: 12.5px; }
  .no { min-width: 16px; text-align: right; }
  .add { color: var(--accent); padding-left: 30px; }
  .pair { display: flex; align-items: center; }
  .pair .srow { min-width: 0; }
  .pair.on { background: var(--picked); }
  .eye { color: var(--text-3); }
  .go { color: var(--accent); font-size: 12px; }
  .tab { position: absolute; top: 8px; left: 8px; z-index: 18; display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-2); background: var(--panel); border: 1px solid var(--line); border-radius: 5px; padding: 5px 9px; box-shadow: 0 3px 10px var(--shadow); }
</style>
