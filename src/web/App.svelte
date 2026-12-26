<script lang="ts">
  import { untrack } from "svelte";
  import { ApiError, call, send } from "./api";
  import { Editor } from "./editor.svelte";
  import { drop, say, toasts } from "./ui.svelte";
  import Projects from "./components/Projects.svelte";
  import Project from "./components/Project.svelte";

  let editor = $state.raw<Editor | null>(null);
  let locked = $state(false);
  let ready = $state(false);
  let key = $state("");

  async function route() {
    const [, rawId = "", sheet = ""] = /^#\/p\/([^/]+)(?:\/(.+))?$/.exec(location.hash) ?? [];
    const id = decodeURIComponent(rawId);
    const open = () => {
      if (sheet && editor?.project.sheets.some((s) => s.id === sheet)) editor.pick({ sheet });
    };
    if (editor && editor.id === id) return open();
    editor?.close();
    editor = null;
    ready = false;
    try {
      if (id) {
        editor = await Editor.open(id);
        open();
      }
      else await call("/api/projects");
      locked = false;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) locked = true;
      else {
        say((e as Error).message, "error");
        if (id) location.hash = "";
      }
    }
    ready = true;
  }
  async function unlock(e: Event) {
    e.preventDefault();
    try {
      await send("POST", "/api/key", { key });
      await route();
    } catch (x) {
      say((x as Error).message, "error");
    }
  }
  // Once on opening, and then only when the address changes. Nothing route reads is tracked: if it were, every change to
  // the project would route again and pick the sheet in the address afresh, losing whatever was picked.
  $effect(() => untrack(() => void route()));
  $effect(() => {
    document.title = editor ? `${editor.project.name} | Riser` : "Riser";
  });
</script>

<svelte:window
  onhashchange={route}
  onbeforeunload={(e) => {
    if (editor && editor.saving !== "saved") {
      void editor.flush();
      e.preventDefault();
    }
  }}
/>

{#if locked}
  <form class="lock" onsubmit={unlock}>
    <img src="/riser.svg" alt="" width="44" />
    <h2>This Riser needs its access key</h2>
    <p class="muted">It's in Settings, on the computer Riser runs on.</p>
    <!-- svelte-ignore a11y_autofocus -->
    <input bind:value={key} autofocus autocomplete="off" placeholder="xxxx-xxxx-xxxx" aria-label="Access key" />
    <button class="primary">Open</button>
  </form>
{:else if editor}
  <Project {editor} />
{:else if ready}
  <Projects />
{/if}

<div class="toasts" aria-live="polite">
  {#each toasts as t (t.id)}
    <div class="toast {t.tone}"><span>{t.text}</span><button class="quiet small" onclick={() => drop(t.id)} aria-label="Close">✕</button></div>
  {/each}
</div>

<style>
  .lock { max-width: 320px; margin: 18vh auto; display: grid; gap: 10px; justify-items: start; }
  .lock input { width: 100%; }
  /* A message doesn't stand in the way of what's under it: only its ✕ takes a click. */
  .toasts { position: fixed; right: 16px; bottom: 36px; display: grid; gap: 8px; z-index: 70; max-width: 420px; pointer-events: none; }
  .toast button { pointer-events: auto; }
  .toast { display: flex; gap: 10px; align-items: start; justify-content: space-between; padding: 9px 10px 9px 13px; background: var(--panel); border: 1px solid var(--line-strong); border-left: 4px solid var(--accent); border-radius: 5px; box-shadow: 0 4px 16px var(--shadow); font-size: 13px; }
  .toast.good { border-left-color: var(--good); }
  .toast.error { border-left-color: var(--error); }
</style>
