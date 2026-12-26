import { type Sheet, ratioOf } from "../core/model";

const LENGTHS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
/** The longest round length that fits: its metres, and how long that is on the screen. `k` is pixels to a point. */
export function scaleBar(k: number, mmPerPt: number, most = 190): { m: number; px: number } {
  const perM = (k * 1000) / mmPerPt;
  const m = LENGTHS.findLast((x) => x * perM <= most) ?? LENGTHS[0]!;
  return { m, px: m * perM };
}
/** A sheet's scale in a few words, and whether it was measured. */
export const scaleWords = (s: Sheet): string => (!s.scale ? "No scale set" : `1:${ratioOf(s.scale.mmPerPt)} ${s.scale.source === "measured" ? "measured" : "as stated"}`);
