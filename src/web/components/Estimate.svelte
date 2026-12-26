<script lang="ts">
  /** The estimate as a priced bill: sections of lines, each rate built up from what it takes. The rates and the summary are in the properties. */
  import type { Editor } from "../editor.svelte";
  import { type Price, type Project, newId } from "../../core/model";
  import { type Line, MEASURED, estimate } from "../../core/estimate";
  import { money, num, say } from "../ui.svelte";
  import DataGrid, { type GCell, type GGroup, type GSet } from "./DataGrid.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const est = $derived(estimate(p));
  const n = (x: number | undefined, edit: boolean, most = 2): GCell => ({ text: x === undefined ? "" : x.toLocaleString("en-GB", { minimumFractionDigits: most === 2 ? 2 : 0, maximumFractionDigits: most }), value: x === undefined ? "" : String(Math.round(x * 1e6) / 1e6), ...(x === undefined ? {} : { by: x }), edit });
  const row = (l: Line) => {
    const own = l.kind === "extra";
    return {
      id: l.key,
      del: own,
      ...(l.cost === undefined ? { mark: { level: "warn" as const, title: "Not priced yet" } } : {}),
      cells: {
        ref: { text: l.ref, grey: true },
        what: { text: l.description, strong: true, edit: own || l.kind !== "points", title: l.detail ? `${l.description}: ${l.detail}` : l.description },
        qty: { ...n(l.qty, own, 2), text: l.qty.toLocaleString("en-GB", { maximumFractionDigits: 2 }), title: own ? "" : `Measured: ${l.net.toLocaleString("en-GB", { maximumFractionDigits: 1 })} ${l.unit}. It comes from the takeoff` },
        unit: { text: l.unit, edit: own },
        supply: n(l.supply, true), hours: { ...n(l.hours, true, 4), title: "Hours for one" }, labour: n(l.labour, false), plant: n(l.plant, true), sub: n(l.sub, true),
        waste: l.kind === "cable" || l.kind === "containment" ? { ...n(l.wastePct, true, 1) } : { text: "" },
        each: n(l.cost, false), cost: { ...n(l.costTotal, false), strong: true },
        markup: { ...n(l.markupPct, true, 1), grey: !l.ownMarkup, value: l.ownMarkup ? String(l.markupPct) : "", title: l.ownMarkup ? "This line's own. Clear it to use the project's" : "The project's. Type another for this line alone" },
        sell: n(l.sell, false), price: l.cost === undefined ? { text: "Not priced", warn: true, by: -1 } : { ...n(l.sellTotal, false), strong: true },
      } satisfies Record<string, GCell>,
    };
  };
  // Sections for lines typed in are there from the start; what's measured, once there's some.
  const names = $derived([...new Set([...est.sections.map((s) => s.name), ...p.sections])]);
  const groups = $derived.by((): GGroup[] =>
    names.map((name) => {
      const s = est.sections.find((s) => s.name === name);
      return { key: name, head: { label: `${s ? `${s.no}  ` : ""}${name}`, sub: s ? `${s.lines.length} ${s.lines.length === 1 ? "line" : "lines"}, cost £${money(s.cost)}` : "nothing in it", right: s ? `£${money(s.sell)}` : "", warn: !!s?.lines.some((l) => l.cost === undefined) }, rows: (s?.lines ?? []).map(row), empty: { hint: "Add a line…", cols: ["what", "qty", "unit", "supply", "hours", "plant", "sub"] } };
    }),
  );
  /** Where a line's rate is kept: with its type, its cable, its containment, or the line typed in. */
  const priceOf = (p: Project, id: string): (Price & { name?: string; description?: string; qty?: number; unit?: string }) | undefined =>
    p.types.find((t) => t.id === id) ?? p.cables.find((c) => c.id === id) ?? p.containment.find((c) => c.id === id) ?? p.extras.find((x) => x.id === id) ?? (id === "wired" ? p.rates.wired : id === "net" ? p.rates.net : undefined);
  const KEYS: Record<string, keyof Price> = { supply: "supply", hours: "hours", plant: "plant", sub: "sub", waste: "waste", markup: "markup" };
  function set(list: GSet[]) {
    let bad = 0;
    e.edit((p) => {
      for (const { row, col, value: v } of list) {
        const x = priceOf(p, row.id)!;
        const extra = p.extras.find((x) => x.id === row.id);
        if (col === "what") {
          if (extra) extra.description = v;
          else if (v) x.name = v;
          continue;
        }
        if (col === "unit") {
          extra!.unit = v;
          continue;
        }
        const y = num(v);
        if (y !== undefined && !(y >= 0)) {
          bad++;
          continue;
        }
        if (col === "qty") extra!.qty = y ?? 0;
        else {
          const k = KEYS[col]!;
          // Kept as hours for 100 m: shown for one, like every other line.
          const per = k === "hours" && (p.cables.some((c) => c.id === row.id) || p.containment.some((c) => c.id === row.id)) ? 100 : 1;
          if (y === undefined) delete x[k];
          else x[k] = Math.round(y * per * 1e6) / 1e6;
        }
      }
    });
    if (bad) say("A rate is a number, 0 or more, or a sum such as 12*2.5", "error");
  }
  let adding = $state(false);
  let name = $state("");
  function section(ev: Event) {
    ev.preventDefault();
    const v = name.trim();
    if (v && !names.includes(v)) e.edit((p) => p.sections.push(v));
    name = "";
    adding = false;
  }
  const spare = $derived(p.sections.filter((s) => !(MEASURED as readonly string[]).includes(s) && !p.extras.some((x) => x.section === s)));
</script>

<DataGrid
  label="Estimate" store="estimate" {groups} oncells={set}
  cols={[{ key: "ref", label: "Ref", w: 46 }, { key: "what", label: "Description", w: 209 }, { key: "qty", label: "Qty", w: 58, num: true }, { key: "unit", label: "Unit", w: 44 }, { key: "supply", label: "Material £", w: 80, num: true }, { key: "hours", label: "Hours", w: 54, num: true }, { key: "labour", label: "Labour £", w: 74, num: true }, { key: "plant", label: "Plant £", w: 60, num: true }, { key: "sub", label: "Sub £", w: 60, num: true }, { key: "waste", label: "Waste %", w: 70, num: true }, { key: "each", label: "Each £", w: 70, num: true }, { key: "cost", label: "Cost £", w: 82, num: true }, { key: "markup", label: "Profit %", w: 68, num: true }, { key: "sell", label: "Sell ea £", w: 78, num: true }, { key: "price", label: "Price £", w: 90, num: true }]}
  choices={(_, c) => (c === "unit" ? ["no.", "item", "m", "days", "hours", "sum"] : undefined)}
  onempty={(g, v) => {
    const id = newId();
    const x = Object.fromEntries(["supply", "hours", "plant", "sub"].flatMap((k) => { const y = num(v[k] ?? ""); return y !== undefined && y >= 0 ? [[k, y]] : []; }));
    const qty = num(v.qty ?? "");
    e.edit((p) => p.extras.push({ id, section: g.key, description: v.what ?? "New line", qty: qty !== undefined && qty >= 0 ? qty : 1, unit: v.unit ?? "item", ...x }));
    return id;
  }}
  ondelete={(rows) => e.edit((p) => (p.extras = p.extras.filter((x) => !rows.some((r) => r.id === x.id))))}
  onpick={(rows) => { e.gridPicked = rows.length; e.lineKey = rows[0]?.id ?? ""; }}
  count="{est.hours.toLocaleString('en-GB', { maximumFractionDigits: 1 })} hours, cost £{money(est.cost)}, price £{money(est.sell)}"
>
  {#snippet tools()}
    {#if adding}
      <!-- svelte-ignore a11y_autofocus -->
      <form class="row" onsubmit={section}><input bind:value={name} autofocus placeholder="Section's name" aria-label="Section's name" onkeydown={(ev) => ev.key === "Escape" && (adding = false)} /><button class="small">Add</button></form>
    {:else}<button class="small" onclick={() => (adding = true)}>+ Section</button>{/if}
    {#if spare.length}<select class="spare" value="" aria-label="Remove an empty section" onchange={(ev) => { const s = ev.currentTarget.value; ev.currentTarget.value = ""; e.edit((p) => (p.sections = p.sections.filter((x) => x !== s))); }}><option value="" disabled>Remove an empty section…</option>{#each spare as s (s)}<option>{s}</option>{/each}</select>{/if}
    {#if est.unpriced.length}<span class="pill wait">{est.unpriced.length} {est.unpriced.length === 1 ? "line" : "lines"} not priced, so the total is short</span>{/if}
  {/snippet}
</DataGrid>

<style>
  .spare { font-size: 12px; padding: 1px 4px; }
  form input { padding: 1px 6px; }
</style>
