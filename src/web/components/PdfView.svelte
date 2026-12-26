<script lang="ts">
  /** A PDF read in the window: its pages one under another, each drawn as it comes into sight. */
  import type { PDFDocumentProxy } from "pdfjs-dist";
  import { untrack } from "svelte";
  import { paint, readPdf } from "../pdf";

  let { bytes }: { bytes: Uint8Array } = $props();
  let box: HTMLDivElement;
  let doc = $state.raw<PDFDocumentProxy>();
  let pages = $state.raw<{ w: number; h: number }[]>([]);
  let wide = $state(0);
  let zoom = $state(1);
  let at = $state(1);
  $effect(() => {
    let off = false;
    void readPdf(bytes).then(async (d) => {
      const sizes = await Promise.all(Array.from({ length: d.numPages }, async (_, i) => {
        const v = (await d.getPage(i + 1)).getViewport({ scale: 1 });
        return { w: v.width, h: v.height };
      }));
      if (off) return void d.loadingTask.destroy();
      const old = untrack(() => doc);
      pages = sizes;
      doc = d;
      void old?.loadingTask.destroy();
    });
    return () => (off = true);
  });
  $effect(() => () => void doc?.loadingTask.destroy());
  // A page fills the width, up to a comfortable reading size for paper and all there is for a drawing.
  const widthOf = (p: { w: number }) => Math.round(Math.min(wide - 40, p.w > 1000 ? Infinity : 860) * zoom);

  /** Draw a page while it's near what's in sight, and let it go when it isn't. */
  function sheet(node: HTMLCanvasElement, of: { doc: PDFDocumentProxy; n: number; w: number; page: { w: number; h: number } }) {
    let now = of;
    let seen = false;
    let task: ReturnType<typeof paint> | undefined;
    async function draw() {
      task?.cancel();
      if (!seen || now.w < 20) return;
      const { doc, n, w, page } = now;
      try {
        const pg = await doc.getPage(n);
        const k = Math.min((w * (window.devicePixelRatio || 1)) / page.w, 9000 / Math.max(page.w, page.h));
        const c = document.createElement("canvas");
        c.width = Math.round(page.w * k);
        c.height = Math.round(page.h * k);
        task = paint(pg, c, k);
        await task.promise;
        if (now.doc !== doc || now.w !== w || !seen) return;
        node.width = c.width;
        node.height = c.height;
        node.getContext("2d")!.drawImage(c, 0, 0);
        node.dataset.drawn = "1";
      } catch {
        // Let go of, or replaced by a newer one.
      }
    }
    const o = new IntersectionObserver(([x]) => {
      const was = seen;
      seen = x!.isIntersecting;
      if (seen && !was) void draw();
      else if (!seen) {
        task?.cancel();
        node.width = node.height = 0;
      }
    }, { root: box, rootMargin: "600px" });
    o.observe(node);
    return {
      update(next: typeof of) {
        const same = next.doc === now.doc && next.w === now.w;
        now = next;
        if (!same) void draw();
      },
      destroy() {
        o.disconnect();
        task?.cancel();
      },
    };
  }
  function scrolled() {
    const top = box.getBoundingClientRect().top + 80;
    const i = [...box.querySelectorAll("canvas")].findLastIndex((c) => c.getBoundingClientRect().top <= top);
    at = Math.max(1, i + 1);
  }
</script>

<div class="wrap">
  <div class="pages" bind:this={box} bind:clientWidth={wide} onscroll={scrolled}>
    {#if doc && wide}
      {#each pages as p, i (i)}<canvas use:sheet={{ doc, n: i + 1, w: widthOf(p), page: p }} style:width="{widthOf(p)}px" style:height="{Math.round((widthOf(p) * p.h) / p.w)}px" aria-label="Page {i + 1}"></canvas>{/each}
    {/if}
  </div>
  {#if pages.length}
    <div class="ctl"><span>Page {at} of {pages.length}</span><button class="small" aria-label="Smaller" onclick={() => (zoom = Math.max(0.4, zoom / 1.25))}>−</button><button class="small" aria-label="Fit the width" onclick={() => (zoom = 1)}>{Math.round(zoom * 100)}%</button><button class="small" aria-label="Larger" onclick={() => (zoom = Math.min(5, zoom * 1.25))}>+</button></div>
  {/if}
</div>

<style>
  .wrap { position: relative; flex: 1; min-height: 0; }
  .pages { position: absolute; inset: 0; overflow: auto; padding: 16px 20px 60px; }
  canvas { display: block; margin: 0 auto 16px; background: #fff; box-shadow: 0 2px 12px var(--shadow); }
  .ctl { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 5px 10px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 6px; box-shadow: 0 2px 10px var(--shadow); font-size: 12px; font-variant-numeric: tabular-nums; }
</style>
