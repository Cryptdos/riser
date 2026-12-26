<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { ratioOf } from "../../core/model";

  let { e }: { e: Editor } = $props();
  let input: HTMLInputElement;
  let revInput: HTMLInputElement;
  let revOf = "";
  let asking = $state("");
  const p = $derived(e.project);
  const file = (id: string) => p.files.find((f) => f.id === id);
  const count = (id: string) => p.items.filter((i) => i.sheetId === id && i.status === "adopted").length;
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  const day = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const superseded = $derived(p.sheets.flatMap((s) => s.history.map((h) => ({ s, h }))));
</script>

<div class="page">
  <div class="block">
    <div class="row"><h2 class="grow">Drawings</h2><button class="primary" disabled={!!e.busy} onclick={() => input.click()}>Add PDFs…</button></div>
    <input bind:this={input} type="file" accept="application/pdf,.pdf" multiple hidden onchange={(ev) => { const f = [...(ev.currentTarget.files ?? [])]; ev.currentTarget.value = ""; if (f.length) void e.addPdfs(f); }} />
    <input bind:this={revInput} type="file" accept="application/pdf,.pdf" hidden onchange={(ev) => { const f = ev.currentTarget.files?.[0]; ev.currentTarget.value = ""; if (f) void e.newRevision(revOf, f); }} />
    {#if p.sheets.length}
      <div class="scroll">
        <table class="grid">
          <thead><tr><th>Drawing number</th><th>Title</th><th>Rev</th><th>Scale</th><th class="n">Items</th><th>File</th><th></th></tr></thead>
          <tbody>
            {#each p.sheets as s (s.id)}
              <tr>
                <td><input value={s.number} aria-label="Drawing number" onchange={(ev) => e.editSheet(s.id, (x) => (x.number = ev.currentTarget.value.trim()))} /></td>
                <td style="min-width: 260px"><input value={s.title} aria-label="Title" onchange={(ev) => e.editSheet(s.id, (x) => (x.title = ev.currentTarget.value.trim()))} /></td>
                <td><input style="width: 56px" value={s.rev} aria-label="Revision" onchange={(ev) => e.editSheet(s.id, (x) => (x.rev = ev.currentTarget.value.trim()))} /></td>
                <td>
                  {#if s.scale?.source === "measured"}<span class="pill">Measured, 1:{ratioOf(s.scale.mmPerPt)}</span>
                  {:else if s.scale}<span class="pill wait">Stated 1:{s.scale.ratio}, not checked</span>
                  {:else}<span class="pill wait">Not set</span>{/if}
                </td>
                <td class="n">{count(s.id)}</td>
                <td class="muted">{file(s.fileId)?.name}{(file(s.fileId)?.pages ?? 1) > 1 ? `, page ${s.page}` : ""}<br />{mb(file(s.fileId)?.size ?? 0)}, added {day(file(s.fileId)?.added ?? "")}{file(s.fileId)?.locked ? ", locked" : ""}</td>
                <td class="n">
                  {#if asking === s.id}
                    <button class="small danger" onclick={() => { e.removeSheet(s.id); asking = ""; }}>Remove it and its {count(s.id)} items</button>
                    <button class="small" onclick={() => (asking = "")}>Keep</button>
                  {:else}
                    <button class="small" onclick={() => { e.sheetId = s.id; e.tab = "takeoff"; }}>Open</button>
                    <button class="small" disabled={!!e.busy} onclick={() => { revOf = s.id; revInput.click(); }}>New revision…</button>
                    <button class="small quiet" onclick={() => (asking = s.id)}>Remove</button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <button class="drop" onclick={() => input.click()}>Drop drawings here, or click to pick them</button>
    {/if}
  </div>
  {#if superseded.length}
    <div class="block">
      <h3>Superseded</h3>
      <table class="grid">
        <thead><tr><th>Drawing</th><th>Rev</th><th>File</th><th>Replaced</th></tr></thead>
        <tbody>{#each superseded as x (x.h.fileId + x.h.page)}<tr><td>{x.s.number || x.s.title}</td><td>{x.h.rev}</td><td class="muted">{file(x.h.fileId)?.name}</td><td class="muted">{day(x.h.replaced)}</td></tr>{/each}</tbody>
      </table>
    </div>
  {/if}
  <div class="block details">
    <h3>Project</h3>
    <div class="two" style="margin-top: 8px">
      {#each [["number", "Project number"], ["client", "Client"], ["site", "Site"]] as const as [k, name] (k)}
        <label class="field">{name}<input value={p[k]} onchange={(ev) => e.edit((x) => (x[k] = ev.currentTarget.value.trim()))} /></label>
      {/each}
    </div>
  </div>
</div>

<style>
  .drop { width: 100%; padding: 60px 20px; border: 2px dashed var(--line-strong); background: var(--raised); font-size: 15px; color: var(--text-2); }
  .details { max-width: 640px; }
</style>
