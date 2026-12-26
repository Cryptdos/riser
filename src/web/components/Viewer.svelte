<script lang="ts">
  import { corrected } from "../../core/tags";
  /** The sheet, drawn by pdf.js, with the takeoff over it. */
  import type { Editor } from "../editor.svelte";
  import { type Item, type Pt, type Rect, type Route, type Sheet, newId, rectOf, within } from "../../core/model";
  import { nearestOn } from "../../core/containment";
  import { type Run, lengthOf } from "../../core/runs";
  import { untrack } from "svelte";
  import { openPage, paint } from "../pdf";
  import { looks, say } from "../ui.svelte";
  import { scaleBar, scaleWords } from "../scalebar";
  import Menu, { type MenuItem } from "./Menu.svelte";

  let { e, sheet, left = 0, right = 0, raise = 0, onscale, onexample, onprops }: { e: Editor; sheet: Sheet; /** What floating panels cover of it. */ left?: number; right?: number; /** What's along its foot. */ raise?: number; onprops: () => void; onscale: (a: Pt, b: Pt) => void; onexample: (r: Rect) => void } = $props();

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
  let drag: { kind: "pan" | "band" | "items" | "vertex"; at: Pt; last: Pt; moved: boolean; ids?: string[]; run?: Run; route?: Route; pts?: Pt[]; n?: number; key: string } | null = null;
  let panning = $state(false);
  let space = $state(false);

  const p = $derived(e.project);
  const types = $derived(new Map(p.types.map((t) => [t.id, t])));
  const cables = $derived(new Map(p.cables.map((c) => [c.id, c])));
  const items = $derived(p.items.filter((i) => i.sheetId === sheet.id && i.status !== "rejected" && !e.hidden.includes(i.typeId)));
  const picked = $derived(new Set(e.picked));
  const runs = $derived(e.runs.runs.filter((r) => r.sheetId === sheet.id && !e.hidden.includes(r.cableId)));
  // Cables that go the same way are drawn a little apart, each its own line; and each ring or chain of a cable has a shade
  // and a dash of its own, so one is told from the next.
  // Spread about the middle over the cables on this sheet, so one on its own is drawn where it goes.
  const apart = $derived.by(() => {
    const here = new Set(runs.map((r) => r.cableId));
    const ids = p.cables.map((c) => c.id).filter((id) => here.has(id));
    const k = Math.min(ids.length, 5);
    return new Map(ids.map((id, i) => [id, (i % 5) - (k - 1) / 2]));
  });
  const loopNo = $derived.by(() => {
    const m = new Map<string, number>();
    const per = new Map<string, number>();
    for (const r of runs)
      if (r.loopId && !m.has(r.loopId)) {
        const n = per.get(r.cableId) ?? 0;
        m.set(r.loopId, n);
        per.set(r.cableId, n + 1);
      }
    return m;
  });
  const DASHES = ["", "9 4", "2 3", "12 3 2 3", "5 5"];
  const shade = (hex: string, n: number): string => {
    if (!n || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
    const by = [0, 0.45, -0.35, 0.7, -0.55][n % 5]!;
    const ch = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by)).toString(16).padStart(2, "0");
    };
    return `#${ch(1)}${ch(3)}${ch(5)}`;
  };
  const run = $derived(runs.find((r) => r.key === e.runKey));
  const routes = $derived(p.routes.filter((r) => r.sheetId === sheet.id && !e.hidden.includes(r.kindId)));
  const route = $derived(routes.find((r) => r.id === e.routeId));
  const kinds = $derived(new Map(p.containment.map((k) => [k.id, k])));
  /** What's picked with corners to drag. */
  const bent = $derived(run ? { pts: run.pts, ends: !!run.freeId } : route ? { pts: route.pts, ends: true } : undefined);
  const px = $derived(1 / view.k);

  // Each change makes the sheet a new object; it's only drawn again when it's another page.
  const source = $derived(`${sheet.id}/${sheet.fileId}/${sheet.page}`);

  export function fit() {
    if (!size.w) return;
    const w = size.w - left - right > 300 ? size.w - left - right : size.w;
    const k = Math.min(w / sheet.w, size.h / sheet.h) * 0.97;
    view = { k, x: (w < size.w ? left : 0) + (w - sheet.w * k) / 2, y: (size.h - sheet.h * k) / 2 };
    whole = { ...view };
  }
  /** The view as it was last fitted: while it's still that, it fits again as panels open and the window is sized. */
  let whole = { k: 0, x: 0, y: 0 };
  const fitted = () => view.k === whole.k && view.x === whole.x && view.y === whole.y;
  $effect(() => {
    void [size.w, size.h, left, right];
    untrack(() => fitted() && fit());
  });
  export function zoom(by: number, at = { x: size.w / 2, y: size.h / 2 }) {
    const k = Math.min(24, Math.max(0.04, view.k * by));
    view = { k, x: at.x - ((at.x - view.x) * k) / view.k, y: at.y - ((at.y - view.y) * k) / view.k };
  }
  function bring(r: Rect) {
    const k = Math.min(3, Math.max(view.k, Math.min(1.4, (size.w * 0.12) / Math.max(r.w, r.h, 1))));
    view = { k, x: (size.w + left - right) / 2 - (r.x + r.w / 2) * k, y: size.h / 2 - (r.y + r.h / 2) * k };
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
    if (shown) fitted() ? views.delete(shown) : views.set(shown, { ...view });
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

  // The overview: the whole sheet, small, and the part of it in sight. There's none while it's all in sight.
  let small = $state<HTMLCanvasElement>();
  const OVER = $derived.by(() => { const k = Math.min(190 / sheet.w, 140 / sheet.h); return { k, w: Math.round(sheet.w * k), h: Math.round(sheet.h * k) }; });
  const seen = $derived.by(() => {
    const [x0, y0] = [Math.max(0, (left - view.x) / view.k), Math.max(0, -view.y / view.k)];
    const [x1, y1] = [Math.min(sheet.w, (size.w - right - view.x) / view.k), Math.min(sheet.h, (size.h - view.y) / view.k)];
    if (sheet.w * view.k <= size.w && sheet.h * view.k <= size.h) return undefined;
    return { x: x0 * OVER.k, y: y0 * OVER.k, w: Math.max(4, (x1 - x0) * OVER.k), h: Math.max(4, (y1 - y0) * OVER.k) };
  });
  $effect(() => {
    void baseK;
    if (!small || drawing) return;
    const c = small.getContext("2d")!;
    c.imageSmoothingQuality = "high";
    c.drawImage(base, 0, 0, small.width, small.height);
  });
  function goTo(ev: PointerEvent) {
    ev.stopPropagation();
    ev.preventDefault();
    const el = ev.currentTarget as HTMLElement;
    if (ev.type === "pointerdown") el.setPointerCapture(ev.pointerId);
    const r = el.getBoundingClientRect();
    view = { ...view, x: (size.w + left - right) / 2 - ((ev.clientX - r.left) / OVER.k) * view.k, y: size.h / 2 - ((ev.clientY - r.top) / OVER.k) * view.k };
  }

  const local = (ev: { clientX: number; clientY: number }): Pt => {
    const r = box.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const toSheet = (q: Pt): Pt => ({ x: (q.x - view.x) / view.k, y: (q.y - view.y) / view.k });
  const square = (a: Pt | undefined, b: Pt, on: boolean): Pt => (!a || !on ? b : Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
  const rect = (a: Pt, b: Pt): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  $effect(() => {
    e.zoom = (view.k * 72) / 96;
  });
  /** Containment joins what's near it: a corner or a line of another length, or else it runs square to the last corner. */
  function join(q: Pt, last: Pt | undefined, shift: boolean, skip = ""): Pt {
    const near = 11 / view.k;
    const others = p.routes.filter((r) => r.sheetId === sheet.id && r.id !== skip);
    const corner = others.flatMap((r) => r.pts).reduce<{ at: Pt; d: number } | undefined>((m, v) => { const d = Math.hypot(v.x - q.x, v.y - q.y); return d < near && d < (m?.d ?? Infinity) ? { at: v, d } : m; }, undefined);
    if (corner) return { ...corner.at };
    const along = !!last && Math.min(Math.abs(q.x - last.x), Math.abs(q.y - last.y)) < 0.14 * Math.max(Math.abs(q.x - last.x), Math.abs(q.y - last.y));
    const s = square(last, q, shift || along);
    const line = others.flatMap((r) => r.pts.slice(1).map((b, i) => nearestOn(s, r.pts[i]!, b).at)).reduce<{ at: Pt; d: number } | undefined>((m, v) => { const d = Math.hypot(v.x - s.x, v.y - s.y); return d < near && d < (m?.d ?? Infinity) ? { at: v, d } : m; }, undefined);
    return line ? line.at : s;
  }
  const inBand = $derived(e.tool === "example" || e.tool === "exclude" || e.tool === "area");

  function down(ev: PointerEvent) {
    const at = local(ev);
    const q = toSheet(at);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (ev.button === 2) return;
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
        e.runKey = e.routeId = "";
      } else if (hit.hit === "run") {
        e.runKey = hit.id!;
        e.routeId = "";
        e.picked = [];
      } else if (hit.hit === "route") {
        e.routeId = hit.id!;
        e.runKey = "";
        e.picked = [];
      } else if (bent) {
        const n = Number(hit.n);
        const pts = bent.pts.map((v) => ({ ...v }));
        // A handle between two corners makes a new one.
        if (hit.hit === "mid") pts.splice(n, 0, q);
        drag = { kind: "vertex", at: q, last: q, moved: false, ...(run ? { run } : { route: route! }), pts, n, key: `route:${newId()}` };
      }
    } else {
      const last = line.at(-1);
      const v = e.tool === "tray" ? join(q, last, ev.shiftKey) : square(last, q, ev.shiftKey);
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
    e.pointer = q;
    mouse = e.tool === "tray" ? join(q, line.at(-1), ev.shiftKey) : line.length ? square(line.at(-1), q, ev.shiftKey) : q;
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
      const { run: r, route: t, pts, n } = drag;
      const from = pts![n! - 1] ?? pts![n! + 1];
      pts![n!] = t ? join(q, from, ev.shiftKey, t.id) : ev.shiftKey ? square(from, q, true) : q;
      const now = pts!.map((v) => ({ ...v }));
      e.edit((p) => {
        if (t) p.routes.find((x) => x.id === t.id)!.pts = now;
        else if (r!.freeId) p.runs.find((x) => x.id === r!.freeId)!.pts = now;
        else p.paths[r!.key] = { from: r!.fromId, to: r!.toId!, pts: now };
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
      e.runKey = e.routeId = "";
    }
    const b = band;
    band = null;
    if (d.kind !== "band" || !b || b.w * view.k < 4 || b.h * view.k < 4) return;
    if (e.tool === "example") onexample(b);
    else if (e.tool === "exclude") e.editSheet(sheet.id, (s) => s.exclude.push(b));
    else if (e.tool === "area") {
      let n = (sheet.areas?.length ?? 0) + 1;
      while (sheet.areas?.some((a) => a.name === `Area ${n}`)) n++;
      e.editSheet(sheet.id, (s) => (s.areas ??= []).push({ id: newId(), name: `Area ${n}`, box: b }));
      e.pick({ sheet: sheet.id });
      onprops();
      say(`Area ${n} drawn: name it in the sheet's properties. Its devices get rings and chains of their own`);
    }
    else e.picked = items.filter((i) => (!e.typeId || i.typeId === e.typeId) && i.x >= b.x && i.x <= b.x + b.w && i.y >= b.y && i.y <= b.y + b.h).map((i) => i.id);
    if (e.tool === "exclude" || e.tool === "area") e.tool = "select";
  }
  export function finish() {
    const pts = line.filter((q, i) => !i || Math.hypot(q.x - line[i - 1]!.x, q.y - line[i - 1]!.y) * view.k > 2);
    line = [];
    if ((e.tool !== "run" && e.tool !== "tray") || pts.length < 2) return;
    const id = newId();
    if (e.tool === "tray") {
      e.edit((p) => p.routes.push({ id, sheetId: sheet.id, kindId: e.kindId, name: `Route ${p.routes.length + 1}`, pts, allowance: 0 }));
      e.routeId = id;
      e.runKey = "";
      e.picked = [];
      return;
    }
    e.edit((p) => p.runs.push({ id, sheetId: sheet.id, cableId: p.cables[0]!.id, name: `Run ${p.runs.length + 1}`, pts, allowance: 0, qty: 1 }));
    e.runKey = `free:${id}`;
    e.routeId = "";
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
  const bar = $derived(sheet.scale ? scaleBar(view.k, sheet.scale.mmPerPt) : undefined);

  let menu = $state.raw<{ x: number; y: number; head: string; items: MenuItem[] } | null>(null);
  /** The right button: what can be done with what's under it. */
  function context(ev: MouseEvent) {
    ev.preventDefault();
    if (e.tool !== "select") {
      if (line.length) line = [];
      else e.tool = "select";
      return;
    }
    const hit = (ev.target as Element).closest<SVGElement>("[data-hit]")?.dataset;
    const show = (head: string, items: MenuItem[]) => (menu = { x: ev.clientX, y: ev.clientY, head, items });
    const props: MenuItem = { label: "Properties", run: onprops, apart: true };
    if (hit?.hit === "item") {
      if (!picked.has(hit.id!)) e.pick({ items: [hit.id!] });
      const on = p.items.filter((i) => e.picked.includes(i.id));
      const t = types.get(on[0]!.typeId)!;
      const waits = on.filter((i) => i.status === "suggested").map((i) => i.id);
      const wired = on.filter((i) => i.status === "adopted" && types.get(i.typeId)?.kind === "device").map((i) => i.id);
      const alike = items.filter((i) => i.typeId === t.id).map((i) => i.id);
      const few = wired.length < 2 ? "Pick two or more: Shift and drag a box round them, or Ctrl and click" : undefined;
      return show(on.length === 1 ? label(on[0]!) : `${on.length} picked`, [
        ...(waits.length ? [{ label: `Adopt ${waits.length === 1 ? "it" : waits.length}`, sub: "A", run: () => e.answer(waits, true, true) }, { label: "Reject", sub: "R", run: () => e.answer(waits, false, true) }] : []),
        { label: "Ring them on one cable", run: () => e.loop(wired, "ring"), ...(few ? { off: few } : {}) },
        { label: "Daisy chain them", run: () => e.loop(wired, "chain"), ...(few ? { off: few } : {}) },
        { label: "Share one radial", run: () => e.loop(wired, "shared"), ...(few ? { off: few } : {}) },
        { label: `Pick every ${t.name || t.code} here`, sub: String(alike.length), apart: true, run: () => e.pick({ items: alike }) },
        { label: "Its type…", run: () => { e.pick({ type: t.id }); onprops(); } },
        props,
        { label: on.length === 1 ? "Delete" : `Delete ${on.length}`, sub: "Del", danger: true, run: () => e.removeItems(e.picked) },
      ]);
    }
    if (hit?.hit === "run") {
      const r = runs.find((r) => r.key === hit.id)!;
      e.pick({ run: r.key });
      const on = e.runs.runs.filter((x) => r.loopId && x.loopId === r.loopId && x.itemId).map((x) => x.itemId!);
      return show(r.loop ?? `${r.from}${r.to ? ` to ${r.to}` : ""}`, [
        ...(r.loopId ? [{ label: `Pick the ${on.length} on it`, run: () => e.pick({ items: on }) }] : []),
        ...(r.drawn && !r.freeId ? [{ label: "Undo its bends", run: () => e.edit((p) => delete p.paths[r.key]) }] : []),
        ...(r.freeId ? [{ label: "Delete", sub: "Del", danger: true, run: () => { e.edit((p) => (p.runs = p.runs.filter((x) => x.id !== r.freeId))); e.runKey = ""; } }] : []),
        props,
      ]);
    }
    if (hit?.hit === "route") {
      e.pick({ route: hit.id! });
      return show(route?.name || "Containment", [{ label: "Delete", sub: "Del", danger: true, run: () => e.edit((p) => (p.routes = p.routes.filter((x) => x.id !== hit.id))) }, props]);
    }
    const here = e.type;
    const at = toSheet(local(ev));
    const inside = (sheet.areas ?? []).filter((a) => within(a.box, at));
    show("", [
      { label: "Fit the sheet", sub: "F", run: fit },
      ...(here ? [{ label: `Place a ${here.name || here.code} here`, run: () => e.place(here.id, at.x, at.y) }] : []),
      { label: "Set scale", sub: "C", apart: true, run: () => (e.tool = "scale") },
      { label: "Measure", sub: "M", run: () => (e.tool = "measure") },
      { label: "Draw containment", sub: "T", run: () => (e.tool = "tray") },
      { label: "Draw a run", sub: "L", run: () => (e.tool = "run") },
      { label: "Draw an area, to split the cabling", run: () => (e.tool = "area") },
      ...inside.map((a) => ({ label: `Remove the area ${a.name}`, danger: true, run: () => e.editSheet(sheet.id, (s) => (s.areas = s.areas!.filter((x) => x.id !== a.id))) })),
      { label: "Sheet properties", apart: true, run: () => { e.pick(); onprops(); } },
    ]);
  }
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
  onpointerleave={() => (e.pointer = null)}
  ondblclick={() => finish()}
  onauxclick={(ev) => ev.preventDefault()}
  oncontextmenu={context}
>
  <canvas bind:this={base} class="sheet" style:transform="translate({view.x}px, {view.y}px) scale({view.k / baseK})" style:visibility={drawing ? "hidden" : "visible"}></canvas>
  {#if detail}<div class="detail" style:transform="translate({view.x + detail.x * view.k}px, {view.y + detail.y * view.k}px) scale({view.k / detail.k})" use:put={detail.c}></div>{/if}
  <div class="paper" style:transform="translate({view.x}px, {view.y}px)" style:width="{sheet.w * view.k}px" style:height="{sheet.h * view.k}px"></div>
  {#if drawing}<div class="loading">Drawing the sheet…</div>{/if}
  <svg width={size.w} height={size.h}>
    <g transform="translate({view.x} {view.y}) scale({view.k})">
      {#each sheet.exclude as z, n (n)}<rect class="zone" x={z.x} y={z.y} width={z.w} height={z.h} />{/each}
      {#each sheet.areas ?? [] as a (a.id)}
        <rect class="area" x={a.box.x} y={a.box.y} width={a.box.w} height={a.box.h} />
        <text class="aname" x={a.box.x + 6 * px} y={a.box.y + 16 * px} font-size={13 * px}>{a.name}</text>
      {/each}
      {#each routes as r (r.id)}
        <path d={path(r.pts)} stroke={kinds.get(r.kindId)?.colour ?? "#5f6b76"} class="route" class:on={r.id === e.routeId} />
        <path d={path(r.pts)} class="hit wide" data-hit="route" data-id={r.id}><title>{r.name}, {kinds.get(r.kindId)?.name}</title></path>
      {/each}
      {#each runs as r (r.key)}
        {@const n = r.loopId ? (loopNo.get(r.loopId) ?? 0) : 0}
        {@const c = shade(cables.get(r.cableId)?.colour ?? "#555555", n)}
        {@const o = (apart.get(r.cableId) ?? 0) * 2.5 * px}
        <g transform="translate({o} {o})">
          <path d={path(r.pts)} stroke={c} stroke-dasharray={DASHES[n % DASHES.length] || undefined} class="run" class:on={r.key === e.runKey} class:with={!!run?.loopId && r.loopId === run.loopId} />
          <path d={path(r.pts)} class="hit" data-hit="run" data-id={r.key}>{#if r.loop}<title>{r.loop}</title>{/if}</path>
        </g>
      {/each}
      {#each items as i (i.id)}
        {@const t = types.get(i.typeId)!}
        <g data-hit="item" data-id={i.id} class="item" class:wait={i.status === "suggested"} class:dim={!!e.typeId && i.typeId !== e.typeId && !picked.has(i.id)}>
          <title>{label(i)}{corrected(i) ? `, drawn as ${i.printed}` : ""}{i.score ? `, ${Math.round(i.score * 100)}% alike` : ""}</title>
          {#if i.added}
            <path d="M{i.x} {i.y - 8}l8 8l-8 8l-8 -8Z" fill={t.colour} fill-opacity="0.75" stroke={t.colour} />
          {:else}
            <rect x={i.x - i.w / 2 - 2} y={i.y - i.h / 2 - 2} width={i.w + 4} height={i.h + 4} fill={t.colour} stroke={t.colour} />
          {/if}
          {#if e.doubts.has(i.id)}<circle cx={i.x + i.w / 2 + 2} cy={i.y - i.h / 2 - 2} r={4.5 * px} class="flag" />{/if}
          {#if picked.has(i.id)}<rect class="picked" x={i.x - i.w / 2 - 5 * px - 2} y={i.y - i.h / 2 - 5 * px - 2} width={i.w + 10 * px + 4} height={i.h + 10 * px + 4} />{/if}
          {#if view.k > 0.55 && (i.added || i.autoTag || i.printed !== undefined || picked.has(i.id))}<text x={i.x + i.w / 2 + 6 * px + 2} y={i.y + 4 * px} font-size={11 * px} fill={t.colour}>{label(i)}</text>{/if}
        </g>
      {/each}
      {#if bent && e.tool === "select"}
        {#each bent.pts as q, n (n)}
          {#if n}
            {@const o = bent.pts[n - 1]!}
            <circle class="mid" data-hit="mid" data-n={n} cx={(o.x + q.x) / 2} cy={(o.y + q.y) / 2} r={4 * px} />
          {/if}
          {#if bent.ends || (n && n < bent.pts.length - 1)}<rect class="corner" data-hit="corner" data-n={n} x={q.x - 5 * px} y={q.y - 5 * px} width={10 * px} height={10 * px} />{/if}
        {/each}
      {/if}
      {#if e.tool === "tray" && mouse}<circle class="snap" cx={mouse.x} cy={mouse.y} r={4 * px} />{/if}
      {#if line.length && mouse}<path class="draft" class:tray={e.tool === "tray"} d={path([...line, mouse])} />{/if}
      {#if band}<rect class="band" x={band.x} y={band.y} width={band.w} height={band.h} />{/if}
    </g>
  </svg>
  <button class="scale" class:unset={!sheet.scale} style:left="{left + 14}px" style:bottom="{raise + 10}px" title={sheet.scale ? "This sheet's scale. Click to see or change it" : "Nothing on this sheet can be measured until its scale is set"} onpointerdown={(ev) => ev.stopPropagation()} onclick={() => { if (sheet.scale) { e.pick(); onprops(); } else e.tool = "scale"; }}>
    {#if bar}<span class="bar" style:width="{bar.px}px" data-m={bar.m}><i></i><i></i><i></i><i></i></span><b>{bar.m} m</b>{/if}<span class:warn={sheet.scale?.source !== "measured"}>{scaleWords(sheet)}</span>
  </button>
  {#if looks.overview && !drawing && seen}
    <div class="over" style:right="{right + 10}px" style:bottom="{raise + 10}px" style:width="{OVER.w}px" style:height="{OVER.h}px" title="The whole sheet. Press on it to go there" role="presentation" onpointerdown={goTo} onpointermove={(ev) => ev.buttons & 1 && goTo(ev)}>
      <canvas bind:this={small} width={OVER.w * 2} height={OVER.h * 2}></canvas>
      <i style:left="{seen.x}px" style:top="{seen.y}px" style:width="{seen.w}px" style:height="{seen.h}px"></i>
    </div>
  {/if}
  {#if real && mouse}<div class="length" style:left="{mouse.x * view.k + view.x + 14}px" style:top="{mouse.y * view.k + view.y + 14}px">{real}</div>{/if}
</div>
{#if menu}<Menu {...menu} onclose={() => (menu = null)} />{/if}

<style>
  .viewer { position: relative; isolation: isolate; overflow: hidden; height: 100%; background: var(--desk); touch-action: none; cursor: default; user-select: none; }
  .viewer.cross { cursor: var(--draw-cursor), crosshair; }
  .viewer.panning { cursor: grabbing; }
  .sheet, .detail { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  .sheet { box-shadow: 0 0 30px var(--shadow); }
  .paper { position: absolute; left: 0; top: 0; background: var(--paper, #fff); mix-blend-mode: multiply; pointer-events: none; }
  .over { position: absolute; z-index: 5; box-sizing: content-box; overflow: hidden; background: #fff; border: 1px solid var(--line-strong); border-radius: 4px; box-shadow: 0 2px 8px var(--shadow); cursor: pointer; }
  .over canvas { display: block; width: 100%; height: 100%; }
  .over i { position: absolute; border: 2px solid #1e6ee6; background: #1e6ee622; }
  svg { position: absolute; inset: 0; }
  svg * { vector-effect: non-scaling-stroke; }
  .loading { position: absolute; left: 50%; top: 45%; transform: translateX(-50%); color: var(--text-2); }
  .zone { fill: #808a94; fill-opacity: 0.16; stroke: #808a94; stroke-dasharray: 6 4; pointer-events: none; }
  /* Areas are the estimator's own marking, in a highlighter yellow that no cable or device has. */
  .area { fill: #fcc419; fill-opacity: 0.05; stroke: #e8a200; stroke-width: 2; stroke-dasharray: 14 6; pointer-events: none; }
  .aname { fill: #8a5a00; font-weight: 700; paint-order: stroke; stroke: #fff; stroke-width: 4px; pointer-events: none; }
  .route { fill: none; stroke-width: 9; opacity: 0.38; pointer-events: none; stroke-linejoin: round; }
  .route.on { opacity: 0.75; }
  .hit.wide { stroke-width: 14; }
  .draft.tray { stroke-width: 9; opacity: 0.45; }
  .snap { fill: #1e6ee6; stroke: #fff; pointer-events: none; }
  .run { fill: none; stroke-width: 1.6; opacity: 0.75; pointer-events: none; }
  .run.with { stroke-width: 3; opacity: 1; }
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
  .scale { position: absolute; z-index: 5; display: flex; align-items: center; gap: 7px; padding: 4px 9px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 5px; box-shadow: 0 2px 8px var(--shadow); font-size: 12px; font-variant-numeric: tabular-nums; }
  .scale.unset { border-color: var(--warn); }
  .scale .warn { color: var(--warn); }
  .scale .bar { display: flex; height: 7px; border: 1px solid var(--text); background: var(--field); box-sizing: content-box; }
  .scale .bar i { flex: 1; }
  .scale .bar i:nth-child(odd) { background: var(--text); }
  .length { position: absolute; padding: 2px 7px; border-radius: 4px; background: #222633; color: #fff; font-size: 12.5px; pointer-events: none; font-variant-numeric: tabular-nums; }
</style>
