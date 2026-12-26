<script lang="ts">
  import { at, call, send } from "../api";
  import { trying } from "../ui.svelte";
  import Settings from "./Settings.svelte";

  type Listed = { id: string; name: string; number: string; client: string; sheets: number; items: number; list: { id: string; name: string; title: string; rev: string; items: number; waiting: number }[]; saved: string; problem?: string };
  let list = $state<Listed[]>();
  let name = $state("");
  let settings = $state(false);
  let asking = $state("");
  let opened = $state.raw(new Set<string>());
  const fold = (id: string) => {
    const next = new Set(opened);
    if (!next.delete(id)) next.add(id);
    opened = next;
  };
  const load = () => trying(async () => (list = await (await call("/api/projects")).json()));
  void load();
  const open = (id: string) => (location.hash = `#/p/${encodeURIComponent(id)}`);
  async function create(e: Event) {
    e.preventDefault();
    await trying(async () => open((await send<{ id: string }>("POST", "/api/projects", { name })).id));
  }
  const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
</script>

<div class="home">
  <header class="row">
    <img src="/riser.svg" alt="" width="34" />
    <div class="grow"><h1>Riser</h1><div class="muted">Takeoff, cable runs, points and bid packs from PDF drawings</div></div>
    <button onclick={() => (settings = true)}>Settings</button>
  </header>
  <form class="row new" onsubmit={create}>
    <input class="grow" bind:value={name} placeholder="New project's name" aria-label="New project's name" />
    <button class="primary" disabled={!name.trim()}>Create project</button>
  </form>
  {#if list?.length}
    <table class="grid">
      <thead><tr><th>Project</th><th>Client</th><th class="n">Sheets</th><th class="n">Items</th><th>Saved</th><th></th></tr></thead>
      <tbody>
        {#each list as p (p.id)}
          <tr>
            <td>
              {#if p.list.length}<button class="quiet tri" aria-expanded={opened.has(p.id)} aria-label="{p.name}'s sheets" onclick={() => fold(p.id)}>{opened.has(p.id) ? "▾" : "▸"}</button>{:else}<span class="tri"></span>{/if}
              {#if p.problem}{p.name}<div class="note stop">{p.problem}</div>{:else}<a href="#/p/{encodeURIComponent(p.id)}">{p.name}</a>{#if p.number}<span class="muted"> {p.number}</span>{/if}{/if}
            </td>
            <td>{p.client}</td>
            <td class="n">{p.sheets}</td>
            <td class="n">{p.items}</td>
            <td class="muted">{when(p.saved)}</td>
            <td class="n">
              {#if asking === p.id}
                <button class="danger small" onclick={() => trying(async () => { await send("DELETE", at(p.id)); asking = ""; await load(); })}>Move to Deleted</button>
                <button class="small" onclick={() => (asking = "")}>Keep</button>
              {:else}
                <button class="quiet small" disabled={!!p.problem} onclick={() => trying(async () => { await send("POST", at(p.id, "/duplicate"), { name: `${p.name} copy` }); await load(); })}>Duplicate</button>
                <button class="quiet small" onclick={() => (asking = p.id)}>Delete</button>
              {/if}
            </td>
          </tr>
          {#if opened.has(p.id)}
            {#each p.list as s, i (s.id)}
              <tr class="sheet"><td colspan="2"><span class="muted no">{i + 1}</span><a href="#/p/{encodeURIComponent(p.id)}/{s.id}">{s.title || s.name}</a> <span class="muted">{s.title && s.name !== s.title ? s.name : ""}{s.rev ? ` rev ${s.rev}` : ""}</span></td><td></td><td class="n">{s.items}</td><td colspan="2">{#if s.waiting}<span class="pill wait">{s.waiting} to review</span>{/if}</td></tr>
            {/each}
          {/if}
        {/each}
      </tbody>
    </table>
  {:else if list}
    <p class="muted">No projects yet. A project is a whole job: name one above, then drop in the drawings for every floor. They're costed together and bid as one.</p>
  {/if}
</div>
{#if settings}<Settings onclose={() => (settings = false)} />{/if}

<style>
  .home { max-width: 920px; margin: 0 auto; padding: 40px 20px; }
  header { gap: 12px; margin-bottom: 26px; }
  h1 { font-size: 22px; }
  .new { margin-bottom: 22px; }
  .new input { padding: 7px 10px; }
  .new button { padding: 7px 14px; }
  .tri { display: inline-block; width: 22px; padding: 1px 4px; color: var(--text-3); }
  .sheet td { background: color-mix(in srgb, var(--raised) 50%, var(--panel)); }
  .sheet a { font-weight: 400; }
  .no { display: inline-block; width: 42px; text-align: right; padding-right: 10px; }
  a { color: var(--accent); text-decoration: none; font-weight: 600; }
  a:hover { text-decoration: underline; }
</style>
