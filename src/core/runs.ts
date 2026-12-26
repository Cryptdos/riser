/** The cables a takeoff needs: each device's back to its outstation, along a bus, or to the nearest of another type, by the containment drawn. */
import { Network, shortWay } from "./containment";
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
  /** Which of its legs are on containment, by route; unset where none is. */
  on?: (string | undefined)[];
  /** Metres of it on containment. */
  onM?: number;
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

/** A short way round all the devices from the outstation, square to the building. */
export const busOrder = (start: Pt, items: Item[]): Item[] => shortWay(start, items, right);

export interface Worked {
  runs: Run[];
  problems: RunProblem[];
  /** Sheets whose containment is in pieces that don't meet. */
  apart: string[];
}
const done = new WeakMap<Project, Worked>();
/** Worked out once for each state of a project: nothing changes one in place once it's been worked out. */
export function computeRuns(p: Project): Worked {
  const had = Object.isFrozen(p) ? done.get(p) : undefined;
  if (had) return had;
  const w = work(p);
  if (Object.isFrozen(p)) done.set(p, w);
  return w;
}

function work(p: Project): Worked {
  const R = resolver(p);
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const runs: Run[] = [];
  const problems: RunProblem[] = [];
  const nets = new Map<string, Network>();
  const net = (sheetId: string): Network | undefined => {
    if (!p.routes.some((r) => r.sheetId === sheetId)) return undefined;
    const n = nets.get(sheetId) ?? new Network(p, sheetId);
    nets.set(sheetId, n);
    return n.empty ? undefined : n;
  };
  const add = (rule: CableRule, item: Item, from: Item, extraM: number, bus?: string) => {
    const key = `${rule.id}:${item.id}`;
    const path = p.paths[key];
    const drawn = !!path && path.from === from.id && path.to === item.id;
    // The ends follow their devices; what's between was drawn.
    const way = drawn || rule.direct ? undefined : net(item.sheetId)?.way(from, item);
    const pts = drawn ? [{ x: from.x, y: from.y }, ...path.pts.slice(1, -1), { x: item.x, y: item.y }] : (way?.pts ?? elbow(from, item));
    const sheet = sheets.get(item.sheetId);
    const routeM = metres(pts, sheet);
    const onM = way && sheet?.scale ? way.on.reduce((s, r, i) => (r ? s + metres(pts.slice(i, i + 2), sheet)! : s), 0) : undefined;
    const qty = Math.max(1, rule.qty || 1);
    const allowanceM = (item.allow?.[rule.id] ?? rule.allowance ?? 0) + extraM;
    runs.push({
      key, sheetId: item.sheetId, cableId: rule.cableId, itemId: item.id, fromId: from.id, from: from.tag, to: item.tag, pts, drawn, ...(way ? { on: way.on } : {}), ...(onM === undefined ? {} : { onM }), ...(bus ? { bus } : {}),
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
    const n = b.on.some((x) => x.rule.direct) ? undefined : net(b.home.at.sheetId);
    const order = shortWay(b.home.at, b.on.map((x) => x.item), n ? (a, c) => n.cost(a, c) : right);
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
  for (const s of p.sheets) net(s.id);
  return { runs, problems, apart: [...nets].filter(([, n]) => n.pieces > 1).map(([id]) => id) };
}

export interface RouteLength {
  routeId: string;
  /** Unset while its sheet has no scale. */
  m?: number;
  /** The most cables side by side anywhere along it. */
  cables: number;
}
/** Each length of containment, and how full it gets. */
export function routeLengths(p: Project, runs: Run[]): RouteLength[] {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  return p.routes.map((r) => {
    const m = metres(r.pts, sheets.get(r.sheetId));
    // Cables are counted at every place one gets on, off or turns: between two of those the number is the same.
    const legs = runs.filter((x) => x.sheetId === r.sheetId && x.on).flatMap((x) => x.on!.flatMap((id, i) => (id === r.id ? [{ a: x.pts[i]!, b: x.pts[i + 1]!, n: x.qty }] : [])));
    let cables = 0;
    r.pts.slice(1).forEach((b, i) => {
      const a = r.pts[i]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!len) return;
      const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
      const along = (q: Pt) => (q.x - a.x) * ux + (q.y - a.y) * uy;
      const aside = (q: Pt) => Math.abs((q.x - a.x) * uy - (q.y - a.y) * ux);
      const steps = legs
        .filter((l) => aside(l.a) < 1 && aside(l.b) < 1)
        .flatMap((l) => {
          const [s, e] = [along(l.a), along(l.b)].sort((x, y) => x - y) as [number, number];
          return e - s < 0.1 || e < 0.1 || s > len - 0.1 ? [] : [{ at: s, n: l.n }, { at: e, n: -l.n }];
        })
        .sort((x, y) => x.at - y.at || x.n - y.n);
      let now = 0;
      for (const s of steps) cables = Math.max(cables, (now += s.n));
    });
    return { routeId: r.id, ...(m === undefined ? {} : { m: m + (r.allowance || 0) }), cables };
  });
}

export interface CableTotal {
  cableId: string;
  name: string;
  runs: number;
  /** Runs on sheets with no scale, so not in the metres. */
  unscaled: number;
  netM: number;
  wastePct: number;
  /** With wastage, up to the next whole metre: what's priced. */
  orderM: number;
}
const order = (netM: number, wastePct: number) => Math.ceil(netM * (1 + wastePct / 100) - 1e-9);
export function cableTotals(p: Project, runs: Run[]): CableTotal[] {
  return p.cables
    .map((c) => {
      const mine = runs.filter((r) => r.cableId === c.id);
      const netM = mine.reduce((s, r) => s + (r.totalM ?? 0), 0);
      const wastePct = c.waste ?? p.rates.wastePct ?? 0;
      return { cableId: c.id, name: c.name, runs: mine.length, unscaled: mine.filter((r) => r.totalM === undefined).length, netM, wastePct, orderM: order(netM, wastePct) };
    })
    .filter((t) => t.runs);
}
export interface ContainmentTotal {
  kindId: string;
  name: string;
  byOthers: boolean;
  lengths: number;
  unscaled: number;
  netM: number;
  wastePct: number;
  orderM: number;
}
export function containmentTotals(p: Project): ContainmentTotal[] {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  return p.containment
    .map((k) => {
      const mine = p.routes.filter((r) => r.kindId === k.id).map((r) => {
        const m = metres(r.pts, sheets.get(r.sheetId));
        return m === undefined ? undefined : m + (r.allowance || 0);
      });
      const netM = mine.reduce<number>((s, m) => s + (m ?? 0), 0);
      const wastePct = k.waste ?? p.rates.wastePct ?? 0;
      return { kindId: k.id, name: k.name, byOthers: !!k.byOthers, lengths: mine.length, unscaled: mine.filter((m) => m === undefined).length, netM, wastePct, orderM: order(netM, wastePct) };
    })
    .filter((t) => t.lengths);
}
export { typeOf };
