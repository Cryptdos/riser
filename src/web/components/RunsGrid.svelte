<script lang="ts">
  /** Cables, containment, and the kinds of each with their prices: three grids in one place. */
  import type { Editor } from "../editor.svelte";
  import { type Cable, type Containment, type Price, newId, nextColour, sheetName } from "../../core/model";
  import { wayOf } from "../../core/estimate";
  import { cableTotals, containmentTotals } from "../../core/runs";
  import { num, say } from "../ui.svelte";
  import DataGrid, { type GCell, type GGroup, type GSet } from "./DataGrid.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  let view = $state<"cables" | "containment" | "kinds">("cables");
  let here = $state(false);
  const sheets = $derived(new Map(p.sheets.map((s) => [s.id, s])));
  const totals = $derived(new Map(cableTotals(p, e.runs.runs).map((t) => [t.cableId, t])));
  const laid = $derived(new Map(containmentTotals(p).map((t) => [t.kindId, t])));
  const metre = (x: number | undefined, edit = false): GCell => (x === undefined ? { text: "No scale", warn: true, edit } : { text: x.toFixed(1), by: x, edit });
  const runs = $derived(e.runs.runs.filter((r) => !here || r.sheetId === e.sheetId));
  const nowhere = $derived(new Set(e.runs.problems.map((x) => x.itemId)));

  const cableGroups = $derived.by((): GGroup[] => p.cables.map((c) => {
    const mine = runs.filter((r) => r.cableId === c.id);
    const t = totals.get(c.id);
    return {
      key: c.id,
      head: { label: c.name, swatch: c.colour, sub: `${mine.length} ${mine.length === 1 ? "run" : "runs"}`, right: t && !here ? `${t.netM.toFixed(1)} m measured, ${t.orderM.toLocaleString("en-GB")} m to order` : `${mine.reduce((s, r) => s + (r.totalM ?? 0), 0).toFixed(1)} m`, warn: !!t?.unscaled },
      rows: mine.map((r) => ({
        id: r.key, del: !!r.freeId,
        cells: {
          from: { text: r.from, strong: true, edit: !!r.freeId }, to: { text: r.to }, bus: { text: r.bus ?? "" },
          cable: { text: c.name, edit: !!r.freeId }, sheet: { text: sheetName(sheets.get(r.sheetId)!) },
          way: { text: wayOf(r), grey: !r.on && !r.drawn }, len: metre(r.routeM), on: r.onM === undefined ? { text: "" } : metre(r.onM),
          allow: metre(r.allowanceM, true), qty: { text: String(r.qty), by: r.qty, edit: !!r.freeId }, total: { ...metre(r.totalM), strong: true },
        },
      })),
    };
  }).filter((g) => g.rows.length));
  const routeGroups = $derived.by((): GGroup[] => p.containment.map((k) => {
    const t = laid.get(k.id);
    return {
      key: k.id,
      head: { label: k.name, swatch: k.colour, sub: k.byOthers ? "by others, not priced" : "", ...(t ? { right: `${t.netM.toFixed(1)} m measured${k.byOthers ? "" : `, ${t.orderM.toLocaleString("en-GB")} m to order`}` } : {}) },
      rows: p.routes.filter((r) => r.kindId === k.id && (!here || r.sheetId === e.sheetId)).map((r) => ({
        id: r.id, del: true,
        cells: { name: { text: r.name, strong: true, edit: true }, kind: { text: k.name, edit: true }, sheet: { text: sheetName(sheets.get(r.sheetId)!) }, allow: metre(r.allowance, true), len: { ...metre(e.lengths.get(r.id)?.m), strong: true }, most: { text: String(e.lengths.get(r.id)?.cables ?? 0), by: e.lengths.get(r.id)?.cables ?? 0 } },
      })),
    };
  }).filter((g) => g.rows.length));
  const n = (x: number | undefined, digits = 2): GCell => ({ text: x === undefined ? "" : x.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: 3 }), value: x === undefined ? "" : String(x), by: x ?? -1, edit: true });
  const price = (x: Price) => ({ supply: n(x.supply), hours: n(x.hours, 1), waste: { ...n(x.waste ?? p.rates.wastePct, 0), grey: x.waste === undefined, value: x.waste === undefined ? "" : String(x.waste) } });
  const usedCable = (id: string) => p.types.some((t) => t.cables.some((c) => c.cableId === id)) || p.runs.some((r) => r.cableId === id);
  const kindGroups = $derived.by((): GGroup[] => [
    { key: "cables", head: { label: "Cables", sub: String(p.cables.length) }, empty: { hint: "Name another cable…", cols: ["name"] }, rows: p.cables.map((c) => ({ id: c.id, del: !usedCable(c.id), cells: { name: { text: c.name, edit: true, strong: true, swatch: c.colour }, ...price(c), bus: { text: c.busMax ? String(c.busMax) : "Any", value: c.busMax ? String(c.busMax) : "", by: c.busMax, edit: true, grey: !c.busMax }, colour: { text: c.colour, edit: true }, by: { text: "" }, m: { text: totals.get(c.id) ? totals.get(c.id)!.netM.toFixed(1) : "", by: totals.get(c.id)?.netM ?? 0 }, order: { text: totals.get(c.id)?.orderM.toLocaleString("en-GB") ?? "", by: totals.get(c.id)?.orderM ?? 0, strong: true } } })) },
    { key: "containment", head: { label: "Containment", sub: String(p.containment.length) }, empty: { hint: "Name another kind…", cols: ["name"] }, rows: p.containment.map((c) => ({ id: c.id, del: !p.routes.some((r) => r.kindId === c.id) && p.containment.length > 1, cells: { name: { text: c.name, edit: true, strong: true, swatch: c.colour }, ...price(c), bus: { text: "" }, colour: { text: c.colour, edit: true }, by: { text: c.byOthers ? "By others" : "In our price", edit: true, grey: !c.byOthers }, m: { text: laid.get(c.id) ? laid.get(c.id)!.netM.toFixed(1) : "", by: laid.get(c.id)?.netM ?? 0 }, order: { text: laid.get(c.id) && !c.byOthers ? laid.get(c.id)!.orderM.toLocaleString("en-GB") : "", by: laid.get(c.id)?.orderM ?? 0, strong: true } } })) },
  ]);

  function set(list: GSet[]) {
    let bad = 0;
    e.edit((p) => {
      for (const { row, col, value: v } of list) {
        const x = ["supply", "hours", "waste", "bus", "allow", "qty"].includes(col) ? num(v) : undefined;
        if (x !== undefined && !(x >= 0)) {
          bad++;
          continue;
        }
        if (view === "cables") {
          const free = p.runs.find((r) => `free:${r.id}` === row.id);
          if (free) {
            if (col === "from") free.name = v;
            else if (col === "allow") free.allowance = x ?? 0;
            else if (col === "qty") free.qty = Math.max(1, Math.round(x ?? 1));
            else if (col === "cable") free.cableId = p.cables.find((c) => c.name === v)?.id ?? (bad++, free.cableId);
          } else if (col === "allow") {
            const [rule, id] = row.id.split(":") as [string, string];
            const i = p.items.find((i) => i.id === id)!;
            i.allow = { ...i.allow };
            if (x === undefined) delete i.allow[rule];
            else i.allow[rule] = x;
          }
        } else if (view === "containment") {
          const r = p.routes.find((r) => r.id === row.id)!;
          if (col === "name") r.name = v;
          else if (col === "allow") r.allowance = x ?? 0;
          else if (col === "kind") r.kindId = p.containment.find((c) => c.name === v)?.id ?? (bad++, r.kindId);
        } else {
          const c = (p.cables.find((c) => c.id === row.id) ?? p.containment.find((c) => c.id === row.id)) as (Cable & Containment);
          if (col === "name") c.name = v || c.name;
          else if (col === "supply" || col === "hours" || col === "waste") {
            if (x === undefined) delete c[col];
            else c[col] = x;
          } else if (col === "bus") c.busMax = Math.round(x ?? 0);
          else if (col === "colour") /^#[0-9a-f]{6}$/i.test(v) ? (c.colour = v) : bad++;
          else if (col === "by") {
            if (v === "By others") c.byOthers = true;
            else delete c.byOthers;
          }
        }
      }
    });
    if (bad) say(`${bad === 1 ? "That isn't something" : `${bad} of those aren't things`} that column takes`, "error");
  }
  const VIEWS = [["cables", "Cable runs"], ["containment", "Containment routes"], ["kinds", "Cable and containment types"]] as const;
</script>

{#snippet tools()}
  {#each VIEWS as [k, name] (k)}<button class="chip" class:on={view === k} onclick={() => { view = k; e.gridPicked = 0; }}>{name}</button>{/each}
  {#if view !== "kinds" && p.sheets.length > 1}<label class="row"><input type="checkbox" bind:checked={here} style="margin: 0" />This sheet only</label>{/if}
  {#if view === "cables" && nowhere.size}<button class="small" style="color: var(--error)" title={e.runs.problems[0]?.text} onclick={() => e.show([...nowhere])}>{nowhere.size} with nowhere to run to</button>{/if}
{/snippet}

{#if view === "cables"}
  <DataGrid
    label="Cable runs" store="runs" folded groups={cableGroups} {tools} oncells={set}
    cols={[{ key: "from", label: "From", w: 120 }, { key: "to", label: "To", w: 130 }, { key: "bus", label: "Bus", w: 90 }, { key: "cable", label: "Cable", w: 170 }, { key: "sheet", label: "Sheet", w: 130 }, { key: "way", label: "Route", w: 90 }, { key: "len", label: "Route m", w: 72, num: true }, { key: "on", label: "On containment m", w: 118, num: true }, { key: "allow", label: "Allowance m", w: 88, num: true }, { key: "qty", label: "Cables", w: 60, num: true }, { key: "total", label: "Total m", w: 72, num: true }]}
    choices={(_, c) => (c === "cable" ? p.cables.map((x) => x.name) : undefined)}
    ondelete={(rows) => e.edit((p) => (p.runs = p.runs.filter((r) => !rows.some((x) => x.id === `free:${r.id}`))))}
    selected={e.runKey ? [e.runKey] : []}
    onpick={(rows) => { e.gridPicked = rows.length; const r = runs.find((r) => r.key === rows[0]?.id); if (r) e.pick({ sheet: r.sheetId, run: r.key }); }}
    count="{runs.length} {runs.length === 1 ? 'run' : 'runs'}, {runs.reduce((s, r) => s + (r.totalM ?? 0), 0).toFixed(1)} m"
  />
{:else if view === "containment"}
  <DataGrid
    label="Containment routes" store="routes" groups={routeGroups} {tools} oncells={set}
    cols={[{ key: "name", label: "Name", w: 160 }, { key: "kind", label: "Containment", w: 180 }, { key: "sheet", label: "Sheet", w: 150 }, { key: "allow", label: "Rises and drops m", w: 120, num: true }, { key: "len", label: "Length m", w: 90, num: true }, { key: "most", label: "Most cables", w: 90, num: true }]}
    choices={(_, c) => (c === "kind" ? p.containment.map((x) => x.name) : undefined)}
    ondelete={(rows) => e.edit((p) => (p.routes = p.routes.filter((r) => !rows.some((x) => x.id === r.id))))}
    selected={e.routeId ? [e.routeId] : []}
    onpick={(rows) => { e.gridPicked = rows.length; const r = p.routes.find((r) => r.id === rows[0]?.id); if (r) e.pick({ sheet: r.sheetId, route: r.id }); }}
    count="{p.routes.length} {p.routes.length === 1 ? 'length' : 'lengths'}"
  />
{:else}
  <DataGrid
    label="Cable and containment types" store="kinds" groups={kindGroups} {tools} oncells={set}
    cols={[{ key: "name", label: "Name", w: 240 }, { key: "supply", label: "Material £/m", w: 90, num: true }, { key: "hours", label: "Hours per 100 m", w: 105, num: true }, { key: "waste", label: "Wastage %", w: 76, num: true }, { key: "bus", label: "Most on a bus", w: 95, num: true }, { key: "by", label: "Put up", w: 95 }, { key: "colour", label: "Colour", w: 76 }, { key: "m", label: "Measured m", w: 90, num: true }, { key: "order", label: "To order m", w: 85, num: true }]}
    choices={(_, c) => (c === "by" ? ["In our price", "By others"] : undefined)}
    onempty={(g, v) => {
      const id = newId();
      e.edit((p) => (g.key === "cables" ? p.cables.push({ id, name: v.name!, colour: nextColour(p.cables.map((c) => c.colour)), busMax: 0 }) : p.containment.push({ id, name: v.name!, colour: nextColour(p.containment.map((c) => c.colour)) })));
      return id;
    }}
    ondelete={(rows) => e.edit((p) => { const gone = new Set(rows.map((r) => r.id)); p.cables = p.cables.filter((c) => !gone.has(c.id)); p.containment = p.containment.filter((c) => !gone.has(c.id)); })}
    onpick={(rows) => (e.gridPicked = rows.length)}
  />
{/if}
