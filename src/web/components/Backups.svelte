<script lang="ts">
  /**
   * A project's backups, the newest first, as Ferrule's: *Restore…* makes one into a new project under a name asked
   * for, with its drawings; the project itself is left as it is.
   */
  import { at, call, send } from "../api";
  import { say, trying } from "../ui.svelte";
  import FloatBox from "./FloatBox.svelte";

  let { id, name, onclose, onrestored }: { id: string; name: string; onclose: () => void; onrestored?: () => void } = $props();
  type Copy = { file: string; taken: string; sheets: number; items: number; error?: string };
  let list = $state<{ every: number; keep: number; copies: Copy[] }>();
  let asking = $state<{ file: string; value: string } | null>(null);
  let made = $state<{ id: string; name: string } | null>(null);
  void trying(async () => (list = await (await call(at(id, "/backups"))).json()));
  const two = (n: number) => String(n).padStart(2, "0");
  /** A name that says when it's from: `<name> 2026-12-26 16.10`. */
  function nameFor(taken: string): string {
    const d = new Date(taken);
    return `${name} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`;
  }
  const when = (s: string) => new Date(s).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const some = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  async function restore(ev: SubmitEvent) {
    ev.preventDefault();
    const a = asking;
    if (!a?.value.trim()) return;
    await trying(async () => {
      const r = await send<{ id: string }>("POST", at(id, "/backups/restore"), { file: a.file, name: a.value.trim() });
      asking = null;
      made = { id: r.id, name: a.value.trim() };
      say(`${a.value.trim()} is made from the backup`, "good");
      onrestored?.();
    });
  }
</script>

<FloatBox title="Backups of {name}" store="backups" window width={560} top={110} {onclose}>
  <div class="bk">
    {#if list}
      <p class="muted">A copy is kept as a project changes, at most every {list.every} minutes, and the latest {list.keep} are kept. Restoring one makes a new project of it, with its drawings: this one is left as it is.</p>
      {#if made}<div class="note good row">{made.name} is made.<span class="grow"></span><a href="#/p/{encodeURIComponent(made.id)}">Open it</a></div>{/if}
      {#each list.copies as b (b.file)}
        <div class="one">
          <div class="row">
            <span class="grow"><b>{when(b.taken)}</b><br /><span class="muted">{b.error ?? `${some(b.sheets, "sheet")} · ${some(b.items, "item")} adopted`}</span></span>
            {#if !b.error}<button title="Make this copy into a new project, under a name you give it" onclick={() => (asking = asking?.file === b.file ? null : { file: b.file, value: nameFor(b.taken) })}>Restore…</button>{/if}
          </div>
          {#if asking?.file === b.file}
            <form class="row ask" onsubmit={restore}>
              <input class="grow" bind:value={asking.value} aria-label="The new project's name" />
              <button class="primary" disabled={!asking.value.trim()}>Restore as a new project</button>
              <button type="button" onclick={() => (asking = null)}>Cancel</button>
            </form>
          {/if}
        </div>
      {:else}<p class="muted">No copies yet. One is kept as soon as it's changed, then as it goes on changing.</p>{/each}
    {:else}<p class="muted">Loading…</p>{/if}
  </div>
</FloatBox>

<style>
  .bk { padding: 8px 14px 12px; overflow: auto; }
  .bk > p { margin: 0 0 8px; }
  .one { padding: 7px 0; border-bottom: 1px solid var(--line); }
  .ask { margin-top: 6px; gap: 6px; }
  .note { margin-bottom: 8px; padding: 6px 10px; border-radius: 4px; }
</style>
