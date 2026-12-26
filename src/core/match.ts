/**
 * Find similar: normalised cross-correlation of one or more example symbols over a sheet's greyscale raster, in the
 * eight ways a symbol can be turned or mirrored. Coarse over the whole sheet, then refined at full resolution. Pure
 * functions, so it runs in the browser's worker and in tests alike.
 */
export interface Gray {
  data: Uint8Array;
  w: number;
  h: number;
}
/** A box in the raster's pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Match extends Box {
  score: number;
  /** Quarter turns clockwise, and whether it's mirrored. */
  turn: number;
  mirror: boolean;
  /** Which example it matched. */
  example: number;
}
export interface MatchOptions {
  /** The least score kept, 0 to 1. */
  threshold: number;
  /** Boxes a symbol's centre can't be in: the title block, the legend. */
  exclude?: Box[];
  turns?: boolean;
  /** Look for it drawn larger and smaller too. */
  sizes?: boolean;
  /** Look for it at any angle, not only square to the sheet. */
  angles?: boolean;
  onProgress?: (done: number) => void;
}

interface Template {
  /** Zero-mean values, and their sum of squares. */
  v: Float32Array;
  w: number;
  h: number;
  norm: number;
  /** Mean ink, for passing over windows with far too little or too much on them. */
  mean: number;
  turn: number;
  mirror: boolean;
  example: number;
}

export function crop(g: Gray, b: Box): Gray {
  const x0 = Math.max(0, Math.round(b.x));
  const y0 = Math.max(0, Math.round(b.y));
  const w = Math.max(1, Math.min(g.w - x0, Math.round(b.w)));
  const h = Math.max(1, Math.min(g.h - y0, Math.round(b.h)));
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) data.set(g.data.subarray((y0 + y) * g.w + x0, (y0 + y) * g.w + x0 + w), y * w);
  return { data, w, h };
}

/** Shrink by a whole number of pixels, averaging. */
export function shrink(g: Gray, n: number): Gray {
  if (n <= 1) return g;
  const w = Math.floor(g.w / n);
  const h = Math.floor(g.h / n);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = 0; j < n; j++) {
        const o = (y * n + j) * g.w + x * n;
        for (let i = 0; i < n; i++) s += g.data[o + i]!;
      }
      data[y * w + x] = s / (n * n);
    }
  return { data, w, h };
}

export function turned(g: Gray, turn: number, mirror: boolean): Gray {
  const sideways = turn % 2 === 1;
  const w = sideways ? g.h : g.w;
  const h = sideways ? g.w : g.h;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sx = x;
      let sy = y;
      if (turn === 1) [sx, sy] = [y, g.h - 1 - x];
      else if (turn === 2) [sx, sy] = [g.w - 1 - x, g.h - 1 - y];
      else if (turn === 3) [sx, sy] = [g.w - 1 - y, x];
      if (mirror) sx = g.w - 1 - sx;
      data[y * w + x] = g.data[sy * g.w + sx]!;
    }
  return { data, w, h };
}

/** A symbol drawn at another size, or turned by any angle on clear paper. */
export function reshaped(g: Gray, size: number, degrees: number): Gray {
  if (size === 1 && !degrees) return g;
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const w = Math.max(1, Math.round((g.w * Math.abs(c) + g.h * Math.abs(s)) * size));
  const h = Math.max(1, Math.round((g.w * Math.abs(s) + g.h * Math.abs(c)) * size));
  const data = new Uint8Array(w * h);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= g.w || y >= g.h ? 255 : g.data[y * g.w + x]!);
  // Averaged over the piece of the original each pixel covers, so thin lines aren't lost in a smaller one.
  const n = Math.max(2, Math.ceil(1 / size) + 1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const dx = (x + (i + 0.5) / n - w / 2) / size;
          const dy = (y + (j + 0.5) / n - h / 2) / size;
          sum += at(Math.floor(dx * c + dy * s + g.w / 2), Math.floor(dy * c - dx * s + g.h / 2));
        }
      data[y * w + x] = sum / (n * n);
    }
  return { data, w, h };
}
const SIZES = [0.7, 0.84, 1.19, 1.42];
const ANGLES = [15, 30, 45, 60, 75];

/** Lightly blurred (3 × 3), so a line half a pixel out still counts. */
function soften(g: Gray): Gray {
  const { w, h, data: d } = g;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * w + x;
      tmp[o] = (d[x ? o - 1 : o]! + 2 * d[o]! + d[x < w - 1 ? o + 1 : o]!) >> 2;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * w + x;
      out[o] = (tmp[y ? o - w : o]! + 2 * tmp[o]! + tmp[y < h - 1 ? o + w : o]!) >> 2;
    }
  return { data: out, w, h };
}

function template(g: Gray, turn: number, mirror: boolean, example: number): Template {
  const n = g.w * g.h;
  let s = 0;
  for (let i = 0; i < n; i++) s += g.data[i]!;
  const m = s / n;
  const v = new Float32Array(n);
  let q = 0;
  for (let i = 0; i < n; i++) {
    v[i] = g.data[i]! - m;
    q += v[i]! * v[i]!;
  }
  return { v, w: g.w, h: g.h, norm: Math.sqrt(q), mean: 255 - m, turn, mirror, example };
}

/** Running sums, for a window's mean and spread at once. */
function sums(g: Gray): { s: Float64Array; q: Float64Array; w: number } {
  const w = g.w + 1;
  const s = new Float64Array(w * (g.h + 1));
  const q = new Float64Array(w * (g.h + 1));
  for (let y = 0; y < g.h; y++) {
    let a = 0;
    let b = 0;
    for (let x = 0; x < g.w; x++) {
      const v = g.data[y * g.w + x]!;
      a += v;
      b += v * v;
      s[(y + 1) * w + x + 1] = s[y * w + x + 1]! + a;
      q[(y + 1) * w + x + 1] = q[y * w + x + 1]! + b;
    }
  }
  return { s, q, w };
}

function scoreAt(g: Gray, I: ReturnType<typeof sums>, t: Template, x: number, y: number): number {
  const n = t.w * t.h;
  const a = y * I.w + x;
  const b = a + t.w;
  const c = a + t.h * I.w;
  const d = c + t.w;
  const s = I.s[d]! - I.s[b]! - I.s[c]! + I.s[a]!;
  const ink = 255 - s / n;
  if (ink < t.mean * 0.5 || ink > t.mean * 1.9 + 8) return 0;
  const spread = I.q[d]! - I.q[b]! - I.q[c]! + I.q[a]! - (s * s) / n;
  if (spread < t.norm * t.norm * 0.2) return 0;
  let dot = 0;
  let k = 0;
  for (let j = 0; j < t.h; j++) {
    let o = (y + j) * g.w + x;
    for (let i = 0; i < t.w; i++) dot += t.v[k++]! * g.data[o++]!;
  }
  return dot / (t.norm * Math.sqrt(spread));
}

const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** How much two boxes share, of the smaller one. */
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w <= 0 || h <= 0 ? 0 : (w * h) / Math.min(a.w * a.h, b.w * b.h);
}

/** The best of those that lie over each other. */
export function best<T extends Match>(list: T[], share = 0.35): T[] {
  const out: T[] = [];
  for (const m of [...list].sort((a, b) => b.score - a.score)) if (!out.some((o) => overlap(o, m) > share)) out.push(m);
  return out;
}

export function findSimilar(sheet: Gray, examples: Gray[], opts: MatchOptions): Match[] {
  const soft = soften(sheet);
  const fineI = sums(soft);
  const all: Match[] = [];
  const shapes: [number, number][] = [[1, 0], ...(opts.sizes ? SIZES.map((k): [number, number] => [k, 0]) : []), ...(opts.angles ? ANGLES.map((a): [number, number] => [1, a]) : [])];
  const ways = opts.turns === false ? [[0, false]] : [0, 1, 2, 3].flatMap((t) => [[t, false], [t, true]]);
  let done = 0;
  examples.forEach((drawn, e) => shapes.forEach(([size, angle]) => {
    const ex = reshaped(drawn, size, angle);
    // Coarse enough to be quick, fine enough that the symbol is still itself.
    const n = Math.max(1, Math.min(6, Math.floor(Math.min(Math.sqrt((ex.w * ex.h) / 260), Math.min(ex.w, ex.h) / 7))));
    const small = shrink(soft, n);
    const I = n === 1 ? fineI : sums(small);
    for (const [turn, mirror] of ways as [number, boolean][]) {
      const way = soften(turned(ex, turn, mirror));
      const fine = template(way, turn, mirror, e);
      const coarse = template(shrink(way, n), turn, mirror, e);
      const W = small.w - coarse.w;
      const H = small.h - coarse.h;
      if (W <= 0 || H <= 0 || fine.norm === 0) continue;
      const row = W + 1;
      const map = new Float32Array(row * (H + 1));
      for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) map[y * row + x] = scoreAt(small, I, coarse, x, y);
      const least = opts.threshold * 0.72;
      for (let y = 0; y <= H; y++)
        for (let x = 0; x <= W; x++) {
          const s = map[y * row + x]!;
          if (s < least) continue;
          let top = true;
          for (let j = -2; j <= 2 && top; j++)
            for (let i = -2; i <= 2; i++) {
              const yy = y + j;
              const xx = x + i;
              if (yy < 0 || xx < 0 || yy > H || xx > W) continue;
              const o = map[yy * row + xx]!;
              if (o > s || (o === s && (j < 0 || (j === 0 && i < 0)))) {
                top = false;
                break;
              }
            }
          if (!top) continue;
          let b = 0;
          let bx = 0;
          let by = 0;
          for (let j = -n - 1; j <= n + 1; j++)
            for (let i = -n - 1; i <= n + 1; i++) {
              const xx = x * n + i;
              const yy = y * n + j;
              if (xx < 0 || yy < 0 || xx + fine.w > soft.w || yy + fine.h > soft.h) continue;
              const v = scoreAt(soft, fineI, fine, xx, yy);
              if (v > b) [b, bx, by] = [v, xx, yy];
            }
          if (b < opts.threshold) continue;
          if (opts.exclude?.some((z) => inside(z, bx + fine.w / 2, by + fine.h / 2))) continue;
          all.push({ x: bx, y: by, w: fine.w, h: fine.h, score: b, turn, mirror, example: e });
        }
      opts.onProgress?.(++done / (examples.length * shapes.length * ways.length));
    }
  }));
  return best(all);
}
