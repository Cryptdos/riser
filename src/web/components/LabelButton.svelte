<script lang="ts">
  /** A workbench or toolbar button, as Ferrule's: an icon and its name, with a count on its corner where it has one. */
  import type { IconName } from "../icons";
  import Icon from "./Icon.svelte";

  let { icon, label, title = "", active = false, disabled = false, badge = null, keycap = "", onclick }: { icon: IconName; label: string; title?: string; active?: boolean; disabled?: boolean; badge?: { text: string; level: "error" | "warn" } | null; keycap?: string; onclick: () => void } = $props();
</script>

<button class="lb" class:active {disabled} title={title || label} aria-label={label} aria-pressed={active} {onclick}>
  <Icon name={icon} size={16} /><span class="word">{label}</span>
  {#if badge}<span class="badge {badge.level}">{badge.text}</span>{/if}
  {#if keycap}<span class="keycap" aria-hidden="true">{keycap}</span>{/if}
</button>

<style>
  .lb { display: inline-flex; align-items: center; gap: 5px; position: relative; padding: 4px 10px 4px 8px; }
  .lb.active { color: var(--accent); }
  .badge { position: absolute; top: -7px; right: -7px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; font-size: 10px; font-weight: 700; line-height: 16px; text-align: center; color: var(--on-accent); z-index: 1; }
  .badge.error { background: var(--error); }
  .badge.warn { background: var(--warn); }
  .keycap { position: absolute; bottom: -8px; left: calc(50% - 8px); width: 16px; height: 15px; border: 1px solid var(--line-strong); border-radius: 3px; background: var(--raised); color: var(--text); font-size: 10px; font-weight: 600; line-height: 13px; text-align: center; z-index: 2; }
  @media (max-width: 1180px) { .word { display: none; } .lb { padding: 4px 7px; } }
</style>
