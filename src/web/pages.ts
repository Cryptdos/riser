/** Pages as they're typed for printing: 1, 3-5. */
export function readPages(text: string, most: number): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/g)) {
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    for (let n = Math.max(1, Math.min(a, b)); n <= Math.min(most, Math.max(a, b)); n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}
export const sayPages = (pages: number[]): string =>
  pages.reduce<number[][]>((s, n) => (s.at(-1)?.[1] === n - 1 ? (s.at(-1)![1] = n) : s.push([n, n]), s), []).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
/** Those that look like drawings in among letters and schedules: well over the size of the smallest, or all of them where they're much of a size. */
export function drawingPages(sizes: { w: number; h: number }[]): number[] {
  const area = sizes.map((s) => s.w * s.h);
  const least = Math.min(...area);
  const big = area.flatMap((a, i) => (a > least * 1.8 ? [i + 1] : []));
  return big.length ? big : sizes.map((_, i) => i + 1);
}
