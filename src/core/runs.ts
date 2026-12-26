/** The cables a takeoff needs: each device's back to its outstation, along a bus, or to the nearest of another type. */
import { type CableRule, type DeviceType, type Item, type Project, type Pt, type Sheet, adopted, typeOf } from "./model";

export interface Run {
  /** Its rule and its device, or a run drawn by hand. */
  key: string;
  sheetId: string;
  cableId: string;
  itemId?: string;
  freeId?: string;
  fromId: string;
  from: string;
  to: string;
  pts: Pt[];
  /** Its route drawn by hand. */
  drawn: boolean;
  bus?: string;
  /** Metres along the sheet; unset while the sheet has no scale. */
  routeM?: number;
  allowanceM: number;
  qty: number;
  /** Its route and allowance, times how many are side by side; unset while the sheet has no scale. */
  totalM?: number;
}
export interface RunProblem {
  itemId: string;
  text: string;
}

export const lengthOf = (pts: Pt[]): number => pts.reduce((s, q, i) => (i ? s + Math.hypot(q.x - pts[i - 1]!.x, q.y - pts[i - 1]!.y) : 0), 0);
export const metres = (pts: Pt[], sheet: Sheet | undefined): number | undefined => (sheet?.scale ? (lengthOf(pts) * sheet.scale.mmPerPt) / 1000 : undefined);
const right = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
/** Two points joined square to the building: along, then up or down. */
export function elbow(a: Pt, b: Pt): Pt[] {
  if (Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
  return [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }];
}
const nearest = (to: Pt, list: Item[]): Item | undefined => list.reduce<Item | undefined>((m, i) => (!m || right(i, to) < right(m, to) ? i : m), undefined);

/** Where a device's cables go on its own sheet: its outstation, or the riser that leads to it. */
interface Home {
  at: Item;
  panel?: Item;
  extraM: number;
}

export function resolver(p: Project) {
  const all = adopted(p);
  const byId = new Map(all.map((i) => [i.id, i]));
  const types = new Map(p.types.map((t) => [t.id, t]));
  const kind = (i: Item) => types.get(i.typeId)!.kind;
  const panels = all.filter((i) => kind(i) === "panel");
  const risers = all.filter((i) => kind(i) === "riser");
  const led = (r: Item) => (r.panelId ? byId.get(r.panelId) : panels.length === 1 ? panels[0] : undefined);

  function home(i: Item, seen = new Set<string>()): Home | undefined {
    const asked = i.panelId ? byId.get(i.panelId) : undefined;
    if (asked) {
      if (asked.sheetId === i.sheetId) return { at: asked, panel: asked, extraM: 0 };
      const r = nearest(i, risers.filter((r) => r.sheetId === i.sheetId && led(r)?.id === asked.id));
      return r && { at: r, panel: asked, extraM: r.extraM ?? 0 };
    }
    // One wired to another device is on that device's outstation.
    const t = types.get(i.typeId)!;
    if (!seen.has(i.id)) {
      seen.add(i.id);
      const rule = t.cables.find((c) => c.to === "nearest");
      const host = rule && !t.cables.some((c) => c.to !== "nearest") ? parent(i, rule) : undefined;
      if (host) return home(host, seen);
    }
    const near = nearest(i, [...panels, ...risers].filter((x) => x.sheetId === i.sheetId));
    if (!near) return undefined;
    return kind(near) === "panel" ? { at: near, panel: near, extraM: 0 } : { at: near, panel: led(near), extraM: near.extraM ?? 0 };
  }
  function parent(i: Item, rule: CableRule): Item | undefined {
    const asked = i.from?.[rule.id] ? byId.get(i.from[rule.id]!) : undefined;
    if (asked && asked.sheetId === i.sheetId) return asked;
    return nearest(i, all.filter((x) => x.typeId === rule.targetTypeId && x.sheetId === i.sheetId && x.id !== i.id));
  }
  /** The outstation it belongs to, wherever that is: where it's on another sheet with no riser to it, that one still. */
  const panelOf = (i: Item): Item | undefined => (kind(i) === "panel" ? i : (home(i)?.panel ?? (i.panelId ? byId.get(i.panelId) : panels.length === 1 ? panels[0] : undefined)));
  return { all, byId, types, panels, risers, home, parent, panelOf, led };
}

/** A short way round all the devices from the outstation: nearest next, then untangled. */
export function busOrder(start: Pt, items: Item[]): Item[] {
  const left = [...items];
  const out: Item[] = [];
  let at: Pt = start;
  while (left.length) {
    const n = nearest(at, left)!;
    left.splice(left.indexOf(n), 1);
    out.push(n);
    at = n;
  }
  const node = (i: number): Pt => (i < 0 ? start : out[i]!);
  for (let pass = 0, better = true; better && pass < 40; pass++) {
    better = false;
    for (let i = 0; i < out.length - 1; i++)
      for (let j = i + 1; j < out.length; j++) {
        const now = right(node(i - 1), out[i]!) + (j + 1 < out.length ? right(out[j]!, out[j + 1]!) : 0);
        const then = right(node(i - 1), out[j]!) + (j + 1 < out.length ? right(out[i]!, out[j + 1]!) : 0);
        if (then < now - 1e-6) {
          out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse());
          better = true;
        }
      }
  }
  return out;
}

export function computeRuns(p: Project): { runs: Run[]; problems: RunProblem[] } {
  const R = resolver(p);
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const runs: Run[] = [];
  const problems: RunProblem[] = [];
  const add = (rule: CableRule, item: Item, from: Item, extraM: number, bus?: string) => {
    const key = `${rule.id}:${item.id}`;
    const path = p.paths[key];
    const drawn = !!path && path.from === from.id && path.to === item.id;
    // The ends follow their devices; what's between was drawn.
    const pts = drawn ? [{ x: from.x, y: from.y }, ...path.pts.slice(1, -1), { x: item.x, y: item.y }] : elbow(from, item);
    const routeM = metres(pts, sheets.get(item.sheetId));
    const qty = Math.max(1, rule.qty || 1);
    const allowanceM = (rule.allowance || 0) + extraM;
    runs.push({
      key, sheetId: item.sheetId, cableId: rule.cableId, itemId: item.id, fromId: from.id, from: from.tag, to: item.tag, pts, drawn, ...(bus ? { bus } : {}),
      ...(routeM === undefined ? {} : { routeM, totalM: (routeM + allowanceM) * qty }), allowanceM, qty,
    });
  };

  const buses = new Map<string, { home: Home; cableId: string; on: { item: Item; rule: CableRule }[] }>();
  for (const item of R.all) {
    const type: DeviceType = R.types.get(item.typeId)!;
    for (const rule of type.cables) {
      if (rule.to === "nearest") {
        const from = R.parent(item, rule);
        if (from) add(rule, item, from, 0);
        else problems.push({ itemId: item.id, text: `${item.tag}: no ${R.types.get(rule.targetTypeId ?? "")?.name || "device"} on its sheet to wire it to` });
        continue;
      }
      const home = R.home(item);
      if (!home) {
        problems.push({ itemId: item.id, text: `${item.tag}: no outstation or riser on its sheet to run to` });
        continue;
      }
      if (home.at.id === item.id) continue;
      if (rule.to === "panel") add(rule, item, home.at, home.extraM);
      else {
        const k = `${home.at.id}:${rule.cableId}`;
        const b = buses.get(k) ?? { home, cableId: rule.cableId, on: [] };
        b.on.push({ item, rule });
        buses.set(k, b);
      }
    }
  }
  const count = new Map<string, number>();
  for (const b of buses.values()) {
    const order = busOrder(b.home.at, b.on.map((x) => x.item));
    const ruleOf = new Map(b.on.map((x) => [x.item.id, x.rule]));
    const max = p.cables.find((c) => c.id === b.cableId)?.busMax || order.length;
    for (let i = 0; i < order.length; i += max) {
      const n = (count.get(b.home.at.id) ?? 0) + 1;
      count.set(b.home.at.id, n);
      let at = b.home.at;
      order.slice(i, i + max).forEach((item, j) => {
        add(ruleOf.get(item.id)!, item, at, j ? 0 : b.home.extraM, `${b.home.at.tag} bus ${n}`);
        at = item;
      });
    }
  }
  for (const f of p.runs) {
    const routeM = metres(f.pts, sheets.get(f.sheetId));
    const qty = Math.max(1, f.qty || 1);
    runs.push({
      key: `free:${f.id}`, freeId: f.id, sheetId: f.sheetId, cableId: f.cableId, fromId: "", from: f.name || "Drawn run", to: "", pts: f.pts, drawn: true, allowanceM: f.allowance || 0, qty,
      ...(routeM === undefined ? {} : { routeM, totalM: (routeM + (f.allowance || 0)) * qty }),
    });
  }
  return { runs, problems };
}

export interface CableTotal {
  cableId: string;
  name: string;
  runs: number;
  /** Runs on sheets with no scale, so not in the metres. */
  unscaled: number;
  netM: number;
  /** With wastage, up to the next whole metre: what's priced. */
  orderM: number;
}
export function cableTotals(p: Project, runs: Run[]): CableTotal[] {
  return p.cables
    .map((c) => {
      const mine = runs.filter((r) => r.cableId === c.id);
      const netM = mine.reduce((s, r) => s + (r.totalM ?? 0), 0);
      return { cableId: c.id, name: c.name, runs: mine.length, unscaled: mine.filter((r) => r.totalM === undefined).length, netM, orderM: Math.ceil(netM * (1 + (p.rates.wastePct || 0) / 100) - 1e-9) };
    })
    .filter((t) => t.runs);
}
export { typeOf };
