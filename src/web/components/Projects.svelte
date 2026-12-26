<script lang="ts">
  /** Every project, as Ferrule lists its own: a card each with a picture of its first sheet, and a menu for the rest. */
  import { at, call, downloadFrom, send } from "../api";
  import { newerRiser, say, trying } from "../ui.svelte";
  import Backups from "./Backups.svelte";
  import FloatBox from "./FloatBox.svelte";
  import Icon from "./Icon.svelte";
  import Menu, { type MenuItem } from "./Menu.svelte";
  import Settings from "./Settings.svelte";

  type Listed = { id: string; name: string; number: string; client: string; sheets: number; items: number; waiting: number; first?: { fileId: string; page: number; w: number; h: number }; list: { id: string; name: string; title: string; rev: string; items: number; waiting: number }[]; saved: string; problem?: string };
  let list = $state<Listed[]>();
  let gone = $state<{ id: string; name: string; deleted: string }[]>([]);
  let bin = $state(false);
  let backups = $state<{ id: string; name: string } | null>(null);
  let opening = $state("");
  let name = $state("");
  let find = $state("");
  let settings = $state(false);
  let version = $state("");
  let local = $state(false);
  let menu = $state.raw<{ x: number; y: number; items: MenuItem[] } | null>(null);
  let opened = $state.raw(new Set<string>());
  const fold = (id: string) => {
    const next = new Set(opened);
    if (!next.delete(id)) next.add(id);
    opened = next;
  };
  const load = () => trying(async () => {
    list = await (await call("/api/projects")).json();
    gone = await (await call("/api/deleted")).json();
  });
  void load();
  void trying(async () => ({ version, local } = await (await call("/api/status")).json()));
  const shown = $derived((list ?? []).filter((p) => `${p.name} ${p.number} ${p.client}`.toLowerCase().includes(find.trim().toLowerCase())));
  const open = (id: string) => (location.hash = `#/p/${encodeURIComponent(id)}`);
  async function create(e: Event) {
    e.preventDefault();
    await trying(async () => open((await send<{ id: string }>("POST", "/api/projects", { name })).id));
  }
  const more = (p: Listed, ev: MouseEvent) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.right - 190, y: r.bottom + 3, items: [
      ...(p.problem ? [] : [
        { label: "Duplicate", run: () => void trying(async () => { await send("POST", at(p.id, "/duplicate"), { name: `${p.name} copy` }); await load(); }) },
        { label: "Save as one file", sub: ".riser", run: () => void trying(() => downloadFrom(at(p.id, "/file"))) },
      ]),
      { label: "Backups…", run: () => (backups = { id: p.id, name: p.name }) },
      ...(local ? [{ label: "Show its folder", run: () => void trying(() => send("POST", at(p.id, "/reveal"))) }] : []),
      { label: "Delete", danger: true, apart: true, run: () => void trying(async () => { await send("DELETE", at(p.id)); say(`${p.name} is in Deleted projects, to put back if it's wanted`); await load(); }) },
    ] };
  };
  /** A project kept as one file (.riser), from this computer or another: made a project here, and opened. */
  async function openFile(f: File | undefined) {
    if (!f) return;
    if (!/\.riser$/i.test(f.name)) return say(`${f.name} isn't a Riser project: those end .riser`, "error");
    opening = f.name;
    try {
      await trying(async () => {
        const r = await (await call(`/api/projects/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f })).json();
        open(r.id);
      });
    } finally {
      opening = "";
    }
  }
  const newer = $derived(newerRiser());
  const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const some = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

  /** Its first sheet, small: kept with the project the first time it's drawn. One is drawn at a time. */
  let turn = Promise.resolve();
  async function thumb(p: Listed): Promise<string> {
    const { fileId, page, w, h } = p.first!;
    const url = at(p.id, `/drawings/${fileId}/thumb/${page}`);
    if ((await fetch(url)).ok) return url;
    const job = turn.then(async () => {
      const { picture } = await import("../pdf");
      const c = await (await fetch(await picture(p.id, { fileId, page }, { x: 0, y: 0, w, h }, 320))).blob();
      const i = await createImageBitmap(c);
      const k = document.createElement("canvas");
      [k.width, k.height] = [i.width, i.height];
      k.getContext("2d")!.drawImage(i, 0, 0);
      const jpeg = await new Promise<Blob | null>((ok) => k.toBlob(ok, "image/jpeg", 0.8));
      if (jpeg) await call(url, { method: "PUT", body: jpeg });
    });
    turn = job.catch(() => {});
    await job;
    return url;
  }
</script>

<svelte:window ondragover={(ev) => ev.preventDefault()} ondrop={(ev) => { ev.preventDefault(); void openFile([...(ev.dataTransfer?.files ?? [])].find((f) => /\.riser$/i.test(f.name)) ?? ev.dataTransfer?.files[0]); }} />
<div class="home">
  <header class="row">
    <img src="/riser.svg" alt="" width="38" />
    <div class="grow"><h1>Riser <span class="muted">{version}</span>{#if newer}<a class="pill new" href={newer.url} target="_blank" rel="noreferrer" title="See what's in it, and download it">Riser {newer.version} is out</a>{/if}</h1><div class="muted">Takeoff, cable runs, points and bid packs from PDF drawings</div></div>
    <label class="file button" title="A project saved as one file (.riser), from here or another computer">{opening ? "Opening…" : "Open a file…"}<input type="file" accept=".riser" aria-label="Open a file" disabled={!!opening} onchange={(ev) => { void openFile(ev.currentTarget.files?.[0]); ev.currentTarget.value = ""; }} /></label>
    <button onclick={() => (settings = true)}>Settings</button>
  </header>
  <form class="row new" onsubmit={create}>
    <input class="grow" bind:value={name} placeholder="New project's name" aria-label="New project's name" />
    <button class="primary" disabled={!name.trim()}>Create project</button>
  </form>
  {#if (list?.length ?? 0) > 5}<input class="find" type="search" placeholder="Find a project, its number or client…" aria-label="Find a project" bind:value={find} />{/if}
  {#each shown as p (p.id)}
    <div class="one">
      <div class="card" class:bad={p.problem}>
        <a class="main" href={p.problem ? undefined : `#/p/${encodeURIComponent(p.id)}`}>
          <span class="pic">{#if p.first}{#await thumb(p) then src}<img {src} alt="" />{:catch}<Icon name="drawings" />{/await}{:else}<Icon name="drawings" />{/if}</span>
          <span class="grow">
            <b class="name">{p.name}</b>
            {#if p.problem}<span class="wrong">{p.problem}</span>
            {:else}
              {#if p.number || p.client}<span class="sub">{[p.number, p.client].filter(Boolean).join(" · ")}</span>{/if}
              <span class="sub">{some(p.sheets, "sheet")} · {some(p.items, "item")} · saved {when(p.saved)}{#if p.waiting} <span class="pill wait">{p.waiting} to review</span>{/if}</span>
            {/if}
          </span>
        </a>
        {#if p.list.length}<button class="quiet small tri" aria-expanded={opened.has(p.id)} aria-label="{p.name}'s sheets" onclick={() => fold(p.id)}>{opened.has(p.id) ? "▾" : "▸"} Sheets</button>{/if}
        <button class="icon" title="Duplicate, delete and more" aria-label="More for {p.name}" onclick={(ev) => more(p, ev)}><Icon name="more" /></button>
      </div>
      {#if opened.has(p.id)}
        <div class="list">
          {#each p.list as s, i (s.id)}
            <a class="sheet" href="#/p/{encodeURIComponent(p.id)}/{s.id}"><span class="muted no">{i + 1}</span><span class="cut">{s.title || s.name}</span><span class="muted grow">{s.title && s.name !== s.title ? s.name : ""}{s.rev ? ` rev ${s.rev}` : ""}</span>{#if s.waiting}<span class="pill wait">{s.waiting} to review</span>{/if}<span class="muted">{s.items}</span></a>
          {/each}
        </div>
      {/if}
    </div>
  {:else}
    {#if list}<p class="muted">{list.length ? "No project's called that." : "No projects yet. A project is a whole job: name one above, then drop in the drawings for every floor. They're costed together and bid as one."}</p>{/if}
  {/each}
  {#if gone.length}<button class="quiet link" onclick={() => (bin = true)}>Deleted projects…</button>{/if}
</div>
{#if menu}<Menu {...menu} onclose={() => (menu = null)} />{/if}
{#if bin}
  <FloatBox title="Deleted projects" store="bin" window width={520} top={120} onclose={() => (bin = false)}>
    <div class="bin">
      {#each gone as d (d.id)}
        <div class="row"><span class="grow"><b>{d.name}</b><br /><span class="muted">Deleted {when(d.deleted)}</span></span><button onclick={() => trying(async () => { await send("POST", "/api/deleted/restore", { id: d.id }); say(`${d.name} is back`, "good"); await load(); if (!gone.length) bin = false; })}>Put back</button></div>
      {/each}
      <p class="muted">They stay in the Deleted folder, beside the projects, until you clear it out yourself.</p>
    </div>
  </FloatBox>
{/if}
{#if settings}<Settings onclose={() => (settings = false)} />{/if}
{#if backups}<Backups id={backups.id} name={backups.name} onclose={() => (backups = null)} onrestored={() => void load()} />{/if}

<style>
  .home { max-width: 780px; margin: 0 auto; padding: 40px 20px; }
  header { gap: 12px; margin-bottom: 26px; }
  h1 { font-size: 22px; }
  h1 .muted { font-weight: 400; }
  .new { margin-bottom: 18px; }
  h1 .pill.new { margin: 0 0 0 10px; vertical-align: 3px; font-size: 12px; font-weight: 600; text-decoration: none; background: var(--good-bg); color: var(--good); }
  .new input { padding: 5px 8px; }
  .new button { padding: 5px 12px; }
  .find { width: 100%; margin-bottom: 10px; }
  .one { margin-bottom: 8px; border: 1px solid var(--line-strong); border-radius: 5px; background: var(--panel); overflow: hidden; }
  .card { display: flex; align-items: center; gap: 4px; padding-right: 8px; }
  .card:hover { background: var(--hover); }
  .main { display: flex; flex: 1; min-width: 0; align-items: center; gap: 14px; padding: 8px 10px; color: inherit; text-decoration: none; }
  .pic { display: grid; place-items: center; flex: none; width: 100px; height: 68px; border: 1px solid var(--line); border-radius: 3px; background: #fff; color: #8a929a; overflow: hidden; }
  .pic img { max-width: 100%; max-height: 100%; }
  .name { display: block; font-size: 15px; font-weight: 600; }
  .sub, .wrong { display: block; font-size: 12.5px; color: var(--text-2); }
  .wrong { color: var(--error); }
  .tri { color: var(--text-2); }
  .list { border-top: 1px solid var(--line); background: var(--raised); padding: 4px 0; max-height: 300px; overflow: auto; }
  .sheet { display: flex; align-items: center; gap: 8px; padding: 4px 14px; color: inherit; text-decoration: none; font-size: 13px; }
  .sheet:hover { background: var(--hover); }
  .no { width: 22px; text-align: right; }
  .link { color: var(--accent); padding-left: 2px; }
  .bin { padding: 6px 14px 10px; }
  .bin .row { padding: 7px 0; border-bottom: 1px solid var(--line); }
  .bin p { margin: 10px 0 0; }
</style>
