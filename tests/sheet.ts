/** A made-up controls layout to test on: symbols turned and mirrored, tags beside most of them, a title block and a legend. */
import { PDFDocument, type PDFPage, StandardFonts, degrees, rgb } from "pdf-lib";
import type { Gray } from "../src/core/match";

export const W = 1200;
export const H = 800;
/** Each symbol's middle, from the top left, and its quarter turns. */
export const VAVS = [
  { tag: "VAV-01-001", x: 120, y: 120, turn: 0 },
  { tag: "VAV-01-002", x: 320, y: 120, turn: 1 },
  { tag: "VAV-01-003", x: 520, y: 120, turn: 2 },
  { tag: "VAV-01-004", x: 120, y: 420, turn: 3 },
  { tag: "", x: 320, y: 420, turn: 0 },
];
export const OUTSTATION = { tag: "OS-01-01", x: 820, y: 420 };
/** The symbol's strokes, from its middle: a box, a bar and a stub, so each turn of it looks different. */
const STROKES = [[-20, -9, 20, -9], [20, -9, 20, 9], [20, 9, -20, 9], [-20, 9, -20, -9], [-12, -9, -12, 9], [4, 0, 20, 0], [10, 9, 10, 15]] as const;
export const strokes = (v: { x: number; y: number; turn: number }) =>
  STROKES.map(([a, b, c, d]) => {
    const t = (x: number, y: number) => (v.turn === 1 ? [-y, x] : v.turn === 2 ? [-x, -y] : v.turn === 3 ? [y, -x] : [x, y]) as [number, number];
    const [p, q] = [t(a, b), t(c, d)];
    return [v.x + p[0], v.y + p[1], v.x + q[0], v.y + q[1]] as const;
  });

function draw(page: PDFPage, font: Awaited<ReturnType<PDFDocument["embedFont"]>>, opts: { rotate?: number; text?: boolean; rev?: string; shift?: number; gone?: string; tags?: Record<string, string> }) {
  // On a page turned 90° the content is written sideways, so it's upright as viewed.
  const at = (x: number, y: number) => (opts.rotate === 90 ? { x: y, y: x } : { x, y: H - y });
  const line = (x0: number, y0: number, x1: number, y1: number, t = 1) => page.drawLine({ start: at(x0, y0), end: at(x1, y1), thickness: t, color: rgb(0, 0, 0) });
  const text = (s: string, x: number, y: number, size = 8) => opts.text !== false && page.drawText(s, { ...at(x, y), size, font, rotate: degrees(opts.rotate === 90 ? 90 : 0) });
  for (const v of VAVS) {
    if (v.tag && v.tag === opts.gone) continue;
    const dx = v.tag === "VAV-01-002" ? (opts.shift ?? 0) : 0;
    for (const s of strokes({ ...v, x: v.x + dx })) line(...s);
    if (v.tag) text(opts.tags?.[v.tag] ?? v.tag, v.x + dx - 22, v.y - 26);
  }
  for (const [a, b, c, d] of [[-25, -12, 25, -12], [25, -12, 25, 12], [25, 12, -25, 12], [-25, 12, -25, -12]] as const) line(OUTSTATION.x + a, OUTSTATION.y + b, OUTSTATION.x + c, OUTSTATION.y + d);
  text(OUTSTATION.tag, OUTSTATION.x - 18, OUTSTATION.y + 3);
  // Walls, and a door.
  line(40, 260, 900, 260, 3);
  line(640, 60, 640, 700, 3);
  // The title block's strip, with the legend in it.
  line(960, 0, 960, H, 2);
  for (const s of strokes({ x: 1000, y: 100, turn: 0 })) line(...s);
  text("VAV/XX/XX", 975, 135);
  text("Variable air volume box", 1050, 135);
  text("Drawing title:", 975, 600);
  text("LEVEL 1 CONTROLS LAYOUT", 975, 614, 9);
  text("Drawing no:", 975, 650);
  text("EX-M-101", 975, 664, 9);
  text("Rev:", 1100, 650);
  text(opts.rev ?? "P1", 1100, 664, 9);
  text("Scale: 1:50 @ A1", 975, 700);
}
/** `tags` writes some of them wrongly: as drawings do. */
export async function sheet(opts: { rotate?: number; text?: boolean; pages?: number; rev?: string; shift?: number; gone?: string; tags?: Record<string, string> } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < (opts.pages ?? 1); i++) {
    const page = doc.addPage(opts.rotate === 90 ? [H, W] : [W, H]);
    if (opts.rotate) page.setRotation(degrees(opts.rotate));
    draw(page, font, opts);
  }
  return doc.save();
}

/** The same symbols as a raster, two pixels to a point. */
export function raster(list: { x: number; y: number; turn: number }[], w = 700, h = 500, k = 2): Gray {
  const g: Gray = { data: new Uint8Array(w * k * h * k).fill(255), w: w * k, h: h * k };
  for (const v of list)
    for (const [x0, y0, x1, y1] of strokes(v)) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * k);
      for (let i = 0; i <= n; i++) {
        const x = Math.round((x0 + ((x1 - x0) * i) / n) * k);
        const y = Math.round((y0 + ((y1 - y0) * i) / n) * k);
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) g.data[(y + dy) * g.w + x + dx] = 0;
      }
    }
  return g;
}
