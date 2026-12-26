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

/** The order that takes the least cable in and out of every device from where it starts; closed, it comes back there. */
function tour(d: number[][], on: number[], closed: boolean): { order: number[]; cost: number } {
  const left = new Set(on);
  const out: number[] = [];
  let at = 0;
  while (left.size) {
    let n = -1;
    for (const i of left) if (n < 0 || d[at]![i]! < d[at]![n]!) n = i;
    left.delete(n);
    out.push(n);
    at = n;
  }
  const N = out.length;
  const node = (i: number) => (i < 0 ? 0 : out[i]!);
  // Past the last, a ring goes back to the start; a bus just ends.
  const leg = (a: number, i: number) => (i < N ? d[a]![out[i]!]! : closed ? d[a]![0]! : 0);
  for (let pass = 0, better = true; better && pass < 40; pass++) {
    better = false;
    // Untangle: a stretch turned round.
    for (let i = 0; i < N - 1; i++)
      for (let j = i + 1; j < N; j++) {
        const now = d[node(i - 1)]![out[i]!]! + leg(out[j]!, j + 1);
        const then = d[node(i - 1)]![out[j]!]! + leg(out[i]!, j + 1);
        if (then < now - 1e-6) {
          out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse());
          better = true;
        }
      }
    // Move one, or a few together, to between two others.
    if (N > 150) continue;
    for (let len = 1; len <= 3; len++)
      for (let i = 0; i + len <= N; i++) {
        const [a, b] = [out[i]!, out[i + len - 1]!];
        const before = node(i - 1);
        const saved = d[before]![a]! + leg(b, i + len) - (i + len < N || closed ? leg(before, i + len) : 0);
        let best = 1e-6;
        let to: { j: number; turn: boolean } | undefined;
        const rest = [...out.slice(0, i), ...out.slice(i + len)];
        for (let j = 0; j <= rest.length; j++) {
          if (j === i) continue;
          const p = j ? rest[j - 1]! : 0;
          const last = j === rest.length;
          const q = last ? 0 : rest[j]!;
          for (const turn of [false, true]) {
            const [s, e] = turn ? [b, a] : [a, b];
            const added = d[p]![s]! + (last && !closed ? 0 : d[e]![q]! - d[p]![q]!);
            if (saved - added > best) [best, to] = [saved - added, { j, turn }];
          }
        }
        if (to) {
          const seg = out.slice(i, i + len);
          rest.splice(to.j, 0, ...(to.turn ? seg.reverse() : seg));
          out.splice(0, N, ...rest);
          better = true;
        }
      }
  }
  return { order: out, cost: out.reduce((s, n, i) => s + d[node(i - 1)]![n]!, 0) + (closed && N ? d[out[N - 1]!]![0]! : 0) };
}
/** Devices put a few to a radial, each near the next, wherever a link is less cable than another run from the start. */
export function pairUp(start: Pt, items: Item[], most: number, far: (a: Pt, b: Pt) => number): Item[][] {
  const places: Pt[] = [start, ...items];
  const d = places.map((a) => places.map((b) => (a === b ? 0 : far(a, b))));
  for (let i = 0; i < d.length; i++) for (let j = 0; j < i; j++) d[i]![j] = d[j]![i] = Math.min(d[i]![j]!, d[j]![i]!);
  let groups = items.map((_, i) => tour(d, [i + 1], false));
  while (groups.length > 1) {
    let best: { a: number; b: number; as: (typeof groups)[number]; saved: number } | undefined;
    for (let a = 0; a < groups.length; a++)
      for (let b = a + 1; b < groups.length; b++) {
        const [x, y] = [groups[a]!, groups[b]!];
        if (x.order.length + y.order.length > most) continue;
        const as = tour(d, [...x.order, ...y.order], false);
        const saved = x.cost + y.cost - as.cost;
        if (saved > (best?.saved ?? 1e-6)) best = { a, b, as, saved };
      }
    if (!best) break;
    groups[best.a] = best.as;
    groups.splice(best.b, 1);
  }
  // Pairing the closest first can leave poor ones at the end: swap or move any where that's less in all.
  for (let pass = 0, better = true; better && pass < 20; pass++) {
    better = false;
    for (let a = 0; a < groups.length; a++)
      for (let b = a + 1; b < groups.length; b++)
        for (const x of [...groups[a]!.order, 0])
          for (const y of [...groups[b]!.order, 0]) {
            const [A, B] = [groups[a]!, groups[b]!];
            if (x === y || (x && !A.order.includes(x)) || (y && !B.order.includes(y))) continue;
            const one = [...A.order.filter((i) => i !== x), ...(y ? [y] : [])];
            const two = [...B.order.filter((i) => i !== y), ...(x ? [x] : [])];
            if (one.length > most || two.length > most) continue;
            const [p, q] = [tour(d, one, false), tour(d, two, false)];
            if (p.cost + q.cost < A.cost + B.cost - 1e-6) {
              [groups[a], groups[b]] = [p, q];
              better = true;
            }
          }
    groups = groups.filter((g) => g.order.length);
  }
  return groups.map((g) => g.order.map((i) => items[i - 1]!));
}
/** Devices shared between a number of rings or buses from one place, near enough alike in size, for the least cable. */
export function shareOut(start: Pt, items: Item[], n: number, far: (a: Pt, b: Pt) => number, closed: boolean): Item[][] {
  if (!items.length) return [];
  const places: Pt[] = [start, ...items];
  const d = places.map((a) => places.map((b) => (a === b ? 0 : far(a, b))));
  // The way there and back can come out a hair apart.
  for (let i = 0; i < d.length; i++) for (let j = 0; j < i; j++) d[i]![j] = d[j]![i] = Math.min(d[i]![j]!, d[j]![i]!);
  const all = [...items.keys()].map((i) => i + 1);
  const loops = Math.max(1, Math.min(n, items.length));
  const round = tour(d, all, loops > 1 || closed);
  let best = [round.order];
  if (loops > 1) {
    // One ring round everything, cut into as many: from each place it could be cut, the least of them.
    const N = all.length;
    const sizes = Array.from({ length: loops }, (_, i) => Math.floor(((i + 1) * N) / loops) - Math.floor((i * N) / loops));
    const step = Math.max(1, Math.ceil(Math.ceil(N / loops) / 24));
    let least = Infinity;
    for (let from = 0; from < Math.ceil(N / loops); from += step) {
      const turned = [...round.order.slice(from), ...round.order.slice(0, from)];
      let at = 0;
      const cut = sizes.map((k) => tour(d, turned.slice(at, (at += k)), closed));
      const cost = cut.reduce((s, c) => s + c.cost, 0);
      if (cost < least - 1e-6) {
        least = cost;
        best = cut.map((c) => c.order);
      }
    }
  }
  return best.map((o) => o.map((i) => items[i - 1]!));
}
