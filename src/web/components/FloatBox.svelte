<script lang="ts">
  /**
   * A floating panel, as Ferrule's: dragged by its title bar, folded by a double click or its –, sized by its corner. It
   * stays where it was put until the page is loaded again. With `window` it's in the middle, over everything, and Esc closes it.
   */
  import type { Snippet } from "svelte";
  import { places } from "../ui.svelte";
  import Icon from "./Icon.svelte";

  let { title, store, top = 10, right, left, width = 320, height, window: win = false, onclose, children, foot }: { title: string; store: string; top?: number; right?: number; left?: number; width?: number; height?: number; window?: boolean; onclose?: () => void; children: Snippet; foot?: Snippet } = $props();

  // svelte-ignore state_referenced_locally
  const saved = places.get(store);
  let pos = $state<{ x: number; y: number } | null>(saved?.pos ?? null);
  let size = $state<{ w: number; h: number } | null>(saved?.size ?? null);
  let min = $state(!!saved?.min);
  let box: HTMLDivElement;
  let drag: { cx: number; cy: number; x: number; y: number; sizing: boolean } | null = null;
  const save = () => places.set(store, { pos, size, min });
  const room = () => (win ? { w: innerWidth, h: innerHeight } : { w: (box.offsetParent as HTMLElement).clientWidth, h: (box.offsetParent as HTMLElement).clientHeight });
  const clamp = (p: { x: number; y: number }) => {
    const r = room();
    return { x: Math.max(win ? 80 - box.offsetWidth : 0, Math.min(r.w - (win ? 80 : box.offsetWidth), p.x)), y: Math.max(0, Math.min(r.h - 34, p.y)) };
  };
  $effect(() => {
    const o = new ResizeObserver(() => pos && (pos = clamp(pos)));
    o.observe(win ? document.body : box.offsetParent!);
    if (win) box.focus({ preventScroll: true });
    return () => o.disconnect();
  });
  // A double click is told here: the browser's own can be lost to the drag.
  let last = { t: 0, x: 0, y: 0 };
  const fold = () => {
    min = !min;
    save();
  };
  function down(e: PointerEvent, sizing = false) {
    if (e.button || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const now = performance.now();
    const twice = !sizing && now - last.t < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8;
    last = twice ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
    if (twice) return fold();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = sizing ? { cx: e.clientX, cy: e.clientY, x: box.offsetWidth, y: box.offsetHeight, sizing } : { cx: e.clientX, cy: e.clientY, x: box.offsetLeft, y: box.offsetTop, sizing };
    if (sizing) pos = { x: box.offsetLeft, y: box.offsetTop };
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const [x, y] = [drag.x + e.clientX - drag.cx, drag.y + e.clientY - drag.cy];
    if (drag.sizing) size = { w: Math.max(220, x), h: Math.max(120, y) };
    else pos = clamp({ x, y });
  }
  function up() {
    if (drag) save();
    drag = null;
  }
  const far = $derived(pos ? pos.y : top);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="float"
  class:win
  role={win ? "dialog" : "region"}
  aria-label={title}
  tabindex="-1"
  bind:this={box}
  style:width="min({size?.w ?? width}px, 96vw)"
  style:height={!min && (size || height) ? `min(${size?.h ?? height}px, calc(100% - ${far + 8}px))` : undefined}
  style:left={pos ? `${pos.x}px` : win ? `max(2vw, calc(50% - ${width / 2}px))` : left !== undefined ? `${left}px` : undefined}
  style:right={pos || win || left !== undefined ? undefined : `${right ?? 10}px`}
  style:top="{far}px"
  style:max-height="calc(100% - {far + 8}px)"
  onkeydown={(e) => {
    if (win && e.key === "Escape" && onclose) {
      e.stopPropagation();
      onclose();
    }
  }}
>
  <div class="bar" role="toolbar" tabindex="-1" aria-label={title} onpointerdown={(e) => down(e)} onpointermove={move} onpointerup={up}>
    <span class="title">{title}</span>
    <button class="icon" title={min ? "Open it again" : "Fold away"} aria-label={min ? "Open it again" : "Fold away"} onclick={fold}><Icon name={min ? "down" : "minimise"} size={14} /></button>
    {#if onclose}<button class="icon close" title={win ? "Close (Esc)" : "Close"} aria-label="Close {title}" onclick={onclose}><Icon name="close" size={12} /></button>{/if}
  </div>
  {#if !min}
    <div class="body">{@render children()}</div>
    {#if foot}<div class="foot">{@render foot()}</div>{/if}
    <div class="grip" aria-hidden="true" onpointerdown={(e) => down(e, true)} onpointermove={move} onpointerup={up}></div>
  {/if}
</div>

<style>
  .float { position: absolute; z-index: 20; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px var(--shadow); min-height: 0; outline: none; }
  .win { position: fixed; z-index: 45; }
  .bar { display: flex; align-items: center; gap: 2px; padding: 3px 3px 3px 10px; border-bottom: 1px solid var(--line); background: var(--raised); border-radius: 6px 6px 0 0; cursor: grab; user-select: none; flex: none; touch-action: none; }
  .bar:active { cursor: grabbing; }
  .title { flex: 1; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .win .title { font-size: 13px; text-transform: none; letter-spacing: 0; text-align: center; }
  .body { overflow: hidden auto; min-height: 0; flex: 1; display: flex; flex-direction: column; }
  .foot { border-top: 1px solid var(--line); padding: 8px 10px; flex: none; }
  .grip { position: absolute; right: -3px; bottom: -3px; width: 14px; height: 14px; cursor: nwse-resize; touch-action: none; }
</style>
