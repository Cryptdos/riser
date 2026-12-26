<script lang="ts">
  /** The sheet, drawn by pdf.js, with the takeoff over it. */
  import type { Editor } from "../editor.svelte";
  import { type Item, type Pt, type Rect, type Sheet, newId, rectOf } from "../../core/model";
  import { type Run, lengthOf } from "../../core/runs";
  import { untrack } from "svelte";
  import { openPage, paint } from "../pdf";
  import { say } from "../ui.svelte";

  let { e, sheet, onscale, onexample }: { e: Editor; sheet: Sheet; onscale: (a: Pt, b: Pt) => void; onexample: (r: Rect) => void } = $props();

  let box: HTMLDivElement;
  let base: HTMLCanvasElement;
  let detail = $state.raw<{ c: HTMLCanvasElement; x: number; y: number; k: number } | null>(null);
  let baseK = $state(1);
  let size = $state({ w: 0, h: 0 });
  let view = $state({ k: 0.3, x: 0, y: 0 });
  let drawing = $state(true);
  const views = new Map<string, { k: number; x: number; y: number }>();

  let line = $state.raw<Pt[]>([]);
  let mouse = $state.raw<Pt | null>(null);
  let band = $state.raw<Rect | null>(null);
  let drag: { kind: "pan" | "band" | "items" | "vertex"; at: Pt; last: Pt; moved: boolean; ids?: string[]; run?: Run; pts?: Pt[]; n?: number; key: string } | null = null;
  let panning = $state(false);
  let space = $state(false);

  const p = $derived(e.project);
  const types = $derived(new Map(p.types.map((t) => [t.id, t])));
  const cables = $derived(new Map(p.cables.map((c) => [c.id, c])));
  const items = $derived(p.items.filter((i) => i.sheetId === sheet.id && i.status !== "rejected" && !e.hidden.includes(i.typeId)));
  const picked = $derived(new Set(e.picked));
  const runs = $derived(e.runs.runs.filter((r) => r.sheetId === sheet.id && !e.hidden.includes(r.cableId)));
  const run = $derived(runs.find((r) => r.key === e.runKey));
  const px = $derived(1 / view.k);

  // Each change makes the sheet a new object; it's only drawn again when it's another page.
  const source = $derived(`${sheet.id}/${sheet.fileId}/${sheet.page}`);

  export function fit() {
    if (!size.w) return;
    const k = Math.min(size.w / sheet.w, size.h / sheet.h) * 0.97;
    view = { k, x: (size.w - sheet.w * k) / 2, y: (size.h - sheet.h * k) / 2 };
  }
  export function zoom(by: number, at = { x: size.w / 2, y: size.h / 2 }) {
    const k = Math.min(24, Math.max(0.04, view.k * by));
    view = { k, x: at.x - ((at.x - view.x) * k) / view.k, y: at.y - ((at.y - view.y) * k) / view.k };
  }
  function bring(r: Rect) {
    const k = Math.min(3, Math.max(view.k, Math.min(1.4, (size.w * 0.12) / Math.max(r.w, r.h, 1))));
    view = { k, x: size.w / 2 - (r.x + r.w / 2) * k, y: size.h / 2 - (r.y + r.h / 2) * k };
  }

  $effect(() => {
    const o = new ResizeObserver(() => (size = { w: box.clientWidth, h: box.clientHeight }));
    o.observe(box);
    return () => o.disconnect();
  });
  // A sheet opened: where it was last looked at, or all of it.
  let shown = "";
  $effect(() => {
    const key = source;
    if (!size.w || shown === key) return;
    if (shown) views.set(shown, { ...view });
    shown = key;
    const was = views.get(key);
    if (was) view = was;
    else fit();
  });
  $effect(() => {
    void source;
    const { fileId, page, w, h } = untrack(() => sheet);
    let off = false;
    let task: ReturnType<typeof paint> | undefined;
    drawing = true;
    detail = null;
    const k = Math.min(2, 3600 / Math.max(w, h));
    void openPage(e.id, { fileId, page })
      .then(async (pg) => {
        if (off) return;
        const c = document.createElement("canvas");
        c.width = Math.round(w * k);
        c.height = Math.round(h * k);
        task = paint(pg, c, k);
        await task.promise;
        if (off) return;
        base.width = c.width;
        base.height = c.height;
        base.getContext("2d")!.drawImage(c, 0, 0);
        baseK = k;
        drawing = false;
      })
      .catch((x) => {
        if (off || x?.name === "RenderingCancelledException") return;
        drawing = false;
        say(`The drawing couldn't be shown: ${x?.message ?? x}`, "error");
      });
    return () => {
      off = true;
      task?.cancel();
    };
  });
  // Zoomed in past the first picture, what's in sight is drawn again as sharp as the screen.
  $effect(() => {
    const { k, x, y } = view;
    const { w, h } = size;
    void source;
    const s = untrack(() => sheet);
    if (drawing || !w) return;
    const dpr = window.devicePixelRatio || 1;
    if (k * dpr <= baseK * 1.05) {
      detail = null;
      return;
    }
    let off = false;
    let task: ReturnType<typeof paint> | undefined;
    const t = setTimeout(async () => {
      const pg = await openPage(e.id, s);
      if (off) return;
      const x0 = Math.max(0, -x / k);
      const y0 = Math.max(0, -y / k);
      const x1 = Math.min(s.w, (w - x) / k);
      const y1 = Math.min(s.h, (h - y) / k);
      if (x1 <= x0 || y1 <= y0) return;
      const c = document.createElement("canvas");
      c.width = Math.ceil((x1 - x0) * k * dpr);
      c.height = Math.ceil((y1 - y0) * k * dpr);
      task = paint(pg, c, k * dpr, x0, y0);
      try {
        await task.promise;
        if (!off) detail = { c, x: x0, y: y0, k: k * dpr };
      } catch {
        // Cancelled by the next move.
      }
    }, 130);
    return () => {
      off = true;
      clearTimeout(t);
      task?.cancel();
    };
  });
  function put(node: HTMLElement, c: HTMLCanvasElement) {
    node.replaceChildren(c);
    return { update: (c: HTMLCanvasElement) => node.replaceChildren(c) };
  }
  let looked = 0;
  $effect(() => {
    const l = e.look;
    if (!l || l.n === looked || !size.w) return;
    const i = p.items.find((i) => i.id === l.ids[0]);
    if (!i || i.sheetId !== sheet.id) return;
    looked = l.n;
    bring(rectOf(i));
  });
  let tool = "";
  $effect(() => {
    if (e.tool !== tool) {
      tool = e.tool;
      line = [];
      band = null;
    }
  });

  const local = (ev: { clientX: number; clientY: number }): Pt => {
    const r = box.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const toSheet = (q: Pt): Pt => ({ x: (q.x - view.x) / view.k, y: (q.y - view.y) / view.k });
  const square = (a: Pt | undefined, b: Pt, on: boolean): Pt => (!a || !on ? b : Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
  const rect = (a: Pt, b: Pt): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  const inBand = $derived(e.tool === "example" || e.tool === "exclude");

  function down(ev: PointerEvent) {
    const at = local(ev);
    const q = toSheet(at);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (ev.button === 1 || space || (ev.button === 0 && e.tool === "select" && !ev.shiftKey && !(ev.target as Element).closest("[data-hit]"))) {
      drag = { kind: "pan", at, last: at, moved: false, key: "" };
      panning = true;
    } else if (ev.button !== 0) return;
    else if (inBand || (e.tool === "select" && ev.shiftKey && !(ev.target as Element).closest("[data-hit]"))) drag = { kind: "band", at: q, last: q, moved: false, key: "" };
    else if (e.tool === "select") {
      const hit = (ev.target as Element).closest<SVGElement>("[data-hit]")!.dataset;
      if (hit.hit === "item") {
        const id = hit.id!;
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey) e.picked = picked.has(id) ? e.picked.filter((x) => x !== id) : [...e.picked, id];
        else if (!picked.has(id)) e.picked = [id];
        else if (e.picked.length === 1 || e.picked.length > 1) drag = { kind: "items", at: q, last: q, moved: false, ids: e.picked, key: `move:${newId()}` };
        e.runKey = "";
      } else if (hit.hit === "run") {
        e.runKey = hit.id!;
        e.picked = [];
      } else if (run) {
        const n = Number(hit.n);
        const pts = run.pts.map((v) => ({ ...v }));
        // A handle between two corners makes a new one.
        if (hit.hit === "mid") pts.splice(n, 0, q);
        drag = { kind: "vertex", at: q, last: q, moved: false, run, pts, n, key: `route:${newId()}` };
      }
    } else {
      const last = line.at(-1);
      const v = square(last, q, ev.shiftKey);
      if (e.tool === "place") {
        if (e.type) e.place(e.type.id, q.x, q.y);
      } else if (e.tool === "scale") {
        if (!last) line = [v];
        else {
          onscale(last, v);
          line = [];
        }
      } else line = [...line, v];
    }
    if (drag) box.setPointerCapture(ev.pointerId);
  }
  function move(ev: PointerEvent) {
    const at = local(ev);
    const q = toSheet(at);
    mouse = line.length ? square(line.at(-1), q, ev.shiftKey) : q;
    if (!drag) return;
    if (drag.kind === "pan") {
      if (Math.hypot(at.x - drag.at.x, at.y - drag.at.y) > 3) drag.moved = true;
      view = { ...view, x: view.x + at.x - drag.last.x, y: view.y + at.y - drag.last.y };
      drag.last = at;
      return;
    }
    if (!drag.moved && Math.hypot(q.x - drag.at.x, q.y - drag.at.y) * view.k < 4) return;
    drag.moved = true;
    if (drag.kind === "band") band = rect(drag.at, q);
    else if (drag.kind === "items") {
      const dx = q.x - drag.last.x;
      const dy = q.y - drag.last.y;
      const ids = new Set(drag.ids);
      e.edit((p) => {
        for (const i of p.items) if (ids.has(i.id)) [i.x, i.y] = [i.x + dx, i.y + dy];
      }, drag.key);
    } else if (drag.kind === "vertex") {
      const { run: r, pts, n } = drag;
      pts![n!] = ev.shiftKey ? square(pts![n! - 1], q, true) : q;
      const now = pts!.map((v) => ({ ...v }));
      e.edit((p) => {
        if (r!.freeId) p.runs.find((x) => x.id === r!.freeId)!.pts = now;
        else p.paths[r!.key] = { from: r!.fromId, to: r!.itemId!, pts: now };
      }, drag.key);
    }
    drag.last = q;
  }
  function up() {
    const d = drag;
    drag = null;
    panning = false;
    if (!d) return;
    if (d.kind === "pan" && !d.moved && e.tool === "select") {
      e.picked = [];
      e.runKey = "";
    }
    const b = band;
    band = null;
    if (d.kind !== "band" || !b || b.w * view.k < 4 || b.h * view.k < 4) return;
    if (e.tool === "example") onexample(b);
    else if (e.tool === "exclude") e.editSheet(sheet.id, (s) => s.exclude.push(b));
    else e.picked = items.filter((i) => (!e.typeId || i.typeId === e.typeId) && i.x >= b.x && i.x <= b.x + b.w && i.y >= b.y && i.y <= b.y + b.h).map((i) => i.id);
    if (e.tool === "exclude") e.tool = "select";
  }
  export function finish() {
    const pts = line.filter((q, i) => !i || Math.hypot(q.x - line[i - 1]!.x, q.y - line[i - 1]!.y) * view.k > 2);
    line = [];
    if (e.tool !== "run" || pts.length < 2) return;
    const id = newId();
    e.edit((p) => p.runs.push({ id, sheetId: sheet.id, cableId: p.cables[0]!.id, name: `Run ${p.runs.length + 1}`, pts, allowance: 0, qty: 1 }));
    e.runKey = `free:${id}`;
    e.picked = [];
    e.tool = "select";
  }
  function wheel(ev: WheelEvent) {
    ev.preventDefault();
    const by = ev.deltaMode === 1 ? ev.deltaY * 30 : ev.deltaY;
    zoom(Math.exp(-Math.max(-240, Math.min(240, by)) * 0.0016), local(ev));
  }
  $effect(() => {
    box.addEventListener("wheel", wheel, { passive: false });
    return () => box.removeEventListener("wheel", wheel);
  });
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && t.matches("input, textarea, select");
  function key(ev: KeyboardEvent) {
    if (typing(ev.target)) return;
    if (ev.key === " ") {
      space = ev.type === "keydown";
      if (!(ev.target instanceof HTMLButtonElement)) ev.preventDefault();
    }
    if (ev.type !== "keydown") return;
    if (ev.key === "Enter" && line.length) finish();
    else if (ev.key === "Backspace" && line.length) line = line.slice(0, -1);
  }
  const path = (pts: Pt[]) => pts.map((q, i) => `${i ? "L" : "M"}${q.x} ${q.y}`).join("");
  const real = $derived.by(() => {
    if (!line.length || !mouse) return "";
    const pt = lengthOf([...line, mouse]);
    return sheet.scale ? `${((pt * sheet.scale.mmPerPt) / 1000).toFixed(2)} m` : `${pt.toFixed(0)} pt, no scale set`;
  });
  const label = (i: Item) => i.tag || types.get(i.typeId)!.name;
</script>

<svelte:window onkeydown={key} onkeyup={key} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="viewer"
  class:panning
  class:cross={e.tool !== "select" && !space}
  bind:this={box}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  ondblclick={() => finish()}
  onauxclick={(ev) => ev.preventDefault()}
  oncontextmenu={(ev) => ev.preventDefault()}
>
  <canvas bind:this={base} class="sheet" style:transform="translate({view.x}px, {view.y}px) scale({view.k / baseK})" style:visibility={drawing ? "hidden" : "visible"}></canvas>
  {#if detail}<div class="detail" style:transform="translate({view.x + detail.x * view.k}px, {view.y + detail.y * view.k}px) scale({view.k / detail.k})" use:put={detail.c}></div>{/if}
  {#if drawing}<div class="loading">Drawing the sheet…</div>{/if}
  <svg width={size.w} height={size.h}>
    <g transform="translate({view.x} {view.y}) scale({view.k})">
      {#each sheet.exclude as z, n (n)}<rect class="zone" x={z.x} y={z.y} width={z.w} height={z.h} />{/each}
      {#each runs as r (r.key)}
        {@const c = cables.get(r.cableId)?.colour ?? "#555"}
        <path d={path(r.pts)} stroke={c} class="run" class:on={r.key === e.runKey} />
        <path d={path(r.pts)} class="hit" data-hit="run" data-id={r.key} />
      {/each}
      {#each items as i (i.id)}
        {@const t = types.get(i.typeId)!}
        <g data-hit="item" data-id={i.id} class="item" class:wait={i.status === "suggested"} class:dim={!!e.typeId && i.typeId !== e.typeId && !picked.has(i.id)}>
          <title>{label(i)}{i.score ? `, ${Math.round(i.score * 100)}% alike` : ""}</title>
          {#if i.added}
            <path d="M{i.x} {i.y - 8}l8 8l-8 8l-8 -8Z" fill={t.colour} fill-opacity="0.75" stroke={t.colour} />
          {:else}
            <rect x={i.x - i.w / 2 - 2} y={i.y - i.h / 2 - 2} width={i.w + 4} height={i.h + 4} fill={t.colour} stroke={t.colour} />
          {/if}
          {#if i.flags?.length}<circle cx={i.x + i.w / 2 + 2} cy={i.y - i.h / 2 - 2} r={4.5 * px} class="flag" />{/if}
          {#if picked.has(i.id)}<rect class="picked" x={i.x - i.w / 2 - 5 * px - 2} y={i.y - i.h / 2 - 5 * px - 2} width={i.w + 10 * px + 4} height={i.h + 10 * px + 4} />{/if}
          {#if view.k > 0.55 && (i.added || i.autoTag || picked.has(i.id))}<text x={i.x + i.w / 2 + 6 * px + 2} y={i.y + 4 * px} font-size={11 * px} fill={t.colour}>{label(i)}</text>{/if}
        </g>
      {/each}
      {#if run && e.tool === "select"}
        {#each run.pts as q, n (n)}
          {#if n}
            {@const o = run.pts[n - 1]!}
            <circle class="mid" data-hit="mid" data-n={n} cx={(o.x + q.x) / 2} cy={(o.y + q.y) / 2} r={4 * px} />
          {/if}
          {#if run.freeId || (n && n < run.pts.length - 1)}<rect class="corner" data-hit="corner" data-n={n} x={q.x - 5 * px} y={q.y - 5 * px} width={10 * px} height={10 * px} />{/if}
        {/each}
      {/if}
      {#if line.length && mouse}<path class="draft" d={path([...line, mouse])} />{/if}
      {#if band}<rect class="band" x={band.x} y={band.y} width={band.w} height={band.h} />{/if}
    </g>
  </svg>
  {#if real && mouse}<div class="length" style:left="{mouse.x * view.k + view.x + 14}px" style:top="{mouse.y * view.k + view.y + 14}px">{real}</div>{/if}
</div>

<style>
  .viewer { position: relative; overflow: hidden; height: 100%; background: var(--desk); touch-action: none; cursor: default; user-select: none; }
  .viewer.cross { cursor: crosshair; }
  .viewer.panning { cursor: grabbing; }
  .sheet, .detail { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  .sheet { box-shadow: 0 0 30px var(--shadow); }
  svg { position: absolute; inset: 0; }
  svg * { vector-effect: non-scaling-stroke; }
  .loading { position: absolute; left: 50%; top: 45%; transform: translateX(-50%); color: var(--text-2); }
  .zone { fill: #808a94; fill-opacity: 0.16; stroke: #808a94; stroke-dasharray: 6 4; pointer-events: none; }
  .run { fill: none; stroke-width: 1.6; opacity: 0.75; pointer-events: none; }
  .run.on { stroke-width: 4; opacity: 1; }
  .hit { fill: none; stroke: transparent; stroke-width: 11; pointer-events: stroke; cursor: pointer; }
  .cross .hit, .cross .item { pointer-events: none; }
  .item { cursor: pointer; }
  .item > rect:first-of-type { fill-opacity: 0.2; stroke-width: 2; }
  .item.wait > rect:first-of-type, .item.wait > path { fill-opacity: 0.08; stroke-dasharray: 5 3; }
  .item.dim { opacity: 0.35; }
  .item text { font-weight: 600; paint-order: stroke; stroke: #fff; stroke-width: 3px; pointer-events: none; }
  .flag { fill: #f59f00; stroke: #fff; }
  .picked { fill: none; stroke: #1e6ee6; stroke-width: 2; pointer-events: none; }
  .corner { fill: #fff; stroke: #1e6ee6; stroke-width: 2; cursor: move; }
  .mid { fill: #1e6ee6; stroke: #fff; cursor: copy; }
  .draft { fill: none; stroke: #1e6ee6; stroke-width: 2; pointer-events: none; }
  .band { fill: #1e6ee6; fill-opacity: 0.12; stroke: #1e6ee6; pointer-events: none; }
  .length { position: absolute; padding: 2px 7px; border-radius: 4px; background: #222633; color: #fff; font-size: 12.5px; pointer-events: none; font-variant-numeric: tabular-nums; }
</style>
