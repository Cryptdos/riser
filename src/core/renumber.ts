/**
 * Renumbering, as Ferrule's: what would change is shown first, nothing changes until it's applied, and Undo puts it
 * back. A drawing numbered badly, or not at all, is numbered in the order it reads, to a pattern. What the drawing says
 * is kept beside each, as any correction keeps it.
 */
import { type Item, type Project, byTag, sheetName } from "./model";
import { retag } from "./tags";

/** Rows top to bottom, each left to right; columns left to right, each top down; or by the tags they have now. */
export type Order = "rows" | "columns" | "tags";
export interface Renumbering {
  ids: string[];
  pattern: string;
  start: number;
  step: number;
  order: Order;
}
export interface Change {
  id: string;
  where: string;
  from: string;
  to: string;
  /** Another item, not renumbered, has that tag already. */
  clash?: string;
}

/** A pattern's run of # is the number, padded to its length: VAV-04-### gives VAV-04-001. Without one, it goes on the end. */
export function tagFor(pattern: string, n: number): string {
  const m = /#+/.exec(pattern);
  if (!m) return `${pattern}${n}`;
  return pattern.slice(0, m.index) + String(n).padStart(m[0].length, "0") + pattern.slice(m.index + m[0].length);
}

/** The pattern some tags suggest: their commonest shape, with its last number made #. VAV-04-001 gives VAV-04-###. */
export function patternOf(tags: string[], code = ""): string {
  const shapes = new Map<string, number>();
  for (const t of tags) {
    const m = /^(.*?)(\d+)(\D*)$/.exec(t.trim());
    if (!m) continue;
    const s = `${m[1]}${"#".repeat(Math.max(2, m[2]!.length))}${m[3]}`;
    shapes.set(s, (shapes.get(s) ?? 0) + 1);
  }
  const best = [...shapes].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best ?? (code ? `${code}-##` : "##");
}

/** In the order they read, a sheet at a time in the project's order. */
export function ordered(p: Project, items: Item[], order: Order): Item[] {
  if (order === "tags") return [...items].sort(byTag);
  const out: Item[] = [];
  for (const s of p.sheets) {
    const mine = items.filter((i) => i.sheetId === s.id);
    // Within this of each other, they're on one row (or in one column).
    const near = Math.max(12, (order === "rows" ? s.h : s.w) * 0.025);
    const [along, across] = order === "rows" ? (["x", "y"] as const) : (["y", "x"] as const);
    const lines: Item[][] = [];
    for (const i of [...mine].sort((a, b) => a[across] - b[across])) {
      const l = lines.at(-1);
      if (l && i[across] - l[0]![across] <= near) l.push(i);
      else lines.push([i]);
    }
    for (const l of lines) out.push(...l.sort((a, b) => a[along] - b[along]));
  }
  return out;
}

/** What renumbering would change: the tags that would be different, in the order they'd be given. */
export function plan(p: Project, r: Renumbering): Change[] {
  const want = new Set(r.ids);
  const sheets = new Map(p.sheets.map((s) => [s.id, sheetName(s)]));
  const others = new Map(p.items.filter((i) => !want.has(i.id) && i.status !== "rejected" && i.tag).map((i) => [i.tag, i]));
  const step = r.step || 1;
  return ordered(p, p.items.filter((i) => want.has(i.id)), r.order)
    .map((i, k): Change => {
      const to = tagFor(r.pattern.trim(), r.start + k * step);
      const o = others.get(to);
      return { id: i.id, where: sheets.get(i.sheetId) ?? "", from: i.tag, to, ...(o ? { clash: `${to} is already on ${sheets.get(o.sheetId) ?? "another sheet"}` } : {}) };
    })
    .filter((c) => c.from !== c.to);
}

/** Each takes its new tag, keeping what the drawing says; what's named after it (its sensor) follows. */
export function renumber(p: Project, changes: Change[]): void {
  const byId = new Map(p.items.map((i) => [i.id, i]));
  for (const c of changes) {
    const i = byId.get(c.id);
    if (i && i.tag === c.from) retag(p, i, c.to);
  }
}
