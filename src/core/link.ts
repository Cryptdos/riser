/** Putting a sheet's tags and its matched symbols together into suggestions for a person to adopt or reject. */
import { overlap } from "./match";
import { type DeviceType, type Flag, type Item, type Project, type Rect, type Sheet, newId, rectOf, within } from "./model";
import { type Word, isGeneric, isPlaceholder, patternTest } from "./text";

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

/** What a sheet suggests for a type. `found` is unset where the type has no example symbols. */
export function suggest(type: DeviceType, sheet: Sheet, words: Word[], found?: Found[]): Item[] {
  const tags = tagsOn(type, sheet, words);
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
  pairs.sort((a, b) => Number(a.weak) - Number(b.weak) || a.d - b.d);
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

const same = (a: Item, b: Item): boolean =>
  (!!a.tag && !a.autoTag && a.tag === b.tag) ||
  (!!a.tagAt && !!b.tagAt && overlap(a.tagAt, b.tagAt) > 0.6) ||
  overlap(rectOf(a), rectOf(b)) > 0.4;

/**
 * Lay a new search over what's there. What a person has adopted or rejected stands; an adopted one that was only a tag
 * moves onto its symbol now that's been found. Suggestions not yet answered are replaced.
 */
export function mergeSuggestions(p: Project, typeId: string, sheetId: string, fresh: Item[]): { added: number; kept: number } {
  const mine = (i: Item) => i.typeId === typeId && i.sheetId === sheetId;
  p.items = p.items.filter((i) => !(mine(i) && i.status === "suggested"));
  const there = p.items.filter(mine);
  const taken = new Set<Item>();
  let added = 0;
  for (const f of fresh) {
    const old = there.find((o) => !taken.has(o) && same(o, f));
    if (!old) {
      p.items.push(f);
      added++;
      continue;
    }
    taken.add(old);
    if (old.status === "adopted" && f.source === "match" && old.source === "tag") Object.assign(old, { x: f.x, y: f.y, w: f.w, h: f.h, source: "match", score: f.score, flags: f.flags });
  }
  return { added, kept: taken.size };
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
}
/** Carry a sheet's takeoff onto a new revision: tags read again, what moved followed, what's gone flagged, what's new suggested. */
export function revise(p: Project, sheet: Sheet, words: Word[]): Revised {
  const r: Revised = { moved: 0, gone: 0, fresh: 0 };
  const by = new Map<string, [number, number]>();
  const drop = (i: Item, ...f: Flag[]) => (i.flags = (i.flags ?? []).filter((x) => !f.includes(x)));
  for (const type of p.types) {
    if (!type.pattern) continue;
    const tags = tagsOn(type, sheet, words);
    const generic = isGeneric(type.pattern);
    const left = new Set(tags);
    for (const i of p.items) {
      if (i.typeId !== type.id || i.sheetId !== sheet.id || i.added || !i.tagAt) continue;
      const at = i.tagAt;
      const t = generic
        ? [...left].filter((w) => gap(w.box, at) < 40).sort((a, b) => gap(a.box, at) - gap(b.box, at))[0]
        : [...left].filter((w) => w.text === i.tag).sort((a, b) => gap(a.box, at) - gap(b.box, at))[0];
      drop(i, "gone", "check-position");
      if (!t) {
        i.flags!.push("gone");
        r.gone++;
        continue;
      }
      left.delete(t);
      const dx = t.box.x - at.x;
      const dy = t.box.y - at.y;
      i.tagAt = t.box;
      if (Math.hypot(dx, dy) > 2) {
        i.x += dx;
        i.y += dy;
        by.set(i.id, [dx, dy]);
        // Its label moved; whether the symbol went with it is for a person to see.
        if (i.source === "match") i.flags!.push("check-position");
        r.moved++;
      }
    }
    for (const t of left) {
      p.items.push({ id: newId(), typeId: type.id, sheetId: sheet.id, ...centre(t.box), w: t.box.w, h: t.box.h, tag: generic ? "" : t.text, tagAt: t.box, status: "suggested", source: "tag", note: "" });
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
