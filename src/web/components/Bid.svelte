<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import type { Pricing } from "../../core/model";
  import { at, call, download } from "../api";
  import { pageJpeg } from "../pdf";
  import { say, trying } from "../ui.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const b = $derived(p.bid);
  let url = $state("");
  let blob: Blob | undefined;
  let name = "";
  let making = $state(false);
  let madeOf = $state.raw<unknown>();
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  const pricing: [Pricing, string, string][] = [["blank", "Blank rates", "for a contractor to fill in and sign"], ["none", "Quantities only", "no prices anywhere"], ["full", "Priced, line by line", "your price for each line, never your cost"], ["total", "Total only", "one price for the lot"]];
  const stops = $derived(e.checks.filter((c) => c.level === "stop"));

  async function make() {
    making = true;
    await trying(async () => {
      await e.flush();
      if (e.saving !== "saved") throw new Error("The project isn't saved, so the pack would be out of date");
      const of = e.project;
      // A locked PDF can't be copied into another, so its page goes in as a picture.
      for (const s of of.sheets)
        if (of.files.find((f) => f.id === s.fileId)?.locked && of.bid.drawings) await call(at(e.id, `/drawings/${s.fileId}/pages/${s.page}`), { method: "PUT", body: await pageJpeg(e.id, s) });
      const r = await call(at(e.id, "/bid"), { method: "POST" });
      name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "Bid pack.pdf";
      blob = await r.blob();
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      madeOf = of;
    });
    making = false;
  }
  $effect(() => () => void (url && URL.revokeObjectURL(url)));
  function logo(f: File | undefined) {
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type) || f.size > 2e6) return say("The logo has to be a PNG or JPEG under 2 MB", "error");
    const r = new FileReader();
    r.onload = () => e.edit((p) => (p.company.logo = String(r.result)));
    r.readAsDataURL(f);
  }
</script>

<div class="split">
  <div class="page left">
    <h3>The bid</h3>
    <label class="field">Title<input value={b.title} onchange={(ev) => e.edit((p) => (p.bid.title = ev.currentTarget.value.trim()))} /></label>
    <div class="two">
      {#each [["reference", "Reference"], ["issue", "Issue"], ["to", "Prepared for"], ["returnBy", "Return by"]] as const as [k, label] (k)}
        <label class="field">{label}<input value={b[k]} onchange={(ev) => e.edit((p) => (p.bid[k] = ev.currentTarget.value.trim()))} /></label>
      {/each}
    </div>
    <h4>Prices</h4>
    {#each pricing as [v, label, plain] (v)}
      <label class="tick"><input type="radio" name="pricing" checked={b.pricing === v} onchange={() => e.edit((p) => (p.bid.pricing = v))} />{label}<span class="muted">, {plain}</span></label>
    {/each}
    <h4 style="margin-top: 10px">In the pack</h4>
    {#each [["devices", "Device schedule"], ["runs", "Cable schedule"], ["points", "Points schedule"], ["drawings", "Marked-up drawings"]] as const as [k, label] (k)}
      <label class="tick"><input type="checkbox" checked={b[k]} onchange={(ev) => e.edit((p) => (p.bid[k] = ev.currentTarget.checked))} />{label}</label>
    {/each}
    <label class="field" style="margin-top: 10px">Scope<textarea rows="4" value={b.scope} onchange={(ev) => e.edit((p) => (p.bid.scope = ev.currentTarget.value.trim()))}></textarea></label>
    <label class="field">Assumptions, one to a line<textarea rows="4" value={b.assumptions.join("\n")} onchange={(ev) => e.edit((p) => (p.bid.assumptions = lines(ev.currentTarget.value)))}></textarea></label>
    <label class="field">Exclusions, one to a line<textarea rows="4" value={b.exclusions.join("\n")} onchange={(ev) => e.edit((p) => (p.bid.exclusions = lines(ev.currentTarget.value)))}></textarea></label>
    <h3 style="margin: 14px 0 8px">From</h3>
    {#each [["name", "Company"], ["contact", "Contact"], ["phone", "Phone"], ["email", "Email"]] as const as [k, label] (k)}
      <label class="field">{label}<input value={p.company[k]} onchange={(ev) => e.edit((p) => (p.company[k] = ev.currentTarget.value.trim()))} /></label>
    {/each}
    <label class="field">Address<textarea rows="3" value={p.company.address} onchange={(ev) => e.edit((p) => (p.company.address = ev.currentTarget.value.trim()))}></textarea></label>
    <label class="field">Logo<input type="file" accept="image/png,image/jpeg" onchange={(ev) => logo(ev.currentTarget.files?.[0])} /></label>
    {#if p.company.logo}<div class="row"><img src={p.company.logo} alt="Logo" height="36" /><button class="small" onclick={() => e.edit((p) => delete p.company.logo)}>Remove</button></div>{/if}
  </div>
  <div class="view">
    <div class="row bar">
      <button class="primary" disabled={making || !p.sheets.length} onclick={make}>{making ? "Making the pack…" : url ? "Update" : "Make the bid pack"}</button>
      <button disabled={!url || making} onclick={() => blob && download(blob, name)}>Download PDF</button>
      {#if url && madeOf !== e.project}<span class="muted">Changed since this was made</span>{/if}
      <span class="grow"></span>
      {#if stops.length}<span class="note stop" style="margin: 0">{stops.length === 1 ? stops[0]!.text : `${stops.length} things to put right first: see Check`}</span>{/if}
    </div>
    {#if url}<iframe src={url} title="Bid pack"></iframe>{:else}<p class="muted empty">The pack is kept in the project's exports folder too.</p>{/if}
  </div>
</div>

<style>
  .split { display: grid; grid-template-columns: 370px 1fr; height: 100%; }
  .left { border-right: 1px solid var(--line); }
  h4 { margin: 4px 0 6px; }
  .view { display: flex; flex-direction: column; min-width: 0; background: var(--desk); }
  .bar { padding: 8px 12px; background: var(--panel); border-bottom: 1px solid var(--line); }
  iframe { flex: 1; border: 0; }
  .empty { margin: 40px auto; }
  input[type="radio"] { margin: 0 6px 0 0; vertical-align: -2px; }
</style>
