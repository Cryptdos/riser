<script lang="ts">
  /**
   * Renumber, as Ferrule's: which to number, to what pattern and in what order; then every change shown, Now and
   * Becomes, before anything is changed. Apply changes them all as one, Undo puts them back, and what the drawing says
   * stays beside each.
   */
  import type { Editor } from "../editor.svelte";
  import { type Order, patternOf, plan, renumber } from "../../core/renumber";
  import { say } from "../ui.svelte";
  import FloatBox from "./FloatBox.svelte";

  let { e, ids, onclose }: { e: Editor; ids: string[]; onclose: () => void } = $props();
  const p = $derived(e.project);
  // What it starts with: those picked, or their type's on this sheet.
  const first = $derived(p.items.find((i) => ids.includes(i.id)));
  let typeId = $state("");
  let which = $state<"picked" | "sheet" | "all">("picked");
  $effect.pre(() => {
    if (typeId) return;
    typeId = first?.typeId ?? e.type?.id ?? p.types.find((t) => t.kind === "device")?.id ?? "";
    if (!ids.length) which = "sheet";
  });
  const type = $derived(p.types.find((t) => t.id === typeId));
  const chosen = $derived(
    which === "picked" ? ids.filter((id) => p.items.some((i) => i.id === id && i.status !== "rejected"))
    : p.items.filter((i) => i.typeId === typeId && i.status !== "rejected" && (which === "all" || i.sheetId === e.sheetId)).map((i) => i.id),
  );
  let pattern = $state("");
  let start = $state(1);
  let step = $state(1);
  let order = $state<Order>("rows");
  let touched = false;
  // Its pattern from the tags they have, until one's typed.
  $effect(() => {
    const tags = p.items.filter((i) => chosen.includes(i.id)).map((i) => i.tag);
    if (!touched) pattern = patternOf(tags, type?.code ?? "");
  });
  const changes = $derived(pattern.trim() ? plan(p, { ids: chosen, pattern, start, step, order }) : []);
  const clashes = $derived(changes.filter((c) => c.clash).length);
  let filter = $state("");
  const shown = $derived(filter.trim() ? changes.filter((c) => `${c.where} ${c.from} ${c.to}`.toLowerCase().includes(filter.trim().toLowerCase())) : changes);
  const ORDERS: [Order, string, string][] = [["rows", "Rows", "Top to bottom, each row left to right, as it reads"], ["columns", "Columns", "Left to right, each column top down"], ["tags", "Their tags", "In the order of the tags they have now"]];
  function apply() {
    const n = changes.length;
    e.edit((p) => renumber(p, changes));
    say(`Renumbered ${n}: Undo puts ${n === 1 ? "it" : "them"} back`, "good");
    onclose();
  }
</script>

<FloatBox title="Renumber" store="renumber" window width={560} height={540} top={100} {onclose}>
  <div class="rn">
    <div class="form">
      <span class="lab">Which</span>
      <span class="choices" role="radiogroup" aria-label="Which to renumber">
        {#if ids.length}<button role="radio" aria-checked={which === "picked"} class:on={which === "picked"} onclick={() => (which = "picked")}>The {ids.length} picked</button>{/if}
        <button role="radio" aria-checked={which === "sheet"} class:on={which === "sheet"} onclick={() => (which = "sheet")}>On this sheet</button>
        <button role="radio" aria-checked={which === "all"} class:on={which === "all"} onclick={() => (which = "all")}>On every sheet</button>
      </span>
      {#if which !== "picked"}
        <span class="lab">Of type</span>
        <select bind:value={typeId} aria-label="Of type">{#each p.types.filter((t) => t.kind !== "riser") as t (t.id)}<option value={t.id}>{t.name || t.code}</option>{/each}</select>
      {/if}
      <label class="lab" for="rn-pattern">Pattern</label>
      <span class="row"><input id="rn-pattern" class="grow" bind:value={pattern} oninput={() => (touched = true)} placeholder="VAV-04-###" /><span class="muted">### is the number</span></span>
      <span class="lab">Start at</span>
      <span class="row"><input class="n" type="number" min="0" bind:value={start} aria-label="Start at" /><span class="lab">counting by</span><input class="n" type="number" min="1" bind:value={step} aria-label="Counting by" /></span>
      <span class="lab">In the order</span>
      <span class="choices" role="radiogroup" aria-label="In the order">{#each ORDERS as [k, label, title] (k)}<button role="radio" aria-checked={order === k} class:on={order === k} {title} onclick={() => (order = k)}>{label}</button>{/each}</span>
    </div>
    {#if !chosen.length}<p class="muted">There's nothing to renumber there.</p>
    {:else if !changes.length}<p class="muted">{chosen.length === 1 ? "It's" : `All ${chosen.length} are`} numbered so already: nothing to change.</p>
    {:else}
      <p class="hint">{changes.length} of {chosen.length} would change. What the drawing says stays beside each, and Undo puts them back.{#if clashes} <b class="warn">{clashes} would have a tag another already has.</b>{/if}</p>
      {#if changes.length > 12}<input class="filter" type="search" placeholder="Filter…" aria-label="Filter the changes" bind:value={filter} />{/if}
      <div class="scroll">
        <table>
          <thead><tr><th>Where</th><th>Now</th><th></th><th>Becomes</th></tr></thead>
          <tbody>
            {#each shown as c (c.id)}
              <tr class:clash={!!c.clash} title={c.clash ?? ""}><td>{c.where}</td><td class="old">{c.from || "No tag"}</td><td>→</td><td class="new">{c.to}{#if c.clash} <span class="warn">twice</span>{/if}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    <div class="buttons">
      <button onclick={onclose}>Cancel</button>
      <button class="primary" disabled={!changes.length} onclick={apply}>Apply {changes.length} {changes.length === 1 ? "change" : "changes"}</button>
    </div>
  </div>
</FloatBox>

<style>
  .rn { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px 12px; min-height: 0; flex: 1; }
  .form { display: grid; grid-template-columns: 90px 1fr; gap: 6px 10px; align-items: center; }
  .lab { color: var(--text-2); font-size: 12.5px; white-space: nowrap; }
  .n { width: 70px; }
  .choices { display: inline-flex; flex-wrap: wrap; gap: 3px; }
  .choices button { padding: 2px 9px; font-size: 12.5px; }
  .hint { margin: 0; color: var(--text-2); font-size: 12.5px; }
  .filter { width: 200px; }
  .scroll { flex: 1; min-height: 80px; overflow: auto; border: 1px solid var(--line); }
  table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
  th { position: sticky; top: 0; background: var(--raised); text-align: left; font-weight: 600; color: var(--text-2); }
  th, td { padding: 3px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
  .old { color: var(--error); }
  .new { color: var(--good); font-weight: 600; }
  .clash { background: var(--warn-bg); }
  .warn { color: var(--warn); }
  .buttons { display: flex; justify-content: flex-end; gap: 8px; }
</style>
