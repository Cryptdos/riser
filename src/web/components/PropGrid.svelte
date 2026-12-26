<script lang="ts" module>
  /** Where a row's value comes from: elsewhere (its type's, the nearest) reads faint; set here, it can be reset. */
  export interface From {
    /** Said in the pane at the foot: "its type", "the nearest". */
    elsewhere?: string;
    /** Set on this one, against what it would otherwise be. */
    here?: boolean;
    reset?: () => void;
  }
  export type PropRow = {
    key: string;
    cat: string;
    label?: string;
    /** What it's for, at the foot while it's picked. */
    why?: string;
    warn?: boolean;
    /** An ⓘ after its value, with this on hover. */
    info?: string;
    from?: From;
    /** A link after its value, as Ferrule's: "Its type…". */
    after?: { label: string; run: () => void; title?: string; danger?: boolean };
  } & (
    | { kind: "text" | "area"; value: string; mixed?: boolean; list?: string[]; hint?: string; suggested?: { value: string; why: string }; set: (v: string) => void }
    | { kind: "number"; value: number | undefined; mixed?: boolean; unit?: string; hint?: string; min?: number; set: (v: number | undefined) => void }
    | {
        kind: "select";
        value: string;
        mixed?: boolean;
        options: { v: string; label: string; group?: string }[];
        set: (v: string) => void;
        /** Typed into, its list narrowed to what matches: for a long list, such as the cables. */
        search?: boolean;
        /** What's typed that's on no list is kept, as the value this makes of it: a cable of any name. */
        other?: (typed: string) => string;
      }
    | { kind: "choices"; value: string; mixed?: boolean; options: { v: string; label: string; title?: string }[]; set: (v: string) => void }
    | { kind: "tick"; value: boolean; mixed?: boolean; set: (v: boolean) => void }
    | { kind: "colour"; value: string; set: (v: string) => void }
    | { kind: "read"; value: string; strong?: boolean }
    | { kind: "note"; tone: "warn" | "stop" | "good" | "plain"; value: string }
    | { kind: "acts"; acts: { label: string; run: () => void; primary?: boolean; danger?: boolean; on?: boolean; off?: boolean; title?: string }[] }
    | { kind: "held"; body: Snippet }
  );
  /** What it's of, at its top: a name, or a list to step to one of several picked. */
  export type Of = string | { value: string; options: { v: string; label: string }[]; step: (v: string) => void };
  /** A category's own button, at its heading's right. */
  export interface CatAction {
    label: string;
    title?: string;
    run: () => void;
    off?: boolean;
  }
</script>

<script lang="ts">
  /**
   * The property grid, after Ferrule's and WPF's: a name and its value to a row, under headings that fold, by category or
   * A to Z, with a search. A value reads as plain words until it's pointed at. A list is Riser's own drop-down, narrowed as
   * it's typed; a value that comes from elsewhere reads faint, and one set here can be reset. What the picked row is for,
   * where its value is from and its category are in the pane at the foot.
   */
  import type { Snippet } from "svelte";
  import { keepIn, popAt, portal } from "../popat";
  import { num, places, say } from "../ui.svelte";

  let { rows, of = "", store, colour = "", actions = {} }: { rows: PropRow[]; of?: Of; store: string; colour?: string; actions?: Record<string, CatAction> } = $props();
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
  const faint = (r: PropRow) => !!r.from?.elsewhere && !r.from.here;

  // A list of its own (Ferrule's combo): all of it from its ▾ or ↓, narrowed as it's typed; ↑ ↓ and Enter pick, Esc closes.
  let dropped = $state("");
  let typed = $state<{ key: string; text: string } | null>(null);
  let active = $state(-1);
  let anchor = $state<HTMLElement>();
  /** Kept by Enter: the change that follows isn't kept again. */
  let keptBy = "";
  type Text = Extract<PropRow, { kind: "text" | "area" }>;
  const picks = (r: Text): string[] => {
    const all = r.list ?? [];
    const t = typed?.key === r.key ? typed.text.trim().toLowerCase() : "";
    return !t || t === r.value.toLowerCase() ? all : all.filter((o) => o.toLowerCase().includes(t));
  };
  function openList(r: PropRow, from: HTMLElement | null) {
    anchor = (from?.closest(".box") as HTMLElement | null) ?? undefined;
    dropped = r.key;
    active = -1;
  }
  function commitText(r: Text, v: string, box?: HTMLInputElement | null) {
    typed = null;
    dropped = "";
    const t = v.trim();
    if (r.mixed ? t : t !== r.value) r.set(t);
    if (box) box.value = r.mixed ? t : ((rows.find((x) => x.key === r.key) as Text | undefined)?.value ?? t);
  }
  // A long list typed into (a select with `search`): every word typed in what's shown, a number as a whole, so "2 pair"
  // isn't 12 or 20 pair; "2pr", "2c" and "mm2" read as written out.
  type Sel = Extract<PropRow, { kind: "select" }>;
  const plain = (s: string) => ` ${s.toLowerCase().replace(/(\d)\s*prs?\b/g, "$1 pair").replace(/(\d)\s*(?:c|cores?)\b/g, "$1 core").replace(/mm2\b/g, "mm²").replace(/[-,()]/g, " ").replace(/\s+/g, " ")} `;
  const tokens = (s: string) => plain(s).match(/\d+(?:\.\d+)?(?: (?:pair|core|mm²|awg))?|[^\s]+/g) ?? [];
  const matches = (label: string, q: string[]) => {
    const l = plain(label);
    return q.every((w) => (/^\d/.test(w) ? new RegExp(`[^0-9.]${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`).test(l) : l.includes(w)));
  };
  /** Just come into: all of it selected, to be typed over. */
  let selecting = false;
  /** What's typed, when it's this row's. */
  const typedIn = (r: PropRow) => (typed?.key === r.key ? typed.text.trim() : "");
  const found = (r: Sel) => {
    const t = typedIn(r);
    const label = r.options.find((o) => o.v === r.value)?.label;
    const q = t && t !== label ? tokens(t) : [];
    return q.length ? r.options.filter((o) => matches(o.label, q)) : r.options;
  };
  /** What's typed, if it's to be kept as it is: it's on no list. */
  const otherOf = (r: Sel) => {
    const t = typedIn(r);
    return r.other && t && !r.options.some((o) => o.label.toLowerCase() === t.toLowerCase()) ? t : "";
  };
  function pickOption(r: Sel, v: string, box?: HTMLInputElement | null) {
    typed = null;
    dropped = "";
    if (r.mixed || v !== r.value) r.set(v);
    if (!box) return;
    box.value = r.options.find((o) => o.v === v)?.label ?? box.value;
    // Still in it, what's typed next is another search.
    if (document.activeElement === box) box.select();
  }
  function selectKey(ev: KeyboardEvent, r: Sel) {
    const box = ev.currentTarget as HTMLInputElement;
    const list = found(r);
    const extra = otherOf(r);
    const n = list.length + (extra ? 1 : 0);
    if (ev.key === "Escape") {
      if (dropped !== r.key && !typed) return;
      ev.stopPropagation();
      dropped = "";
      typed = null;
      box.value = r.mixed ? "" : (r.options.find((o) => o.v === r.value)?.label ?? "");
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const t = typedIn(r);
      const exact = list.find((o) => o.label.toLowerCase() === t.toLowerCase());
      const o = active >= 0 ? list[active] : (exact ?? (t && list.length === 1 ? list[0] : undefined));
      if (o) pickOption(r, o.v, box);
      else if (extra) pickOption(r, r.other!(extra), box);
    } else if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (dropped !== r.key) return openList(r, box);
      active = Math.min(n - 1, active + 1);
    } else if (ev.key === "ArrowUp" && dropped === r.key) {
      ev.preventDefault();
      active = Math.max(-1, active - 1);
    }
  }

  function comboKey(ev: KeyboardEvent, r: Text) {
    const box = ev.currentTarget as HTMLInputElement;
    const list = dropped === r.key ? picks(r) : [];
    if (ev.key === "Escape" && dropped === r.key) {
      ev.stopPropagation();
      dropped = "";
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      keptBy = r.key;
      const o = active >= 0 ? list[active] : undefined;
      commitText(r, o ?? box.value, box);
    } else if (ev.key === "ArrowDown" && r.list?.length) {
      ev.preventDefault();
      if (dropped !== r.key) return openList(r, box);
      active = Math.min(list.length - 1, active + 1);
    } else if (ev.key === "ArrowUp" && dropped === r.key) {
      ev.preventDefault();
      active = Math.max(-1, active - 1);
    }
  }
</script>

{#snippet value(r: PropRow)}
  {#if r.kind === "text"}
    {@const list = r.list ?? []}
    <span class="box">
      <input
        id={id(r)}
        class="n"
        title={r.mixed ? "" : r.value}
        value={r.mixed ? "" : r.value}
        placeholder={r.mixed ? "(mixed)" : r.hint}
        role={list.length ? "combobox" : undefined}
        aria-expanded={list.length ? dropped === r.key : undefined}
        aria-controls={list.length ? `${id(r)}-list` : undefined}
        aria-activedescendant={dropped === r.key && active >= 0 ? `${id(r)}-${active}` : undefined}
        oninput={(e) => {
          keptBy = "";
          typed = { key: r.key, text: e.currentTarget.value };
          if (list.length && dropped !== r.key) openList(r, e.currentTarget);
          else active = -1;
        }}
        onkeydown={(e) => comboKey(e, r)}
        onblur={() => dropped === r.key && (dropped = "")}
        onchange={(e) => {
          if (keptBy === r.key) return void (keptBy = "");
          commitText(r, e.currentTarget.value, e.currentTarget);
        }}
      />
      {#if list.length}<button type="button" class="drop" class:open={dropped === r.key} tabindex="-1" title="Pick from its list" aria-label="{r.label}: pick from its list" onmousedown={(e) => e.preventDefault()} onclick={(e) => { picked = r.key; typed = null; if (dropped === r.key) dropped = ""; else openList(r, e.currentTarget); document.getElementById(id(r))?.focus(); }}>▾</button>{/if}
    </span>
  {:else if r.kind === "area"}
    <textarea id={id(r)} class="ed" rows="3" placeholder={r.mixed ? "(mixed)" : r.hint} value={r.mixed ? "" : r.value} onchange={(e) => r.set(e.currentTarget.value.trim())}></textarea>
  {:else if r.kind === "number"}
    <span class="box"><input id={id(r)} class="n" inputmode="decimal" value={r.mixed ? "" : (r.value ?? "")} placeholder={r.mixed ? "(mixed)" : r.hint} onchange={(e) => { const v = num(e.currentTarget.value); if (v !== undefined && !(v >= (r.min ?? 0))) { say(`${r.label} takes a number${r.min === undefined ? ", 0 or more" : ` from ${r.min}`}`, "error"); e.currentTarget.value = String(r.value ?? ""); } else { r.set(v); e.currentTarget.value = String(v ?? ""); } }} />{#if r.unit}<span class="unit">{r.unit}</span>{/if}</span>
  {:else if r.kind === "select" && r.search}
    {@const label = r.options.find((o) => o.v === r.value)?.label ?? ""}
    <span class="box">
      <input
        id={id(r)}
        class="n"
        title={r.mixed ? "" : label}
        value={r.mixed ? "" : label}
        placeholder={r.mixed ? "(mixed)" : "Type to find one"}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={dropped === r.key}
        aria-controls="{id(r)}-list"
        aria-activedescendant={dropped === r.key && active >= 0 ? `${id(r)}-${active}` : undefined}
        onfocus={(e) => {
          e.currentTarget.select();
          selecting = true;
        }}
        onmouseup={(e) => {
          // The click that brought it here would put the caret in what's selected to be typed over.
          if (selecting) e.preventDefault();
          selecting = false;
        }}
        oninput={(e) => {
          selecting = false;
          typed = { key: r.key, text: e.currentTarget.value };
          if (dropped !== r.key) openList(r, e.currentTarget);
          active = typedIn(r) && found(r).length ? 0 : -1;
        }}
        onkeydown={(e) => selectKey(e, r)}
        onblur={(e) => {
          // Left with a name on its list, that's the one; anything else goes back to what it was.
          const t = typedIn(r);
          const o = t ? r.options.find((o) => o.label.toLowerCase() === t.toLowerCase()) : undefined;
          if (dropped === r.key) dropped = "";
          if (o) pickOption(r, o.v, e.currentTarget);
          else if (typed?.key === r.key) {
            typed = null;
            e.currentTarget.value = r.mixed ? "" : label;
          }
        }}
      />
      <button type="button" class="drop" class:open={dropped === r.key} tabindex="-1" title="Pick from its list" aria-label="{r.label}: pick from its list" onmousedown={(e) => e.preventDefault()} onclick={(e) => { picked = r.key; typed = null; if (dropped === r.key) dropped = ""; else openList(r, e.currentTarget); document.getElementById(id(r))?.focus(); }}>▾</button>
    </span>
  {:else if r.kind === "select"}
    <select id={id(r)} class="ed" value={r.mixed ? "\0" : r.value} onchange={(e) => r.set(e.currentTarget.value)}>{#if r.mixed}<option value={"\0"} disabled>(mixed)</option>{/if}{#each r.options.filter((o) => !o.group) as o (o.v)}<option value={o.v}>{o.label}</option>{/each}{#each new Set(r.options.flatMap((o) => o.group ?? [])) as g (g)}<optgroup label={g}>{#each r.options.filter((o) => o.group === g) as o (o.v)}<option value={o.v}>{o.label}</option>{/each}</optgroup>{/each}</select>
  {:else if r.kind === "choices"}
    <span class="choices" role="radiogroup" aria-label={r.label}>{#each r.options as o (o.v)}<button type="button" role="radio" aria-checked={!r.mixed && o.v === r.value} class:on={!r.mixed && o.v === r.value} title={o.title ?? ""} onfocus={() => (picked = r.key)} onclick={() => r.set(o.v)}>{o.label}</button>{/each}</span>
  {:else if r.kind === "tick"}
    <span class="box tk"><input id={id(r)} type="checkbox" checked={r.value} indeterminate={r.mixed} onchange={(e) => r.set(e.currentTarget.checked)} /></span>
  {:else if r.kind === "colour"}
    <span class="box tk"><input id={id(r)} type="color" value={r.value} onchange={(e) => r.set(e.currentTarget.value)} /></span>
  {:else if r.kind === "read"}<span class="read" class:strong={r.strong} title={r.value}>{r.value}</span>{/if}
  {#if r.after}{@const a = r.after}<button type="button" class="after" class:danger={!!a.danger} title={a.title ?? a.label} onfocus={() => (picked = r.key)} onclick={() => ((picked = r.key), a.run())}>{a.label}</button>{/if}
  {#if r.info}<span class="info" title={r.info} aria-label={r.info}>ⓘ</span>{/if}
  {#if r.kind === "text" && r.suggested && !r.mixed && r.suggested.value !== r.value}
    {@const s = r.suggested}
    <button type="button" class="sugg" title={s.why} onfocus={() => (picked = r.key)} onclick={() => ((picked = r.key), commitText(r, s.value))}>suggested {s.value}</button>
  {/if}
{/snippet}

<div class="pgrid">
  {#if typeof of === "object"}
    <div class="of">{#if colour}<span class="dot" style:background={colour}></span>{/if}<select value={of.value} aria-label="What these are: step to one" onchange={(e) => of.step(e.currentTarget.value)}>{#each of.options as o (o.v)}<option value={o.v}>{o.label}</option>{/each}</select></div>
  {:else if of}<div class="of">{#if colour}<span class="dot" style:background={colour}></span>{/if}{of}</div>{/if}
  <div class="head">
    <button class="small" class:on={!az} title="By category" aria-label="By category" aria-pressed={!az} onclick={() => (az = false)}>☰</button>
    <button class="small" class:on={az} title="A to Z" aria-label="A to Z" aria-pressed={az} onclick={() => (az = true)}>A↓</button>
    <input type="search" placeholder="Search" aria-label="Search the properties" bind:value={find} />
  </div>
  <div class="body">
    {#each groups as g (g.cat)}
      {#if g.cat}
        {@const act = actions[g.cat]}
        <div class="cat" role="button" tabindex="0" aria-expanded={!shut.has(g.cat)} onclick={() => fold(g.cat)} onkeydown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), fold(g.cat))}>
          <span class="tri">{shut.has(g.cat) ? "▸" : "▾"}</span><span class="grow">{g.cat}</span>
          {#if act}<button type="button" class="cact" title={act.title ?? ""} disabled={act.off} onclick={(e) => (e.stopPropagation(), act.run())}>{act.label}</button>{/if}
        </div>
      {/if}
      {#if !shut.has(g.cat) || find.trim()}
        {#each g.rows as r (r.key)}
          {#if r.kind === "note"}<div class="note {r.tone}">{r.value}</div>
          {:else if r.kind === "acts"}
            <div class="acts">{#each r.acts as a (a.label)}<button class="small" class:primary={a.primary} class:danger={a.danger} class:on={a.on} disabled={a.off} title={a.title} onclick={a.run}>{a.label}</button>{/each}</div>
          {:else if r.kind === "held"}<div class="held">{@render r.body()}</div>
          {:else}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="row" class:tall={r.kind === "area" || r.kind === "choices"} class:on={picked === r.key} class:warn={r.warn} class:faint={faint(r)} onpointerdown={() => (picked = r.key)} onfocusin={() => (picked = r.key)}>
              <label for={id(r)} title={r.label}>{r.label}</label>
              <span class="value">{@render value(r)}</span>
            </div>
            {#if r.kind === "text" && dropped === r.key}
              {@const list = picks(r)}
              <div class="combolist" id="{id(r)}-list" role="listbox" aria-label="{r.label}: its list" style={popAt(anchor, 260)} use:portal use:keepIn>
                {#each list as o, i (o)}
                  <button type="button" role="option" id="{id(r)}-{i}" aria-selected={!r.mixed && o === r.value} class:on={!r.mixed && o === r.value} class:active={i === active} tabindex="-1" onmousedown={(ev) => ev.preventDefault()} onclick={() => commitText(r, o, document.getElementById(id(r)) as HTMLInputElement | null)}>{o}</button>
                {/each}
                {#if !list.length}<span class="nomatch">Nothing in its list matches: what's typed is kept.</span>{/if}
              </div>
            {:else if r.kind === "select" && r.search && dropped === r.key}
              {@const list = found(r)}
              {@const extra = otherOf(r)}
              {@const box = () => document.getElementById(id(r)) as HTMLInputElement | null}
              {@const head = (o: { group?: string }) => o.group ?? (list.some((x) => x.group) ? "In this project" : "")}
              <div class="combolist" id="{id(r)}-list" role="listbox" aria-label="{r.label}: its list" style={popAt(anchor, 300)} use:portal use:keepIn>
                {#each list as o, i (o.v)}
                  {#if head(o) && (!i || head(o) !== head(list[i - 1]!))}<span class="cgroup" role="presentation">{head(o)}</span>{/if}
                  <button type="button" role="option" id="{id(r)}-{i}" aria-selected={!r.mixed && o.v === r.value} class:on={!r.mixed && o.v === r.value} class:active={i === active} tabindex="-1" onmousedown={(ev) => ev.preventDefault()} onclick={() => pickOption(r, o.v, box())}>{o.label}</button>
                {/each}
                {#if extra}<button type="button" role="option" id="{id(r)}-{list.length}" aria-selected="false" class="other" class:active={active === list.length} tabindex="-1" onmousedown={(ev) => ev.preventDefault()} onclick={() => pickOption(r, r.other!(extra), box())}>Use “{extra}”, not on the list</button>
                {:else if !list.length}<span class="nomatch">Nothing on its list matches.</span>{/if}
              </div>
            {/if}
          {/if}
        {/each}
      {/if}
    {:else}<p class="muted" style="padding: 10px">Nothing found.</p>{/each}
  </div>
  <div class="why" aria-live="polite">
    {#if why?.label}
      <b>{why.label}</b>{#if why.why}<span> {why.why}</span>{/if}
      {#if why.from?.here}<span class="from">Set here{#if why.from.reset}<button type="button" class="reset" title="Back to {why.from.elsewhere ?? 'what it would otherwise be'}" onclick={why.from.reset}>Reset</button>{/if}</span>
      {:else if why.from?.elsewhere}<span class="from">From {why.from.elsewhere}</span>{/if}
      {#if why.cat}<span class="catof">{why.cat}</span>{/if}
    {:else}<span class="catof">Pick a row: what it's for shows here.</span>{/if}
  </div>
</div>

<style>
  .pgrid { display: flex; flex-direction: column; min-height: 0; flex: 1; font-size: 12.5px; }
  .of { display: flex; align-items: center; gap: 6px; padding: 7px 10px 0; font-weight: 600; font-size: 13px; }
  .of select { flex: 1; min-width: 0; font-weight: 600; padding: 2px 4px; }
  .head { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--line); flex: none; }
  .head input { flex: 1; height: 24px; padding: 0 6px; font-size: 12px; }
  .body { overflow: hidden auto; min-height: 0; flex: 1; }
  .cat { display: flex; align-items: center; gap: 4px; width: 100%; height: 25px; padding: 0 6px; border-top: 1px solid var(--line); background: var(--raised); font-weight: 700; font-size: 12.5px; cursor: pointer; user-select: none; }
  .cat:first-child { border-top: 0; }
  .cat:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .cact { height: 20px; padding: 0 6px; font-size: 11.5px; font-weight: 400; }
  .cact:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
  .tri { width: 12px; color: var(--text-3); font-weight: 400; }
  .row { display: grid; grid-template-columns: minmax(90px, 41%) 1fr; align-items: center; gap: 0; min-height: 26px; padding: 0 6px 0 18px; border-top: 1px solid var(--line); }
  .row.tall { align-items: start; padding-top: 2px; padding-bottom: 2px; }
  .row.on { background: var(--picked); }
  .row label { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-right: 1px solid var(--line); line-height: 25px; align-self: stretch; }
  .row.warn label { color: var(--warn); }
  .row.faint .value { opacity: 0.62; }
  /* A suggestion goes under its value where there's no room beside it; a link after it stays beside. */
  .value { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; min-width: 0; padding: 1px 0; }
  .ed, .box { flex: 1 1 120px; height: 24px; width: auto; min-width: 0; font-size: 12.5px; border: 1px solid transparent; border-radius: 2px; background: transparent; padding: 0 5px; }
  textarea.ed { height: auto; padding: 3px 5px; }
  .box { display: flex; align-items: center; padding: 0 3px 0 0; }
  .box .n { flex: 1; min-width: 0; height: 22px; border: 0; background: none; padding: 0 5px; font-size: 12.5px; outline: none; }
  .box.tk { padding-left: 5px; }
  .box input[type="checkbox"] { margin: 0; }
  .box input[type="color"] { height: 20px; }
  .unit { color: var(--text-3); white-space: nowrap; padding-right: 2px; }
  .drop { flex: none; width: 16px; height: 20px; padding: 0; border: 0; background: none; color: var(--text-3); font-size: 10px; }
  .drop.open, .drop:hover { color: var(--accent); }
  .row:hover .ed, .row:hover .box:not(.tk) { border-color: var(--line-strong); }
  .ed:focus, .box:not(.tk):focus-within { border-color: var(--accent); background: var(--field); outline: none; }
  .read { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; user-select: text; }
  .read.strong { font-weight: 700; }
  .info { flex: none; color: var(--text-3); cursor: help; padding-right: 2px; }
  .choices { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 1px 3px; }
  .choices button { min-width: 22px; height: 22px; padding: 0 5px; border: 1px solid transparent; border-radius: 3px; background: none; color: var(--text-2); font-size: 12px; }
  .choices button:hover:not(.on) { background: var(--hover); color: var(--text); }
  .choices button.on { border-color: var(--accent); background: var(--field); color: var(--text); font-weight: 600; }
  .sugg { flex: none; height: 20px; padding: 0 4px; border: 1px dashed var(--line-strong); border-radius: 3px; background: none; color: var(--text-2); font-size: 11px; white-space: nowrap; }
  .sugg:hover { border-color: var(--accent); color: var(--accent); }
  .after { flex: none; height: 20px; padding: 0 4px; border: 0; background: none; color: var(--accent); font-size: 12px; white-space: nowrap; }
  .after:hover { text-decoration: underline; }
  .after.danger { color: var(--error); }
  .combolist { z-index: 60; display: flex; flex-direction: column; overflow: auto; padding: 3px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 4px; box-shadow: 0 6px 16px var(--shadow); }
  .combolist button { flex: none; height: 22px; padding: 0 8px; border: 1px solid transparent; border-radius: 3px; background: none; text-align: left; font-size: 12.5px; }
  .combolist button:hover, .combolist button.active { background: var(--hover); }
  .combolist button.on { border-color: var(--accent); font-weight: 600; }
  .nomatch { padding: 2px 8px; color: var(--text-3); font-size: 11.5px; }
  .cgroup { flex: none; padding: 5px 8px 2px; color: var(--text-3); font-size: 11px; font-weight: 600; }
  .combolist button.other { color: var(--accent); }
  .note { margin: 6px 8px; }
  .acts { display: flex; flex-wrap: wrap; gap: 5px; padding: 6px 8px; border-top: 1px solid var(--line); }
  .held { padding: 6px 8px; border-top: 1px solid var(--line); }
  .why { display: flex; flex-direction: column; gap: 2px; border-top: 1px solid var(--line); padding: 6px 10px; color: var(--text-2); font-size: 12px; min-height: 46px; flex: none; }
  .why b { color: var(--text); }
  .from { display: flex; align-items: center; gap: 8px; font-style: italic; color: var(--text-3); }
  .reset { height: 20px; padding: 0 8px; font-size: 11.5px; font-style: normal; }
  .catof { color: var(--text-3); font-size: 11.5px; }
</style>
