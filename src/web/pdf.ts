/** Everything that reads a PDF in the browser: opening, drawing, its text, and the greyscale find-similar works on. */
import * as pdfjs from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Gray } from "../core/match";
import type { Rect, Sheet } from "../core/model";
import { type SheetText, type Word, splitLine } from "../core/text";
import { at } from "./api";

pdfjs.GlobalWorkerOptions.workerSrc = worker;
const own = (d: string) => new URL(`/pdfjs/${d}/`, location.href).href;
const docs = new Map<string, Promise<pdfjs.PDFDocumentProxy>>();

/** The parts of pdf.js that some PDFs need. */
const parts = () => ({ cMapUrl: own("cmaps"), cMapPacked: true, standardFontDataUrl: own("standard_fonts"), wasmUrl: own("wasm"), iccUrl: own("iccs"), isEvalSupported: false });
/** One that isn't a drawing of the project's. It takes the bytes over, so it's given a copy. */
export const readPdf = (bytes: Uint8Array) => pdfjs.getDocument({ data: bytes.slice(), ...parts() } as Parameters<typeof pdfjs.getDocument>[0]).promise;

export function openPdf(project: string, fileId: string): Promise<pdfjs.PDFDocumentProxy> {
  const key = `${project}/${fileId}`;
  let d = docs.get(key);
  if (!d) {
    d = pdfjs.getDocument({ url: at(project, `/drawings/${fileId}`), ...parts() } as Parameters<typeof pdfjs.getDocument>[0]).promise;
    docs.set(key, d);
    d.catch(() => docs.delete(key));
    // A few kept open; the oldest let go.
    if (docs.size > 6) {
      const [k, old] = docs.entries().next().value!;
      docs.delete(k);
      void old.then((x) => x.loadingTask.destroy()).catch(() => {});
    }
  }
  return d;
}
export const openPage = async (project: string, s: Pick<Sheet, "fileId" | "page">) => (await openPdf(project, s.fileId)).getPage(s.page);

/** Draw part of a page on a canvas: `k` pixels to a point, its top left at (x, y) points. */
export function paint(page: pdfjs.PDFPageProxy, canvas: HTMLCanvasElement, k: number, x = 0, y = 0) {
  return page.render({ canvas, viewport: page.getViewport({ scale: k }), transform: [1, 0, 0, 1, -x * k, -y * k], background: "#ffffff" });
}
async function grey(page: pdfjs.PDFPageProxy, k: number, r: Rect): Promise<Gray> {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(r.w * k));
  c.height = Math.max(1, Math.round(r.h * k));
  await paint(page, c, k, r.x, r.y).promise;
  const ctx = c.getContext("2d")!;
  const data = new Uint8Array(c.width * c.height);
  // A band at a time, to keep the memory down on a big sheet.
  for (let y = 0; y < c.height; y += 512) {
    const h = Math.min(512, c.height - y);
    const d = ctx.getImageData(0, y, c.width, h).data;
    for (let i = 0, o = y * c.width; i < d.length; i += 4) data[o++] = (d[i]! * 77 + d[i + 1]! * 150 + d[i + 2]! * 29) >> 8;
  }
  const out = { data, w: c.width, h: c.height };
  c.width = c.height = 0;
  return out;
}
export const greySheet = async (project: string, s: Sheet, k: number) => grey(await openPage(project, s), k, { x: 0, y: 0, w: s.w, h: s.h });
/** Part of a sheet, starting on a whole pixel so it lines up with the sheet's own. */
export async function greyPart(project: string, s: Sheet, box: Rect, k: number): Promise<Gray> {
  const x = Math.round(box.x * k) / k;
  const y = Math.round(box.y * k) / k;
  return grey(await openPage(project, s), k, { x, y, w: box.w, h: box.h });
}
export async function picture(project: string, s: Pick<Sheet, "fileId" | "page">, box: Rect, width: number): Promise<string> {
  const page = await openPage(project, s);
  const k = Math.min(8, width / box.w);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(box.w * k));
  c.height = Math.max(1, Math.round(box.h * k));
  await paint(page, c, k, box.x, box.y).promise;
  return c.toDataURL("image/png");
}
/** A whole page as a JPEG, for the bid pack where the PDF is locked. */
export async function pageJpeg(project: string, s: Sheet): Promise<Blob> {
  const page = await openPage(project, s);
  const k = Math.min(3, 7000 / Math.max(s.w, s.h));
  const c = document.createElement("canvas");
  c.width = Math.round(s.w * k);
  c.height = Math.round(s.h * k);
  await paint(page, c, k).promise;
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The drawing couldn't be made a picture"))), "image/jpeg", 0.88));
}

const texts = new Map<string, Promise<SheetText>>();
export function sheetText(project: string, s: Pick<Sheet, "fileId" | "page">): Promise<SheetText> {
  const key = `${project}/${s.fileId}/${s.page}`;
  let t = texts.get(key);
  if (!t) texts.set(key, (t = readText(project, s)));
  t.catch(() => texts.delete(key));
  return t;
}
async function readText(project: string, s: Pick<Sheet, "fileId" | "page">): Promise<SheetText> {
  const page = await openPage(project, s);
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const lines: Word[] = [];
  const words: Word[] = [];
  for (const i of content.items) {
    if (!("str" in i) || !i.str.trim()) continue;
    const m = pdfjs.Util.transform(vp.transform, i.transform) as number[];
    const [a, b, c, d, e, f] = m as [number, number, number, number, number, number];
    const al = Math.hypot(a, b) || 1;
    const h = Math.hypot(c, d) || 1;
    // The width is in the page's units, before it's turned or scaled for viewing.
    const len = i.width * Math.hypot(vp.transform[0]!, vp.transform[1]!);
    const dir = { x: a / al, y: b / al };
    const xs = [e, e + dir.x * len, e + c, e + dir.x * len + c];
    const ys = [f, f + dir.y * len, f + d, f + dir.y * len + d];
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) || h, h: Math.max(...ys) - Math.min(...ys) || h };
    const line = { text: i.str, box };
    lines.push({ text: i.str.trim(), box });
    words.push(...splitLine(line, dir));
  }
  return { lines, words };
}
