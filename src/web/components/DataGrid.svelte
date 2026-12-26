<script lang="ts" module>
  export interface GCell {
    text: string;
    /** It can be typed over. */
    edit?: boolean;
    /** What its editor starts with, where its words aren't its value. */
    value?: string;
    /** What it's sorted by, where that isn't its words. */
    by?: number;
    grey?: boolean;
    strong?: boolean;
    /** Something missing: amber. */
    warn?: boolean;
    swatch?: string;
    title?: string;
    /** Kept as it is but not right, as Ferrule's: what's wrong, and what's meant, to *Use it*. */
    wrong?: { says: string; meant?: string; meantWord?: string };
    /** An IO type's badge in its colour: AI, DI, DO, AO. */
    badge?: string;
    /** A chip in place of its words: *Network*, or *Not drawn* dashed. */
    chip?: { text: string; dashed?: boolean; title?: string };
  }
  export interface GRow {
    id: string;
    cells: Record<string, GCell>;
    /** Check's mark at its end: a count of what's said of it, or a dot. */
    mark?: { level: "stop" | "warn"; title: string; n?: number };
    /** It can be deleted. */
    del?: boolean;
  }
  export interface GGroup {
    key: string;
    head?: { label: string; sub?: string; swatch?: string; right?: string; warn?: boolean };
    rows: GRow[];
    /** The empty row at its foot: its words, and the columns it can be started in. */
    empty?: { hint: string; cols: string[] };
  }
  export interface GCol {
    key: string;
    label: string;
    w: number;
    num?: boolean;
    title?: string;
    /** Filled down, it counts up: VAV-01-001, -002, -003. */
    series?: boolean;
    /** A drop-down column: each cell it can be set in shows its ▾. */
    drop?: boolean;
  }
  export interface GSet {
    row: GRow;
    col: string;
    value: string;
  }
</script>

<script lang="ts">
  /**
   * The grid, after Ferrule's: cells under named heads, grouped under headings that fold, with an empty row at a group's
   * foot to add to it. Click or arrows pick a cell; Shift or a drag a range, Ctrl another; a row's number the row. Enter,
   * F2, a double click or typing edits; what's set with several of a column picked goes to them all. Ctrl+C and Ctrl+V
   * are a spreadsheet's. A click on a column's head sorts by it. What each cell says and does is its owner's.
   */
  import { tick, untrack, type Snippet } from "svelte";
  import { keepIn, popAt, portal } from "../popat";
  import { places, say } from "../ui.svelte";

  let {
    groups, cols, label, store, folded = false, choices, oncells, onempty, ondelete, onpick, ongo, onhead, onuse, go = "", replace = "", selected, tools, count = "", markHead = "",
  }: {
    groups: GGroup[];
    cols: GCol[];
    label: string;
    store: string;
    /** Its groups are folded until they're opened. */
    folded?: boolean;
    choices?: (row: GRow | undefined, col: string) => string[] | undefined;
    /** Everything set at once, to undo as one: a cell, a range filled, a paste. */
    oncells?: (set: GSet[]) => void;
    /** The empty row filled in: the new row's id, to pick. */
    onempty?: (group: GGroup, values: Record<string, string>) => string | void;
    ondelete?: (rows: GRow[]) => void;
    onpick?: (rows: GRow[], group: GGroup | undefined) => void;
    /** A row's ↗, and what it does. */
    ongo?: (row: GRow) => void;
    onhead?: (group: GGroup) => void;
    /** A wrong cell's *Use it*: what was meant, put in its place. */
    onuse?: (row: GRow, col: string, meant: string) => void;
    go?: string;
    /** The column that what's found can be replaced in. */
    replace?: string;
    /** What's picked elsewhere (on the drawing), to be picked here too. */
    selected?: string[];
    tools?: Snippet;
    count?: string;
    /** The heading over Check's marks. */
    markHead?: string;
  } = $props();

  type Line = { kind: "head"; g: GGroup } | { kind: "row"; g: GGroup; r: GRow; i: number; n: number } | { kind: "empty"; g: GGroup; i: number };
  const KEY = $derived(`grid.${store}`);
  const heads = $derived(groups.filter((g) => g.head).map((g) => g.key));
  /** A group on its own has nothing to be found among, so it starts open. */
  const start = $derived(folded && heads.length > 1);
  // Folded by hand, the other way from how they start.
  let turned = $state.raw<Set<string>>(new Set());
  $effect(() => {
    turned = new Set((places.get(KEY) as unknown as { turned?: string[] })?.turned ?? []);
  });
  function turn(next: Set<string>) {
    turned = next;
    places.set(KEY, { turned: [...next] } as never);
  }
  const isFolded = (key: string) => !find.trim() && start !== turned.has(key);
  function fold(key: string) {
    const next = new Set(turned);
    if (!next.delete(key)) next.add(key);
    turn(next);
  }
  let find = $state("");
  let sort = $state<{ col: string; down: boolean } | null>(null);
  const byOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const shown = $derived.by((): GGroup[] => {
    const t = find.trim().toLowerCase();
    const s = sort;
    return groups
      .map((g) => {
        let rows = g.rows;
        if (t && !g.head?.label.toLowerCase().includes(t)) rows = rows.filter((r) => cols.some((c) => r.cells[c.key]?.text.toLowerCase().includes(t)));
        if (s)
          rows = [...rows].sort((a, b) => {
            const [x, y] = [a.cells[s.col], b.cells[s.col]];
            const d = x?.by !== undefined || y?.by !== undefined ? (x?.by ?? -Infinity) - (y?.by ?? -Infinity) : byOrder.compare(x?.text ?? "", y?.text ?? "");
            return s.down ? -d : d;
          });
        return { ...g, rows };
      })
      .filter((g) => !t || g.rows.length);
  });
  const lines = $derived.by(() => {
    const out: Line[] = [];
    let i = 0;
    let n = 0;
    for (const g of shown) {
      if (g.head) out.push({ kind: "head", g });
      if (g.head && isFolded(g.key)) {
        n += g.rows.length;
        continue;
      }
      for (const r of g.rows) out.push({ kind: "row", g, r, i: i++, n: ++n });
      if (g.empty && !find.trim()) out.push({ kind: "empty", g, i: i++ });
    }
    return out;
  });
  const nav = $derived(lines.filter((l): l is Exclude<Line, { kind: "head" }> => l.kind !== "head"));
  const allFolded = $derived(heads.length > 0 && heads.every(isFolded));

  // Wider than its columns, it fills its box; narrower, it scrolls.
  let boxW = $state(0);
  const total = $derived(cols.reduce((a, c) => a + c.w, 0));
  const EDGE = 44;
  const markW = $derived(markHead ? 48 : 26);
  const scale = $derived(boxW > 0 ? Math.max(1, (boxW - EDGE - markW) / total) : 1);
  const widthOf = (c: GCol) => Math.floor(c.w * scale);
  const tableW = $derived(cols.reduce((a, c) => a + widthOf(c), EDGE + markW));

  type Range = { i0: number; i1: number; c0: number; c1: number };
  let at = $state.raw<{ i: number; c: number } | null>(null);
  let anchor = $state.raw<{ i: number; c: number } | null>(null);
  let more = $state.raw<Range[]>([]);
  const range = $derived.by((): Range | null => {
    if (!at) return null;
    const b = anchor ?? at;
    return { i0: Math.min(at.i, b.i), i1: Math.max(at.i, b.i), c0: Math.min(at.c, b.c), c1: Math.max(at.c, b.c) };
  });
  const ranges = $derived(range ? [...more, range] : more);
  const inRange = (i: number, c: number) => ranges.some((r) => i >= r.i0 && i <= r.i1 && c >= r.c0 && c <= r.c1);
  let box: HTMLDivElement;
  let dragging = false;
  let edit = $state<{ i: number; c: number; value: string; hi: number; typed: boolean } | null>(null);
  let input = $state<HTMLInputElement>();

  const cellOf = (l: Line | undefined, c: number): GCell | undefined => (l?.kind === "row" ? l.r.cells[cols[c]!.key] : undefined);
  const canEdit = (l: Line | undefined, c: number) => (l?.kind === "row" ? !!oncells && !!cellOf(l, c)?.edit : l?.kind === "empty" ? !!onempty && l.g.empty!.cols.includes(cols[c]!.key) : false);
  const pickedRows = (): Extract<Line, { kind: "row" }>[] => nav.filter((l, i): l is Extract<Line, { kind: "row" }> => l.kind === "row" && ranges.some((r) => i >= r.i0 && i <= r.i1));
  // Whole rows, as a press on their numbers picks them.
  const whole = $derived(ranges.length > 0 && ranges.every((r) => r.c0 === 0 && r.c1 === cols.length - 1));

  let told = "";
  function tell() {
    const l = pickedRows();
    told = l.map((x) => x.r.id).join("\n");
    onpick?.(l.map((x) => x.r), at ? nav[at.i]?.g : undefined);
  }
  function pick(i: number, c: number, extend = false, add = false) {
    if (add && range) more = [...more, range];
    else if (!extend) more = [];
    anchor = extend ? (anchor ?? at ?? { i, c }) : null;
    at = { i: Math.max(0, Math.min(nav.length - 1, i)), c: Math.max(0, Math.min(cols.length - 1, c)) };
    void tick().then(inView);
    if (!dragging) tell();
  }
  function pickRow(i: number, extend: boolean, add: boolean) {
    if (add && range) more = [...more, range];
    else if (!extend) more = [];
    anchor = { i: extend ? (anchor ?? at ?? { i }).i : i, c: 0 };
    at = { i, c: cols.length - 1 };
    tell();
    box.focus({ preventScroll: true });
  }
  function inView() {
    const cell = box?.querySelector<HTMLElement>(".cell.at");
    if (!cell || whole) return;
    const [b, c] = [box.getBoundingClientRect(), cell.getBoundingClientRect()];
    const head = box.querySelector("thead")!.getBoundingClientRect().height;
    if (c.top < b.top + head) box.scrollTop -= b.top + head - c.top;
    else if (c.bottom > b.top + box.clientHeight) box.scrollTop += c.bottom - b.top - box.clientHeight;
    if (c.left < b.left + EDGE) box.scrollLeft -= b.left + EDGE - c.left;
    else if (c.right > b.left + box.clientWidth) box.scrollLeft += c.right - b.left - box.clientWidth;
  }
  // Picked on the drawing: picked here, whole rows, the first brought into view.
  const wanted = $derived((selected ?? []).join("\n"));
  $effect(() => {
    const w = wanted;
    if (selected === undefined || w === told) return;
    untrack(() => void follow(w.split("\n").filter(Boolean)));
  });
  async function follow(ids: string[]) {
    told = ids.join("\n");
    const want = new Set(ids);
    const g = groups.find((g) => g.rows.some((r) => want.has(r.id)));
    if (g?.head && isFolded(g.key)) {
      fold(g.key);
      await tick();
    }
    const rs: Range[] = [];
    nav.forEach((l, i) => {
      if (l.kind !== "row" || !want.has(l.r.id)) return;
      const last = rs.at(-1);
      if (last && last.i1 === i - 1) last.i1 = i;
      else rs.push({ i0: i, i1: i, c0: 0, c1: cols.length - 1 });
    });
    const end = rs.pop();
    more = rs;
    anchor = end ? { i: end.i0, c: 0 } : null;
    at = end ? { i: end.i1, c: cols.length - 1 } : null;
    await tick();
    box?.querySelector<HTMLElement>("tr.lit")?.scrollIntoView({ block: "nearest" });
  }
  // What's picked stays on its rows as they move, are sorted or folded.
  const lineId = (l: Line) => (l.kind === "row" ? `r:${l.r.id}` : `e:${l.g.key}`);
  let was: string[] = [];
  $effect.pre(() => {
    const ids = nav.map(lineId);
    untrack(() => {
      const old = was;
      was = ids;
      if (!at || (old.length === ids.length && old.every((x, k) => x === ids[k]))) return;
      const index = new Map(ids.map((x, i) => [x, i]));
      const to = (i: number) => index.get(old[i] ?? "\0") ?? -1;
      if (edit) edit = to(edit.i) < 0 ? null : { ...edit, i: to(edit.i) };
      const i = to(at.i);
      const a = anchor ? to(anchor.i) : 0;
      if (i < 0 || a < 0) {
        at = anchor = null;
        more = [];
        return;
      }
      at = { ...at, i };
      if (anchor) anchor = { ...anchor, i: a };
      more = more.flatMap((r) => (to(r.i0) < 0 || to(r.i1) < 0 ? [] : [{ ...r, i0: Math.min(to(r.i0), to(r.i1)), i1: Math.max(to(r.i0), to(r.i1)) }]));
    });
  });

  const drop = $derived.by((): string[] => {
    if (!edit || !choices) return [];
    const l = nav[edit.i];
    const all = l ? choices(l.kind === "row" ? l.r : undefined, cols[edit.c]!.key) : undefined;
    const t = edit.typed ? edit.value.trim().toLowerCase() : "";
    return (all ?? []).filter((o) => o.toLowerCase().includes(t));
  });
  async function startEdit(first?: string) {
    if (!at) return;
    const l = nav[at.i];
    if (!canEdit(l, at.c)) return;
    const cell = cellOf(l, at.c);
    edit = { i: at.i, c: at.c, value: first ?? cell?.value ?? cell?.text ?? "", hi: -1, typed: first !== undefined };
    await tick();
    input?.focus({ preventScroll: true });
    if (first === undefined) input?.select();
  }
  /** Taken as it's committed, before anything below moves: a value that's one of a list has to be on it. */
  function commit(value: string, dc = 0, di = 0) {
    if (!edit) return;
    const e = edit;
    edit = null;
    const l = nav[e.i];
    const col = cols[e.c]!.key;
    if (l?.kind === "row") {
      const cell = l.r.cells[col];
      const alike = more.length || anchor ? pickedRows().filter((x) => x.r.cells[col]?.edit && ranges.some((r) => x.i >= r.i0 && x.i <= r.i1 && e.c >= r.c0 && e.c <= r.c1)) : [];
      const rows = alike.length > 1 ? alike : [l];
      if (e.typed || value !== e.value) if (rows.length > 1 || value.trim() !== (cell?.value ?? cell?.text ?? "")) oncells?.(rows.map((x) => ({ row: x.r, col, value: value.trim() })));
      if (dc || di) pick(e.i + di, e.c + dc);
    } else if (l?.kind === "empty" && value.trim()) void again(onempty?.(l.g, { [col]: value.trim() }), e.c + dc);
    void tick().then(() => box?.focus({ preventScroll: true }));
  }
  async function again(id: string | void, c: number) {
    if (!id) return;
    await tick();
    const i = nav.findIndex((l) => l.kind === "row" && l.r.id === id);
    if (i >= 0) pick(i, c);
  }
  function editKey(ev: KeyboardEvent) {
    if (!edit) return;
    ev.stopPropagation();
    const chosen = edit.hi >= 0 ? drop[edit.hi]! : edit.value;
    if ((ev.key === "ArrowDown" || ev.key === "ArrowUp") && drop.length) {
      ev.preventDefault();
      edit.hi = (edit.hi + (ev.key === "ArrowDown" ? 1 : edit.hi < 0 ? 0 : -1) + drop.length) % drop.length;
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      commit(chosen, 0, more.length || anchor ? 0 : ev.shiftKey ? -1 : 1);
    } else if (ev.key === "Tab") {
      ev.preventDefault();
      commit(chosen, ev.shiftKey ? -1 : 1);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      edit = null;
      box.focus({ preventScroll: true });
    }
  }
  function key(ev: KeyboardEvent) {
    if (ev.target !== box || edit) return;
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && ev.key.toLowerCase() === "a") {
      ev.preventDefault();
      return pickAll();
    }
    if (ctrl && ev.key.toLowerCase() === "d" && range) {
      ev.preventDefault();
      ev.stopPropagation();
      return fillDown();
    }
    if (ctrl || ev.altKey || !nav.length) return;
    const h = at ?? { i: -1, c: 0 };
    const go: Record<string, [number, number]> = { ArrowDown: [h.i + 1, h.c], ArrowUp: [h.i - 1, h.c], ArrowRight: [h.i, h.c + 1], ArrowLeft: [h.i, h.c - 1], Home: [h.i, 0], End: [h.i, cols.length - 1], PageDown: [h.i + 15, h.c], PageUp: [h.i - 15, h.c] };
    const to = go[ev.key] ?? (ev.key === "Tab" && at ? [h.i, h.c + (ev.shiftKey ? -1 : 1)] : undefined);
    if (to) {
      ev.preventDefault();
      ev.stopPropagation();
      pick(to[0]!, to[1]!, ev.shiftKey && ev.key !== "Tab");
    } else if (ev.key === "Enter" || ev.key === "F2") {
      ev.preventDefault();
      void startEdit();
    } else if (ev.key === "Delete" || ev.key === "Backspace") {
      ev.preventDefault();
      ev.stopPropagation();
      clear();
    } else if (ev.key === "Escape" && (anchor || more.length)) {
      ev.stopPropagation();
      anchor = null;
      more = [];
      tell();
    } else if (at && ev.key.length === 1 && canEdit(nav[at.i], at.c)) {
      ev.preventDefault();
      ev.stopPropagation();
      void startEdit(ev.key);
    }
  }
  /** Every row shown, whole, to change together. */
  function pickAll() {
    if (!nav.length) return;
    more = [];
    anchor = { i: 0, c: 0 };
    at = { i: nav.length - 1, c: cols.length - 1 };
    tell();
    box.focus({ preventScroll: true });
  }
  /** The top picked cell of each column goes to those under it, as a spreadsheet's Ctrl+D; a numbered one counts up. */
  function fillDown() {
    const rows = pickedRows();
    if (rows.length < 2) return say("Pick the cell to copy and those under it, then Ctrl+D fills down");
    const set: GSet[] = [];
    cols.forEach((c, k) => {
      const mine = rows.filter((x) => inRange(x.i, k));
      const top = mine[0]?.r.cells[c.key];
      if (!top?.edit) return;
      const v = top.value ?? top.text;
      const m = c.series ? /^(.*?)(\d+)$/.exec(v) : null;
      mine.slice(1).forEach((x, n) => x.r.cells[c.key]?.edit && set.push({ row: x.r, col: c.key, value: m ? m[1] + String(Number(m[2]) + n + 1).padStart(m[2]!.length, "0") : v }));
    });
    if (set.length) oncells?.(set);
  }
  let withText = $state("");
  const swaps = $derived.by((): GSet[] => {
    const t = find.trim();
    if (!t || !replace) return [];
    const re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    return shown.flatMap((g) => g.rows.flatMap((row) => { const c = row.cells[replace]; const was = c?.value ?? c?.text ?? ""; const v = c?.edit ? was.replace(re, () => withText.trim()) : ""; return v && v !== was ? [{ row, col: replace, value: v }] : []; }));
  });
  /** Whole rows are deleted, where they can be; cells are emptied. */
  function clear() {
    const rows = pickedRows();
    if (whole && ondelete) {
      const gone = rows.filter((x) => x.r.del).map((x) => x.r);
      if (gone.length) ondelete(gone);
      else say("Those come from the takeoff: change them there");
      return;
    }
    const set = rows.flatMap((x) => cols.flatMap((c, k) => (x.r.cells[c.key]?.edit && inRange(x.i, k) ? [{ row: x.r, col: c.key, value: "" }] : [])));
    if (set.length) oncells?.(set);
  }
  function down(ev: PointerEvent, i: number, c: number) {
    if (ev.button) return;
    if (edit) {
      if (edit.i === i && edit.c === c) return;
      commit(edit.value);
    }
    dragging = true;
    pick(i, c, ev.shiftKey, ev.ctrlKey || ev.metaKey);
    box.focus({ preventScroll: true });
  }
  function over(i: number, c: number) {
    if (!dragging || edit) return;
    anchor ??= at;
    at = { i, c };
  }
  $effect(() => {
    const here = () => !edit && document.activeElement === box;
    const copy = (ev: ClipboardEvent) => {
      if (!here()) return;
      const rows = pickedRows();
      if (!rows.length) return;
      const cs = cols.filter((_, k) => ranges.some((r) => k >= r.c0 && k <= r.c1));
      ev.clipboardData?.setData("text/plain", rows.map((x) => cs.map((c) => (x.r.cells[c.key]?.value ?? x.r.cells[c.key]?.text ?? "").replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n"));
      ev.preventDefault();
      say(`${rows.length} ${rows.length === 1 ? "row" : "rows"} copied: paste them here or in a spreadsheet`);
    };
    const paste = (ev: ClipboardEvent) => {
      if (!here() || !at) return;
      const text = ev.clipboardData?.getData("text/plain").replace(/\r/g, "").replace(/\n$/, "") ?? "";
      if (!text) return;
      ev.preventDefault();
      const block = text.split("\n").map((l) => l.split("\t"));
      const [i0, c0] = [range!.i0, range!.c0];
      const set: GSet[] = [];
      let left = 0;
      const put = (l: Line | undefined, cells: string[], from: number) => {
        if (l?.kind === "row") cells.forEach((v, k) => (l.r.cells[cols[from + k]?.key ?? ""]?.edit ? set.push({ row: l.r, col: cols[from + k]!.key, value: v.trim() }) : left++));
      };
      // One value goes to everything picked, as in a spreadsheet.
      if (block.length === 1 && block[0]!.length === 1) for (const x of pickedRows()) cols.forEach((_, k) => inRange(x.i, k) && put(x, block[0]!, k));
      else {
        const rows = nav.slice(i0);
        block.forEach((cells, n) => {
          const l = rows[n];
          if (l?.kind === "row" && l.g === nav[i0]!.g) put(l, cells, c0);
          else {
            const g = nav[i0]!.g;
            const values = Object.fromEntries(cells.map((v, k) => [cols[c0 + k]?.key ?? "", v.trim()]).filter(([k, v]) => g.empty?.cols.includes(k!) && v));
            if (Object.keys(values).length && onempty) onempty(g, values);
            else left++;
          }
        });
      }
      if (set.length) oncells?.(set);
      if (left) say(`${left} of what was pasted had nowhere to go: those cells are worked out`);
    };
    const up = () => {
      if (dragging) {
        dragging = false;
        tell();
      }
    };
    document.addEventListener("copy", copy);
    document.addEventListener("paste", paste);
    window.addEventListener("pointerup", up);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("paste", paste);
      window.removeEventListener("pointerup", up);
    };
  });
  // A wrong value's flag, under its cell while it's picked: what's wrong, and what's meant to use.
  const flag = $derived.by(() => {
    if (!at || edit || whole || ranges.length !== 1 || range!.i0 !== range!.i1 || range!.c0 !== range!.c1) return null;
    const l = nav[at.i];
    const col = cols[at.c]!.key;
    const w = l?.kind === "row" ? l.r.cells[col]?.wrong : undefined;
    return w && l?.kind === "row" ? { row: l.r, col, w } : null;
  });
  let flagAt = $state("display: none");
  $effect(() => {
    if (!flag) return void (flagAt = "display: none");
    void tick().then(placeFlag);
  });
  function placeFlag() {
    const td = box?.querySelector<HTMLElement>(".cell.at");
    const b = box?.getBoundingClientRect();
    const r = td?.getBoundingClientRect();
    flagAt = td && b && r && r.bottom > b.top && r.top < b.bottom ? popAt(td, 160) : "display: none";
  }
  const sums = $derived.by(() => {
    if (!range || ranges.length === 1 && range.i0 === range.i1) return "";
    const c = range.c0;
    if (range.c0 !== range.c1 || !cols[c]?.num) return "";
    const v = nav.flatMap((l, i) => (l.kind === "row" && inRange(i, c) ? [l.r.cells[cols[c]!.key]?.by ?? NaN] : [])).filter(Number.isFinite);
    return v.length > 1 ? `Sum ${v.reduce((a, b) => a + b, 0).toLocaleString("en-GB", { maximumFractionDigits: 2 })}` : "";
  });
</script>

<div class="dgrid">
  <div class="tools">
    {@render tools?.()}
    <span class="grow"></span>
    {#if oncells}
      <button class="small" disabled={!nav.length} title="Pick every row shown, to change them together (Ctrl+A)" onclick={pickAll}>Pick all</button>
      <button class="small" disabled={ranges.every((r) => r.i0 === r.i1)} title="The top picked cell of each column down the rest picked; a tag counts up (Ctrl+D)" onclick={() => (fillDown(), box.focus({ preventScroll: true }))}>Fill down</button>
    {/if}
    {#if heads.length > 1}<button class="small" onclick={() => turn(allFolded === start ? new Set(heads) : new Set())}>{allFolded ? "Expand all" : "Collapse all"}</button>{/if}
    <input type="search" class="find" placeholder="Find…" aria-label="Find in {label}" bind:value={find} />
    {#if replace && find.trim()}
      <input class="find" style="width: 120px" placeholder="Replace with…" aria-label="Replace with" bind:value={withText} />
      <button class="small" disabled={!withText.trim() || !swaps.length} title="In the {cols.find((c) => c.key === replace)?.label.toLowerCase()} of each row found" onclick={() => { oncells?.(swaps); find = withText.trim(); withText = ""; }}>Replace{withText.trim() && swaps.length ? ` ${swaps.length}` : ""}</button>
    {/if}
  </div>
  <div class="scroll" bind:this={box} bind:clientWidth={boxW} tabindex="0" role="grid" aria-label={label} aria-rowcount={nav.length} onkeydown={key} onscroll={() => flag && placeFlag()}>
    <table style:width="{tableW}px">
      <colgroup><col style:width="{EDGE}px" />{#each cols as c (c.key)}<col style:width="{widthOf(c)}px" />{/each}<col style:width="{markW}px" /></colgroup>
      <thead>
        <tr>
          <th></th>
          {#each cols as c (c.key)}<th class:num={c.num} title={c.title ?? "Sort by this"} aria-sort={sort?.col === c.key ? (sort.down ? "descending" : "ascending") : undefined}><button onclick={() => (sort = sort?.col !== c.key ? { col: c.key, down: false } : sort.down ? null : { col: c.key, down: true })}>{c.label}{sort?.col === c.key ? (sort.down ? " ▾" : " ▴") : ""}</button></th>{/each}
          <th class="mh" title={markHead ? "What Check says of it" : undefined}>{markHead}</th>
        </tr>
      </thead>
      <tbody>
        {#each lines as l (l.kind === "head" ? `h:${l.g.key}` : lineId(l))}
          {#if l.kind === "head"}
            {@const h = l.g.head!}
            <tr class="ghead"><td colspan={cols.length + 2}><button aria-expanded={!isFolded(l.g.key)} onclick={() => { fold(l.g.key); onhead?.(l.g); }}><span class="tri">{isFolded(l.g.key) ? "▸" : "▾"}</span>{#if h.swatch}<span class="dot" style:background={h.swatch}></span>{/if}<b>{h.label}</b>{#if h.sub}<span class="sub">{h.sub}</span>{/if}<span class="grow"></span>{#if h.right}<span class="gright" class:warn={h.warn}>{h.right}</span>{/if}</button></td></tr>
          {:else}
            {@const row = l.kind === "row" ? l.r : undefined}
            <tr class:empty={!row} class:lit={!!row && whole && ranges.some((r) => l.i >= r.i0 && l.i <= r.i1)} data-row={row?.id}>
              <td class="no" onpointerdown={(e) => !e.button && row && pickRow(l.i, e.shiftKey, e.ctrlKey || e.metaKey)}>{l.kind === "row" ? l.n : "+"}</td>
              {#each cols as c, k (c.key)}
                {@const cell = row?.cells[c.key]}
                {@const here = at?.i === l.i && at.c === k}
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
                <td role="gridcell" class="cell" class:num={c.num} class:at={here && !whole} class:inrange={inRange(l.i, k)} class:ro={!canEdit(l, k)} class:grey={cell?.grey} class:strong={cell?.strong} class:warn={cell?.warn} class:wrong={!!cell?.wrong} title={cell?.title ?? ((cell?.text.length ?? 0) > 24 ? cell!.text : undefined)} data-col={c.key} onpointerdown={(e) => down(e, l.i, k)} onpointerenter={() => over(l.i, k)} ondblclick={() => void startEdit()}>
                  {#if edit && edit.i === l.i && edit.c === k}
                    <input class="ed" bind:this={input} value={edit.value} aria-label={c.label} oninput={(e) => edit && ((edit.value = e.currentTarget.value), (edit.typed = true), (edit.hi = -1))} onkeydown={editKey} onblur={() => edit && edit.i === l.i && edit.c === k && commit(edit.value)} />
                    {#if drop.length}
                      <div class="pop" role="listbox" tabindex="-1" use:portal use:keepIn style={popAt(input, 260)} onpointerdown={(e) => e.preventDefault()}>
                        {#each drop as o, n (o)}<button role="option" aria-selected={edit.hi === n} class:hi={edit.hi === n} onclick={() => commit(o)}>{o}</button>{/each}
                      </div>
                    {/if}
                  {:else if row}
                    {#if c.drop && canEdit(l, k)}<button type="button" class="dd" tabindex="-1" aria-label="{c.label}: its list" title="Its list" onpointerdown={(e) => e.stopPropagation()} onclick={() => { pick(l.i, k); void startEdit(); }}>▾</button>{/if}
                    {#if cell?.chip}<span class="chip" class:dashed={cell.chip.dashed} title={cell.chip.title ?? ""}>{cell.chip.text}</span>
                    {:else if cell?.badge && !cell.wrong}<span class="badge {cell.badge.toLowerCase()}">{cell.badge}</span>
                    {:else}{#if cell?.swatch}<span class="dot" style:background={cell.swatch}></span>{/if}{cell?.text ?? ""}{/if}{#if ongo && !k}<button class="go" title={go} aria-label="{go}: {cell?.text}" onpointerdown={(e) => e.stopPropagation()} onclick={() => ongo(row)}>↗</button>{/if}
                  {:else if l.kind === "empty" && c.key === l.g.empty!.cols[0]}{l.g.empty!.hint}{/if}
                </td>
              {/each}
              <td class="mark">{#if row?.mark?.n}<span class="ndot {row.mark.level}" title={row.mark.title} aria-label="Check: {row.mark.title}">{row.mark.n}</span>{:else if row?.mark}<span class="cdot {row.mark.level}" title={row.mark.title} aria-label="Check: {row.mark.title}"></span>{/if}</td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
    {#if flag}
      {@const f = flag}
      <div class="cellflag" role="alert" style={flagAt} use:portal use:keepIn onpointerdown={(e) => e.preventDefault()}>
        <strong>{f.w.says}.</strong>
        {#if f.w.meant && onuse}<span class="want"><span>You may want <b>{f.w.meantWord ?? f.w.meant}</b>:</span><button class="small" onclick={() => { onuse(f.row, f.col, f.w.meant!); box.focus({ preventScroll: true }); }}>Use it</button></span>{/if}
        <span class="kept">It's kept as it is until it's put right; Check counts it.</span>
      </div>
    {/if}
    {#if !lines.length}<p class="muted none">{find.trim() ? `Nothing found for “${find.trim()}”.` : "Nothing here yet."}</p>{/if}
  </div>
  <div class="foot"><span><b>Enter</b> edit</span><span><b>Shift</b> range</span><span><b>Ctrl+C, V</b> copy, paste</span><span><b>Ctrl+D</b> fill down</span><span><b>Del</b> clear</span><span class="grow"></span>{#if sums}<span>{sums}</span>{/if}<span>{count}</span></div>
</div>

<style>
  .dgrid { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--panel); }
  .tools { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); flex: none; flex-wrap: wrap; }
  .find { width: 170px; padding: 2px 6px; }
  .scroll { flex: 1; min-height: 0; overflow: auto; outline: none; }
  .scroll:focus-visible { box-shadow: inset 0 0 0 1px var(--accent); }
  table { table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: 12.5px; user-select: none; }
  th { position: sticky; top: 0; z-index: 3; background: var(--raised); padding: 0; border-bottom: 1px solid var(--line-strong); border-right: 1px solid var(--line); text-align: left; }
  th button { width: 100%; border: 0; border-radius: 0; background: none; padding: 5px 8px; font-size: 12px; font-weight: 600; color: var(--text-2); text-align: inherit; overflow: hidden; text-overflow: ellipsis; }
  th.num { text-align: right; }
  td { height: 26px; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .no { position: sticky; left: 0; z-index: 2; background: var(--raised); color: var(--text-3); text-align: right; font-size: 11px; cursor: default; }
  th:first-child { left: 0; z-index: 4; }
  .cell { position: relative; cursor: cell; }
  .cell.num { text-align: right; font-variant-numeric: tabular-nums; }
  .cell.ro { color: var(--text-2); background: color-mix(in srgb, var(--raised) 45%, var(--panel)); }
  .cell.strong { font-weight: 600; color: var(--text); }
  .cell.grey { color: var(--text-3); }
  .cell.warn { color: var(--warn); }
  .cell.wrong { box-shadow: inset 0 0 0 1px var(--error); color: var(--error); }
  .cell.wrong.at { box-shadow: inset 0 0 0 2px var(--error); }
  .dd { float: right; border: 0; background: none; padding: 0 0 0 4px; margin: 0; font-size: 10px; line-height: 25px; color: var(--text-3); opacity: 0.5; }
  tr:hover .dd, .cell.at .dd { opacity: 1; color: var(--text-2); }
  .chip { display: inline-block; border: 1px solid var(--line-strong); border-radius: 9px; padding: 0 7px; line-height: 16px; font-size: 11px; color: var(--text-2); }
  .chip.dashed { border-style: dashed; }
  .badge { display: inline-block; min-width: 2.4em; text-align: center; font-size: 11px; line-height: 16px; padding: 0 5px; border-radius: 3px; border: 1px solid; }
  .badge.di { color: var(--accent); background: var(--picked); border-color: var(--accent); }
  .badge.do { color: var(--warn); background: var(--warn-bg); border-color: var(--warn); }
  .badge.ai { color: var(--good); background: var(--good-bg); border-color: var(--good); }
  .badge.ao { color: var(--violet); background: var(--violet-bg); border-color: var(--violet); }
  .badge.ui, .badge.uio { color: var(--cyan); background: var(--cyan-bg); border-color: var(--cyan); }
  .badge.net { color: var(--text-2); background: var(--panel); border-color: var(--line-strong); }
  .cell.inrange { background: var(--picked); }
  .cell.at { box-shadow: inset 0 0 0 2px var(--accent); }
  .cell .dot { margin-right: 6px; vertical-align: -1px; }
  .lit .no { background: var(--accent); color: var(--on-accent); }
  .ghead td { padding: 0; background: var(--raised); }
  .ghead button { position: sticky; left: 0; display: flex; align-items: center; gap: 6px; width: 100%; height: 27px; border: 0; border-radius: 0; background: none; padding: 0 10px; font-size: 12.5px; text-align: left; }
  .ghead button:hover { background: var(--hover); }
  .tri { width: 12px; color: var(--text-3); }
  .sub, .gright { color: var(--text-3); font-variant-numeric: tabular-nums; }
  .gright { color: var(--text); font-weight: 600; }
  .gright.warn { color: var(--warn); }
  .empty td { color: var(--text-3); font-style: italic; }
  .ed { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0 7px; border: 2px solid var(--accent); border-radius: 0; font-size: 12.5px; text-align: inherit; background: var(--field); outline: none; }
  .pop { z-index: 60; overflow: auto; display: flex; flex-direction: column; padding: 3px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 4px; box-shadow: 0 6px 16px var(--shadow); }
  .pop button { flex: none; border: 0; background: none; text-align: left; padding: 3px 8px; font-size: 12.5px; }
  .pop button:hover, .pop .hi { background: var(--picked); }
  .go { position: absolute; right: 2px; top: 3px; border: 0; background: none; padding: 0 2px; color: var(--accent); font-size: 12px; }
  .cell:has(> .go) { padding-right: 20px; }
  .mark { padding: 0; text-align: center; border-right: 0; }
  .cdot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--warn); }
  .cdot.stop { background: var(--error); }
  .ndot { display: inline-block; min-width: 15px; height: 15px; border-radius: 8px; padding: 0 4px; font-size: 10px; line-height: 15px; color: var(--on-fill); background: var(--warn); font-variant-numeric: tabular-nums; }
  .ndot.stop { background: var(--error); }
  th.mh { font-size: 11px; font-weight: 600; color: var(--text-3); text-align: center; }
  .cellflag { z-index: 60; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; min-width: 300px; max-width: 420px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 4px; box-shadow: 0 4px 14px var(--shadow); font-size: 12.5px; }
  .cellflag > strong { color: var(--error); }
  .cellflag .want { display: flex; align-items: center; gap: 6px; }
  .cellflag .kept { color: var(--text-3); font-size: 11px; }
  .none { padding: 14px; }
  .foot { display: flex; gap: 14px; padding: 4px 12px; border-top: 1px solid var(--line); font-size: 11.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; flex: none; }
  .foot b { color: var(--text-2); font-weight: 600; }
</style>
