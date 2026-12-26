/** Searching a sheet for a type: its text for tags, its picture for the example symbols, off the page's own thread. */
import type { DeviceType, Item, Project, Sheet } from "../core/model";
import { type Found, suggest, takenBy } from "../core/link";
import type { Gray } from "../core/match";
import { greyPart, greySheet, sheetText } from "./pdf";
import type { Answer, Ask } from "./worker";

/** Pixels to a point: a symbol a few millimetres across still has its shape. */
const K = 2;
const LEAST = 0.48;
let last: { key: string; k: number; grey: Promise<Gray> } | undefined;
let worker: Worker | undefined;
let asked = 0;

function match(ask: Omit<Ask, "id">, progress: (x: number) => void): Promise<Found[]> {
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const w = worker;
  const id = ++asked;
  return new Promise((ok, no) => {
    const end = () => {
      w.removeEventListener("message", hear);
      w.removeEventListener("error", fail);
    };
    const fail = (e: ErrorEvent) => {
      end();
      worker = undefined;
      no(new Error(e.message || "The search stopped"));
    };
    const hear = (e: MessageEvent<Answer>) => {
      const a = e.data;
      if (a.id !== id) return;
      if ("done" in a) return progress(a.done);
      end();
      if ("error" in a) no(new Error(a.error));
      else ok(a.found);
    };
    w.addEventListener("message", hear);
    w.addEventListener("error", fail);
    w.postMessage({ id, ...ask } satisfies Ask);
  });
}

export async function search(project: string, p: Project, type: DeviceType, sheet: Sheet, progress: (x: number) => void): Promise<Item[]> {
  const { words, lines } = await sheetText(project, sheet);
  const taken = takenBy(p, type, lines);
  if (!type.examples.length) return suggest(type, sheet, words, undefined, taken);
  const k = Math.min(K, Math.sqrt(60e6 / (sheet.w * sheet.h)));
  const key = `${project}/${sheet.fileId}/${sheet.page}`;
  if (last?.key !== key) last = { key, k, grey: greySheet(project, sheet, k) };
  const grey = await last.grey.catch((e) => {
    last = undefined;
    throw e;
  });
  const examples: Gray[] = [];
  for (const e of type.examples) {
    const on = p.sheets.find((s) => s.id === e.sheetId);
    if (on) examples.push(await greyPart(project, on, e.box, k));
  }
  const px = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
  const found = await match({ sheet: grey, examples, threshold: LEAST, exclude: sheet.exclude.map(px), sizes: !!type.anySize, angles: !!type.anyAngle }, progress);
  return suggest(type, sheet, words, found.map((f) => ({ x: f.x / k, y: f.y / k, w: f.w / k, h: f.h / k, score: f.score })), taken);
}
