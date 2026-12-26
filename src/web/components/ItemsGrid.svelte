<script lang="ts">
  /** Everything taken off, a row each: by type or by sheet, picked here and on the drawing alike. */
  import type { Editor } from "../editor.svelte";
  import { type Item, byTag, sheetName } from "../../core/model";
  import { resolver } from "../../core/runs";
  import { corrected, freeTags, printedOf, retag, retype } from "../../core/tags";
  import { say } from "../ui.svelte";
  import DataGrid, { type GGroup, type GRow, type GSet } from "./DataGrid.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  let by = $state<"type" | "sheet">("type");
  let here = $state(false);
  const R = $derived(resolver(p));
  const types = $derived(new Map(p.types.map((t) => [t.id, t])));
  const sheets = $derived(new Map(p.sheets.map((s) => [s.id, s])));
  const nameOf = (id: string) => types.get(id)?.name || types.get(id)?.code || "";
  const list = $derived(p.items.filter((i) => i.status !== "rejected" && (!here || i.sheetId === e.sheetId)).sort(byTag));
  const row = (i: Item): GRow => {
    const ds = e.doubts.get(i.id) ?? [];
    const meant = ds.find((d) => d.meant);
    return {
    id: i.id,
    del: true,
    ...(ds.length ? { mark: { level: i.flags?.includes("gone") ? "stop" as const : "warn" as const, n: ds.length, title: ds.map((d) => d.text + (d.meant ? `. Probably ${d.meant}` : "")).join("\n") } } : {}),
    cells: {
      tag: { text: i.tag || "No tag", edit: true, strong: !!i.tag, grey: !i.tag, value: i.tag, ...(meant ? { wrong: { says: meant.text, meant: meant.meant! } } : {}) },
      printed: { text: i.source === "manual" ? "" : printedOf(i) || "No tag", grey: !corrected(i), warn: corrected(i), title: corrected(i) ? `The drawing says ${i.printed}, corrected here to ${i.tag}` : "" },
      type: { text: nameOf(i.typeId), edit: true, swatch: types.get(i.typeId)?.colour },
      sheet: { text: sheetName(sheets.get(i.sheetId)!) },
      status: { text: i.status === "adopted" ? "Adopted" : "To review", edit: i.status === "suggested", warn: i.status === "suggested" },
      panel: { text: types.get(i.typeId)?.kind === "panel" ? "" : (R.panelOf(i)?.tag ?? "None"), edit: types.get(i.typeId)?.kind !== "panel", grey: !i.panelId, value: i.panelId ? (R.byId.get(i.panelId)?.tag ?? "") : "", title: i.panelId ? "Picked by hand" : "The nearest. Pick another to set it" },
      source: { text: i.added ? "Not drawn" : i.source === "tag" ? "Tag" : i.source === "match" ? "Shape" : "By hand", grey: true, ...(i.added ? { chip: { text: "Not drawn", dashed: true, title: "Added by hand: the bid says it isn't on the drawing" } } : {}) },
      alike: { text: i.score ? `${Math.round(i.score * 100)}%` : "", by: i.score ?? 0, grey: true },
      note: { text: i.note, edit: true },
    },
    };
  };
  const groups = $derived.by((): GGroup[] =>
    (by === "type" ? p.types.map((t) => ({ id: t.id, label: t.name || t.code, swatch: t.colour, rows: list.filter((i) => i.typeId === t.id) })) : p.sheets.map((s) => ({ id: s.id, label: `${sheetName(s)}${s.title && s.number ? `, ${s.title}` : ""}`, swatch: undefined, rows: list.filter((i) => i.sheetId === s.id) })))
      .filter((g) => g.rows.length)
      .map((g) => {
        const wait = g.rows.filter((i) => i.status === "suggested").length;
        return { key: g.id, head: { label: g.label, sub: `${g.rows.length - wait} adopted${wait ? `, ${wait} to review` : ""}`, ...(g.swatch ? { swatch: g.swatch } : {}) }, rows: g.rows.map(row) };
      }),
  );
  /** What a doubtful tag may be: what was meant, then the numbers not in use. */
  function tagChoices(id?: string): string[] | undefined {
    const i = p.items.find((i) => i.id === id);
    const d = i && e.doubts.get(i.id);
    return d && [...new Set([...d.flatMap((x) => x.meant ?? []), ...(i.tag ? freeTags(p, i, 8) : [])])];
  }
  function set(list: GSet[]) {
    const bad: string[] = [];
    const yes: string[] = [];
    const no: string[] = [];
    e.edit((p) => {
      const items = new Map(p.items.map((i) => [i.id, i]));
      for (const { row, col, value: v } of list) {
        const i = items.get(row.id)!;
        if (col === "tag" && v) {
          retag(p, i, v);
        } else if (col === "note") i.note = v;
        else if (col === "type") {
          const t = p.types.find((t) => (t.name || t.code).toLowerCase() === v.toLowerCase());
          if (t) retype(i, t.id);
          else bad.push(v);
        } else if (col === "panel") {
          const x = v && R.panels.find((x) => x.tag.toLowerCase() === v.toLowerCase());
          if (x) i.panelId = x.id;
          else if (!v || v === "Nearest") delete i.panelId;
          else bad.push(v);
        } else if (col === "status") (v === "Adopted" ? yes : v === "Rejected" ? no : []).push(i.id);
      }
    });
    if (yes.length) e.answer(yes, true);
    if (no.length) e.answer(no, false);
    if (bad.length) say(`There's no ${[...new Set(bad)].slice(0, 3).join(", ")} in this project`, "error");
  }
</script>

<DataGrid
  label="Items" store="items" folded {groups}
  cols={[{ key: "tag", label: "Tag", w: 150, series: true }, { key: "printed", label: "Drawing says", w: 110, title: "The tag printed on the drawing" }, { key: "type", label: "Type", w: 170, drop: true }, { key: "sheet", label: "Sheet", w: 150 }, { key: "status", label: "Status", w: 90, drop: true }, { key: "panel", label: "Outstation", w: 100, drop: true }, { key: "source", label: "Found by", w: 100 }, { key: "alike", label: "Alike", w: 56, num: true }, { key: "note", label: "Note", w: 200 }]}
  replace="tag"
  markHead="Check"
  onuse={(r, _c, meant) => e.retag(r.id, meant)}
  choices={(r, c) => (c === "tag" ? tagChoices(r?.id) : c === "type" ? p.types.map((t) => t.name || t.code) : c === "panel" ? ["Nearest", ...R.panels.map((x) => x.tag)] : c === "status" ? ["Adopted", "Rejected"] : undefined)}
  oncells={set}
  ondelete={(rows) => e.removeItems(rows.map((r) => r.id))}
  selected={e.picked}
  onpick={(rows) => {
    e.gridPicked = rows.length;
    const first = p.items.find((i) => i.id === rows[0]?.id);
    e.runKey = e.routeId = "";
    if (first && rows.length === 1) e.sheetId = first.sheetId;
    e.picked = rows.map((r) => r.id);
  }}
  go="Show it on the drawing"
  ongo={(r) => e.show([r.id])}
  count="{list.length} {list.length === 1 ? 'item' : 'items'}"
>
  {#snippet tools()}
    <button class="chip" class:on={by === "type"} onclick={() => (by = "type")}>By type</button>
    <button class="chip" class:on={by === "sheet"} onclick={() => (by = "sheet")}>By sheet</button>
    {#if p.sheets.length > 1}<label class="row"><input type="checkbox" bind:checked={here} style="margin: 0" />This sheet only</label>{/if}
    <button class="small" title="Number those picked, or a type's, in the order they read, to a pattern, seeing every change first" onclick={() => (e.renumbering = e.picked.length > 1 ? [...e.picked] : [])}>Renumber…</button>
  {/snippet}
</DataGrid>
