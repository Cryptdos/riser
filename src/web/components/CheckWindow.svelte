<script lang="ts">
  /** Check, as Ferrule's: a list by kind or by sheet at its left, its levels as chips, and Show on whatever can be gone to. */
  import type { Editor } from "../editor.svelte";
  import { sheetName } from "../../core/model";
  import type { Check } from "../../core/checks";
  import { look, looks } from "../ui.svelte";
  import FloatBox from "./FloatBox.svelte";

  let { e, onclose, oncompany }: { e: Editor; onclose: () => void; oncompany: () => void } = $props();
  let by = $state<"kind" | "sheet">("kind");
  let level = $state<"all" | Check["level"]>("all");
  let only = $state("");
  let q = $state("");
  let shut = $state.raw(new Set<string>());
  const fold = (k: string) => {
    const next = new Set(shut);
    if (!next.delete(k)) next.add(k);
    shut = next;
  };
  const LEVELS = [["all", "All"], ["stop", "Errors"], ["warn", "Warnings"], ["note", "Info"]] as const;
  const WORD = { stop: "Error", warn: "Warning", note: "Info" };
  const sheetOf = (c: Check) => c.sheetId ?? (() => { const on = new Set(c.itemIds?.map((id) => e.project.items.find((i) => i.id === id)?.sheetId)); return on.size === 1 ? ([...on][0] ?? "") : ""; })();
  const keyOf = (c: Check) => (by === "kind" ? c.about : sheetOf(c));
  const found = $derived(e.checks.filter((c) => (!looks.hideInfo || c.level !== "note") && c.text.toLowerCase().includes(q.trim().toLowerCase())));
  const levelled = $derived(level === "all" ? found : found.filter((c) => c.level === level));
  const side = $derived(by === "kind" ? (["Drawings", "Takeoff", "Runs", "Points", "Estimate", "Bid"] as string[]).map((k) => ({ key: k, name: k })) : [...e.project.sheets.map((s) => ({ key: s.id, name: sheetName(s) })), { key: "", name: "No one sheet" }]);
  const n = (key: string) => levelled.filter((c) => keyOf(c) === key).length;
  const groups = $derived(side.filter((s) => (!only || only === `k${s.key}`) && n(s.key)));
  const count = (l: string) => (l === "all" ? found.length : found.filter((c) => c.level === l).length);
  const sums = (key: string) => LEVELS.slice(1).flatMap(([l, name]) => { const k = levelled.filter((c) => keyOf(c) === key && c.level === l).length; return k ? [`${k} ${(k === 1 ? name.replace(/s$/, "") : name).toLowerCase()}`] : []; }).join(", ");
  const can = (c: Check) => !!(c.itemIds?.length || c.sheetId || c.tab);
  function show(c: Check) {
    if (c.itemIds?.length) e.show(c.itemIds);
    else if (c.sheetId) {
      e.pick({ sheet: c.sheetId });
      e.tab = c.about === "Runs" ? "runs" : "takeoff";
    } else if (c.about === "Bid") oncompany();
    else if (c.tab) e.tab = c.tab;
  }
</script>

<FloatBox title="Check" store="checks" window width={820} height={440} top={110} {onclose}>
  <div class="ck">
    <div class="side">
      <div class="chips"><button class="chip" class:on={by === "kind"} onclick={() => ((by = "kind"), (only = ""))}>By kind</button><button class="chip" class:on={by === "sheet"} onclick={() => ((by = "sheet"), (only = ""))}>By sheet</button></div>
      <button class="srow" class:on={!only} onclick={() => (only = "")}><span class="grow">All</span><span class="n">{levelled.length}</span></button>
      {#each side as s (s.key)}<button class="srow" class:on={only === `k${s.key}`} disabled={!n(s.key)} onclick={() => (only = `k${s.key}`)}><span class="grow cut">{s.name}</span><span class="n">{n(s.key)}</span></button>{/each}
    </div>
    <div class="main">
      <input type="search" placeholder="Find a tag, words or a sheet…" aria-label="Find in Check" bind:value={q} />
      <div class="chips" style="margin: 8px 0">{#each LEVELS as [k, name] (k)}<button class="chip" class:red={k === "stop"} class:amber={k === "warn"} class:on={level === k} disabled={k !== "all" && !count(k)} onclick={() => (level = k)}>{name} <b>{count(k)}</b></button>{/each}
        <span class="grow"></span>
        {#if groups.length > 1}<button class="chip" onclick={() => (shut = shut.size ? new Set() : new Set(groups.map((g) => g.key)))}>{shut.size ? "Expand all" : "Collapse all"}</button>{/if}
        <label class="row"><input type="checkbox" style="margin: 0" checked={looks.hideInfo} onchange={(ev) => { look({ hideInfo: ev.currentTarget.checked }); if (level === "note") level = "all"; }} />Hide info</label>
      </div>
      {#each groups as g (g.key)}
        <button class="gh" aria-expanded={!shut.has(g.key)} onclick={() => fold(g.key)}><span class="tri">{shut.has(g.key) ? "▸" : "▾"}</span><b>{g.name}</b><span class="muted">{sums(g.key)}</span></button>
        {#each shut.has(g.key) ? [] : levelled.filter((c) => keyOf(c) === g.key) as c (c.text)}
          <div class="line"><span class="pill" class:red={c.level === "stop"} class:amber={c.level === "warn"}>{WORD[c.level]}</span><span class="grow">{c.text}</span>{#if c.fix}{@const f = c.fix}<button class="small" title="Correct its tag. The drawing's is kept beside it" onclick={() => e.retag(f.id, f.tag)}>Make it {f.tag}</button>{/if}{#if can(c)}<button class="small" onclick={() => show(c)}>Show</button>{/if}</div>
        {/each}
      {:else}<p class="muted">{e.checks.length ? "Nothing found." : "Nothing to look at."}</p>{/each}
      <p class="limits">Check compares the project with itself. It doesn't verify the count against the drawing: that's for whoever adopts it.</p>
    </div>
  </div>
</FloatBox>

<style>
  .ck { display: grid; grid-template-columns: 190px 1fr; gap: 14px; padding: 10px 12px; min-height: 0; flex: 1; }
  .side { border-right: 1px solid var(--line); padding-right: 10px; overflow: auto; }
  .side .chips { margin-bottom: 8px; }
  .main { overflow: auto; min-height: 0; }
  .main input { width: 100%; }
  .gh { display: flex; gap: 5px; align-items: baseline; width: 100%; margin-top: 6px; padding: 3px 0; border: 0; border-radius: 0; background: none; text-align: left; }
  .gh:hover { background: var(--hover); }
  .tri { width: 12px; color: var(--text-3); }
  label { font-size: 12.5px; white-space: nowrap; }
  .line { display: flex; gap: 9px; align-items: baseline; padding: 5px 0; border-bottom: 1px solid var(--line); font-size: 13px; }
  .chip.red, .pill.red { background: var(--error-bg); color: var(--error); }
  .chip.amber, .pill.amber { background: var(--warn-bg); color: var(--warn); }
  .limits { margin-top: 12px; font-size: 12px; color: var(--text-3); }
</style>
