/** The way cables go once containment is drawn: to it, along it, and off it again by the outstation. */
import type { Item, Project, Pt } from "./model";

/** Off the containment a metre counts as three, so a cable gets to it early and leaves it late, yet never goes the long way to something close by. */
const OFF = 3;
/** Ends this near another length are joined to it, in points on the sheet: about 4 mm of paper either side of a line. */
const JOIN = 6;

interface Seg {
  route: string;
  a: number;
  b: number;
  len: number;
}
/** Somewhere a device's cable gets on: its place on a length, and how far along from the length's start. */
interface Foot {
  seg: number;
  at: Pt;
  along: number;
  off: number;
}
export interface Way {
  pts: Pt[];
  /** Which of its legs are on containment, by route: leg i is from pts[i] to pts[i + 1]. */
  on: (string | undefined)[];
  /** What it counts as, for comparing one way with another. */
  cost: number;
}

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const square = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
/** The nearest place on a line to a point, and how far along it that is, 0 to 1. */
export function nearestOn(p: Pt, a: Pt, b: Pt): { at: Pt; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return { at: { x: a.x + t * dx, y: a.y + t * dy }, t };
}
function crossing(a: Pt, b: Pt, c: Pt, d: Pt): { t: number; u: number } | undefined {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const k = rx * sy - ry * sx;
  if (Math.abs(k) < 1e-9) return undefined;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / k;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : undefined;
}
/** Square to the building, turning on the containment's side so the leg along it isn't doubled back. */
const corner = (a: Pt, b: Pt): Pt[] => (Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1 ? [] : [{ x: b.x, y: a.y }]);

/** One sheet's containment as a network. */
export class Network {
  private nodes: Pt[] = [];
  private segs: Seg[] = [];
  private next: { to: number; seg: number; len: number }[][] = [];
  private reached = new Map<string, { cost: number[]; from: number[]; feet: Foot[] }>();
  /** The separate pieces it's in. */
  readonly pieces: number;

  constructor(p: Project, readonly sheetId: string) {
    const lines = p.routes.filter((r) => r.sheetId === sheetId).flatMap((r) => r.pts.slice(1).map((q, i) => ({ route: r.id, a: r.pts[i]!, b: q, cuts: [0, 1] }))).filter((l) => gap(l.a, l.b) > 0.01);
    lines.forEach((l, i) => {
      for (const m of lines.slice(i + 1)) {
        const x = crossing(l.a, l.b, m.a, m.b);
        if (x) {
          l.cuts.push(x.t);
          m.cuts.push(x.u);
        }
      }
      // An end that stops just short of another length, or just past it.
      for (const m of lines)
        if (m !== l)
          for (const e of [m.a, m.b]) {
            const n = nearestOn(e, l.a, l.b);
            if (gap(n.at, e) <= JOIN) l.cuts.push(n.t);
          }
    });
    const node = (q: Pt): number => {
      const i = this.nodes.findIndex((n) => gap(n, q) <= 0.5);
      if (i >= 0) return i;
      this.nodes.push(q);
      return this.nodes.length - 1;
    };
    for (const l of lines) {
      const cuts = [...new Set(l.cuts)].sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i++) {
        const [a, b] = [cuts[i - 1]!, cuts[i]!].map((t) => node({ x: l.a.x + t * (l.b.x - l.a.x), y: l.a.y + t * (l.b.y - l.a.y) })) as [number, number];
        if (a !== b) this.segs.push({ route: l.route, a, b, len: gap(this.nodes[a]!, this.nodes[b]!) });
      }
    }
    this.next = this.nodes.map(() => []);
    this.segs.forEach((s, i) => {
      this.next[s.a]!.push({ to: s.b, seg: i, len: s.len });
      this.next[s.b]!.push({ to: s.a, seg: i, len: s.len });
    });
    // Two ends close by with nothing between them are joined as one.
    for (let a = 0; a < this.nodes.length; a++)
      for (let b = a + 1; b < this.nodes.length; b++) {
        const len = gap(this.nodes[a]!, this.nodes[b]!);
        if (len <= JOIN) {
          this.next[a]!.push({ to: b, seg: -1, len });
          this.next[b]!.push({ to: a, seg: -1, len });
        }
      }
    const seen = new Set<number>();
    let pieces = 0;
    for (let i = 0; i < this.nodes.length; i++) {
      if (seen.has(i)) continue;
      pieces++;
      const todo = [i];
      while (todo.length) {
        const n = todo.pop()!;
        if (seen.has(n)) continue;
        seen.add(n);
        for (const e of this.next[n]!) todo.push(e.to);
      }
    }
    this.pieces = pieces;
  }
  get empty(): boolean {
    return !this.segs.length;
  }
  private feet(q: Pt): Foot[] {
    return this.segs.map((s, seg) => {
      const n = nearestOn(q, this.nodes[s.a]!, this.nodes[s.b]!);
      return { seg, at: n.at, along: n.t * s.len, off: square(q, n.at) * OFF };
    });
  }
  /** The least it takes from a place to every junction. */
  private reach(q: Pt) {
    const key = `${q.x},${q.y}`;
    const had = this.reached.get(key);
    if (had) return had;
    const feet = this.feet(q);
    const cost = this.nodes.map(() => Infinity);
    // Where from: another junction, or (below 0) where it got on.
    const from = this.nodes.map(() => NaN);
    feet.forEach((f, i) => {
      const s = this.segs[f.seg]!;
      for (const [n, d] of [[s.a, f.along], [s.b, s.len - f.along]] as const)
        if (f.off + d < cost[n]!) {
          cost[n] = f.off + d;
          from[n] = -1 - i;
        }
    });
    const left = new Set(this.nodes.keys());
    while (left.size) {
      let n = -1;
      for (const i of left) if (n < 0 || cost[i]! < cost[n]!) n = i;
      left.delete(n);
      if (cost[n] === Infinity) break;
      for (const e of this.next[n]!)
        if (cost[n]! + e.len < cost[e.to]! - 1e-9) {
          cost[e.to] = cost[n]! + e.len;
          from[e.to] = n;
        }
    }
    const got = { cost, from, feet };
    this.reached.set(key, got);
    return got;
  }
  private best(a: Pt, b: Pt) {
    const A = this.reach(a);
    const feet = this.reach(b).feet;
    let best: { cost: number; foot: number; node: number; start: number } = { cost: square(a, b) * OFF, foot: -1, node: -1, start: -1 };
    feet.forEach((f, i) => {
      const s = this.segs[f.seg]!;
      for (const [n, d] of [[s.a, f.along], [s.b, s.len - f.along]] as const) {
        const cost = A.cost[n]! + d + f.off;
        if (cost < best.cost - 1e-6) best = { cost, foot: i, node: n, start: -1 };
      }
      // On and off the same length, never reaching either end.
      const on = A.feet[i]!;
      const cost = on.off + Math.abs(on.along - f.along) + f.off;
      if (cost < best.cost - 1e-6) best = { cost, foot: i, node: -1, start: i };
    });
    return { ...best, A, feet };
  }
  cost(a: Pt, b: Pt): number {
    return this.best(a, b).cost;
  }
  /** The way from one place to another, or none where straight across is less. */
  way(a: Pt, b: Pt): Way | undefined {
    const { foot, node, start, cost, A, feet } = this.best(a, b);
    if (foot < 0) return undefined;
    const end = feet[foot]!;
    const mid: { at: Pt; on?: string }[] = [];
    let on: Foot;
    if (start >= 0) {
      on = A.feet[start]!;
      mid.push({ at: end.at, on: this.segs[on.seg]!.route });
    } else {
      const chain: number[] = [node];
      let n = A.from[node]!;
      while (n >= 0) {
        chain.push(n);
        n = A.from[n]!;
      }
      chain.reverse();
      on = A.feet[-1 - n]!;
      mid.push({ at: this.nodes[chain[0]!]!, on: this.segs[on.seg]!.route });
      for (let i = 1; i < chain.length; i++) {
        const e = this.next[chain[i - 1]!]!.filter((e) => e.to === chain[i]).reduce((m, e) => (e.len < m.len ? e : m));
        mid.push({ at: this.nodes[chain[i]!]!, on: this.segs[e.seg]?.route });
      }
      mid.push({ at: end.at, on: this.segs[end.seg]!.route });
    }
    const pts: Pt[] = [{ x: a.x, y: a.y }];
    const legs: (string | undefined)[] = [];
    const go = (q: Pt, r?: string) => {
      const last = pts.at(-1)!;
      if (gap(last, q) < 0.05) return;
      const was = pts.at(-2);
      // On in the same line on the same length: one leg.
      if (was && legs.at(-1) === r && Math.abs((last.x - was.x) * (q.y - last.y) - (last.y - was.y) * (q.x - last.x)) < 1e-6 * gap(was, last) * gap(last, q) && (last.x - was.x) * (q.x - last.x) + (last.y - was.y) * (q.y - last.y) > 0) pts[pts.length - 1] = q;
      else {
        pts.push(q);
        legs.push(r);
      }
    };
    for (const q of [...corner(a, on.at), on.at]) go(q);
    for (const m of mid) go(m.at, m.on);
    for (const q of [...corner(end.at, b), { x: b.x, y: b.y }]) go(q);
    return { pts, on: legs, cost };
  }
}

/** The order a bus takes: nearest next as the cable goes, then untangled. */
export function shortWay(start: Pt, items: Item[], far: (a: Pt, b: Pt) => number): Item[] {
  const places: Pt[] = [start, ...items];
  const d = places.map((a) => places.map((b) => (a === b ? 0 : far(a, b))));
  const left = new Set(items.keys());
  const out: number[] = [];
  let at = 0;
  while (left.size) {
    let n = -1;
    for (const i of left) if (n < 0 || d[at]![i + 1]! < d[at]![n + 1]!) n = i;
    left.delete(n);
    out.push(n + 1);
    at = n + 1;
  }
  const node = (i: number) => (i < 0 ? 0 : out[i]!);
  for (let pass = 0, better = true; better && pass < 40; pass++) {
    better = false;
    for (let i = 0; i < out.length - 1; i++)
      for (let j = i + 1; j < out.length; j++) {
        const more = j + 1 < out.length;
        const now = d[node(i - 1)]![out[i]!]! + (more ? d[out[j]!]![out[j + 1]!]! : 0);
        const then = d[node(i - 1)]![out[j]!]! + (more ? d[out[i]!]![out[j + 1]!]! : 0);
        if (then < now - 1e-6) {
          out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse());
          better = true;
        }
      }
  }
  return out.map((n) => items[n - 1]!);
}
