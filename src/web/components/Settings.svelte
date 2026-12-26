<script lang="ts">
  import { call, send } from "../api";
  import { theme, trying, turnTheme, say } from "../ui.svelte";

  let { onclose }: { onclose: () => void } = $props();
  type Status = { version: string; projects: string; local: boolean; running: boolean; network: boolean; key: string; addresses: string[] };
  let s = $state<Status>();
  let restart = $state(false);
  let stopped = $state(false);
  const load = () => trying(async () => (s = await (await call("/api/status")).json()));
  void load();
  const set = (network: boolean, renew = false) =>
    trying(async () => {
      restart = (await send<{ restart: boolean }>("PUT", "/api/network", { network, renew })).restart;
      await load();
    });
  let box: HTMLDialogElement;
  $effect(() => box.showModal());
</script>

<dialog bind:this={box} {onclose}>
  <div class="row"><h2 class="grow">Settings</h2><button class="quiet" onclick={() => box.close()} aria-label="Close">✕</button></div>
  {#if stopped}
    <p>Riser has stopped. Start it again from riser.exe; this page can be closed.</p>
  {:else}
    <label class="tick"><input type="checkbox" checked={theme.dark} onchange={turnTheme} />Dark</label>
    {#if s}
      {#if s.local}
        <h3>Other computers</h3>
        <label class="tick"><input type="checkbox" checked={s.network} onchange={(e) => set(e.currentTarget.checked)} />Let other computers on this network use this Riser</label>
        {#if s.network}
          <p class="muted">They open the address below and give the key once. Anyone with the key can see and change every project, and it's sent unencrypted, so use it on a network you trust.</p>
          {#each s.addresses as a (a)}<div><code>{a}</code></div>{/each}
          <div class="row" style="margin: 6px 0">Key <code>{s.key}</code><button class="small" onclick={() => set(true, true)}>New key</button></div>
        {/if}
        {#if restart}<div class="note warn">Close Riser and start it again for this to take effect.</div>{/if}
        <h3>This Riser</h3>
        <p class="muted">Version {s.version}. Projects are in<br /><code>{s.projects}</code></p>
        <button onclick={() => trying(async () => { await send("POST", "/api/quit"); stopped = true; say("Riser has stopped"); })}>Quit Riser</button>
      {:else}
        <p class="muted">Version {s.version}, running on another computer.</p>
      {/if}
    {/if}
  {/if}
</dialog>

<style>
  dialog { width: 460px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--panel); color: var(--text); padding: 18px 20px; box-shadow: 0 12px 40px var(--shadow); }
  dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
  h3 { margin: 16px 0 6px; }
  code { word-break: break-all; }
</style>
