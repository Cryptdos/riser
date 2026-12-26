<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import type { Pricing } from "../../core/model";
  import { at, call, download } from "../api";
  import { pageJpeg } from "../pdf";
  import { say, trying } from "../ui.svelte";
  import { estimate, quoted } from "../../core/estimate";
  import Num from "./Num.svelte";

  let { e }: { e: Editor } = $props();
  const p = $derived(e.project);
  const b = $derived(p.bid);
  let url = $state("");
  let blob: Blob | undefined;
  let name = "";
  let making = $state(false);
  // What a client is sent, and what a contractor prices or the office keeps.
  let kind = $state<"client" | "pack">("client");
  let madeAs = $state("");
  const est = $derived(estimate(p));
  const price = $derived(quoted(p));
  const pounds = (x: number) => `£${x.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  let madeOf = $state.raw<unknown>();
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  const pricing: [Pricing, string, string][] = [["blank", "Blank rates", "for a contractor to fill in and sign"], ["none", "Quantities only", "no prices anywhere"], ["full", "Priced, line by line", "your price for each line, never your cost"], ["total", "Total only", "one price for the lot"]];
  const stops = $derived(e.checks.filter((c) => c.level === "stop"));
  const warns = $derived(kind === "client" && price === undefined ? ["No price yet, so it reads “To be confirmed”"] : stops.map((c) => c.text));

  async function make() {
    making = true;
    await trying(async () => {
      await e.flush();
      if (e.saving !== "saved") throw new Error("The project isn't saved, so the pack would be out of date");
      const of = e.project;
      // A locked PDF can't be copied into another, so its page goes in as a picture.
      for (const s of of.sheets)
        if (of.files.find((f) => f.id === s.fileId)?.locked && kind === "pack" && of.bid.drawings) await call(at(e.id, `/drawings/${s.fileId}/pages/${s.page}`), { method: "PUT", body: await pageJpeg(e.id, s) });
      const r = await call(at(e.id, `/bid${kind === "client" ? "?for=client" : ""}`), { method: "POST" });
      name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "Bid pack.pdf";
      blob = await r.blob();
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      madeOf = of;
      madeAs = kind;
    });
    making = false;
  }
  $effect(() => () => void (url && URL.revokeObjectURL(url)));
  /** Any picture the browser can read, an SVG too, kept as a PNG no bigger than it prints. */
  async function logo(f: File | undefined) {
    if (!f) return;
    const src = URL.createObjectURL(f);
    try {
      const i = new Image();
      i.src = src;
      await i.decode();
      const [w, h] = [i.naturalWidth || 800, i.naturalHeight || 300];
      const k = f.type === "image/svg+xml" ? 1200 / Math.max(w, h) : Math.min(1, 1200 / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext("2d")!.drawImage(i, 0, 0, c.width, c.height);
      const png = c.toDataURL("image/png");
      e.edit((p) => (p.company.logo = png));
    } catch {
      say(`${f.name} isn't a picture that can be read: use a PNG, JPEG or SVG`, "error");
    } finally {
      URL.revokeObjectURL(src);
    }
  }
</script>

<div class="split">
  <div class="page left">
    <div class="kinds">
      <button class:on={kind === "client"} aria-pressed={kind === "client"} onclick={() => (kind = "client")}><b>Client quotation</b><span class="muted">A page or two on your headed paper, with one price</span></button>
      <button class:on={kind === "pack"} aria-pressed={kind === "pack"} onclick={() => (kind = "pack")}><b>Detailed pack</b><span class="muted">Every schedule and the marked-up drawings</span></button>
    </div>
    <label class="field">Title<input value={b.title} onchange={(ev) => e.edit((p) => (p.bid.title = ev.currentTarget.value.trim()))} /></label>
    <div class="two">
      {#each [["reference", "Reference"], ["issue", "Issue"], ["to", "Prepared for"], kind === "client" ? ["valid", "Valid for"] : ["returnBy", "Return by"]] as [k, label] (k)}
        <label class="field">{label}<input value={b[k as "to"] ?? ""} placeholder={k === "valid" ? "30 days" : ""} onchange={(ev) => e.edit((p) => (p.bid[k as "to"] = ev.currentTarget.value.trim()))} /></label>
      {/each}
    </div>
    {#if kind === "client"}
      <h4>Price</h4>
      <label class="field">Price to quote, £ excluding VAT<Num value={b.price} onset={(v) => e.edit((p) => { if (v === undefined) delete p.bid.price; else p.bid.price = v; })} /></label>
      <p class="muted" style="margin: -4px 0 8px">{est.unpriced.length ? `The estimate isn't finished: ${est.unpriced.length} ${est.unpriced.length === 1 ? "line has" : "lines have"} no price. Finish it, or type the price here.` : `Left empty, it's the estimate's ${pounds(est.sell)}.`}</p>
      <label class="tick"><input type="checkbox" checked={b.counts !== false} onchange={(ev) => e.edit((p) => (p.bid.counts = ev.currentTarget.checked))} />List how many of each device</label>
    {:else}
      <h4>Prices</h4>
      {#each pricing as [v, label, plain] (v)}
        <label class="tick"><input type="radio" name="pricing" checked={b.pricing === v} onchange={() => e.edit((p) => (p.bid.pricing = v))} />{label}<span class="muted">, {plain}</span></label>
      {/each}
      <h4 style="margin-top: 10px">In the pack</h4>
      {#each [["devices", "Device schedule"], ["runs", "Cable schedule"], ["points", "Points schedule"], ["drawings", "Marked-up drawings"]] as const as [k, label] (k)}
        <label class="tick"><input type="checkbox" checked={b[k]} onchange={(ev) => e.edit((p) => (p.bid[k] = ev.currentTarget.checked))} />{label}</label>
      {/each}
    {/if}
    <label class="field" style="margin-top: 10px">Scope<textarea rows="4" value={b.scope} onchange={(ev) => e.edit((p) => (p.bid.scope = ev.currentTarget.value.trim()))}></textarea></label>
    <label class="field">Assumptions, one to a line<textarea rows="4" value={b.assumptions.join("\n")} onchange={(ev) => e.edit((p) => (p.bid.assumptions = lines(ev.currentTarget.value)))}></textarea></label>
    <label class="field">Exclusions, one to a line<textarea rows="4" value={b.exclusions.join("\n")} onchange={(ev) => e.edit((p) => (p.bid.exclusions = lines(ev.currentTarget.value)))}></textarea></label>
    {#if kind === "client"}<label class="field">Terms<textarea rows="3" value={b.terms ?? ""} onchange={(ev) => e.edit((p) => (p.bid.terms = ev.currentTarget.value.trim()))}></textarea></label>{/if}
    <h3 style="margin: 14px 0 8px">Your headed paper</h3>
    <label class="field">Logo<input type="file" accept="image/*" onchange={(ev) => { void logo(ev.currentTarget.files?.[0]); ev.currentTarget.value = ""; }} /></label>
    {#if p.company.logo}<div class="row" style="margin-bottom: 8px"><img src={p.company.logo} alt="Logo" height="36" /><button class="small" onclick={() => e.edit((p) => delete p.company.logo)}>Remove</button></div>{/if}
    {#each [["name", "Company"], ["contact", "Contact"], ["phone", "Phone"], ["email", "Email"]] as const as [k, label] (k)}
      <label class="field">{label}<input value={p.company[k]} onchange={(ev) => e.edit((p) => (p.company[k] = ev.currentTarget.value.trim()))} /></label>
    {/each}
    <label class="field">Address<textarea rows="3" value={p.company.address} onchange={(ev) => e.edit((p) => (p.company.address = ev.currentTarget.value.trim()))}></textarea></label>
    <label class="field">Foot of the page<textarea rows="2" placeholder="Company and VAT numbers, registered office" value={p.company.foot ?? ""} onchange={(ev) => e.edit((p) => (p.company.foot = ev.currentTarget.value.trim()))}></textarea></label>
    <div class="row"><label class="row">Colour <input type="color" value={p.company.colour ?? "#17456b"} onchange={(ev) => e.edit((p) => (p.company.colour = ev.currentTarget.value))} /></label><span class="grow"></span><button class="small" onclick={() => trying(async () => { await e.flush(); await call(at(e.id, "/library?only=company"), { method: "POST" }); say("New projects start with this paper", "good"); })}>Use for new projects</button></div>
  </div>
  <div class="view">
    <div class="row bar">
      <button class="primary" disabled={making || !p.sheets.length} onclick={make}>{making ? "Making it…" : url && madeAs === kind ? "Update" : kind === "client" ? "Make the quotation" : "Make the bid pack"}</button>
      <button disabled={!url || making} onclick={() => blob && download(blob, name)}>Download PDF</button>
      {#if url && (madeOf !== e.project || madeAs !== kind)}<span class="muted">{madeAs !== kind ? `This is the ${madeAs === "client" ? "quotation" : "detailed pack"}` : "Changed since this was made"}</span>{/if}
      <span class="grow"></span>
      {#if warns.length}<span class="note stop" style="margin: 0">{warns.length === 1 ? warns[0] : `${warns.length} things to put right first: see Check`}</span>{/if}
    </div>
    {#if url}<iframe src={url} title="Bid pack"></iframe>{:else}<p class="muted empty">It's kept in the project's exports folder too.</p>{/if}
  </div>
</div>

<style>
  .split { display: grid; grid-template-columns: 370px 1fr; height: 100%; }
  .left { border-right: 1px solid var(--line); }
  .kinds { display: grid; gap: 6px; margin-bottom: 14px; }
  .kinds button { display: grid; gap: 2px; text-align: left; padding: 8px 11px; white-space: normal; }
  h4 { margin: 4px 0 6px; }
  .view { display: flex; flex-direction: column; min-width: 0; background: var(--desk); }
  .bar { padding: 8px 12px; background: var(--panel); border-bottom: 1px solid var(--line); }
  iframe { flex: 1; border: 0; }
  .empty { margin: 40px auto; }
  input[type="radio"] { margin: 0 6px 0 0; vertical-align: -2px; }
</style>
