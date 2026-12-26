<script lang="ts" module>
  export interface MenuItem {
    label: string;
    run?: () => void;
    /** A second, dimmer word after it: its key. */
    sub?: string;
    danger?: boolean;
    /** Why it can't be done now. */
    off?: string;
    /** A line above it. */
    apart?: boolean;
  }
</script>

<script lang="ts">
  /** A right-click's menu. It closes as Ferrule's do: a click outside, Escape, or a pick. */
  import { portal } from "../popat";

  let { x, y, head = "", items, onclose }: { x: number; y: number; head?: string; items: MenuItem[]; onclose: () => void } = $props();
  let box: HTMLDivElement;
  let at = $state({ x: 0, y: 0 });
  $effect(() => {
    const r = box.getBoundingClientRect();
    at = { x: Math.max(6, Math.min(x, window.innerWidth - r.width - 6)), y: Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) };
    box.querySelector<HTMLElement>("button:not([aria-disabled])")?.focus({ preventScroll: true });
  });
  function key(ev: KeyboardEvent) {
    // A letter beside an item is its key, here as it is out of the menu.
    const hot = !ev.ctrlKey && !ev.metaKey && !ev.altKey && /^[a-z]$/i.test(ev.key) ? items.find((it) => !it.off && it.sub?.toLowerCase() === ev.key.toLowerCase()) : undefined;
    if (hot) {
      ev.preventDefault();
      ev.stopPropagation();
      onclose();
      hot.run?.();
      return;
    }
    const all = [...box.querySelectorAll<HTMLElement>("button:not([aria-disabled])")];
    const n = all.indexOf(document.activeElement as HTMLElement);
    if (ev.key === "Escape") onclose();
    else if (ev.key === "ArrowDown") all[(n + 1) % all.length]?.focus();
    else if (ev.key === "ArrowUp") all[(n - 1 + all.length) % all.length]?.focus();
    else if (ev.key !== "Enter" && ev.key !== " " && ev.key !== "Tab") return;
    ev.stopPropagation();
    if (ev.key !== "Enter" && ev.key !== " ") ev.preventDefault();
  }
</script>

<svelte:window onpointerdowncapture={(ev) => !box.contains(ev.target as Node) && onclose()} onblur={onclose} onkeydowncapture={key} />
<div bind:this={box} use:portal class="menu" role="menu" tabindex="-1" style:left="{at.x}px" style:top="{at.y}px" oncontextmenu={(ev) => ev.preventDefault()}>
  {#if head}<div class="head">{head}</div>{/if}
  {#each items as it (it.label)}
    <button class="item" class:danger={it.danger} class:off={!!it.off} class:apart={it.apart} role="menuitem" aria-disabled={it.off ? "true" : undefined} title={it.off} onclick={() => { if (it.off) return; onclose(); it.run?.(); }}>{it.label}{#if it.sub}<span class="sub">{it.sub}</span>{/if}</button>
  {/each}
</div>

<style>
  .menu { position: fixed; z-index: 80; min-width: 190px; max-width: 340px; padding: 4px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 6px; box-shadow: 0 6px 22px var(--shadow); outline: none; }
  .head { padding: 3px 9px 5px; font-size: 12px; font-weight: 600; color: var(--text-2); border-bottom: 1px solid var(--line); margin-bottom: 3px; }
  .item { display: flex; justify-content: space-between; gap: 18px; width: 100%; padding: 4px 9px; border: 0; border-radius: 4px; background: none; text-align: left; }
  .item:hover, .item:focus-visible { background: var(--hover); outline: none; }
  .item.off { color: var(--text-3); cursor: default; }
  .item.apart { margin-top: 9px; }
  .item.apart::before { content: ""; position: absolute; left: 4px; right: 4px; margin-top: -9px; border-top: 1px solid var(--line); }
  .sub { color: var(--text-3); font-size: 12px; }
</style>
