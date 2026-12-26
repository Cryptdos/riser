<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import type { Pricing } from "../../core/model";
  import { at, call, download } from "../api";
  import { pageJpeg } from "../pdf";
  import { trying } from "../ui.svelte";
  import { estimate, quoted } from "../../core/estimate";
  import PropGrid, { type PropRow } from "./PropGrid.svelte";

  let { e, oncompany }: { e: Editor; oncompany: () => void } = $props();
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
      await e.loadCompany();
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

  const text = (key: "title" | "reference" | "issue" | "to" | "valid" | "returnBy" | "scope" | "terms", cat: string, label: string, more: { area?: boolean; hint?: string; why?: string } = {}): PropRow => ({ key, cat, label, kind: more.area ? "area" : "text", value: b[key] ?? "", ...(more.hint ? { hint: more.hint } : {}), ...(more.why ? { why: more.why } : {}), set: (v: string) => e.edit((p) => (p.bid[key] = v)) });
  const list = (key: "assumptions" | "exclusions", label: string): PropRow => ({ key, cat: SHARED, label, kind: "area", value: b[key].join("\n"), hint: "One to a line", why: "One to a line.", set: (v) => e.edit((p) => (p.bid[key] = lines(v))) });
  const SHARED = "In both PDFs";
  const rows = $derived.by((): PropRow[] => [
    text("title", SHARED, "Title"),
    text("to", SHARED, "Prepared for", { area: true }),
    text("reference", SHARED, "Reference"),
    text("issue", SHARED, "Issue"),
    text("scope", SHARED, "Scope", { area: true }),
    list("assumptions", "Assumptions"),
    list("exclusions", "Exclusions"),
    ...(kind === "client"
      ? [
          { key: "price", cat: "Client quotation only", label: "Price to quote", kind: "number", unit: "£", value: b.price, hint: est.unpriced.length ? "To be confirmed" : pounds(est.sell).slice(1), set: (v) => e.edit((p) => { if (v === undefined) delete p.bid.price; else p.bid.price = v; }), why: est.unpriced.length ? `Excluding VAT. ${est.unpriced.length} ${est.unpriced.length === 1 ? "line of the estimate has" : "lines of the estimate have"} no price yet: finish it, or type the price here.` : "Excluding VAT. Empty, it's the estimate's total." } satisfies PropRow,
          text("valid", "Client quotation only", "Valid for", { hint: "30 days" }),
          { key: "counts", cat: "Client quotation only", label: "List device counts", kind: "tick", value: b.counts !== false, set: (v) => e.edit((p) => (p.bid.counts = v)) } satisfies PropRow,
          text("terms", "Client quotation only", "Terms", { area: true }),
        ]
      : [
          { key: "pricing", cat: "Detailed pack only", label: "Prices", kind: "select", value: b.pricing, options: pricing.map(([v, label]) => ({ v, label })), set: (v) => e.edit((p) => (p.bid.pricing = v as Pricing)), why: pricing.find(([v]) => v === b.pricing)![2] } satisfies PropRow,
          text("returnBy", "Detailed pack only", "Return by"),
          ...([["devices", "Device schedule"], ["runs", "Cables, containment"], ["points", "Points schedule"], ["drawings", "Marked-up drawings"]] as const).map(([key, label]): PropRow => ({ key, cat: "Detailed pack only", label, kind: "tick", value: b[key], set: (v) => e.edit((p) => (p.bid[key] = v)) })),
        ]),
    { key: "client", cat: "Project", label: "Client", kind: "text", value: p.client, set: (v) => e.edit((p) => (p.client = v)) },
    { key: "site", cat: "Project", label: "Site", kind: "area", value: p.site, set: (v) => e.edit((p) => (p.site = v)) },
    { key: "number", cat: "Project", label: "Number", kind: "text", value: p.number, set: (v) => e.edit((p) => (p.number = v)) },
    { key: "co", cat: "Your company", label: "From", kind: "read", value: e.company.name || "Not set", warn: !e.company.name, why: "Your name, logo and contact details are in Settings, the same for every project." },
    { key: "coset", cat: "Your company", kind: "acts", acts: [{ label: "Company settings…", run: oncompany }] },
  ]);
</script>

<div class="split">
  <div class="left">
    <div class="kinds">
      <button class:on={kind === "client"} aria-pressed={kind === "client"} onclick={() => (kind = "client")}><b>Client quotation</b><span class="muted">A page or two on your headed paper, with one price</span></button>
      <button class:on={kind === "pack"} aria-pressed={kind === "pack"} onclick={() => (kind = "pack")}><b>Detailed pack</b><span class="muted">Every schedule and the marked-up drawings</span></button>
    </div>
    <PropGrid {rows} store="bid" />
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
  .split { display: grid; grid-template-columns: 400px 1fr; height: 100%; }
  .split > * { min-height: 0; }
  .left { border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
  .kinds { display: grid; gap: 6px; padding: 10px; border-bottom: 1px solid var(--line); }
  .kinds button { display: grid; gap: 2px; text-align: left; padding: 8px 11px; white-space: normal; }
  .view { display: flex; flex-direction: column; min-width: 0; background: var(--desk); }
  .bar { padding: 8px 12px; background: var(--panel); border-bottom: 1px solid var(--line); }
  iframe { flex: 1; border: 0; }
  .empty { margin: 40px auto; }
</style>
