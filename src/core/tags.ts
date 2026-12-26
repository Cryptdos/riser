/** Tags as drawings really give them: misspelt, repeated, from another floor or missing. What's doubtful is said, and what it may mean offered; a person decides. */
import { type DeviceType, type Doubt, type Item, type Project, type Rect, sheetName } from "./model";
import { type Word, isGeneric, isPlaceholder, patternTest } from "./text";

/** What the drawing says at an item: nothing where it has no tag of its own, whatever it's been called since. */
export const printedOf = (i: Item): string => i.printed ?? (i.tagAt && !i.autoTag ? i.tag : "");
/** Tagged by a person otherwise than the drawing has it. */
export const corrected = (i: Item): boolean => !!i.printed && i.printed !== i.tag;
/** A symbol the drawing gives no tag, numbered by us or by a person. */
export const untagged = (i: Item): boolean => !!i.flags?.includes("no-tag") || (i.printed === "" && !i.tagAt);

/** Give an item another tag, keeping what the drawing says. What's named after it (its sensor) follows. */
export function retag(p: Project, i: Item, tag: string): void {
  const v = tag.trim();
  if (!v || v === i.tag) return;
  const was = i.tag;
  if (i.printed === undefined && i.source !== "manual") i.printed = printedOf(i);
  i.tag = v;
  delete i.autoTag;
  if (i.printed && i.printed === v) delete i.printed;
  if (i.flags) i.flags = i.flags.filter((f) => f !== "no-tag" && f !== "renumbered");
  // Asked again of its new tag.
  delete i.fine;
  renameAfter(p, i, was);
}
/** What was added to an item and named after it goes by its new name. */
export function renameAfter(p: Project, i: Item, was: string): void {
  if (was) for (const c of p.items) if (c.added && c.tag.startsWith(`${was}-`) && Object.values(c.from ?? {}).includes(i.id)) c.tag = i.tag + c.tag.slice(was.length);
}
/** Say an item is another type than it was found as, so that search doesn't bring it back. */
export function retype(i: Item, typeId: string): void {
  if (i.typeId === typeId) return;
  if (i.source !== "manual") i.was ??= i.typeId;
  i.typeId = typeId;
  if (i.was === typeId) delete i.was;
}
/** A person has looked, and it's right as it is. */
export function settle(i: Item, ...d: Doubt[]): void {
  i.flags = i.flags?.filter((f) => !d.includes(f));
  i.fine = [...new Set([...(i.fine ?? []), ...d])];
}

const SEP = /[-/_. ]+/;
const shape = (s: string) => s.toUpperCase().replace(/\d/g, "9");
/** The commonest of a list, and how many it has. */
function most(list: string[]): { v: string; n: number } {
  const m = new Map<string, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].map(([v, n]) => ({ v, n })).sort((a, b) => b.n - a.n)[0] ?? { v: "", n: 0 };
}
/** One letter wrong, missing, extra, or two changed about. */
export function oneOut(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** The code and separator a type's pattern starts with: VAV and - of `VAV-*`. */
const starts = (type: Pick<DeviceType, "pattern">) => type.pattern.split(",").flatMap((x) => { const m = /^\s*([A-Za-z]+)([-/_.]?)[*#]\s*$/.exec(x); return m ? [{ code: m[1]!.toUpperCase(), sep: m[2]! }] : []; });

/** What a tag like one of a type's was probably meant to be: a letter O for a nought, a gap for a dash, a digit short, a letter wrong. */
export function meantTag(text: string, type: Pick<DeviceType, "pattern">, usual: string): string | undefined {
  const t = text.toUpperCase().replace(/^[^A-Z0-9]+|[^A-Z0-9)]+$/g, "");
  if (!/\d|[-/_. ]O/.test(t)) return undefined;
  for (const { code, sep } of starts(type)) {
    // The code is up to its first separator, or its first digit where that was left out.
    const m = /^([A-Z0-9]*?[A-Z])[-/_. ]+(.+)$/.exec(t) ?? /^([A-Z]+)(\d.*)$/.exec(t);
    if (!m || (m[1] !== code && !(code.length >= 3 && oneOut(m[1]!, code)))) continue;
    const want = usual ? usual.split(SEP).slice(sep ? 1 : 0) : [];
    const rest = m[2]!.split(SEP).filter(Boolean).map((x, k) => {
      const w = want[k];
      const digits = x.replace(/O/g, "0").replace(/[IL]/g, "1");
      // Only where a number's wanted: an L of a level stays.
      const y = /^\d+$/.test(digits) && (w === undefined ? /\d/.test(x) : /^9+$/.test(w)) ? digits : x;
      return w && /^9+$/.test(w) && /^\d+$/.test(y) ? (y.length < w.length ? y.padStart(w.length, "0") : y.length > w.length && /^0+$/.test(y.slice(0, y.length - w.length)) ? y.slice(-w.length) : y) : y;
    });
    const join = usual.match(/[-/_. ]+/g) ?? [];
    const v = sep ? code + rest.map((x, k) => (join[k] ?? sep) + x).join("") : code + rest.join("");
    if (usual && shape(v) !== usual) continue;
    if (v !== text && patternTest(type.pattern)(v)) return v;
  }
  return undefined;
}
/** How a type's tags usually go, such as VAV-99-999, where most of them agree. */
export function usualShape(tags: string[]): string {
  const m = most(tags.map(shape));
  return m.n >= 3 && m.n >= tags.length * 0.6 ? m.v : "";
}

/** Tags drawn in two or three pieces of text (`VAV 01-003`) as one. */
export function joined(words: Word[], codes: string[]): Word[] {
  const out: Word[] = [];
  const next = (a: Word) =>
    words.find((b) => b !== a && /^[-/_.]?[\dO]/.test(b.text) && Math.abs(b.box.y + b.box.h / 2 - a.box.y - a.box.h / 2) < Math.min(a.box.h, b.box.h) * 0.5 && b.box.x - a.box.x - a.box.w > -1 && b.box.x - a.box.x - a.box.w < Math.max(a.box.h, b.box.h) * 0.9);
  for (const w of words) {
    if (!codes.some((c) => w.text.toUpperCase().replace(/[-/_.]$/, "") === c)) continue;
    let whole = w;
    for (let n = 0; n < 3; n++) {
      const b = next(whole);
      if (!b) break;
      const [x, y] = [Math.min(whole.box.x, b.box.x), Math.min(whole.box.y, b.box.y)];
      whole = { text: `${whole.text}${/[-/_.]$/.test(whole.text) || /^[-/_.]/.test(b.text) ? "" : " "}${b.text}`, box: { x, y, w: b.box.x + b.box.w - x, h: Math.max(whole.box.y + whole.box.h, b.box.y + b.box.h) - y } };
    }
    if (whole !== w) out.push(whole);
  }
  return out;
}
/** Words that aren't a type's tags as written, but were probably meant to be. `taken` says which are another's. */
export function nearTags(type: DeviceType, words: Word[], tags: Word[], taken: (s: string) => boolean = () => false): Word[] {
  if (!type.pattern || isGeneric(type.pattern)) return [];
  const usual = usualShape(tags.map((t) => t.text));
  const test = patternTest(type.pattern);
  const codes = starts(type).map((x) => x.code);
  if (!codes.length) return [];
  const list = [...joined(words, codes), ...words].filter((w) => !test(w.text) && !isPlaceholder(w.text) && !taken(w.text) && meantTag(w.text, type, usual));
  // Another family one letter away (CAV by VAV), or numbered another way, has as many of its own: a slip has one or two.
  const of = (w: Word) => /^[A-Za-z]+[-/_. ]?/.exec(w.text)?.[0].toUpperCase() ?? "";
  return list.filter((w) => list.filter((o) => of(o) === of(w)).length <= Math.max(codes.includes(of(w).replace(/[-/_. ]$/, "")) ? 2 : 1, Math.floor(tags.length / 5)));
}

export interface Issue {
  kind: Doubt;
  text: string;
  /** What it may be instead, the likeliest first. */
  meant?: string;
}
/** Numbers missing from the run a tag is in, then the next after it. */
export function freeTags(p: Project, i: Item, most = 12): string[] {
  const m = /^(.*?)(\d+)$/.exec(i.tag);
  if (!m) return [];
  const used = new Set<string>();
  const nums: number[] = [];
  for (const o of p.items) {
    if (o.status === "rejected") continue;
    used.add(o.tag);
    const x = o.typeId === i.typeId ? /^(.*?)(\d+)$/.exec(o.tag) : null;
    if (x && x[1] === m[1]) nums.push(Number(x[2]));
  }
  const [lo, hi] = [Math.min(...nums), Math.max(...nums)];
  const out: string[] = [];
  for (let n = lo; out.length < most && n < hi + 4 && n < lo + 2000; n++) {
    const t = m[1] + String(n).padStart(m[2]!.length, "0");
    if (!used.has(t)) out.push(t);
  }
  return out;
}

const SAYS: Partial<Record<Doubt, string>> = {
  "no-tag": "The drawing gives this symbol no tag",
  "no-symbol": "No symbol was found beside this tag",
  gone: "It isn't on the new revision",
  "check-position": "Its tag moved with the new revision. See it's still on its symbol",
  renumbered: "The new revision gives it another tag than before",
};
/** What's worth a second look at each item, whether or not it's been adopted. */
export function doubts(p: Project): Map<string, Issue[]> {
  const out = new Map<string, Issue[]>();
  const say = (i: Item, x: Issue) => !i.fine?.includes(x.kind) && out.set(i.id, [...(out.get(i.id) ?? []), x]);
  const types = new Map(p.types.map((t) => [t.id, t]));
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const items = p.items.filter((i) => i.status !== "rejected");
  for (const i of items) for (const f of i.flags ?? []) say(i, { kind: f, text: SAYS[f]! });

  const same = new Map<string, Item[]>();
  for (const i of items) if (i.tag && types.get(i.typeId)?.kind !== "riser") same.set(i.tag, [...(same.get(i.tag) ?? []), i]);
  for (const [tag, list] of same) {
    if (list.length < 2) continue;
    const free = freeTags(p, list[0]!, 1)[0];
    for (const i of list) {
      const on = [...new Set(list.filter((o) => o !== i).map((o) => o.sheetId))].map((s) => (s === i.sheetId ? "this sheet" : sheetName(sheets.get(s)!)));
      say(i, { kind: "duplicate", text: `${tag} is on ${list.length} items, ${list.length === 2 ? "the other" : "the others"} on ${on.join(" and ")}`, ...(free ? { meant: free } : {}) });
    }
  }

  // Only tags read from a drawing: what a person has typed is what they meant.
  const read = items.filter((i) => i.tag && i.tagAt && i.printed === undefined && !i.autoTag);
  const groups = new Map<string, Item[]>();
  for (const i of read) groups.set(i.typeId, [...(groups.get(i.typeId) ?? []), i]);
  for (const [id, list] of groups) {
    const type = types.get(id)!;
    if (isGeneric(type.pattern)) continue;
    const all = items.filter((i) => i.typeId === id && i.tag && !i.autoTag && !i.added).map((i) => i.tag);
    const usual = usualShape(all);
    const odd = new Set<Item>();
    for (const i of list) {
      if (patternTest(type.pattern)(i.tag) && (!usual || shape(i.tag) === usual)) continue;
      const meant = meantTag(i.tag, type, usual);
      const alone = all.length >= 8 && all.filter((t) => shape(t) === shape(i.tag)).length === 1;
      if (!meant && !alone) continue;
      odd.add(i);
      say(i, { kind: "odd", text: `The drawing reads ${i.tag}, not like the others${meant ? "" : ` (${most(all).v})`}`, ...(meant ? { meant } : {}) });
    }
    // The middle of a tag is its floor or its area: nearly always the same all over a sheet.
    const bySheet = new Map<string, { i: Item; s: string[]; j: string[] }[]>();
    for (const i of list) {
      if (odd.has(i)) continue;
      const s = i.tag.split(/[-/_.]/);
      if (s.length >= 3) bySheet.set(i.sheetId, [...(bySheet.get(i.sheetId) ?? []), { i, s, j: i.tag.match(/[-/_.]/g)! }]);
    }
    for (const x of bySheet.values()) {
      const n = most(x.map((y) => String(y.s.length)));
      const alike = x.filter((y) => y.s.length === Number(n.v));
      for (let k = 1; k < Number(n.v) - 1; k++) {
        const m = most(alike.map((y) => y.s[k]!));
        if (m.n < 3 || m.n < alike.length * 0.75) continue;
        for (const { i, s, j } of alike) {
          if (s[k] === m.v) continue;
          const meant = s.map((v, q) => (q === k ? m.v : v) + (j[q] ?? "")).join("");
          say(i, { kind: "floor", text: `${i.tag} is among ${s[0]}${j[0]}${s.slice(1, k).map((v, q) => v + j[q + 1]).join("")}${m.v} tags on this sheet`, ...(all.includes(meant) ? {} : { meant }) });
        }
      }
    }
  }
  return out;
}
/** Whether two boxes are the same words on a drawing. */
export const samePlace = (a: Rect, b: Rect): boolean => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 && w * h > 0.5 * Math.min(a.w * a.h, b.w * b.h);
};
