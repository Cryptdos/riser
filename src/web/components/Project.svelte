<script lang="ts">
  /** A project open, laid out as Ferrule is: workbenches along the top, their tools under them, and a bar along the foot. */
  import type { Editor, Tab } from "../editor.svelte";
  import type { IconName } from "../icons";
  import { sheetName } from "../../core/model";
  import { at, downloadFrom, send } from "../api";
  import { KEYS, TOOLS } from "../tools";
  import { look, looks, newerRiser, say, trying } from "../ui.svelte";
  import { scaleWords } from "../scalebar";
  import Backups from "./Backups.svelte";
  import Bid from "./Bid.svelte";
  import CheckWindow from "./CheckWindow.svelte";
  import Drawings from "./Drawings.svelte";
  import Estimate from "./Estimate.svelte";
  import Icon from "./Icon.svelte";
  import PagePicker from "./PagePicker.svelte";
  import LabelButton from "./LabelButton.svelte";
  import type { MenuItem } from "./Menu.svelte";
  import MenuButton from "./MenuButton.svelte";
  import Points from "./Points.svelte";
  import Properties from "./Properties.svelte";
  import Renumber from "./Renumber.svelte";
  import Settings from "./Settings.svelte";
  import Takeoff from "./Takeoff.svelte";

  let { editor: e }: { editor: Editor } = $props();
  const benches: [Tab, string, IconName][] = [["drawings", "Drawings", "drawings"], ["takeoff", "Takeoff", "takeoff"], ["runs", "Runs", "runs"], ["points", "Points", "points"], ["estimate", "Estimate", "estimate"], ["bid", "Bid", "bid"]];
  let checksOpen = $state(false);
  let backups = $state(false);
  const newer = $derived(newerRiser());
  let settings = $state<"" | "company" | "look" | "about">("");
  let showProps = $state(true);
  let grid = $state({ takeoff: false, runs: true });
  let alt = $state(false);
  let bench = $state<Takeoff>();
  const drawn = $derived(e.tab === "takeoff" || e.tab === "runs");
  const n = (l: string) => e.checks.filter((c) => c.level === l).length;
  const badge = $derived(n("stop") ? { text: String(n("stop")), level: "error" as const } : n("warn") ? { text: String(n("warn")), level: "warn" as const } : null);
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches("input:not([type=checkbox]), textarea, select") || t.isContentEditable);
  const go = (t: Tab) => {
    e.tab = t;
    e.gridPicked = 0;
    e.tool = "select";
  };

  function key(ev: KeyboardEvent) {
    alt = ev.altKey && ev.type === "keydown";
    if (ev.type !== "keydown") return;
    if (ev.altKey && /^[1-6]$/.test(ev.key)) {
      ev.preventDefault();
      return go(benches[Number(ev.key) - 1]![0]);
    }
    if (!(ev.ctrlKey || ev.metaKey)) return;
    const k = ev.key.toLowerCase();
    if (k === "s") {
      ev.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      void e.flush();
    } else if (typing(ev.target)) return;
    else if (k === "z" || k === "y") {
      ev.preventDefault();
      if (k === "y" || ev.shiftKey) e.redo();
      else e.undo();
    }
  }
  let input: HTMLInputElement;
  let revInput: HTMLInputElement;
  let revOf = "";
  const pdfs = (list: FileList | null | undefined) => [...(list ?? [])].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  function drop(ev: DragEvent) {
    ev.preventDefault();
    const files = pdfs(ev.dataTransfer?.files);
    if (files.length && !e.busy) void e.addPdfs(files);
  }
  const get = (what: string) => trying(async () => { await e.flush(); await downloadFrom(at(e.id, `/csv/${what}`)); });
  const oneFile = () => trying(async () => { await e.flush(); await downloadFrom(at(e.id, "/file")); });
  /** Everything Riser exports but the bid's PDFs, in one menu as Ferrule's: the lists for spreadsheets, and the project as one file. */
  const exports: MenuItem[] = [
    { label: "Takeoff", sub: "CSV", run: () => void get("takeoff") },
    { label: "Cable schedule", sub: "CSV", run: () => void get("runs") },
    { label: "Cable to order", sub: "CSV", run: () => void get("order") },
    { label: "Containment", sub: "CSV", run: () => void get("containment") },
    { label: "Points list", sub: "CSV", run: () => void get("points") },
    { label: "Points for Ferrule", sub: "CSV, for Design, Import", run: () => void get("ferrule") },
    { label: "Estimate", sub: "CSV", run: () => void get("estimate") },
    { label: "The whole project, as one file", sub: ".riser", apart: true, run: () => void oneFile() },
  ];

  const foot = $derived.by((): [string, [string, string][]] => {
    if (!drawn) return ["", [["Alt+1 to 6", "workbenches"], ["Ctrl+Z", "undo"], ["Ctrl+S", "save"]]];
    const t = TOOLS.find((t) => t.tool === e.tool);
    if (e.tool === "select" && e.waiting.length && e.tab === "takeoff") return ["Review", [["A", "adopt"], ["R", "reject"], ["← →", "one to the next"]]];
    if (e.tool === "select" && (e.runKey || e.routeId)) return [e.runKey ? "Run" : "Containment", [["Drag a dot", "bend it"], ["Drag a square", "move a corner"], ["Shift", "keep it straight"], ...(e.routeId ? [["Del", "delete"] as [string, string]] : []), ["Esc", "let go"]]];
    return t ? [t.name, t.keys] : KEYS[e.tool]!;
  });
  const picked = $derived(!drawn ? e.gridPicked : e.picked.length || (e.runKey || e.routeId ? Math.max(1, e.gridPicked) : 0));
  const place = $derived.by(() => {
    const q = e.pointer;
    if (!q || !e.sheet) return "";
    const s = e.sheet.scale;
    const f = (x: number) => (s ? ((x * s.mmPerPt) / 1000).toFixed(1) : ((x * 25.4) / 72).toFixed(0));
    return `${f(q.x)}, ${f(q.y)} ${s ? "m" : "mm on paper"}`;
  });
  const clock = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const saved = $derived(e.saving === "saved" ? (e.savedAt ? `Saved ${clock(e.savedAt)}` : "Saved") : e.saving === "failed" || e.saving === "clash" ? "Not saved" : "Saving…");
  const bad = $derived(e.saving === "failed" || e.saving === "clash");
  const library = () => trying(async () => { await e.flush(); await send("POST", at(e.id, "/library")); say("New projects will start with these types, points, cables, containment and rates", "good"); });
</script>

<svelte:window onkeydown={key} onkeyup={key} onblur={() => (alt = false)} ondragover={(ev) => ev.preventDefault()} ondrop={drop} />
<input bind:this={input} data-pdfs type="file" accept="application/pdf,.pdf" multiple hidden onchange={(ev) => { const f = pdfs(ev.currentTarget.files); ev.currentTarget.value = ""; if (f.length) void e.addPdfs(f); }} />
<input bind:this={revInput} type="file" accept="application/pdf,.pdf" hidden onchange={(ev) => { const f = ev.currentTarget.files?.[0]; ev.currentTarget.value = ""; if (f) void e.newRevision(revOf, f); }} />

<div class="shell">
  <header>
    <div class="bar one">
      <a class="home" href="#/" title="All projects"><img src="/riser.svg" alt="All projects" width="22" /></a>
      <input class="name" value={e.project.name} aria-label="Project name" onchange={(ev) => { const v = ev.currentTarget.value.trim(); if (v) e.edit((p) => (p.name = v)); else ev.currentTarget.value = e.project.name; }} />
      <nav class="benches" aria-label="Workbenches">
        {#each benches as [t, name, icon], i (t)}<LabelButton {icon} label={name} title="{name} (Alt+{i + 1})" active={e.tab === t} keycap={alt ? String(i + 1) : ""} onclick={() => go(t)} />{/each}
      </nav>
      <span class="grow"></span>
      <button class="icon" title="Save as one file: the project and its drawings, to keep or send anywhere (.riser)" aria-label="Save as one file" onclick={() => void oneFile()}><Icon name="saveAs" /></button>
      <button class="icon" class:active={backups} title="Backups: the copies kept as it's changed, to restore one as a new project" aria-label="Backups" onclick={() => (backups = !backups)}><Icon name="backups" /></button>
      <span class="sep"></span>
      <button class="icon gear" title={newer ? `Settings: Riser ${newer.version} is out` : "Settings: you, your company, and how Riser looks"} aria-label="Settings" onclick={() => (settings = settings ? "" : newer ? "about" : "company")}><Icon name="settings" />{#if newer}<span class="updot"></span>{/if}</button>
      <span class="status" class:bad>{saved}</span>
    </div>
    <div class="bar two">
      <button class="icon" disabled={!e.canUndo} onclick={() => e.undo()} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></button>
      <button class="icon" disabled={!e.canRedo} onclick={() => e.redo()} title="Redo (Ctrl+Y)" aria-label="Redo"><Icon name="redo" /></button>
      <span class="sep"></span>
      {#if drawn}
        <button class="icon" onclick={() => bench?.fit()} title="Fit the sheet (F)" aria-label="Fit"><Icon name="fit" /></button>
        {#each TOOLS as t (t.tool)}
          <button class="tool" class:active={e.tool === t.tool} aria-pressed={e.tool === t.tool} title="{t.name} ({t.key})" onclick={() => (e.tool = e.tool === t.tool ? "select" : t.tool)}><Icon name={t.icon} size={16} /><span class="word">{t.name}</span></button>
        {/each}
        <button class="icon" class:active={looks.overview} title="The sheet's overview, while it's zoomed in" aria-label="Overview" aria-pressed={looks.overview} onclick={() => look({ overview: !looks.overview })}><Icon name="overview" /></button>
        {#if e.tool === "tray"}<select bind:value={e.kindId} aria-label="Drawn as">{#each e.project.containment as k (k.id)}<option value={k.id}>{k.name}</option>{/each}</select>{/if}
        <span class="sep"></span>
        <LabelButton icon="table" label="Grid" title="The grid under the drawing" active={e.tab === "runs" ? grid.runs : grid.takeoff} onclick={() => (e.tab === "runs" ? (grid.runs = !grid.runs) : (grid.takeoff = !grid.takeoff))} />
      {/if}
      <LabelButton icon="check" label="Check" title="What's worth a look before a bid goes out" active={checksOpen} {badge} onclick={() => (checksOpen = !checksOpen)} />
      {#if e.tab !== "bid"}<LabelButton icon="setup" label="Properties" active={showProps} onclick={() => (showProps = !showProps)} />{/if}
      <MenuButton icon="pdf" label="Export" title="The lists, for a spreadsheet or Ferrule, and the project as one file" items={exports} />
    </div>
  </header>
  {#if e.saving === "clash"}
    <div class="clash">
      This project was changed somewhere else while you had changes here.
      <button onclick={() => trying(() => e.reload())}>Load theirs, losing mine</button>
      <button onclick={() => trying(() => e.keepMine())}>Keep mine, replacing theirs</button>
    </div>
  {/if}
  <main>
    {#if drawn}<Takeoff bind:this={bench} {e} bind:props={showProps} {grid} onadd={() => input.click()} />
    {:else if e.tab === "bid"}<Bid {e} oncompany={() => (settings = "company")} />
    {:else}
      <!-- Room for the properties beside a grid, which would be under them otherwise. -->
      <div class="full" class:beside={showProps}>
        {#if e.tab === "drawings"}<Drawings {e} onadd={() => input.click()} onrevise={(id) => { revOf = id; revInput.click(); }} />
        {:else if e.tab === "points"}<Points {e} />
        {:else}<Estimate {e} />{/if}
      </div>
    {/if}
    {#if showProps && !drawn && e.tab !== "bid"}<Properties {e} onclose={() => (showProps = false)} />{/if}
    {#if e.busy}<div class="busy" role="status">{e.busy}</div>{/if}
  </main>
  <footer aria-label="Status">
    <div class="hints">{#if foot[0]}<b>{foot[0]}</b>{/if}{#each foot[1] as [k, does] (k)}<span><b class="k">{k}</b> {does}</span>{/each}</div>
    <span class="st">{picked} picked</span>
    {#if drawn && place}<span class="st">Pointer at {place}</span>{/if}
    {#if e.sheet && e.tab !== "bid"}<span class="st" title={sheetName(e.sheet)}>Sheet {e.project.sheets.indexOf(e.sheet) + 1} / {e.project.sheets.length}</span>{/if}
    {#if drawn && e.sheet}<button class="st scale" class:unset={e.sheet.scale?.source !== "measured"} title="This sheet's scale. Click to see or change it" onclick={() => { e.pick(); showProps = true; }}>{scaleWords(e.sheet)}</button>{/if}
    {#if drawn && e.sheet}<span class="st">{Math.round(e.zoom * 100)}%</span>{/if}
    <span class="st" class:good={!bad && e.saving === "saved" && e.savedAt} class:bad>{saved}</span>
  </footer>
</div>
{#if checksOpen}<CheckWindow {e} onclose={() => (checksOpen = false)} oncompany={() => (settings = "company")} />{/if}
{#if e.asking}<PagePicker name={e.asking.name} sizes={e.asking.sizes} guess={e.asking.guess} onpick={e.asking.ok} />{/if}
{#if settings}<Settings start={settings} onlibrary={library} onclose={() => { settings = ""; void e.loadCompany(); }} />{/if}
{#if backups}<Backups id={e.id} name={e.project.name} onclose={() => (backups = false)} />{/if}
{#if e.renumbering}<Renumber {e} ids={e.renumbering} onclose={() => (e.renumbering = null)} />{/if}

<style>
  .shell { height: 100%; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr) auto; }
  .shell > header { grid-row: 1; } .clash { grid-row: 2; } main { grid-row: 3; } footer { grid-row: 4; }
  header { background: var(--raised); border-bottom: 1px solid var(--line); position: relative; z-index: 25; }
  .bar { display: flex; align-items: center; gap: 6px; padding: 0 10px; min-height: 42px; white-space: nowrap; }
  .two { min-height: 40px; border-top: 1px solid var(--line); flex-wrap: wrap; row-gap: 4px; padding-top: 4px; padding-bottom: 4px; }
  .home { display: flex; }
  .name { border-color: transparent; background: none; font-weight: 600; font-size: 14px; flex: 0 1 230px; min-width: 90px; text-overflow: ellipsis; }
  .name:hover, .name:focus { border-color: var(--line-strong); background: var(--field); }
  .benches { display: flex; }
  .benches :global(button) { border-radius: 0; margin-left: -1px; }
  .benches :global(button:first-child) { border-radius: 4px 0 0 4px; }
  .benches :global(button:last-child) { border-radius: 0 4px 4px 0; }
  .benches :global(button.active) { z-index: 1; }
  .tool { display: flex; align-items: center; gap: 5px; padding: 3px 8px 3px 5px; border: 1px solid transparent; background: none; }
  .tool:hover { background: var(--hover); }
  .tool.active { background: var(--picked); border-color: var(--accent); color: var(--accent); }
  .sep { width: 1px; height: 20px; background: var(--line-strong); margin: 0 3px; }
  .status { font-size: 12px; color: var(--text-3); min-width: 6.5em; text-align: right; }
  .gear { position: relative; }
  .updot { position: absolute; top: 3px; right: 3px; width: 7px; height: 7px; border-radius: 50%; background: var(--good); }
  .bad { color: var(--error) !important; font-weight: 600; }
  .clash { display: flex; gap: 10px; align-items: center; padding: 7px 14px; background: var(--warn-bg); color: var(--warn); }
  main { position: relative; overflow: hidden; }
  .full { height: 100%; }
  .beside { padding-right: 330px; background: var(--desk); }
  .busy { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); z-index: 30; padding: 7px 16px; border-radius: 5px; background: var(--tip); color: var(--on-tip); box-shadow: 0 4px 16px var(--shadow); font-size: 13px; font-variant-numeric: tabular-nums; }
  footer { display: flex; align-items: center; height: 26px; border-top: 1px solid var(--line); color: var(--text-2); font-size: 12px; white-space: nowrap; overflow: hidden; user-select: none; background: var(--panel); }
  .hints { flex: 1; min-width: 0; display: flex; gap: 14px; padding: 0 12px; overflow: hidden; }
  .hints > b { color: var(--text); }
  .k { font-weight: 600; color: var(--text); }
  .st { padding: 0 11px; border-left: 1px solid var(--line); line-height: 16px; font-variant-numeric: tabular-nums; }
  .st.scale { border-width: 0 0 0 1px; border-radius: 0; background: none; font-size: 12px; color: inherit; }
  .st.scale:hover { background: var(--hover); }
  .st.scale.unset { color: var(--warn); }
  .good { color: var(--good); }
</style>
