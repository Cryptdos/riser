<script lang="ts">
  /** A button that opens a list to pick one from, as Ferrule's *Export ▾*: drawn as the bar's other buttons are. */
  import type { IconName } from "../icons";
  import LabelButton from "./LabelButton.svelte";
  import Menu, { type MenuItem } from "./Menu.svelte";

  let { icon, label, title = "", items, disabled = false }: { icon: IconName; label: string; title?: string; items: MenuItem[]; disabled?: boolean } = $props();
  let open = $state<{ x: number; y: number } | null>(null);
  let box: HTMLSpanElement;
  /** Shut by the press on its own button: that press doesn't open it again. */
  let shut = 0;
  function toggle() {
    if (open || performance.now() - shut < 300) return void (open = null);
    const r = box.getBoundingClientRect();
    open = { x: r.left, y: r.bottom + 3 };
  }
</script>

<span class="anchor" bind:this={box}><LabelButton {icon} label="{label} ▾" {title} {disabled} active={!!open} onclick={toggle} /></span>
{#if open}<Menu x={open.x} y={open.y} {items} onclose={() => ((open = null), (shut = performance.now()))} />{/if}

<style>
  .anchor { display: inline-flex; }
</style>
