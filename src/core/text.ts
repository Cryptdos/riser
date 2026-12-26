/** Reading a sheet's own text: its tags, its legend and its title block. */
import { type Pt, type Rect, within } from "./model";

export interface Word {
  text: string;
  box: Rect;
}
/** A sheet's text: as the PDF wrote it, and word by word. */
export interface SheetText {
  lines: Word[];
  words: Word[];
}

const mid = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** One written line cut into words, each given its share of the line's length along the way it runs. */
export function splitLine(line: Word, dir: Pt): Word[] {
  const n = line.text.length;
  const out: Word[] = [];
  for (const m of line.text.matchAll(/\S+/g)) {
    const a = m.index / n;
    const b = (m.index + m[0].length) / n;
    const { x, y, w, h } = line.box;
    const box =
      Math.abs(dir.x) >= Math.abs(dir.y)
        ? { x: dir.x >= 0 ? x + a * w : x + (1 - b) * w, y, w: (b - a) * w, h }
        : { x, y: dir.y >= 0 ? y + a * h : y + (1 - b) * h, w, h: (b - a) * h };
    out.push({ text: m[0], box });
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A tag pattern as a test: `*` is anything, `#` a number, commas between several. An empty one matches nothing. */
export function patternTest(pattern: string): (s: string) => boolean {
  const res = pattern
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => new RegExp(`^${p.split(/([*#])/).map((x) => (x === "*" ? ".+" : x === "#" ? "\\d+" : esc(x))).join("")}$`, "i"));
  return (s) => res.some((r) => r.test(s));
}
/** Whether every tag it matches reads the same (`T`, `C02`), so it doesn't tell one device from the next. */
export const isGeneric = (pattern: string): boolean => !/[*#]/.test(pattern);
/** A legend's stand-in for a tag: FCU/XX/XX. */
export const isPlaceholder = (s: string): boolean => /[-/_.]X{2,}/i.test(s);

export interface Family {
  code: string;
  pattern: string;
  count: number;
  sample: string[];
}

/** The families of tags on a sheet, the most numerous first: what could be taken off in one click. */
export function families(words: Word[], exclude: Rect[]): Family[] {
  const map = new Map<string, { code: string; tags: string[] }>();
  const add = (pattern: string, code: string, t: string) => {
    const f = map.get(pattern) ?? { code, tags: [] };
    f.tags.push(t);
    map.set(pattern, f);
  };
  const plain = new Map<string, number>();
  for (const w of words) {
    if (exclude.some((z) => within(z, mid(w.box)))) continue;
    const t = w.text;
    if (isPlaceholder(t)) continue;
    const m = /^([A-Z]{1,6})([-/_.])(?=.*\d)[A-Z0-9][A-Z0-9\-/_.]*$/.exec(t);
    if (m) add(`${m[1]}${m[2]}*`, m[1]!, t);
    else if (/^[A-Z][A-Z0-9]{0,4}(\([A-Z0-9]{1,3}\))?$/.test(t)) plain.set(t, (plain.get(t) ?? 0) + 1);
  }
  const numbered = new Map<string, string[]>();
  for (const [t, n] of plain) {
    if (n >= 2) for (let i = 0; i < n; i++) add(t, t, t);
    else {
      const m = /^([A-Z]{1,4})\d+$/.exec(t);
      if (m) numbered.set(m[1]!, [...(numbered.get(m[1]!) ?? []), t]);
    }
  }
  for (const [code, tags] of numbered) if (tags.length >= 2) for (const t of tags) add(`${code}#`, code, t);
  return [...map].map(([pattern, f]) => ({ code: f.code, pattern, count: f.tags.length, sample: [...new Set(f.tags)].sort().slice(0, 4) })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

const nice = (s: string) => {
  const t = s.replace(/\s+(REFERENCE|REF)\.?$/i, "").replace(/\s+/g, " ").trim();
  return t === t.toUpperCase() ? t.toLowerCase().replace(/^./, (c) => c.toUpperCase()).replace(/\b(bms|vav|co2|c02|ahu|fcu|led|dx|vrf)\b/gi, (x) => x.toUpperCase().replace("C02", "CO2")) : t;
};

/** What a code means, from the legend: the words on the same line, to the right of `FCU/XX/XX` or of `T`. */
export function legendName(lines: Word[], code: string, exclude: Rect[]): string {
  const flat = (s: string) => s.toUpperCase().replace(/\s+/g, "");
  for (const l of lines) {
    const t = flat(l.text);
    const inLegend = exclude.some((z) => within(z, mid(l.box)));
    const placeholder = isPlaceholder(t) && t.startsWith(code) && /[-/_.]/.test(t[code.length] ?? "");
    if (!placeholder && !(inLegend && t === flat(code))) continue;
    const c = mid(l.box);
    const right = lines
      .filter((o) => o !== l && o.box.x > l.box.x + l.box.w * 0.5 && o.box.x - l.box.x < 260 && Math.abs(mid(o.box).y - c.y) < Math.max(l.box.h, o.box.h) * 0.9 && /[A-Za-z]{3}/.test(o.text))
      .sort((a, b) => a.box.x - b.box.x)[0];
    if (right) return nice(right.text);
  }
  return "";
}

const LABEL = /^(drawing|dwg)?\s*(title|no|number|status|scale|rev|revision|project|client|architect|drawn|checked|approved|date|project number|job no)\b.*:?$/i;
/** The words a title block labels: under or beside the label, nearest first. */
function labelled(lines: Word[], label: RegExp, accept: (s: string) => boolean): Word | undefined {
  let found: { w: Word; d: number } | undefined;
  for (const l of lines) {
    if (!label.test(l.text.trim())) continue;
    for (const o of lines) {
      const t = o.text.trim();
      if (o === l || !t || label.test(t) || /:$/.test(t) || !accept(t)) continue;
      const dx = o.box.x - l.box.x;
      const dy = mid(o.box).y - mid(l.box).y;
      if (dy < -l.box.h || dy > 60 || dx < -8 || dx > 160) continue;
      const d = dy * 1.5 + Math.abs(dx);
      if (!found || d < found.d) found = { w: o, d };
    }
  }
  return found?.w;
}

export interface TitleBlock {
  number: string;
  title: string;
  rev: string;
  scale: string;
}
/** A first go at the sheet's number, title, revision and scale. All of it can be typed over. */
export function readTitleBlock(lines: Word[]): TitleBlock {
  const number = labelled(lines, /^(drawing|dwg)\.?\s*(no|number|ref)\b\.?:?$/i, (s) => /\d/.test(s) && /[-_/.]|\d{3}/.test(s) && !/\s{2,}/.test(s));
  const title = labelled(lines, /^(drawing\s*|sheet\s*)?title:?$/i, (s) => /[A-Za-z]{3}|\d/.test(s) && !LABEL.test(s));
  let titleText = title?.text.trim() ?? "";
  if (title) {
    let at = title;
    for (let i = 0; i < 2; i++) {
      const next = lines.find((o) => o !== at && Math.abs(o.box.x - at.box.x) < 6 && o.box.y > at.box.y && o.box.y - at.box.y < at.box.h * 2 && Math.abs(o.box.h - at.box.h) < at.box.h * 0.3 && !LABEL.test(o.text.trim()));
      if (!next) break;
      titleText += ` ${next.text.trim()}`;
      at = next;
    }
  }
  const rev = labelled(lines, /^rev(ision)?\.?:$/i, (s) => /^[A-Z]{0,2}\d{0,3}$/i.test(s)) ?? labelled(lines, /^rev(ision)?\.?$/i, (s) => /^[A-Z]{0,2}\d{1,3}$/i.test(s));
  const scale = lines.map((l) => /\b1\s*:\s*\d{1,4}\b/.exec(l.text)?.[0]).find(Boolean) ?? "";
  const size = lines.map((l) => /\bA[0-4]\b/.exec(/scale/i.test(l.text) ? l.text : "")?.[0]).find(Boolean);
  return { number: number?.text.trim() ?? "", title: titleText, rev: rev?.text.trim() ?? "", scale: scale ? scale.replace(/\s/g, "") + (size ? ` @ ${size}` : "") : "" };
}
