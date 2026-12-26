<script lang="ts">
  /** Cables, containment, and the kinds of each with their prices: three grids in one place. */
  import { type Editor, cableFrom } from "../editor.svelte";
  import { type Cable, type Containment, type LoopKind, LOOPS, type Price, loopWord, newId, nextColour, sheetName } from "../../core/model";
  import { pulled, wayOf } from "../../core/estimate";
  import { CABLES } from "../../core/presets";
  import { type CableTotal, cableTotals, containmentTotals, loopTotals, orderBySheet, pulls } from "../../core/runs";
  import { num, say } from "../ui.svelte";
  import DataGrid, { type GCell, type GGroup, type GSet } from "./DataGrid.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  let view = $state<"cables" | "order" | "containment" | "kinds">("cables");
  let here = $state(false);
  /** Each length of a loop on a row of its own, rather than the loop as the one run it is. */
  let legs = $state(false);
  const sheets = $derived(new Map(p.sheets.map((s) => [s.id, s])));
  const totals = $derived(new Map(cableTotals(p, e.runs.runs).map((t) => [t.cableId, t])));
  const laid = $derived(new Map(containmentTotals(p).map((t) => [t.kindId, t])));
  const metre = (x: number | undefined, edit = false): GCell => (x === undefined ? { text: "No scale", warn: true, edit } : { text: x.toFixed(1), by: x, edit });
  const runs = $derived(e.runs.runs.filter((r) => !here || r.sheetId === e.sheetId));
  const at = $derived(e.runs.runs.find((r) => r.key === e.runKey));
  const nowhere = $derived(new Set(e.runs.problems.map((x) => x.itemId)));

  const cableGroups = $derived.by((): GGroup[] => p.cables.map((c) => {
    const mine = runs.filter((r) => r.cableId === c.id);
    const t = totals.get(c.id);
    const n = pulls(mine);
    const loops = legs ? [] : loopTotals(mine);
    return {
      key: c.id,
      head: { label: c.name, swatch: c.colour, sub: `${n} ${n === 1 ? "run" : "runs"}`, right: t && !here ? `${t.netM.toFixed(1)} m measured, ${t.orderM.toLocaleString("en-GB")} m to order` : `${mine.reduce((s, r) => s + (r.totalM ?? 0), 0).toFixed(1)} m`, warn: !!t?.unscaled },
      rows: [...loops.map((l) => {
        const on = mine.filter((r) => r.loopId === l.loopId);
        const own = p.loops.some((x) => x.id === l.loopId);
        const whole = on.every((r) => r.routeM !== undefined);
        return {
          id: `loop:${l.loopId}`, del: own,
          cells: {
            from: { text: l.from, strong: true }, to: { text: l.units < 4 ? on.flatMap((r) => (r.back ? [] : [r.to])).join(", ") : kindsOn(on.flatMap((r) => r.itemId ?? [])) }, loop: { text: l.name, edit: own }, as: { text: loopWord(l.as, l.home), edit: own },
            cable: { text: c.name, edit: own }, sheet: { text: sheetName(sheets.get(l.sheetId)!) }, way: { text: on.some((r) => r.on) ? "Containment" : "Right-angle", grey: true },
            len: metre(whole ? on.reduce((s, r) => s + r.routeM!, 0) : undefined), on: on.some((r) => r.onM !== undefined) ? metre(on.reduce((s, r) => s + (r.onM ?? 0), 0)) : { text: "" },
            allow: metre(on.reduce((s, r) => s + r.allowanceM, 0)), qty: { text: String(on[0]!.qty), by: on[0]!.qty }, total: { ...metre(l.totalM), strong: true },
          } satisfies Record<string, GCell>,
        };
      }), ...mine.filter((r) => legs || !r.loopId).map((r) => ({
        id: r.key, del: !!r.freeId,
        cells: {
          from: { text: r.from, strong: true, edit: !!r.freeId }, to: { text: r.to }, loop: { text: r.loop ?? "" }, as: { text: r.loopId ? loopWord(r.as!, r.home) : "Separate", grey: !r.loopId },
          cable: { text: c.name, edit: !!r.freeId }, sheet: { text: sheetName(sheets.get(r.sheetId)!) },
          way: { text: wayOf(r), grey: !r.on && !r.drawn }, len: metre(r.routeM), on: r.onM === undefined ? { text: "" } : metre(r.onM),
          allow: metre(r.allowanceM, !r.back), qty: { text: String(r.qty), by: r.qty, edit: !!r.freeId }, total: { ...metre(r.totalM), strong: true },
        } satisfies Record<string, GCell>,
      }))],
    };
  }).filter((g) => g.rows.length));
  /** What's on a loop, in words: 18 VAV. */
  function kindsOn(ids: string[]): string {
    const typeOf = new Map(p.items.map((i) => [i.id, i.typeId]));
    const n = new Map<string, number>();
    for (const id of ids) n.set(typeOf.get(id)!, (n.get(typeOf.get(id)!) ?? 0) + 1);
    return [...n].map(([t, k]) => `${k} ${p.types.find((x) => x.id === t)?.code || p.types.find((x) => x.id === t)?.name}`).join(", ");
  }
  const orderGroups = $derived.by((): GGroup[] => {
    const row = (at: string) => (t: CableTotal) => {
      const c = p.cables.find((c) => c.id === t.cableId)!;
      return { id: `${at}/${t.cableId}`, cells: { name: { text: t.name, strong: true, swatch: c.colour }, runs: { text: pulled(t), by: t.runs }, net: t.unscaled ? { text: "No scale", warn: true } : metre(t.netM), allow: { ...metre(t.allowanceM), grey: true }, waste: { text: String(t.wastePct), by: t.wastePct, edit: true, grey: c.waste === undefined, value: c.waste === undefined ? "" : String(c.waste), title: "This cable's own wastage, on every sheet. Clear it to use the project's" }, order: { text: t.orderM.toLocaleString("en-GB"), by: t.orderM, strong: true }, drums: { text: t.drums ? `${t.drums} × ${c.drum} m` : "", by: t.drums ?? 0 } } satisfies Record<string, GCell> };
    };
    const metres = (l: CableTotal[]) => `${l.reduce((s, t) => s + t.orderM, 0).toLocaleString("en-GB")} m to order`;
    const all = cableTotals(p, e.runs.runs);
    const by = orderBySheet(p, e.runs.runs);
    return [
      ...(all.length ? [{ key: "all", head: { label: "Whole project", right: metres(all) }, rows: all.map(row("all")) }] : []),
      ...(by.length > 1 ? by : []).map((s) => ({ key: s.sheetId, head: { label: [sheetName(sheets.get(s.sheetId)!), sheets.get(s.sheetId)!.number && sheets.get(s.sheetId)!.title].filter(Boolean).join(", "), right: metres(s.cables) }, rows: s.cables.map(row(s.sheetId)) })),
    ];
  });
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
  const usedCable = (id: string) => p.loops.some((l) => l.cableId === id) || p.types.some((t) => t.cables.some((c) => c.cableId === id)) || p.runs.some((r) => r.cableId === id);
  const kindGroups = $derived.by((): GGroup[] => [
    { key: "cables", head: { label: "Cables", sub: String(p.cables.length) }, empty: { hint: "Name another cable…", cols: ["name"] }, rows: p.cables.map((c) => ({ id: c.id, del: !usedCable(c.id), cells: { name: { text: c.name, edit: true, strong: true, swatch: c.colour }, ...price(c), bus: { text: c.busMax ? String(c.busMax) : "Any", value: c.busMax ? String(c.busMax) : "", by: c.busMax, edit: true, grey: !c.busMax }, drum: { text: c.drum ? String(c.drum) : "", by: c.drum ?? 0, edit: true }, colour: { text: c.colour, edit: true }, by: { text: "" }, m: { text: totals.get(c.id) ? totals.get(c.id)!.netM.toFixed(1) : "", by: totals.get(c.id)?.netM ?? 0 }, order: { text: totals.get(c.id)?.orderM.toLocaleString("en-GB") ?? "", by: totals.get(c.id)?.orderM ?? 0, strong: true } } })) },
    { key: "containment", head: { label: "Containment", sub: String(p.containment.length) }, empty: { hint: "Name another kind…", cols: ["name"] }, rows: p.containment.map((c) => ({ id: c.id, del: !p.routes.some((r) => r.kindId === c.id) && p.containment.length > 1, cells: { name: { text: c.name, edit: true, strong: true, swatch: c.colour }, ...price(c), bus: { text: "" }, colour: { text: c.colour, edit: true }, by: { text: c.byOthers ? "By others" : "In our price", edit: true, grey: !c.byOthers }, m: { text: laid.get(c.id) ? laid.get(c.id)!.netM.toFixed(1) : "", by: laid.get(c.id)?.netM ?? 0 }, order: { text: laid.get(c.id) && !c.byOthers ? laid.get(c.id)!.orderM.toLocaleString("en-GB") : "", by: laid.get(c.id)?.orderM ?? 0, strong: true } } })) },
  ]);

  function set(list: GSet[]) {
    let bad = 0;
    e.edit((p) => {
      // A cable of the project's, one of the usual ones, or any name typed: those are added to the project's.
      const cableNamed = (v: string) => (v.trim() ? cableFrom(p, `lib:${CABLES.flatMap((g) => g.names).find((n) => n.toLowerCase() === v.trim().toLowerCase()) ?? v}`) : undefined);
      for (const { row, col, value: v } of list) {
        const x = ["supply", "hours", "waste", "bus", "drum", "allow", "qty"].includes(col) ? num(v) : undefined;
        if (x !== undefined && !(x >= 0)) {
          bad++;
          continue;
        }
        if (view === "order") {
          const c = p.cables.find((c) => c.id === row.id.split("/")[1])!;
          if (x === undefined) delete c.waste;
          else c.waste = x;
        } else if (view === "cables") {
          const loop = p.loops.find((l) => `loop:${l.id}` === row.id);
          if (loop) {
            if (col === "loop") loop.name = v || loop.name;
            else if (col === "as") {
              const home = v.toLowerCase() === loopWord("chain", true).toLowerCase();
              const as = home ? "chain" : (Object.keys(LOOPS) as LoopKind[]).find((k) => LOOPS[k].toLowerCase() === v.toLowerCase());
              if (!as) bad++;
              else {
                loop.as = as;
                if (home) loop.home = true;
                else delete loop.home;
              }
            }
            else if (col === "cable") cableNamed(v) ? (loop.cableId = cableNamed(v)!) : bad++;
            continue;
          }
          const free = p.runs.find((r) => `free:${r.id}` === row.id);
          if (free) {
            if (col === "from") free.name = v;
            else if (col === "allow") free.allowance = x ?? 0;
            else if (col === "qty") free.qty = Math.max(1, Math.round(x ?? 1));
            else if (col === "cable") cableNamed(v) ? (free.cableId = cableNamed(v)!) : bad++;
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
          else if (col === "drum") {
            if (x) c.drum = x;
            else delete c.drum;
          }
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
  const VIEWS = [["cables", "Cable runs"], ["order", "Cable to order"], ["containment", "Containment routes"], ["kinds", "Cable and containment types"]] as const;
</script>

{#snippet tools()}
  {#each VIEWS as [k, name] (k)}<button class="chip" class:on={view === k} onclick={() => { view = k; e.gridPicked = 0; }}>{name}</button>{/each}
  {#if view === "cables" && e.runs.runs.some((r) => r.loopId)}<label class="row"><input type="checkbox" bind:checked={legs} style="margin: 0" />Each length of a loop</label>{/if}
  {#if view === "kinds"}<select class="lib" value="" aria-label="Add a usual cable" onchange={(ev) => { const v = ev.currentTarget.value; ev.currentTarget.value = ""; e.edit((p) => cableFrom(p, `lib:${v}`)); }}><option value="" disabled>Add a usual cable…</option>{#each CABLES as g (g.group)}<optgroup label={g.group}>{#each g.names as n (n)}<option disabled={p.cables.some((c) => c.name === n)}>{n}</option>{/each}</optgroup>{/each}</select>{/if}
  {#if (view === "cables" || view === "containment") && p.sheets.length > 1}<label class="row"><input type="checkbox" bind:checked={here} style="margin: 0" />This sheet only</label>{/if}
  {#if view === "cables" && nowhere.size}<button class="small" style="color: var(--error)" title={e.runs.problems[0]?.text} onclick={() => e.show([...nowhere])}>{nowhere.size} with nowhere to run to</button>{/if}
{/snippet}

{#if view === "cables"}
  <DataGrid
    label="Cable runs" store="runs" folded groups={cableGroups} {tools} oncells={set}
    cols={[{ key: "from", label: "From", w: 120 }, { key: "to", label: "To", w: 130 }, { key: "loop", label: "Loop", w: 110 }, { key: "as", label: "Run as", w: 90, drop: true }, { key: "cable", label: "Cable", w: 170, drop: true }, { key: "sheet", label: "Sheet", w: 130 }, { key: "way", label: "Route", w: 90 }, { key: "len", label: "Route m", w: 72, num: true }, { key: "on", label: "On containment m", w: 118, num: true }, { key: "allow", label: "Allowance m", w: 88, num: true }, { key: "qty", label: "Cables", w: 60, num: true }, { key: "total", label: "Total m", w: 72, num: true }]}
    choices={(_, c) => (c === "cable" ? [...p.cables.map((x) => x.name), ...CABLES.flatMap((g) => g.names).filter((n) => !p.cables.some((x) => x.name === n))] : c === "as" ? [...Object.values(LOOPS), loopWord("chain", true)] : undefined)}
    ondelete={(rows) => e.edit((p) => { p.runs = p.runs.filter((r) => !rows.some((x) => x.id === `free:${r.id}`)); p.loops = p.loops.filter((l) => !rows.some((x) => x.id === `loop:${l.id}`)); })}
    selected={e.runKey ? [!legs && at?.loopId ? `loop:${at.loopId}` : e.runKey] : []}
    onpick={(rows) => { e.gridPicked = rows.length; const r = runs.find((r) => r.key === rows[0]?.id || `loop:${r.loopId}` === rows[0]?.id); if (r) e.pick({ sheet: r.sheetId, run: r.key }); }}
    count="{pulls(runs)} {pulls(runs) === 1 ? 'run' : 'runs'}, {runs.reduce((s, r) => s + (r.totalM ?? 0), 0).toFixed(1)} m"
  />
{:else if view === "order"}
  <DataGrid
    label="Cable to order" store="order" groups={orderGroups} {tools} oncells={set}
    cols={[{ key: "name", label: "Cable", w: 240 }, { key: "runs", label: "Laid as", w: 130 }, { key: "net", label: "Measured m", w: 85, num: true }, { key: "allow", label: "Of it, allowances m", w: 120, num: true }, { key: "waste", label: "Wastage %", w: 76, num: true }, { key: "order", label: "To order m", w: 85, num: true }, { key: "drums", label: "Drums", w: 85, num: true }]}
    onpick={(rows) => (e.gridPicked = rows.length)}
    count={p.sheets.some((s) => s.scale?.source === "stated") ? "Some sheets use the scale they state, not one measured" : ""}
  />
{:else if view === "containment"}
  <DataGrid
    label="Containment routes" store="routes" groups={routeGroups} {tools} oncells={set}
    cols={[{ key: "name", label: "Name", w: 160 }, { key: "kind", label: "Containment", w: 180, drop: true }, { key: "sheet", label: "Sheet", w: 150 }, { key: "allow", label: "Rises and drops m", w: 120, num: true }, { key: "len", label: "Length m", w: 90, num: true }, { key: "most", label: "Most cables", w: 90, num: true }]}
    choices={(_, c) => (c === "kind" ? p.containment.map((x) => x.name) : undefined)}
    ondelete={(rows) => e.edit((p) => (p.routes = p.routes.filter((r) => !rows.some((x) => x.id === r.id))))}
    selected={e.routeId ? [e.routeId] : []}
    onpick={(rows) => { e.gridPicked = rows.length; const r = p.routes.find((r) => r.id === rows[0]?.id); if (r) e.pick({ sheet: r.sheetId, route: r.id }); }}
    count="{p.routes.length} {p.routes.length === 1 ? 'length' : 'lengths'}"
  />
{:else}
  <DataGrid
    label="Cable and containment types" store="kinds" groups={kindGroups} {tools} oncells={set}
    cols={[{ key: "name", label: "Name", w: 240 }, { key: "supply", label: "Material £/m", w: 90, num: true }, { key: "hours", label: "Hours per 100 m", w: 105, num: true }, { key: "waste", label: "Wastage %", w: 76, num: true }, { key: "bus", label: "Most on a loop", w: 98, num: true }, { key: "drum", label: "Drum m", w: 64, num: true }, { key: "by", label: "Put up", w: 95, drop: true }, { key: "colour", label: "Colour", w: 76 }, { key: "m", label: "Measured m", w: 90, num: true }, { key: "order", label: "To order m", w: 85, num: true }]}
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

<style>
  .lib { font-size: 12px; padding: 1px 4px; max-width: 170px; }
</style>
