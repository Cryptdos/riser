/** Putting a sheet's tags and its matched symbols together into suggestions for a person to adopt or reject. */
import { overlap } from "./match";
import { type DeviceType, type Flag, type Item, type Project, type Rect, type Sheet, newId, rectOf, within } from "./model";
import { joined, nearTags, printedOf, renameAfter, samePlace } from "./tags";
import { type Word, isGeneric, isPlaceholder, legendName, patternTest } from "./text";
import { usualName } from "./presets";

/** A symbol found, in the sheet's points. */
export interface Found extends Rect {
  score: number;
}
/** A symbol a tag stands beside is taken at this likeness: the tag bears it out. */
const WITH_TAG = 0.5;

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
/** The gap between two boxes, edge to edge, a little of their middles' distance added so the nearer of two touching wins. */
export function gap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  const [p, q] = [centre(a), centre(b)];
  return Math.hypot(dx, dy) + 0.05 * Math.hypot(p.x - q.x, p.y - q.y);
}

/** Where the scores fall off: the symbol above it, lookalikes below. */
export function cutOff(scores: number[]): number {
  const s = scores.filter((x) => x >= 0.45).sort((a, b) => b - a);
  let at = 0.65;
  let most = 0.09;
  for (let i = 1; i < s.length; i++) {
    const d = s[i - 1]! - s[i]!;
    if (d > most && s[i - 1]! > 0.6) [most, at] = [d, (s[i - 1]! + s[i]!) / 2];
  }
  return Math.max(0.5, at);
}

export function tagsOn(type: DeviceType, sheet: Sheet, words: Word[]): Word[] {
  const test = patternTest(type.pattern);
  return words.filter((w) => test(w.text) && !isPlaceholder(w.text) && !sheet.exclude.some((z) => within(z, centre(w.box))));
}

/** Another's tag: one that a different type of the project's covers. */
export const takenBy = (p: Project, type: DeviceType, lines: Word[] = []) => {
  const known = new Map<string, boolean>();
  const others = p.types.filter((t) => t.id !== type.id && t.pattern && !isGeneric(t.pattern)).map((t) => patternTest(t.pattern));
  // Or one the legend, or usual practice, gives a meaning of its own: CAV isn't VAV misspelt.
  const own = (code: string) => {
    if (!known.has(code)) known.set(code, !!code && code !== type.code.toUpperCase() && !!(usualName(code) || legendName(lines, code, [])));
    return known.get(code)!;
  };
  return (s: string) => others.some((t) => t(s)) || own(/^[A-Za-z]+/.exec(s)?.[0].toUpperCase() ?? "");
};
/** What a sheet suggests for a type. `found` is unset where the type has no example symbols, `taken` says which tags are another type's. */
export function suggest(type: DeviceType, sheet: Sheet, words: Word[], found?: Found[], taken?: (s: string) => boolean): Item[] {
  const right = tagsOn(type, sheet, words);
  // Misspelt ones are taken as they're written, and said to be doubtful wherever they're shown.
  const near = nearTags(type, words.filter((w) => !sheet.exclude.some((z) => within(z, centre(w.box)))), right, taken);
  const tags = [...right, ...near];
  const generic = isGeneric(type.pattern);
  const make = (box: Rect, p: Partial<Item>): Item => ({
    id: newId(), typeId: type.id, sheetId: sheet.id, ...centre(box), w: box.w, h: box.h, tag: "", status: "suggested", source: "tag", note: "", ...p,
  });
  if (!found) return tags.map((t) => make(t.box, { tag: generic ? "" : t.text, tagAt: t.box }));

  const usable = found.filter((f) => !sheet.exclude.some((z) => within(z, centre(f))));
  const cut = type.strictness ?? cutOff(usable.map((f) => f.score));
  // A tag belongs to a symbol within about three of the symbol's own lengths.
  const size = Math.max(0, ...usable.map((f) => Math.max(f.w, f.h)));
  const reach = Math.max(24, size * 1.6);
  const pairs = tags.flatMap((t) => usable.map((f) => ({ t, f, d: gap(t.box, f), weak: f.score < cut }))).filter((p) => p.d <= reach);
  // Clear matches take their tags first; a doubtful one only gets what's left.
  const astray = new Set(near);
  pairs.sort((a, b) => Number(a.weak) - Number(b.weak) || Number(astray.has(a.t)) - Number(astray.has(b.t)) || a.d - b.d);
  const tagOf = new Map<Found, Word>();
  const done = new Set<Word>();
  for (const { t, f } of pairs) {
    if (done.has(t) || tagOf.has(f) || f.score < Math.min(cut, WITH_TAG)) continue;
    tagOf.set(f, t);
    done.add(t);
  }
  // A longer one of the symbol is found at each of its ends: the one tagged is it, and takes in the other.
  const whole = new Map<Found, Found>();
  const part = new Set<Found>();
  for (const f of tagOf.keys())
    for (const o of usable) {
      if (tagOf.has(o) || part.has(o) || overlap(f, o) < 0.1) continue;
      part.add(o);
      const a = whole.get(f) ?? f;
      const [x, y] = [Math.min(a.x, o.x), Math.min(a.y, o.y)];
      if (o.score >= cut) whole.set(f, { ...a, x, y, w: Math.max(a.x + a.w, o.x + o.w) - x, h: Math.max(a.y + a.h, o.y + o.h) - y });
    }
  const out: Item[] = [];
  for (const f of usable) {
    if (part.has(f)) continue;
    const t = tagOf.get(f);
    if (t) out.push(make(whole.get(f) ?? f, { tag: generic ? "" : t.text, tagAt: t.box, source: "match", score: f.score }));
    else if (f.score >= cut) out.push(make(f, { source: "match", score: f.score, ...(type.pattern && tags.length ? { flags: ["no-tag"] as Flag[] } : {}) }));
  }
  for (const t of tags) if (!done.has(t)) out.push(make(t.box, { tag: generic ? "" : t.text, tagAt: t.box, flags: ["no-symbol"] }));
  return out;
}

/** Something a person has said of a suggestion before answering it, which a new search mustn't lose. */
const touched = (i: Item): boolean => i.printed !== undefined || !!i.was || !!i.note || !!i.fine?.length || !!i.panelId;

/**
 * Lay a new search over what's there. What a person has adopted, rejected or corrected stands, wherever its tag now
 * differs from the drawing's; an adopted one that was only a tag moves onto its symbol now that's been found. Suggestions
 * nobody has touched are replaced.
 */
export function mergeSuggestions(p: Project, typeId: string, sheetId: string, fresh: Item[]): { added: number; kept: number } {
  const mine = (i: Item) => i.sheetId === sheetId && (i.typeId === typeId || i.was === typeId);
  p.items = p.items.filter((i) => !(mine(i) && i.status === "suggested" && !touched(i)));
  const there = p.items.filter(mine);
  // Words already adopted as another type's aren't this one's too.
  const elsewhere = p.items.filter((i) => i.sheetId === sheetId && !mine(i) && i.status === "adopted" && i.tagAt && printedOf(i));
  const found = new Map<Item, Item>();
  const taken = new Set<Item>();
  const pair = (test: (o: Item, f: Item) => boolean) => {
    for (const f of fresh) {
      if (found.has(f)) continue;
      const o = there.find((o) => !taken.has(o) && test(o, f));
      if (o) found.set(f, o), taken.add(o);
    }
  };
  // By where they are first: two with the same tag are two things.
  pair((o, f) => !!o.tagAt && !!f.tagAt && samePlace(o.tagAt, f.tagAt));
  pair((o, f) => overlap(rectOf(o), rectOf(f)) > 0.4);
  pair((o, f) => !!f.tag && !(o.tagAt && f.tagAt) && !o.autoTag && (o.tag === f.tag || o.printed === f.tag));
  let added = 0;
  for (const f of fresh) {
    const old = found.get(f);
    if (!old) {
      if (f.tagAt && elsewhere.some((o) => samePlace(o.tagAt!, f.tagAt!))) continue;
      p.items.push(f);
      added++;
      continue;
    }
    if (old.status !== "rejected" && f.source === "match" && old.source === "tag") Object.assign(old, { x: f.x, y: f.y, w: f.w, h: f.h, source: "match", score: f.score, flags: f.flags });
    // Numbered by us, and its tag has been found since.
    if (old.autoTag && f.tag && !old.tagAt) read(old, f.tag, f.tagAt!);
  }
  return { added, kept: taken.size };
}
/** A tag found for one that had none: taken, unless a person has already named it. */
function read(i: Item, tag: string, at: Rect): void {
  i.tagAt = at;
  i.flags = i.flags?.filter((f) => f !== "no-tag");
  if (i.autoTag || !i.tag) {
    i.tag = tag;
    delete i.autoTag;
    delete i.printed;
  } else if (i.tag === tag) delete i.printed;
  else i.printed = tag;
}

/** The next tag for one the drawing doesn't number: FCU-A01, or T-01 for a type whose tags all read the same. */
export function autoTag(p: Project, type: DeviceType): string {
  const own = isGeneric(type.pattern);
  const stem = `${(type.code || type.name || "ITEM").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")}-${own ? "" : "A"}`;
  const used = new Set(p.items.map((i) => i.tag));
  for (let n = 1; ; n++) {
    const t = `${stem}${String(n).padStart(own ? 3 : 2, "0")}`;
    if (!used.has(t)) return t;
  }
}

/** Adopt some: each without a tag of its own is numbered, in reading order. */
export function adopt(p: Project, items: Item[]): void {
  for (const i of [...items].sort((a, b) => Math.round(a.y / 40) - Math.round(b.y / 40) || a.x - b.x)) {
    i.status = "adopted";
    if (!i.tag) {
      i.tag = autoTag(p, p.types.find((t) => t.id === i.typeId)!);
      i.autoTag = true;
    }
  }
}

export interface Revised {
  moved: number;
  gone: number;
  fresh: number;
  /** In the same place with another tag. */
  renamed: number;
}
/**
 * Carry a sheet's takeoff onto a new revision: tags read again, what moved followed, what's gone or renumbered flagged,
 * what's new suggested. An item is followed by what the drawing printed as well as by what a person made of it, so a
 * correction stands, and is dropped as one when the designer has made it too.
 */
export function revise(p: Project, sheet: Sheet, words: Word[]): Revised {
  const r: Revised = { moved: 0, gone: 0, fresh: 0, renamed: 0 };
  const by = new Map<string, [number, number]>();
  const types = new Map(p.types.map((t) => [t.id, t]));
  const open = words.filter((w) => !sheet.exclude.some((z) => within(z, centre(w.box))));
  const codes = [...new Set(p.types.flatMap((t) => (t.pattern.match(/[A-Za-z]+(?=[-/_.][*#])/g) ?? []).map((x) => x.toUpperCase())))];
  const all = [...joined(open, codes), ...open];
  const used: Word[] = [];
  const free = (w: Word) => !used.some((u) => u === w || samePlace(u.box, w.box));
  const flag = (i: Item, f: Flag) => (i.flags = [...(i.flags ?? []).filter((x) => x !== f), f]);

  const mine = p.items.filter((i) => i.sheetId === sheet.id && !i.added);
  const tagged = mine.filter((i) => i.tagAt);
  for (const i of tagged) i.flags = (i.flags ?? []).filter((x) => x !== "gone" && x !== "check-position" && x !== "renumbered");
  // The nearest of the same words first, so two with one tag keep to their own.
  const pairs = tagged.flatMap((i) => {
    const as = types.get(i.was ?? i.typeId)!;
    const text = printedOf(i);
    const one = !text && as.pattern && isGeneric(as.pattern) ? patternTest(as.pattern) : undefined;
    return all.flatMap((w) => {
      const d = gap(w.box, i.tagAt!);
      return (one ? one(w.text) && d < 40 : w.text === text || (w.text === i.tag && !i.autoTag)) ? [{ i, w, d }] : [];
    });
  }).sort((a, b) => a.d - b.d);
  const done = new Set<Item>();
  const follow = (i: Item, w: Word) => {
    used.push(w);
    done.add(i);
    const at = i.tagAt!;
    const [dx, dy] = [w.box.x + w.box.w / 2 - at.x - at.w / 2, w.box.y + w.box.h / 2 - at.y - at.h / 2];
    i.tagAt = w.box;
    if (Math.hypot(dx, dy) <= 2) return;
    i.x += dx;
    i.y += dy;
    by.set(i.id, [dx, dy]);
    // Its label moved; whether the symbol went with it is for a person to see.
    if (i.source === "match") flag(i, "check-position");
    r.moved++;
  };
  for (const { i, w } of pairs) {
    if (done.has(i) || !free(w)) continue;
    follow(i, w);
    if (i.printed && w.text === i.tag) delete i.printed;
  }
  // Another tag of its type's where its own was: the same device, renumbered.
  const like = (i: Item) => { const t = types.get(i.was ?? i.typeId)!; return t.pattern && !isGeneric(t.pattern) ? patternTest(t.pattern) : () => false; };
  for (const i of tagged) {
    if (done.has(i)) continue;
    const test = like(i);
    const w = all.find((w) => test(w.text) && free(w) && samePlace(w.box, i.tagAt!));
    if (!w) {
      flag(i, "gone");
      r.gone++;
      continue;
    }
    used.push(w);
    i.tagAt = w.box;
    const was = i.tag;
    if (i.printed === undefined) i.tag = w.text;
    else i.printed = w.text;
    renameAfter(p, i, was);
    if (i.status === "adopted") flag(i, "renumbered");
    r.renamed++;
  }
  // One that had no tag may have been given it.
  const bare = mine.filter((i) => !i.tagAt && i.source === "match");
  const near = bare.flatMap((i) => { const test = like(i); return all.filter((w) => test(w.text) && free(w)).map((w) => ({ i, w, d: gap(w.box, rectOf(i)) })); }).filter((x) => x.d <= Math.max(24, Math.max(x.i.w, x.i.h) * 1.2)).sort((a, b) => a.d - b.d);
  for (const { i, w } of near) {
    if (done.has(i) || !free(w)) continue;
    done.add(i);
    used.push(w);
    const had = i.tag;
    read(i, w.text, w.box);
    renameAfter(p, i, had);
    if (i.status === "adopted" && had !== i.tag) flag(i, "renumbered");
    r.renamed++;
  }
  for (const type of p.types) {
    if (!type.pattern) continue;
    for (const f of suggest(type, sheet, words, undefined, takenBy(p, type))) {
      if (!free({ text: "", box: f.tagAt! })) continue;
      used.push({ text: f.tag, box: f.tagAt! });
      p.items.push(f);
      r.fresh++;
    }
  }
  // One added to a device goes with it.
  for (const i of p.items) {
    const d = i.added && i.sheetId === sheet.id ? Object.values(i.from ?? {}).map((h) => by.get(h)).find(Boolean) : undefined;
    if (d) [i.x, i.y] = [i.x + d[0], i.y + d[1]];
  }
  return r;
}
