/** The title block's strip down the right or along the foot of a sheet, found by the line that divides it off. */
import type { Gray } from "./match";
import type { Rect } from "./model";

export function titleStrip(g: Gray, k: number): Rect | undefined {
  const dark = (x: number, y: number) => g.data[y * g.w + x]! < 150;
  const longest = (n: number, at: (i: number) => boolean) => {
    let best = 0;
    let run = 0;
    let miss = 0;
    for (let i = 0; i < n; i++) {
      if (at(i)) {
        run += miss + 1;
        miss = 0;
        best = Math.max(best, run);
      } else if (++miss > 2) run = miss = 0;
    }
    return best;
  };
  const W = g.w / k;
  const H = g.h / k;
  for (let x = Math.floor(g.w * 0.62); x < g.w * 0.955; x++) if (longest(g.h, (y) => dark(x, y)) > g.h * 0.85) return { x: x / k, y: 0, w: W - x / k, h: H };
  for (let y = Math.floor(g.h * 0.66); y < g.h * 0.95; y++) if (longest(g.w, (x) => dark(x, y)) > g.w * 0.85) return { x: 0, y: y / k, w: W, h: H - y / k };
  return undefined;
}
