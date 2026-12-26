<script lang="ts" module>
  export type PropRow = {
    key: string;
    cat: string;
    label?: string;
    /** What it's for, at the foot while it's picked. */
    why?: string;
    warn?: boolean;
  } & (
    | { kind: "text" | "area"; value: string; mixed?: boolean; list?: string[]; hint?: string; set: (v: string) => void }
    | { kind: "number"; value: number | undefined; mixed?: boolean; unit?: string; hint?: string; min?: number; set: (v: number | undefined) => void }
    | { kind: "select"; value: string; mixed?: boolean; options: { v: string; label: string; group?: string }[]; set: (v: string) => void }
    | { kind: "tick"; value: boolean; mixed?: boolean; set: (v: boolean) => void }
    | { kind: "colour"; value: string; set: (v: string) => void }
    | { kind: "read"; value: string; strong?: boolean }
    | { kind: "note"; tone: "warn" | "stop" | "good" | "plain"; value: string }
    | { kind: "acts"; acts: { label: string; run: () => void; primary?: boolean; danger?: boolean; on?: boolean; off?: boolean; title?: string }[] }
    | { kind: "held"; body: Snippet }
  );
</script>

<script lang="ts">
  /**
   * The property grid, after Ferrule's and WPF's: a name and its value to a row, under headings that fold, by category or
   * A to Z, with a search. A value reads as plain words until it's pointed at. What the picked row is for is at the foot.
   */
  import type { Snippet } from "svelte";
  import { num, places, say } from "../ui.svelte";

  let { rows, of = "", store, colour = "" }: { rows: PropRow[]; of?: string; store: string; colour?: string } = $props();
  let find = $state("");
  let az = $state(false);
  let picked = $state("");
  const kept = (places.get("props") as unknown as { shut?: string[] })?.shut ?? [];
  let shut = $state.raw(new Set<string>(kept));
  const fold = (c: string) => {
    const next = new Set(shut);
    if (!next.delete(c)) next.add(c);
    shut = next;
    places.set("props", { shut: [...next] } as never);
  };
  const shown = $derived.by(() => {
    const t = find.trim().toLowerCase();
    return t ? rows.filter((r) => `${r.label ?? ""} ${r.cat} ${"value" in r ? r.value : ""}`.toLowerCase().includes(t)) : rows;
  });
  const groups = $derived.by(() => {
    if (az) return [{ cat: "", rows: shown.filter((r) => r.label).sort((a, b) => a.label!.localeCompare(b.label!)) }];
    const m = new Map<string, PropRow[]>();
    for (const r of shown) m.set(r.cat, [...(m.get(r.cat) ?? []), r]);
    return [...m].map(([cat, rows]) => ({ cat, rows }));
  });
  const why = $derived(rows.find((r) => r.key === picked));
  const id = (r: PropRow) => `pg-${store}-${r.key}`;
</script>

<div class="pgrid">
  {#if of}<div class="of">{#if colour}<span class="dot" style:background={colour}></span>{/if}{of}</div>{/if}
  <div class="head">
    <button class="small" class:on={!az} title="By category" aria-label="By category" aria-pressed={!az} onclick={() => (az = false)}>☰</button>
    <button class="small" class:on={az} title="A to Z" aria-label="A to Z" aria-pressed={az} onclick={() => (az = true)}>A↓</button>
    <input type="search" placeholder="Search" aria-label="Search the properties" bind:value={find} />
  </div>
  <div class="body">
    {#each groups as g (g.cat)}
      {#if g.cat}<button class="cat" aria-expanded={!shut.has(g.cat)} onclick={() => fold(g.cat)}><span class="tri">{shut.has(g.cat) ? "▸" : "▾"}</span>{g.cat}</button>{/if}
      {#if !shut.has(g.cat) || find.trim()}
        {#each g.rows as r (r.key)}
          {#if r.kind === "note"}<div class="note {r.tone}">{r.value}</div>
          {:else if r.kind === "acts"}
            <div class="acts">{#each r.acts as a (a.label)}<button class="small" class:primary={a.primary} class:danger={a.danger} class:on={a.on} disabled={a.off} title={a.title} onclick={a.run}>{a.label}</button>{/each}</div>
          {:else if r.kind === "held"}<div class="held">{@render r.body()}</div>
          {:else}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="row" class:tall={r.kind === "area"} class:on={picked === r.key} class:warn={r.warn} onpointerdown={() => (picked = r.key)} onfocusin={() => (picked = r.key)}>
              <label for={id(r)} title={r.label}>{r.label}</label>
              {#if r.kind === "text"}
                <input id={id(r)} class="ed" title={r.mixed ? "" : r.value} value={r.mixed ? "" : r.value} placeholder={r.mixed ? "(mixed)" : r.hint} list={r.list ? `${id(r)}-l` : undefined} onchange={(e) => { const v = e.currentTarget.value.trim(); r.set(v); e.currentTarget.value = r.mixed ? v : (rows.find((x) => x.key === r.key) as { value?: string })?.value ?? v; }} />
                {#if r.list}<datalist id="{id(r)}-l">{#each r.list as o (o)}<option value={o}></option>{/each}</datalist>{/if}
              {:else if r.kind === "area"}
                <textarea id={id(r)} class="ed" rows="3" placeholder={r.mixed ? "(mixed)" : r.hint} value={r.mixed ? "" : r.value} onchange={(e) => r.set(e.currentTarget.value.trim())}></textarea>
              {:else if r.kind === "number"}
                <span class="box"><input id={id(r)} class="n" inputmode="decimal" value={r.mixed ? "" : (r.value ?? "")} placeholder={r.mixed ? "(mixed)" : r.hint} onchange={(e) => { const v = num(e.currentTarget.value); if (v !== undefined && !(v >= (r.min ?? 0))) { say(`${r.label} takes a number${r.min === undefined ? ", 0 or more" : ` from ${r.min}`}`, "error"); e.currentTarget.value = String(r.value ?? ""); } else { r.set(v); e.currentTarget.value = String(v ?? ""); } }} />{#if r.unit}<span class="unit">{r.unit}</span>{/if}</span>
              {:else if r.kind === "select"}
                <select id={id(r)} class="ed" value={r.mixed ? "\0" : r.value} onchange={(e) => r.set(e.currentTarget.value)}>{#if r.mixed}<option value={"\0"} disabled>(mixed)</option>{/if}{#each r.options.filter((o) => !o.group) as o (o.v)}<option value={o.v}>{o.label}</option>{/each}{#each new Set(r.options.flatMap((o) => o.group ?? [])) as g (g)}<optgroup label={g}>{#each r.options.filter((o) => o.group === g) as o (o.v)}<option value={o.v}>{o.label}</option>{/each}</optgroup>{/each}</select>
              {:else if r.kind === "tick"}
                <span class="box tk"><input id={id(r)} type="checkbox" checked={r.value} indeterminate={r.mixed} onchange={(e) => r.set(e.currentTarget.checked)} /></span>
              {:else if r.kind === "colour"}
                <span class="box tk"><input id={id(r)} type="color" value={r.value} onchange={(e) => r.set(e.currentTarget.value)} /></span>
              {:else if r.kind === "read"}<span class="read" class:strong={r.strong} title={r.value}>{r.value}</span>{/if}
            </div>
          {/if}
        {/each}
      {/if}
    {:else}<p class="muted" style="padding: 10px">Nothing found.</p>{/each}
  </div>
  {#if why?.why}<div class="why"><b>{why.label}</b> {why.why}</div>{/if}
</div>

<style>
  .pgrid { display: flex; flex-direction: column; min-height: 0; flex: 1; font-size: 12.5px; }
  .of { display: flex; align-items: center; gap: 6px; padding: 7px 10px 0; font-weight: 600; font-size: 13px; }
  .head { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--line); flex: none; }
  .head input { flex: 1; height: 24px; padding: 0 6px; font-size: 12px; }
  .body { overflow: hidden auto; min-height: 0; flex: 1; }
  .cat { display: flex; align-items: center; gap: 4px; width: 100%; height: 25px; padding: 0 6px; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: var(--raised); font-weight: 700; font-size: 12.5px; text-align: left; }
  .cat:first-child { border-top: 0; }
  .tri { width: 12px; color: var(--text-3); font-weight: 400; }
  .row { display: grid; grid-template-columns: minmax(90px, 41%) 1fr; align-items: center; gap: 0; min-height: 26px; padding: 0 6px 0 18px; border-top: 1px solid var(--line); }
  .row.on { background: var(--picked); }
  .row label { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-right: 1px solid var(--line); line-height: 25px; align-self: stretch; }
  .row.warn label { color: var(--warn); }
  .ed, .box { height: 24px; width: 100%; min-width: 0; font-size: 12.5px; border: 1px solid transparent; border-radius: 2px; background: transparent; padding: 0 5px; }
  textarea.ed { height: auto; padding: 3px 5px; }
  .box { display: flex; align-items: center; padding: 0 5px 0 0; }
  .box .n { flex: 1; min-width: 0; height: 22px; border: 0; background: none; padding: 0 5px; font-size: 12.5px; outline: none; }
  .box.tk { padding-left: 5px; }
  .box input[type="checkbox"] { margin: 0; }
  .box input[type="color"] { height: 20px; }
  .unit { color: var(--text-3); white-space: nowrap; }
  .row:hover .ed, .row:hover .box:not(.tk) { border-color: var(--line-strong); }
  .ed:focus, .box:not(.tk):focus-within { border-color: var(--accent); background: var(--field); outline: none; }
  .read { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; user-select: text; }
  .read.strong { font-weight: 700; }
  .note { margin: 6px 8px; }
  .acts { display: flex; flex-wrap: wrap; gap: 5px; padding: 6px 8px; border-top: 1px solid var(--line); }
  .held { padding: 6px 8px; border-top: 1px solid var(--line); }
  .why { border-top: 1px solid var(--line); padding: 6px 10px; color: var(--text-2); font-size: 12px; min-height: 34px; flex: none; }
</style>
