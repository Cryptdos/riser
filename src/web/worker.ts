import { type Box, type Gray, type Match, findSimilar } from "../core/match";

export interface Ask {
  id: number;
  sheet: Gray;
  examples: Gray[];
  threshold: number;
  exclude: Box[];
  sizes: boolean;
  angles: boolean;
}
export type Answer = { id: number; done: number } | { id: number; found: Match[] } | { id: number; error: string };
const post = (a: Answer) => (self as unknown as Worker).postMessage(a);
self.onmessage = (e: MessageEvent<Ask>) => {
  const { id, sheet, examples, threshold, exclude, sizes, angles } = e.data;
  try {
    post({ id, found: findSimilar(sheet, examples, { threshold, exclude, sizes, angles, onProgress: (done) => post({ id, done }) }) });
  } catch (x) {
    post({ id, error: (x as Error).message });
  }
};
