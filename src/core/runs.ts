/** The cables a takeoff needs: each device's back to its outstation on its own, in a chain or a ring or a few to a radial, or to the nearest of another type, by the containment drawn. */
import { Network, pairUp, shareOut } from "./containment";
import { type CableRule, type DeviceType, type Item, type Project, type Pt, type LoopKind, type Sheet, adopted, areaAt, shareOf, typeOf } from "./model";

export interface Run {
  /** Its rule and its device, or a run drawn by hand. */
  key: string;
  sheetId: string;
  cableId: string;
  /** The rule or the loop it's from: what an allowance of its own is kept under. */
  ruleId?: string;
  itemId?: string;
  freeId?: string;
  fromId: string;
  toId?: string;
  from: string;
  to: string;
  pts: Pt[];
  /** Its route drawn by hand. */
  drawn: boolean;
  /** Which of its legs are on containment, by route; unset where none is. */
  on?: (string | undefined)[];
  /** Metres of it on containment. */
  onM?: number;
  /** The chain, ring or shared radial it's a part of, by name, and what tells it from any other. */
  loop?: string;
  loopId?: string;
  as?: LoopKind;
  /** Of a daisy chain whose far end comes back to the outstation. */
  home?: boolean;
  /** The area drawn that its loop is for, and whether the cable's limit made more loops than were asked. */
  area?: string;
  more?: boolean;
  /** The last of a ring, or of a chain that comes home, back to where it started. */
  back?: boolean;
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
  interface Leg {
    ruleId: string;
    cableId: string;
    qty: number;
    direct?: boolean;
    loop?: { id: string; name: string; as: LoopKind; home?: boolean; area?: string; more?: boolean };
    /** What a shared radial goes on in, past the first. */
    link?: string;
    back?: boolean;
  }
  const add = (leg: Leg, from: Item, to: Item, allowanceM: number) => {
    const key = `${leg.ruleId}:${leg.back ? `back-${from.id}` : to.id}`;
    const path = p.paths[key];
    const drawn = !!path && path.from === from.id && path.to === to.id;
    // The ends follow their devices; what's between was drawn.
    const way = drawn || leg.direct ? undefined : net(to.sheetId)?.way(from, to);
    const pts = drawn ? [{ x: from.x, y: from.y }, ...path.pts.slice(1, -1), { x: to.x, y: to.y }] : (way?.pts ?? elbow(from, to));
    const sheet = sheets.get(to.sheetId);
    const routeM = metres(pts, sheet);
    const onM = way && sheet?.scale ? way.on.reduce((s, r, i) => (r ? s + metres(pts.slice(i, i + 2), sheet)! : s), 0) : undefined;
    const qty = Math.max(1, leg.qty || 1);
    runs.push({
      key, sheetId: to.sheetId, cableId: leg.cableId, ruleId: leg.ruleId, ...(leg.back ? { back: true } : { itemId: to.id }), fromId: from.id, toId: to.id, from: from.tag, to: to.tag, pts, drawn, ...(way ? { on: way.on } : {}), ...(onM === undefined ? {} : { onM }),
      ...(leg.loop ? { loop: leg.loop.name, loopId: leg.loop.id, as: leg.loop.as, ...(leg.loop.home ? { home: true } : {}), ...(leg.loop.area ? { area: leg.loop.area } : {}), ...(leg.loop.more ? { more: true } : {}) } : {}), ...(routeM === undefined ? {} : { routeM, totalM: (routeM + allowanceM) * qty }), allowanceM, qty,
    });
  };
  /** In and out of each in turn, and for a ring, or a chain that ends at home, back again. */
  const round = (at: Item, order: { item: Item; leg: Leg; allowance: number }[], extraM: number) => {
    let from = at;
    order.forEach(({ item, leg, allowance }, i) => {
      add(i && leg.link ? { ...leg, cableId: leg.link } : leg, from, item, (item.allow?.[leg.ruleId] ?? allowance) + (i ? 0 : extraM));
      from = item;
    });
    const last = order.at(-1)!;
    if (last.leg.loop!.as === "ring" || last.leg.loop!.home) add({ ...last.leg, back: true }, last.item, at, last.allowance + extraM);
  };
  const far = (sheetId: string, direct: boolean) => {
    const n = direct ? undefined : net(sheetId);
    return n ? (a: Pt, b: Pt) => n.cost(a, b) : right;
  };

  // Loops picked by hand come first: a device on one has no other cable of that kind.
  const taken = new Set<string>();
  for (const l of p.loops) {
    const on = l.itemIds.flatMap((id) => R.byId.get(id) ?? []).filter((i, _, all) => i.sheetId === all[0]!.sheetId);
    if (!on.length) continue;
    const home = on.map((i) => R.home(i)).find((h) => h && !on.includes(h.at));
    for (const i of on) taken.add(`${i.id}:${l.cableId}`);
    if (!home) {
      problems.push({ itemId: on[0]!.id, text: `${l.name}: no outstation or riser on its sheet to start from` });
      continue;
    }
    const back = l.as === "chain" && !!l.home;
    const leg: Leg = { ruleId: l.id, cableId: l.cableId, qty: l.qty, loop: { id: l.id, name: l.name, as: l.as, ...(back ? { home: true } : {}) }, ...(l.as === "shared" && l.linkCableId ? { link: l.linkCableId } : {}) };
    const [order] = shareOut(home.at, on, 1, far(home.at.sheetId, false), l.as === "ring" || back);
    round(home.at, order!.map((item) => ({ item, leg, allowance: l.allowance || 0 })), home.extraM);
  }

  const shared = new Map<string, { at: Item; extraM: number; cableId: string; as: LoopKind; home: boolean; on: { item: Item; rule: CableRule }[] }>();
  for (const item of R.all) {
    const type: DeviceType = R.types.get(item.typeId)!;
    for (const rule of type.cables) {
      if (taken.has(`${item.id}:${rule.cableId}`)) continue;
      const leg: Leg = { ruleId: rule.id, cableId: rule.cableId, qty: rule.qty, ...(rule.direct ? { direct: true } : {}) };
      const allowance = item.allow?.[rule.id] ?? rule.allowance ?? 0;
      const looped = rule.to === "bus" || rule.to === "ring" || rule.to === "shared";
      if (rule.to === "nearest") {
        const from = R.parent(item, rule);
        // None on this sheet: on the outstation's floor, up or down the riser.
        const up = from ? undefined : R.home(item);
        if (up && R.risers.includes(up.at)) add(leg, up.at, item, allowance + up.extraM);
        else if (!from) problems.push({ itemId: item.id, text: `${item.tag}: no ${R.types.get(rule.targetTypeId ?? "")?.name || "device"} on its sheet to wire it to` });
        else add(leg, from, item, allowance);
        continue;
      }
      const home = R.home(item);
      if (!home) {
        problems.push({ itemId: item.id, text: `${item.tag}: no outstation or riser on its sheet to run to` });
        continue;
      }
      if (home.at.id === item.id) continue;
      if (looped) put(home.at, home.extraM, item, rule);
      else add(leg, home.at, item, allowance + home.extraM);
    }
  }
  function put(at: Item, extraM: number, item: Item, rule: CableRule) {
    const home = rule.to === "bus" && !!rule.home;
    const k = `${at.id}:${rule.cableId}:${rule.to}${home ? ":home" : ""}${rule.to === "shared" ? `:${shareOf(rule, p.cables.find((c) => c.id === rule.cableId))}` : ""}`;
    const b = shared.get(k) ?? { at, extraM, cableId: rule.cableId, as: rule.to === "bus" ? "chain" as const : (rule.to as LoopKind), home, on: [] };
    b.on.push({ item, rule });
    shared.set(k, b);
  }
  const names = new Set(p.loops.map((l) => l.name));
  for (const [k, b] of shared) {
    const ruleOf = new Map(b.on.map((x) => [x.item.id, x.rule]));
    const most = p.cables.find((c) => c.id === b.cableId)?.busMax || Infinity;
    const cost = far(b.at.sheetId, b.on.some((x) => !!x.rule.direct));
    const kind = { ring: "ring", chain: "chain", shared: "radial" }[b.as];
    // The areas drawn split them: an area's devices have their own, more only where the cable takes no more on one. Those
    // in no area are shared out between as many as were asked for.
    const sheet = sheets.get(b.at.sheetId);
    const parts = new Map<string, { item: Item; rule: CableRule }[]>();
    for (const x of b.on) {
      const a = areaAt(sheet, x.item);
      parts.set(a, [...(parts.get(a) ?? []), x]);
    }
    for (const [area, on] of [...parts].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))) {
      const items = on.map((x) => x.item);
      const asked = area ? 1 : Math.max(...on.map((x) => x.rule.loops || 1));
      const n = Math.max(asked, Math.ceil(on.length / most));
      const sets = b.as === "shared" ? pairUp(b.at, items, shareOf(on[0]!.rule, p.cables.find((c) => c.id === b.cableId)), cost) : shareOut(b.at, items, n, cost, b.as === "ring" || b.home);
      sets.forEach((order, i) => {
        let name = area ? `${b.at.tag} ${area} ${kind}${sets.length > 1 ? ` ${i + 1}` : ""}` : "";
        for (let no = area ? 2 : 1; !name || names.has(name); no++) name = area ? `${b.at.tag} ${area} ${kind} ${no}` : `${b.at.tag} ${kind} ${no}`;
        names.add(name);
        const loop = { id: area ? `${k}:${area}:${i + 1}` : `${k}:${i + 1}`, name, as: b.as, ...(b.home ? { home: true } : {}), ...(area ? { area } : {}), ...(n > asked && b.as !== "shared" ? { more: true } : {}) };
        round(b.at, order.map((item) => {
          const rule = ruleOf.get(item.id)!;
          return { item, allowance: rule.allowance ?? 0, leg: { ruleId: rule.id, cableId: rule.cableId, qty: rule.qty, ...(rule.direct ? { direct: true } : {}), loop, ...(b.as === "shared" && rule.linkCableId ? { link: rule.linkCableId } : {}) } };
        }), b.extraM);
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

/** How many cables are pulled: a chain, a ring or a shared radial is one, however many devices it goes in and out of. */
export const pulls = (runs: Run[]): number => new Set(runs.map((r) => r.loopId ?? r.key)).size;
/** A chain, a ring or a shared radial as one thing: where it starts, what's on it, and its length. */
export interface LoopTotal {
  loopId: string;
  name: string;
  sheetId: string;
  cableId: string;
  as: LoopKind;
  /** A chain that comes back to the outstation. */
  home?: boolean;
  /** The area drawn that it's for. */
  area?: string;
  /** One of more than were asked for, made because the cable takes no more devices on one. */
  more?: boolean;
  from: string;
  units: number;
  allowanceM: number;
  /** Unset while its sheet has no scale. */
  totalM?: number;
}
export function loopTotals(runs: Run[]): LoopTotal[] {
  const out = new Map<string, LoopTotal>();
  for (const r of runs) {
    if (!r.loopId) continue;
    const l = out.get(r.loopId) ?? { loopId: r.loopId, name: r.loop!, sheetId: r.sheetId, cableId: r.cableId, as: r.as!, ...(r.home ? { home: true } : {}), ...(r.area ? { area: r.area } : {}), ...(r.more ? { more: true } : {}), from: r.from, units: 0, allowanceM: 0, totalM: 0 };
    if (!r.back) l.units++;
    l.allowanceM += r.allowanceM * r.qty;
    if (r.totalM === undefined || l.totalM === undefined) delete l.totalM;
    else l.totalM += r.totalM;
    out.set(r.loopId, l);
  }
  return [...out.values()];
}

export interface CableTotal {
  cableId: string;
  name: string;
  /** Cables pulled, a chain, ring or shared radial being one; and how many are chains or rings. */
  runs: number;
  loops: number;
  /** Lengths on sheets with no scale, so not in the metres. */
  unscaled: number;
  netM: number;
  /** Of that, how much is allowances. */
  allowanceM: number;
  wastePct: number;
  /** With wastage, up to the next whole metre: what's priced. */
  orderM: number;
  /** Drums that comes to, where the cable says what's on one. */
  drums?: number;
}
const order = (netM: number, wastePct: number) => Math.ceil(netM * (1 + wastePct / 100) - 1e-9);
export const cableWaste = (p: Project, c: { waste?: number } | undefined): number => c?.waste ?? p.rates.wastePct ?? 0;
export function cableTotals(p: Project, runs: Run[]): CableTotal[] {
  return p.cables
    .map((c) => {
      const mine = runs.filter((r) => r.cableId === c.id);
      const netM = mine.reduce((s, r) => s + (r.totalM ?? 0), 0);
      const wastePct = cableWaste(p, c);
      const orderM = order(netM, wastePct);
      return {
        cableId: c.id, name: c.name, runs: pulls(mine), loops: new Set(mine.flatMap((r) => (r.loopId && r.as !== "shared" ? [r.loopId] : []))).size, unscaled: mine.filter((r) => r.totalM === undefined).length, netM,
        allowanceM: mine.reduce((s, r) => s + (r.totalM === undefined ? 0 : r.allowanceM * r.qty), 0), wastePct, orderM, ...(c.drum ? { drums: Math.ceil(orderM / c.drum) } : {}),
      };
    })
    .filter((t) => t.runs);
}
/** What to order for each sheet: a floor's cable on its own. */
export const orderBySheet = (p: Project, runs: Run[]): { sheetId: string; cables: CableTotal[] }[] => p.sheets.map((s) => ({ sheetId: s.id, cables: cableTotals(p, runs.filter((r) => r.sheetId === s.id)) })).filter((x) => x.cables.length);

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
