<script lang="ts">
  /** Riser's own settings, whatever project is open: you and your company, how bids usually read, how it looks, and the network. */
  import { call, send } from "../api";
  import { type Company, noCompany } from "../../core/model";
  import { THEMES, applyTheme, say, theme, trying } from "../ui.svelte";
  import FloatBox from "./FloatBox.svelte";
  import PropGrid, { type PropRow } from "./PropGrid.svelte";

  type Tab = "company" | "look" | "network" | "about";
  let { onclose, start = "company", onlibrary }: { onclose: () => void; start?: Tab; /** Keep the open project's types and rates for new ones. */ onlibrary?: () => void } = $props();
  // svelte-ignore state_referenced_locally
  let tab = $state<Tab>(start);
  type Status = { version: string; projects: string; local: boolean; running: boolean; network: boolean; key: string; addresses: string[] };
  type Paper = { company: Company; bid: { valid?: string; terms?: string; assumptions: string[]; exclusions: string[] } };
  let s = $state.raw<Status>();
  let paper = $state.raw<Paper>({ company: noCompany(), bid: { assumptions: [], exclusions: [] } });
  let ready = $state(false);
  let restart = $state(false);
  let stopped = $state(false);
  const load = () => trying(async () => (s = await (await call("/api/status")).json()));
  void load();
  void trying(async () => {
    paper = await (await call("/api/paper")).json();
    ready = true;
  });
  const network = (on: boolean, renew = false) => trying(async () => {
    restart = (await send<{ restart: boolean }>("PUT", "/api/network", { network: on, renew })).restart;
    await load();
  });
  /** One at a time, each on top of the last. */
  let turn = Promise.resolve<unknown>(undefined);
  const save = (next: Paper) => {
    paper = next;
    turn = turn.then(() => trying(() => send("PUT", "/api/paper", next)));
  };
  const co = (more: Partial<Company>) => save({ ...paper, company: { ...paper.company, ...more } });
  const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);
  const rows = $derived.by((): PropRow[] => {
    const c = paper.company;
    const b = paper.bid;
    const text = (cat: string, k: "name" | "contact" | "phone" | "email" | "address" | "foot", label: string, area = false, why = ""): PropRow => ({ key: k, cat, label, kind: area ? "area" : "text", value: c[k] ?? "", ...(why ? { why } : {}), set: (v: string) => co({ [k]: v }) });
    return [
      text("You", "contact", "Name", false, "Who bids are signed by."), text("You", "phone", "Phone"), text("You", "email", "Email"),
      text("Company", "name", "Name"), text("Company", "address", "Address", true), text("Company", "foot", "Foot of the page", true, "Company and VAT numbers, registered office."),
      { key: "logo", cat: "Company", kind: "held", body: logoBox },
      { key: "colour", cat: "Company", label: "Colour", kind: "colour", value: c.colour ?? "#17456b", set: (v) => co({ colour: v }), why: "Of headings and the price's band in both PDFs." },
      { key: "valid", cat: "New projects start with", label: "Valid for", kind: "text", hint: "30 days", value: b.valid ?? "", set: (v) => save({ ...paper, bid: { ...b, valid: v } }) },
      { key: "terms", cat: "New projects start with", label: "Terms", kind: "area", value: b.terms ?? "", set: (v) => save({ ...paper, bid: { ...b, terms: v } }) },
      { key: "assumptions", cat: "New projects start with", label: "Assumptions", kind: "area", hint: "One to a line", value: b.assumptions.join("\n"), set: (v) => save({ ...paper, bid: { ...b, assumptions: lines(v) } }) },
      { key: "exclusions", cat: "New projects start with", label: "Exclusions", kind: "area", hint: "One to a line", value: b.exclusions.join("\n"), set: (v) => save({ ...paper, bid: { ...b, exclusions: lines(v) } }) },
    ];
  });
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
      co({ logo: c.toDataURL("image/png") });
    } catch {
      say(`${f.name} isn't a picture that can be read: use a PNG, JPEG or SVG`, "error");
    } finally {
      URL.revokeObjectURL(src);
    }
  }
  const TABS = [["company", "You and your company"], ["look", "Appearance"], ["network", "Other computers"], ["about", "This Riser"]] as const;
</script>

{#snippet logoBox()}
  <div class="row">
    <span class="grow">{#if paper.company.logo}<img src={paper.company.logo} alt="Logo" height="38" />{:else}<span class="muted">No logo yet: PNG, JPEG or SVG</span>{/if}</span>
    <label class="file">{paper.company.logo ? "Change" : "Logo"}…<input type="file" accept="image/*" aria-label="Logo" onchange={(ev) => { void logo(ev.currentTarget.files?.[0]); ev.currentTarget.value = ""; }} /></label>
    {#if paper.company.logo}<button class="small" onclick={() => { const { logo: _, ...rest } = paper.company; save({ ...paper, company: rest }); }}>Remove</button>{/if}
  </div>
{/snippet}

<FloatBox title="Settings" store="settings" window width={760} height={560} top={96} onclose={() => void turn.then(onclose)}>
  <div class="set">
    <nav>{#each TABS as [k, name] (k)}<button class="srow" class:on={tab === k} onclick={() => (tab = k)}>{name}</button>{/each}</nav>
    <div class="main">
      {#if stopped}<p>Riser has stopped. Start it again from riser.exe; this page can be closed.</p>
      {:else if tab === "company"}
        <p class="muted pad">Every project's bids are from here.</p>
        {#if ready}<PropGrid {rows} store="set" />{/if}
      {:else if tab === "look"}
        <div class="pad"><label class="field" style="max-width: 220px">Theme<select value={theme.name} onchange={(ev) => applyTheme(ev.currentTarget.value)}>{#each THEMES as [k, name] (k)}<option value={k}>{name}</option>{/each}</select></label></div>
      {:else if tab === "network"}
        <div class="pad">
          {#if s?.local}
            <label class="tick"><input type="checkbox" checked={s.network} onchange={(ev) => network(ev.currentTarget.checked)} />Let other computers on this network use this Riser</label>
            {#if s.network}
              <p class="muted">They open the address below and give the key once. Anyone with the key can see and change every project, and it's sent unencrypted, so use it on a network you trust.</p>
              {#each s.addresses as a (a)}<div><code>{a}</code></div>{/each}
              <div class="row" style="margin: 6px 0">Key <code>{s.key}</code><button class="small" onclick={() => network(true, true)}>New key</button></div>
            {/if}
            {#if restart}<div class="note warn">Close Riser and start it again for this to take effect.</div>{/if}
          {:else}<p class="muted">This is set on the computer Riser runs on.</p>{/if}
        </div>
      {:else}
        <div class="pad">
          {#if s}
            <p>Version {s.version}{s.local ? "" : ", running on another computer"}</p>
            {#if s.local}<p class="muted">Projects are in<br /><code>{s.projects}</code></p>{/if}
            {#if onlibrary}<p><button onclick={onlibrary}>Start new projects with this one's types and rates</button></p>{/if}
            {#if s.local}<button onclick={() => trying(async () => { await send("POST", "/api/quit"); stopped = true; say("Riser has stopped"); })}>Quit Riser</button>{/if}
          {/if}
        </div>
      {/if}
    </div>
  </div>
</FloatBox>

<style>
  .set { display: grid; grid-template-columns: 180px 1fr; min-height: 0; flex: 1; }
  nav { border-right: 1px solid var(--line); padding: 8px 0; }
  .main { display: flex; flex-direction: column; min-height: 0; overflow: auto; }
  .pad { padding: 12px 14px 4px; margin: 0; }
  code { word-break: break-all; }
  .file { position: relative; padding: 1px 7px; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--button); font-size: 12px; cursor: pointer; overflow: hidden; }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  img { background: #fff; }
</style>
