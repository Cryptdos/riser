<script lang="ts">
  /** Points: what each type has, to be set, and the whole job's schedule that comes of it. */
  import type { Editor } from "../editor.svelte";
  import { type Io, type Point, newId } from "../../core/model";
  import { SIGNALS, pointRows, pointTotals } from "../../core/points";
  import { say } from "../ui.svelte";
  import DataGrid, { type GGroup, type GSet } from "./DataGrid.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  let view = $state<"types" | "schedule">("types");
  const IOS: Io[] = ["AI", "DI", "DO", "AO"];
  const types = $derived(p.types.filter((t) => t.kind === "device"));
  const rows = $derived(pointRows(p));
  const totals = $derived(pointTotals(rows));
  const count = (id: string) => p.items.filter((i) => i.typeId === id && i.status === "adopted").length;
  const typeGroups = $derived.by((): GGroup[] => types.map((t) => ({
    key: t.id,
    head: { label: t.name || t.code, swatch: t.colour, sub: `${t.points.length} ${t.points.length === 1 ? "point" : "points"} on each of ${count(t.id)}`, right: `${t.points.length * count(t.id)}` },
    empty: { hint: "Name another point…", cols: ["name", "io", "signal"] },
    rows: t.points.map((q) => ({ id: q.id, del: true, cells: { name: { text: q.name, edit: true, strong: true }, io: { text: q.io, edit: true, badge: q.io }, signal: { text: q.net ? "Network" : q.signal, edit: true, ...(q.net ? { chip: { text: "Network", title: "Read over the network, not wired" } } : {}) }, protocol: { text: q.net ? t.protocol : "", edit: !!q.net, warn: !!q.net && !t.protocol, title: "The type's own: the same for all its points on the network" }, system: { text: t.system, edit: true, title: "The type's own" }, total: { text: String(count(t.id)), by: count(t.id) } } })),
  })));
  const scheduleGroups = $derived.by((): GGroup[] => totals.map((t) => ({
    key: t.panel || "none",
    head: { label: t.panel || "No outstation yet", sub: `${t.wired + t.net} points: ${t.AI} AI, ${t.DI} DI, ${t.DO} DO, ${t.AO} AO, ${t.net} on the network`, warn: !t.panel },
    rows: rows.flatMap((r, i) => (r.panel === t.panel ? [{ id: `${r.itemId}:${i}`, cells: { tag: { text: r.tag, strong: true }, device: { text: r.description }, system: { text: r.system }, point: { text: r.point }, io: { text: r.io, badge: r.io }, signal: { text: r.net ? "Network" : r.signal, ...(r.net ? { chip: { text: "Network", title: "Read over the network, not wired" } } : {}) }, protocol: { text: r.protocol }, sheet: { text: r.sheet } } }] : [])),
  })));
  /** A point set right: a signal its type of IO takes, or the network. */
  function put(q: Point, col: string, v: string): boolean {
    if (col === "name") q.name = v || q.name;
    else if (col === "io") {
      const io = v.toUpperCase() as Io;
      if (!IOS.includes(io)) return false;
      q.io = io;
      if (!q.net && !SIGNALS[io].includes(q.signal)) q.signal = SIGNALS[io][0]!;
    } else if (col === "signal") {
      if (/^net/i.test(v)) {
        q.net = true;
        q.signal = "";
      } else {
        const s = SIGNALS[q.io].find((x) => x.toLowerCase().replace(/[^a-z0-9]/g, "") === v.toLowerCase().replace(/[^a-z0-9]/g, ""));
        if (!s) return false;
        delete q.net;
        q.signal = s;
      }
    }
    return true;
  }
  function set(list: GSet[]) {
    let bad = 0;
    e.edit((p) => {
      for (const { row, col, value } of list) {
        const t = p.types.find((t) => t.points.some((q) => q.id === row.id))!;
        if (col === "protocol" || col === "system") t[col] = value;
        else if (!put(t.points.find((q) => q.id === row.id)!, col, value)) bad++;
      }
    });
    if (bad) say("Its type is AI, DI, DO or AO, and its signal one of the list", "error");
  }
</script>

{#snippet tools()}
  <button class="chip" class:on={view === "types"} onclick={() => (view = "types")}>On each type</button>
  <button class="chip" class:on={view === "schedule"} onclick={() => (view = "schedule")}>Whole schedule</button>
{/snippet}

{#if view === "types"}
  <DataGrid
    label="Points on each type" store="points" groups={typeGroups} {tools} oncells={set}
    cols={[{ key: "name", label: "Point", w: 240, series: true }, { key: "io", label: "Type", w: 64, drop: true }, { key: "signal", label: "Signal", w: 120, drop: true }, { key: "protocol", label: "Protocol", w: 130, drop: true }, { key: "system", label: "System", w: 130 }, { key: "total", label: "In the job", w: 80, num: true }]}
    choices={(r, c) => (c === "io" ? IOS : c === "signal" ? ["Network", ...(SIGNALS[(r?.cells.io?.text as Io) ?? "AI"] ?? SIGNALS.AI)] : c === "protocol" ? ["BACnet MS/TP", "BACnet/IP", "Modbus RTU", "Modbus TCP", "KNX", "M-Bus", "DALI", "LonWorks"] : undefined)}
    onempty={(g, v) => {
      const q: Point = { id: newId(), name: v.name ?? "New point", io: "AI", signal: SIGNALS.AI[0]! };
      if (v.io) put(q, "io", v.io);
      if (v.signal) put(q, "signal", v.signal);
      e.editType(g.key, (t) => t.points.push(q));
      return q.id;
    }}
    ondelete={(rows) => e.edit((p) => { const gone = new Set(rows.map((r) => r.id)); for (const t of p.types) t.points = t.points.filter((q) => !gone.has(q.id)); })}
    onpick={(rows, g) => { e.gridPicked = rows.length; if (g) e.pick({ type: g.key }); }}
    onhead={(g) => e.pick({ type: g.key })}
    count="{rows.length} {rows.length === 1 ? 'point' : 'points'} in the job"
  />
{:else}
  <DataGrid
    label="Points schedule" store="schedule" folded groups={scheduleGroups} {tools}
    cols={[{ key: "tag", label: "Tag", w: 140 }, { key: "device", label: "Device", w: 170 }, { key: "system", label: "System", w: 110 }, { key: "point", label: "Point", w: 180 }, { key: "io", label: "Type", w: 54 }, { key: "signal", label: "Signal", w: 90 }, { key: "protocol", label: "Protocol", w: 110 }, { key: "sheet", label: "Sheet", w: 140 }]}
    go="Show it on the drawing"
    ongo={(r) => e.show([r.id.split(":")[0]!])}
    onpick={(rows) => { e.gridPicked = rows.length; const i = p.items.find((i) => i.id === rows[0]?.id.split(":")[0]); if (i) e.pick({ items: [i.id] }); }}
    count="{rows.filter((r) => !r.net).length} wired, {rows.filter((r) => r.net).length} on the network"
  />
{/if}
