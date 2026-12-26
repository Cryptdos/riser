<script lang="ts">
  /** The project's drawings: every sheet, from every PDF, and the revisions they replaced. */
  import type { Editor } from "../editor.svelte";
  import { ratioOf, sheetName } from "../../core/model";
  import DataGrid, { type GGroup, type GSet } from "./DataGrid.svelte";

  let { e, onadd, onrevise }: { e: Editor; onadd: () => void; onrevise: (sheetId: string) => void } = $props();
  const p = $derived(e.project);
  const pdfs = $derived(new Set(p.sheets.map((s) => s.fileId)).size);
  let asking = $state.raw<string[]>([]);
  const file = (id: string) => p.files.find((f) => f.id === id);
  const count = (id: string) => p.items.filter((i) => i.sheetId === id && i.status === "adopted").length;
  const day = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const groups = $derived.by((): GGroup[] => {
    const old = p.sheets.flatMap((s) => s.history.map((h, n) => ({ s, h, n })));
    return [
      {
        key: "now",
        head: { label: "Sheets in this project", sub: String(p.sheets.length) },
        rows: p.sheets.map((s) => {
          const f = file(s.fileId);
          const runs = e.runs.runs.filter((r) => r.sheetId === s.id);
          return {
            id: s.id, del: true, ...(s.scale?.source === "measured" ? {} : { mark: { level: "warn" as const, title: s.scale ? "Its scale is only as stated" : "It has no scale" } }),
            cells: {
              number: { text: s.number, edit: true, strong: true }, title: { text: s.title, edit: true }, rev: { text: s.rev, edit: true },
              scale: s.scale?.source === "measured" ? { text: `Measured, 1:${ratioOf(s.scale.mmPerPt)}` } : s.scale ? { text: `Stated 1:${s.scale.ratio}, unchecked`, warn: true } : { text: "Not set", warn: true },
              items: { text: String(count(s.id)), by: count(s.id) }, cable: { text: `${runs.reduce((n, r) => n + (r.totalM ?? 0), 0).toFixed(1)}`, by: runs.reduce((n, r) => n + (r.totalM ?? 0), 0) },
              file: { text: `${f?.name ?? ""}${(f?.pages ?? 1) > 1 ? `, page ${s.page}` : ""}${f?.locked ? ", locked" : ""}`, grey: true }, added: { text: f ? day(f.added) : "", by: f ? Date.parse(f.added) : 0, grey: true },
            },
          };
        }),
      },
      ...(old.length ? [{ key: "old", head: { label: "Superseded", sub: String(old.length) }, rows: old.map(({ s, h, n }) => ({ id: `${s.id}/${n}`, cells: { number: { text: sheetName(s) }, title: { text: s.title }, rev: { text: h.rev }, scale: { text: "" }, items: { text: "" }, cable: { text: "" }, file: { text: file(h.fileId)?.name ?? "", grey: true }, added: { text: `Replaced ${day(h.replaced)}`, grey: true } } })) }] : []),
    ];
  });
  const set = (list: GSet[]) => e.edit((p) => { for (const { row, col, value } of list) p.sheets.find((s) => s.id === row.id)![col as "number" | "title" | "rev"] = value; });
  let on = $state("");
</script>

{#if p.sheets.length}
  <DataGrid
    label="Drawings" store="drawings" {groups} oncells={set}
    cols={[{ key: "number", label: "Drawing number", w: 190 }, { key: "title", label: "Title", w: 260 }, { key: "rev", label: "Rev", w: 48 }, { key: "scale", label: "Scale", w: 160 }, { key: "items", label: "Items", w: 60, num: true }, { key: "cable", label: "Cable m", w: 74, num: true }, { key: "file", label: "PDF", w: 220 }, { key: "added", label: "Added", w: 120 }]}
    onpick={(rows) => { e.gridPicked = rows.length; on = rows.length === 1 && p.sheets.some((s) => s.id === rows[0]!.id) ? rows[0]!.id : ""; if (on) e.pick({ sheet: on }); }}
    go="Open it"
    ongo={(r) => { if (!p.sheets.some((s) => s.id === r.id)) return; e.pick({ sheet: r.id }); e.tab = "takeoff"; }}
    ondelete={(rows) => (asking = rows.map((r) => r.id))}
    count="{p.sheets.length} {p.sheets.length === 1 ? 'sheet' : 'sheets'} from {pdfs} {pdfs === 1 ? 'PDF' : 'PDFs'}"
  >
    {#snippet tools()}
      <button class="small" disabled={!!e.busy} onclick={onadd}>+ PDFs…</button>
      <button class="small" disabled={!on || !!e.busy} title="Swap this sheet for its next revision, keeping what's taken off" onclick={() => onrevise(on)}>New revision…</button>
      {#if asking.length}
        <button class="small danger" onclick={() => { for (const id of asking) e.removeSheet(id); asking = []; }}>Remove {asking.length === 1 ? sheetName(p.sheets.find((s) => s.id === asking[0]) ?? p.sheets[0]!) : `${asking.length} sheets`} and {asking.reduce((n, id) => n + count(id), 0)} items</button><button class="small" onclick={() => (asking = [])}>Keep</button>
      {:else}<button class="small" disabled={!on} onclick={() => (asking = [on])}>Remove</button>{/if}
    {/snippet}
  </DataGrid>
{:else}
  <div class="page"><button class="drop" onclick={onadd}>Drop this project's drawings here, or click to pick them. Every page is a sheet of the one project.</button></div>
{/if}

<style>
  .drop { width: 100%; padding: 60px 20px; border: 2px dashed var(--line-strong); background: var(--raised); font-size: 15px; color: var(--text-2); white-space: normal; }
</style>
