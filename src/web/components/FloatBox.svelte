<script lang="ts" module>
  /** Windows stack in the order they were last pressed. */
  let top = $state(45);
</script>

<script lang="ts">
  /**
   * A floating panel, as Ferrule's: dragged by its title bar, folded by a double click or its –, sized by its edges and corners. It
   * stays where it was put until the page is loaded again. With `window` it's in the middle, over everything, and Esc closes it.
   */
  import { type Snippet, untrack } from "svelte";
  import { places } from "../ui.svelte";
  import Icon from "./Icon.svelte";

  let { title, store, top: from = 10, right, left, width = 320, height, window: win = false, onclose, children, foot }: { title: string; store: string; top?: number; right?: number; left?: number; width?: number; height?: number; window?: boolean; onclose?: () => void; children: Snippet; foot?: Snippet } = $props();

  // svelte-ignore state_referenced_locally
  const saved = places.get(store);
  let pos = $state<{ x: number; y: number } | null>(saved?.pos ?? null);
  let size = $state<{ w: number; h: number } | null>(saved?.size ?? null);
  let min = $state(!!saved?.min);
  let box: HTMLDivElement;
  let z = $state(20);
  const raise = () => win && z !== top && (z = ++top);
  let drag: { cx: number; cy: number; x: number; y: number; w: number; h: number; edge: string } | null = null;
  const save = () => places.set(store, { pos, size, min });
  const room = () => (win ? { w: innerWidth, h: innerHeight } : { w: (box.offsetParent as HTMLElement).clientWidth, h: (box.offsetParent as HTMLElement).clientHeight });
  const clamp = (p: { x: number; y: number }) => {
    const r = room();
    return { x: Math.max(win ? 80 - box.offsetWidth : 0, Math.min(r.w - (win ? 80 : box.offsetWidth), p.x)), y: Math.max(0, Math.min(r.h - 34, p.y)) };
  };
  $effect(() => {
    const o = new ResizeObserver(() => pos && (pos = clamp(pos)));
    o.observe(win ? document.body : box.offsetParent!);
    untrack(raise);
    if (win) box.focus({ preventScroll: true });
    return () => o.disconnect();
  });
  // A double click is told here: the browser's own can be lost to the drag.
  let last = { t: 0, x: 0, y: 0 };
  const fold = () => {
    min = !min;
    save();
  };
  function down(e: PointerEvent, edge = "") {
    if (e.button || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const now = performance.now();
    const twice = !edge && now - last.t < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8;
    last = twice ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
    if (twice) return fold();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { cx: e.clientX, cy: e.clientY, x: box.offsetLeft, y: box.offsetTop, w: box.offsetWidth, h: box.offsetHeight, edge };
    if (edge) pos = { x: drag.x, y: drag.y };
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const [dx, dy] = [e.clientX - drag.cx, e.clientY - drag.cy];
    const { edge, x, y } = drag;
    if (!edge) return void (pos = clamp({ x: x + dx, y: y + dy }));
    const w = Math.max(220, drag.w + (edge.includes("e") ? dx : edge.includes("w") ? -dx : 0));
    const h = Math.max(120, drag.h + (edge.includes("s") ? dy : edge.includes("n") ? -dy : 0));
    size = { w, h };
    pos = { x: edge.includes("w") ? x + drag.w - w : x, y: edge.includes("n") ? Math.max(0, y + drag.h - h) : y };
  }
  function up() {
    if (drag) save();
    drag = null;
  }
  const far = $derived(pos ? pos.y : from);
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
  style:z-index={win ? z : undefined}
  onpointerdowncapture={raise}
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
    {#each ["n", "s", "e", "w", "ne", "nw", "sw", "se"] as edge (edge)}<div class="grip {edge}" aria-hidden="true" onpointerdown={(e) => down(e, edge)} onpointermove={move} onpointerup={up}></div>{/each}
  {/if}
</div>

<style>
  .float { position: absolute; z-index: 20; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px var(--shadow); min-height: 0; outline: none; }
  .win { position: fixed; }
  .bar { display: flex; align-items: center; gap: 2px; padding: 3px 3px 3px 10px; border-bottom: 1px solid var(--line); background: var(--raised); border-radius: 6px 6px 0 0; cursor: grab; user-select: none; flex: none; touch-action: none; }
  .bar:active { cursor: grabbing; }
  .title { flex: 1; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .win .title { font-size: 13px; text-transform: none; letter-spacing: 0; text-align: center; }
  .body { overflow: hidden auto; min-height: 0; flex: 1; display: flex; flex-direction: column; }
  .foot { border-top: 1px solid var(--line); padding: 8px 10px; flex: none; }
  .grip { position: absolute; touch-action: none; }
  .grip.n, .grip.s { left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
  .grip.e, .grip.w { top: 8px; bottom: 8px; width: 6px; cursor: ew-resize; }
  .grip.ne, .grip.nw, .grip.se, .grip.sw { width: 12px; height: 12px; }
  .grip.n, .grip.ne, .grip.nw { top: -3px; } .grip.s, .grip.se, .grip.sw { bottom: -3px; }
  .grip.e, .grip.ne, .grip.se { right: -3px; } .grip.w, .grip.nw, .grip.sw { left: -3px; }
  .grip.nw, .grip.se { cursor: nwse-resize; } .grip.ne, .grip.sw { cursor: nesw-resize; }
</style>
