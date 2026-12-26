/** The bid pack: one PDF, ready to send, with the marked-up drawings kept as the vectors they came as. */
import { type PDFFont, type PDFImage, type PDFPage, type RGB, LineCapStyle, PDFDocument, StandardFonts, concatTransformationMatrix, popGraphicsState, pushGraphicsState, rgb } from "pdf-lib";
import { loopWord, type Company, type DeviceType, type Item, type Project, type Rect, type Sheet, adopted, byTag, ratioOf, sheetName } from "./model";
import { cableTotals, computeRuns, containmentTotals, loopTotals, orderBySheet, pulls, routeLengths } from "./runs";
import { corrected, untagged } from "./tags";
import { pointRows, pointTotals } from "./points";
import { estimate, quoted, pulled } from "./estimate";

export interface Sources {
  pdf(fileId: string): Promise<Uint8Array>;
  /** A JPEG of a page that can't be copied (a locked PDF); null where there's none. */
  image(fileId: string, page: number): Promise<Uint8Array | null>;
}

const INK = rgb(0.11, 0.13, 0.16);
const QUIET = rgb(0.4, 0.44, 0.49);
const RULE = rgb(0.84, 0.86, 0.89);
const BAND = rgb(0.955, 0.962, 0.972);
const MAIN = rgb(0.09, 0.27, 0.42);
const WHITE = rgb(1, 1, 1);
const hex = (c: string): RGB => {
  const n = parseInt(c.replace("#", ""), 16);
  return Number.isFinite(n) ? rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255) : INK;
};
const WIN_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
/** What the PDF's built-in fonts can write; the rest as near as it goes. */
export function plain(s: string): string {
  let out = "";
  for (const ch of String(s ?? "").replace(/[\t\r\n]+/g, " ")) {
    const c = ch.codePointAt(0)!;
    if ((c >= 32 && c < 127) || (c >= 160 && c < 256) || WIN_EXTRA.includes(ch)) out += ch;
    else if (c >= 0x2080 && c <= 0x2089) out += String(c - 0x2080);
    else if (ch === "≤") out += "<=";
    else if (ch === "≥") out += ">=";
    else if (ch === "−" || ch === "‑") out += "-";
    else if (ch === "Ω") out += "ohm";
    else {
      const n = [...ch.normalize("NFKD")].filter((x) => x.codePointAt(0)! < 127 && x.codePointAt(0)! >= 32).join("");
      out += n || (/\s/.test(ch) ? " " : /\p{M}|\p{C}/u.test(ch) ? "" : "?");
    }
  }
  return out;
}
export const money = (x: number): string => `£${x.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const m1 = (x: number | undefined) => (x === undefined ? "No scale" : x.toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** Each adopted item's number on the marked-up drawings and in the schedule: by type, then tag. */
export function references(p: Project): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of p.types) for (const i of adopted(p).filter((i) => i.typeId === t.id).sort(byTag)) out.set(i.id, out.size + 1);
  return out;
}

const A4 = [595.28, 841.89] as const;
const L = 48;
const R = A4[0] - 48;
const TOP = A4[1] - 74;
const BOTTOM = 58;

interface Col {
  head: string;
  /** Share of the width. */
  w: number;
  right?: boolean;
}

class Pack {
  page!: PDFPage;
  y = 0;
  sections: { title: string; page: number }[] = [];
  constructor(readonly doc: PDFDocument, readonly font: PDFFont, readonly bold: PDFFont, readonly running: string, readonly main: RGB = MAIN) {}
  newPage() {
    this.page = this.doc.addPage([A4[0], A4[1]]);
    this.y = TOP;
  }
  room(h: number): boolean {
    if (this.y - h >= BOTTOM) return false;
    this.newPage();
    return true;
  }
  text(s: string, x: number, y: number, size: number, o: { font?: PDFFont; color?: RGB; right?: boolean } = {}) {
    const f = o.font ?? this.font;
    const t = plain(s);
    this.page.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y, size, font: f, color: o.color ?? INK });
  }
  wrap(s: string, width: number, size: number, f = this.font): string[] {
    const out: string[] = [];
    for (const para of String(s ?? "").split(/\r?\n/)) {
      let line = "";
      for (let word of plain(para).split(" ")) {
        const t = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(t, size) <= width) {
          line = t;
          continue;
        }
        if (line) out.push(line);
        // A word longer than the line (a long tag) is cut.
        while (f.widthOfTextAtSize(word, size) > width && word.length > 1) {
          let n = word.length - 1;
          while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        line = word;
      }
      out.push(line);
    }
    return out;
  }
  section(title: string) {
    this.newPage();
    this.sections.push({ title, page: this.doc.getPageCount() });
    this.text(title, L, this.y - 6, 18, { font: this.bold, color: this.main });
    this.y -= 34;
  }
  heading(s: string, room = 60) {
    this.room(room);
    this.y -= 8;
    this.text(s, L, this.y - 10, 11.5, { font: this.bold });
    this.y -= 22;
  }
  para(s: string, color = INK) {
    for (const l of this.wrap(s, R - L, 9.5)) {
      this.room(14);
      this.text(l, L, this.y - 9, 9.5, { color });
      this.y -= 13.5;
    }
    this.y -= 5;
  }
  bullets(list: string[]) {
    for (const s of list.filter((x) => x.trim())) {
      this.wrap(s, R - L - 14, 9.5).forEach((l, i) => {
        this.room(14);
        if (!i) this.text("•", L + 2, this.y - 9, 9.5, { color: this.main });
        this.text(l, L + 14, this.y - 9, 9.5);
        this.y -= 13.5;
      });
      this.y -= 2.5;
    }
    this.y -= 4;
  }
  table(cols: Col[], rows: { cells: string[]; bold?: boolean; tall?: boolean }[], size = 8.5) {
    const total = cols.reduce((s, c) => s + c.w, 0);
    const width = R - L;
    const xs: number[] = [];
    cols.reduce((x, c) => (xs.push(x), x + (c.w / total) * width), L);
    const wOf = (i: number) => (cols[i]!.w / total) * width - 10;
    const head = () => {
      const lines = cols.map((c, i) => this.wrap(c.head, wOf(i), size, this.bold));
      const h = Math.max(...lines.map((l) => l.length)) * (size + 2.5) + 8;
      this.page.drawRectangle({ x: L, y: this.y - h, width, height: h, color: this.main });
      lines.forEach((ls, i) => ls.forEach((l, k) => this.text(l, cols[i]!.right ? xs[i]! + wOf(i) + 5 : xs[i]! + 5, this.y - 4 - size - k * (size + 2.5), size, { font: this.bold, color: WHITE, right: cols[i]!.right })));
      this.y -= h;
    };
    this.room(54);
    head();
    rows.forEach((r, n) => {
      const f = r.bold ? this.bold : this.font;
      const lines = r.cells.map((c, i) => this.wrap(c, wOf(i), size, f));
      const h = Math.max(...lines.map((l) => l.length)) * (size + 3) + (r.tall ? 7.5 : 6);
      if (this.room(h)) head();
      if (r.bold || n % 2) this.page.drawRectangle({ x: L, y: this.y - h, width, height: h, color: BAND });
      lines.forEach((ls, i) => ls.forEach((l, k) => this.text(l, cols[i]!.right ? xs[i]! + wOf(i) + 5 : xs[i]! + 5, this.y - (r.tall ? 3.8 : 3) - size - k * (size + 3), size, { font: f, right: cols[i]!.right })));
      this.page.drawLine({ start: { x: L, y: this.y - h }, end: { x: R, y: this.y - h }, thickness: 0.5, color: RULE });
      this.y -= h;
    });
    this.y -= 12;
  }
}

async function logoOf(doc: PDFDocument, url: string | undefined): Promise<PDFImage | undefined> {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(url ?? "");
  if (!m) return undefined;
  try {
    return await (m[1] === "png" ? doc.embedPng(m[2]!) : doc.embedJpg(m[2]!));
  } catch {
    return undefined;
  }
}

const dark = (c: string | undefined): RGB => {
  const m = /^#([0-9a-f]{6})$/i.exec(c ?? "");
  if (!m) return MAIN;
  const n = parseInt(m[1]!, 16);
  const v = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255) as [number, number, number];
  // White is written on it, so a pale colour is brought down until that can be read.
  const light = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2];
  const by = light > 0.5 ? 0.5 / light : 1;
  return rgb(v[0] * by, v[1] * by, v[2] * by);
};
/** The company's heading: its logo or name to the left, where to reach it to the right. Returns where the page goes on. */
function letterhead(k: Pack, c: Company, logo: PDFImage | undefined): number {
  const top = A4[1] - 44;
  k.page.drawRectangle({ x: 0, y: A4[1] - 7, width: A4[0], height: 7, color: k.main });
  let left = top - 14;
  if (logo) {
    const s = Math.min(190 / logo.width, 58 / logo.height);
    k.page.drawImage(logo, { x: L, y: top + 8 - logo.height * s, width: logo.width * s, height: logo.height * s });
    left = top + 8 - logo.height * s;
  } else if (c.name) k.text(c.name, L, top - 10, 17, { font: k.bold, color: k.main });
  let y = top;
  const lines = [...(logo ? [c.name] : []), ...c.address.split(/\r?\n/), c.phone, c.email].filter((x) => x?.trim()).slice(0, 8);
  lines.forEach((l, i) => {
    k.text(l, R, y, 8.5, { right: true, ...(logo && !i ? { font: k.bold } : { color: QUIET }) });
    y -= 11.5;
  });
  const end = Math.min(left, y + 4) - 10;
  k.page.drawLine({ start: { x: L, y: end }, end: { x: R, y: end }, thickness: 0.8, color: k.main });
  return end;
}
/** What the company has to say at the foot of its paper, centred. */
function foot(k: Pack, c: Company) {
  k.wrap(c.foot ?? "", R - L, 7).filter(Boolean).slice(0, 2).forEach((l, i) => {
    k.text(l, (A4[0] - k.font.widthOfTextAtSize(plain(l), 7)) / 2, 18 - i * 9, 7, { color: QUIET });
  });
}

/** What the quantities rest on, said plainly from the takeoff itself. */
export function basis(p: Project): string[] {
  const { runs } = computeRuns(p);
  const items = adopted(p);
  const others = containmentTotals(p).filter((c) => c.byOthers);
  const out: string[] = ["Devices are counted from the drawings in the register and numbered on the marked-up drawings."];
  const tray = runs.some((r) => r.on);
  if (runs.length) out.push(`Cable lengths are measured on the drawings, ${tray ? "along the containment routes marked on them and" : ""} square to the building ${tray ? "to and from them" : "unless a route has been drawn"}, with an allowance for drops and tails on each run, or between each device and the next on a loop${p.rates.wastePct ? ` and ${p.rates.wastePct}% wastage on the total` : ""}. They are for pricing, not for cutting.`);
  if (others.length) out.push(`${Math.round(others.reduce((s, c) => s + c.netM, 0)).toLocaleString("en-GB")} m of containment is by others and isn't in our quantities.`);
  for (const s of p.sheets) {
    const n = runs.filter((r) => r.sheetId === s.id).length;
    if (!n) continue;
    if (!s.scale) out.push(`${sheetName(s)} has no scale set, so the lengths of its ${n} runs aren't included.`);
    else if (s.scale.source === "stated") out.push(`Lengths on ${sheetName(s)} use a stated scale of 1:${s.scale.ratio ?? "?"}, which hasn't been checked against a known dimension.`);
  }
  const extra = items.filter((i) => i.added);
  if (extra.length) out.push(`${extra.length} ${extra.length === 1 ? "item isn't" : "items aren't"} shown on the drawings and ${extra.length === 1 ? "has" : "have"} been added, marked with a diamond.`);
  const bare = items.filter(untagged);
  const fixed = items.filter(corrected);
  if (fixed.length) out.push(`${fixed.length} ${fixed.length === 1 ? "reference is" : "references are"} taken as something other than the drawings read: ${fixed.map((i) => `${i.printed} as ${i.tag}`).join(", ")}.`);
  if (bare.length) out.push(`${bare.length} ${bare.length === 1 ? "symbol has" : "symbols have"} no reference on the drawings and ${bare.length === 1 ? "is" : "are"} counted under our own: ${bare.map((i) => i.tag).sort().join(", ")}. To be confirmed by the designer.`);
  return out;
}

export async function bidPack(p: Project, co: Company, src: Sources, today = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const date = today.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const b = p.bid;
  const running = [p.name, b.title, b.reference].filter(Boolean).join("  |  ");
  doc.setTitle(`${p.name}: ${b.title}`);
  doc.setAuthor(co.name || "Riser");
  doc.setCreator("Riser");
  doc.setProducer("Riser");
  const k = new Pack(doc, font, bold, running, dark(co.colour));
  const items = adopted(p);
  const { runs } = computeRuns(p);
  const refs = references(p);
  const sheetOf = new Map(p.sheets.map((s) => [s.id, s]));
  const cables = cableTotals(p, runs);
  const trays = containmentTotals(p);
  const lengths = new Map(routeLengths(p, runs).map((x) => [x.routeId, x]));
  const rows = pointRows(p);
  const est = estimate(p);
  const kinds = p.types.map((t) => ({ t, list: items.filter((i) => i.typeId === t.id).sort(byTag) })).filter((x) => x.list.length && x.t.kind !== "riser");

  // The cover.
  k.newPage();
  const cover = k.page;
  const logo = await logoOf(doc, co.logo);
  let y = letterhead(k, co, logo);
  y = Math.min(y - 60, A4[1] - 210);
  k.text(b.pricing === "blank" ? "REQUEST FOR PRICE" : b.pricing === "none" ? "SCHEDULE OF QUANTITIES" : "QUOTATION", L, y, 9, { font: bold, color: k.main });
  y -= 32;
  for (const l of k.wrap(p.name, R - L, 26, bold)) {
    k.text(l, L, y, 26, { font: bold });
    y -= 31;
  }
  for (const l of k.wrap(b.title, R - L, 15)) {
    k.text(l, L, y, 15, { color: QUIET });
    y -= 20;
  }
  y -= 14;
  for (const [a, v] of [["Client", p.client], ["Site", p.site], ["Project number", p.number], ["Reference", b.reference], ["Issue", b.issue], ["Date", date], ["Prepared for", b.to], ["Return by", b.returnBy]]) {
    if (!v?.trim()) continue;
    k.text(a!, L, y, 9.5, { color: QUIET });
    for (const l of k.wrap(v.split(/\r?\n/).join(", "), R - L - 110, 9.5)) {
      k.text(l, L + 110, y, 9.5);
      y -= 15;
    }
  }
  const coverY = y - 14;

  k.section("Scope and basis");
  if (b.scope.trim()) k.para(b.scope);
  k.heading("Included");
  k.bullets([
    ...kinds.map(({ t, list }) => `${list.length} × ${t.name || t.code}`),
    ...trays.filter((c) => !c.byOthers).map((c) => `${c.orderM.toLocaleString("en-GB")} m of ${c.name}`),
    ...(cables.length ? [`${cables.reduce((s, c) => s + c.orderM, 0).toLocaleString("en-GB")} m of cable: ${pulled({ runs: pulls(runs), loops: loopTotals(runs).filter((l) => l.as !== "shared").length })}`] : []),
    ...(rows.length ? [`${rows.length} points: ${rows.filter((r) => !r.net).length} wired and ${rows.filter((r) => r.net).length} over the network`] : []),
  ]);
  k.heading("Basis of the quantities");
  k.bullets(basis(p));
  if (b.assumptions.some((x) => x.trim())) {
    k.heading("Assumptions");
    k.bullets(b.assumptions);
  }
  if (b.exclusions.some((x) => x.trim())) {
    k.heading("Exclusions");
    k.bullets(b.exclusions);
  }
  k.heading("Drawing register", 104);
  k.table(
    [{ head: "Drawing", w: 32 }, { head: "Title", w: 38 }, { head: "Rev", w: 8 }, { head: "Scale used", w: 22 }],
    p.sheets.map((s) => ({ cells: [sheetName(s), s.title, s.rev, !s.scale ? (runs.some((r) => r.sheetId === s.id) ? "Not set" : "Nothing measured on it") : s.scale.source === "measured" ? `Measured, 1:${ratioOf(s.scale.mmPerPt)} on this PDF` : `Stated 1:${s.scale.ratio ?? "?"}, not checked`] })),
  );

  const price = b.pricing === "full" || b.pricing === "blank";
  k.section(price ? "Quantities and prices" : "Quantities");
  for (const { name: sec, no, lines: ls } of est.sections) {
    k.heading(`${no}  ${sec}`, 104);
    const cols: Col[] = [{ head: "Ref", w: 7 }, { head: "Description", w: price ? 49 : 69 }, { head: "Qty", w: 9, right: true }, { head: "Unit", w: 7 }];
    if (price) cols.push({ head: "Rate (£)", w: 13, right: true }, { head: "Amount (£)", w: 15, right: true });
    const num = (x: number | undefined) => (x === undefined ? "Not priced" : money(x).slice(1));
    const out: { cells: string[]; tall?: boolean; bold?: boolean }[] = ls.map((l) => ({ tall: b.pricing === "blank", cells: [l.ref, l.detail ? `${l.description} (${l.detail})` : l.description, l.qty.toLocaleString("en-GB"), l.unit, ...(b.pricing === "full" ? [num(l.sell), num(l.sellTotal)] : price ? ["", ""] : [])] }));
    if (b.pricing === "full") k.table(cols, [...out, { cells: ["", `${sec} total`, "", "", "", money(ls.reduce((s, l) => s + (l.sellTotal ?? 0), 0)).slice(1)], bold: true }]);
    else k.table(cols, out);
  }
  if (b.pricing === "full" || b.pricing === "total") {
    if (est.discount) k.table([{ head: "Summary", w: 78 }, { head: "Amount (£)", w: 22, right: true }], [{ cells: ["All sections", money(est.gross).slice(1)] }, { cells: [`Discount, ${p.rates.discountPct}%`, `-${money(est.discount).slice(1)}`] }]);
    k.room(60);
    k.page.drawRectangle({ x: L, y: k.y - 34, width: R - L, height: 34, color: k.main });
    k.text("Total, excluding VAT", L + 10, k.y - 21, 11, { font: bold, color: WHITE });
    k.text(money(est.sell), R - 10, k.y - 22, 14, { font: bold, color: WHITE, right: true });
    k.y -= 46;
    if (est.unpriced.length) k.para(`Not priced, and not in the total: ${est.unpriced.map((l) => l.description).join(", ")}.`);
  } else if (b.pricing === "blank") {
    k.room(112);
    k.page.drawRectangle({ x: L, y: k.y - 32, width: R - L, height: 32, borderColor: k.main, borderWidth: 1 });
    k.text("Total, excluding VAT (£)", L + 10, k.y - 20, 10.5, { font: bold });
    k.y -= 56;
    for (const [a, c] of [["Company", "Signed"], ["Name", "Date"]]) {
      [a!, c!].forEach((s, i) => {
        const x = L + (i * (R - L + 16)) / 2;
        k.text(s, x, k.y, 9, { color: QUIET });
        k.page.drawLine({ start: { x: x + 52, y: k.y - 2 }, end: { x: x + (R - L - 16) / 2, y: k.y - 2 }, thickness: 0.6, color: QUIET });
      });
      k.y -= 30;
    }
  }

  if (b.devices && kinds.length) {
    k.section("Device schedule");
    k.para("Ref is the number beside each device on the marked-up drawings.", QUIET);
    for (const { t, list } of kinds) {
      k.heading(`${t.name || t.code}: ${list.length}`, 104);
      k.table(
        [{ head: "Ref", w: 8, right: true }, { head: "Tag", w: 27 }, { head: "Drawing", w: 33 }, { head: "Note", w: 32 }],
        list.map((i) => ({ cells: [String(refs.get(i.id)), i.tag, sheetName(sheetOf.get(i.sheetId)!), [i.added && "Not on the drawing, added", untagged(i) ? "No tag on the drawing" : corrected(i) && `The drawing says ${i.printed}`, i.note].filter(Boolean).join(". ")] })),
      );
    }
  }

  if (b.runs && runs.length) {
    k.section("Cable schedule");
    k.table(
      [{ head: "Cable", w: 44 }, { head: "Runs", w: 26 }, { head: "Measured (m)", w: 16, right: true }, { head: "Wastage", w: 10, right: true }, { head: "To order (m)", w: 16, right: true }],
      cables.map((c) => ({ cells: [c.name + (c.unscaled ? ` (${c.unscaled} lengths not measured)` : ""), pulled(c), m1(c.netM), `${c.wastePct}%`, c.orderM.toLocaleString("en-GB")] })),
    );
    const bySheet = orderBySheet(p, runs);
    if (bySheet.length > 1) {
      k.heading("To order for each drawing", 104);
      k.table(
        [{ head: "Drawing", w: 42 }, { head: "Cable", w: 44 }, { head: "Measured (m)", w: 16, right: true }, { head: "To order (m)", w: 16, right: true }],
        bySheet.flatMap((s) => s.cables.map((c, i) => ({ cells: [i ? "" : [sheetName(sheetOf.get(s.sheetId)!), sheetOf.get(s.sheetId)!.number && sheetOf.get(s.sheetId)!.title].filter(Boolean).join(", "), c.name, m1(c.netM), c.orderM.toLocaleString("en-GB")] }))),
      );
    }
    const loops = loopTotals(runs);
    if (loops.length) {
      k.heading("Rings, chains and shared radials", 104);
      k.table(
        [{ head: "Loop", w: 30 }, { head: "Cable", w: 38 }, { head: "Laid as", w: 16 }, { head: "Devices", w: 10, right: true }, { head: "Total (m)", w: 14, right: true }],
        loops.map((l) => ({ cells: [l.name, p.cables.find((c) => c.id === l.cableId)?.name ?? "", loopWord(l.as, l.home), String(l.units), m1(l.totalM)] })),
      );
    }
    for (const c of cables) {
      k.heading(c.name, 104);
      const mine = runs.filter((r) => r.cableId === c.cableId);
      const loop = mine.some((r) => r.loop);
      const many = mine.some((r) => r.qty > 1);
      k.table(
        [{ head: "From", w: 24 }, { head: "To", w: 24 }, ...(loop ? [{ head: "Loop", w: 22 }] : []), { head: "Route (m)", w: 13, right: true }, { head: "Allowance (m)", w: 15, right: true }, ...(many ? [{ head: "Cables", w: 10, right: true }] : []), { head: "Total (m)", w: 14, right: true }],
        mine.map((r) => ({ cells: [r.from, r.to, ...(loop ? [r.loop ?? ""] : []), m1(r.routeM), m1(r.allowanceM), ...(many ? [String(r.qty)] : []), m1(r.totalM)] })),
      );
    }
  }

  if (b.runs && p.routes.length) {
    k.section("Containment schedule");
    k.table(
      [{ head: "Containment", w: 46 }, { head: "Lengths", w: 12, right: true }, { head: "Measured (m)", w: 18, right: true }, { head: "To order (m)", w: 24, right: true }],
      trays.map((c) => ({ cells: [c.name, String(c.lengths), m1(c.netM), c.byOthers ? "By others" : c.orderM.toLocaleString("en-GB")] })),
    );
    k.table(
      [{ head: "Length", w: 22 }, { head: "Containment", w: 22 }, { head: "Drawing", w: 32 }, { head: "Length (m)", w: 12, right: true }, { head: "Most cables", w: 12, right: true }],
      p.routes.map((r) => ({ cells: [r.name, p.containment.find((c) => c.id === r.kindId)?.name ?? "", sheetName(sheetOf.get(r.sheetId)!), m1(lengths.get(r.id)?.m), String(lengths.get(r.id)?.cables ?? 0)] })),
    );
  }

  if (b.points && rows.length) {
    k.section("Points schedule");
    k.table(
      [{ head: "Outstation", w: 34 }, ...["AI", "DI", "DO", "AO", "Wired", "Network"].map((head) => ({ head, w: 11, right: true }))],
      pointTotals(rows).map((t) => ({ cells: [t.panel || "None yet", ...[t.AI, t.DI, t.DO, t.AO, t.wired, t.net].map(String)] })),
    );
    for (const { panel } of pointTotals(rows)) {
      k.heading(panel || "No outstation yet", 104);
      // Every device of a type has the same points, so they're listed once with the tags that have them.
      const mine = rows.filter((r) => r.panel === panel);
      const ofItem = new Map(items.map((i) => [i.id, i.typeId]));
      for (const { t } of kinds) {
        const tags = [...new Set(mine.filter((r) => ofItem.get(r.itemId) === t.id).map((r) => r.tag))];
        if (!tags.length) continue;
        k.room(90);
        k.text(`${t.name || t.code}: ${tags.length} with ${t.points.length} ${t.points.length === 1 ? "point" : "points"} each`, L, k.y - 9, 9.5, { font: bold });
        k.y -= 16;
        k.para(tags.join(", "), QUIET);
        k.table([{ head: "Point", w: 46 }, { head: "Type", w: 14 }, { head: "Signal", w: 40 }], t.points.map((q) => ({ cells: [q.name, q.io, q.net ? t.protocol || "Network" : q.signal] })));
      }
    }
  }

  // The drawings, each at its own size with a key added under it.
  const strips: { page: PDFPage; back: () => void; h: number; k: number; w: number }[] = [];
  if (b.drawings) {
    const marked = p.sheets.filter((s) => items.some((i) => i.sheetId === s.id) || runs.some((r) => r.sheetId === s.id) || p.routes.some((r) => r.sheetId === s.id));
    const open = new Map<string, PDFDocument>();
    for (const s of marked) {
      const file = p.files.find((f) => f.id === s.fileId);
      let page: PDFPage;
      let toSheet: { m: number[]; strip: number };
      const z = Math.min(3, Math.max(0.55, Math.max(s.w, s.h) / 1650));
      const mine = kinds.map(({ t, list }) => ({ t, list: list.filter((i) => i.sheetId === s.id) })).filter((x) => x.list.length);
      const used = p.cables.filter((c) => runs.some((r) => r.sheetId === s.id && r.cableId === c.id));
      const laid = p.containment.filter((c) => p.routes.some((r) => r.sheetId === s.id && r.kindId === c.id));
      const per = Math.max(1, Math.floor((s.w - 24 * z) / (190 * z)));
      const strip = (Math.ceil((mine.length + used.length + laid.length) / per) * 13 + 34) * z;
      let copied: PDFPage | undefined;
      if (!file?.locked) {
        if (!open.has(s.fileId)) open.set(s.fileId, await PDFDocument.load(await src.pdf(s.fileId), { updateMetadata: false }));
        [copied] = await doc.copyPages(open.get(s.fileId)!, [s.page - 1]);
      }
      if (copied) {
        page = doc.addPage(copied);
        toSheet = extend(page, s, strip);
      } else {
        page = doc.addPage([s.w, s.h + strip]);
        const jpg = await src.image(s.fileId, s.page);
        if (jpg) page.drawImage(await doc.embedJpg(jpg), { x: 0, y: strip, width: s.w, height: s.h });
        toSheet = { m: [1, 0, 0, 1, 0, 0], strip };
      }
      if (!k.sections.some((x) => x.title === "Marked-up drawings")) k.sections.push({ title: "Marked-up drawings", page: doc.getPageCount() });
      k.page = page;
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...(toSheet.m as [number, number, number, number, number, number])));
      drawMarks(k, p, s, z, strip, runs, mine, items, refs);
      // The key.
      page.drawRectangle({ x: 0, y: 0, width: s.w, height: strip, color: WHITE });
      page.drawLine({ start: { x: 0, y: strip }, end: { x: s.w, y: strip }, thickness: 0.8 * z, color: k.main });
      k.text(`Marked-up takeoff: ${sheetName(s)}${s.rev ? ` rev ${s.rev}` : ""}`, 12 * z, strip - 15 * z, 9 * z, { font: bold, color: k.main });
      [...mine.map(({ t, list }) => ({ c: t.colour, s: `${t.name || t.code} (${list.length})`, line: 0 })), ...used.map((c) => ({ c: c.colour, s: c.name, line: 1.6 })), ...laid.map((c) => ({ c: c.colour, s: c.name, line: 5 }))].forEach((e, n) => {
        const x = (12 + (n % per) * 190) * z;
        const yy = strip - (30 + Math.floor(n / per) * 13) * z;
        if (e.line) page.drawLine({ start: { x, y: yy + 2.5 * z }, end: { x: x + 11 * z, y: yy + 2.5 * z }, thickness: e.line * z, color: hex(e.c), opacity: e.line > 2 ? 0.45 : 1 });
        else page.drawRectangle({ x, y: yy - 1 * z, width: 11 * z, height: 7 * z, borderColor: hex(e.c), borderWidth: 1.2 * z, color: hex(e.c), opacity: 0.2 });
        let t = plain(e.s);
        while (font.widthOfTextAtSize(t, 7 * z) > 168 * z) t = t.slice(0, -2);
        k.text(t, x + 16 * z, yy, 7 * z);
      });
      strips.push({ page, h: strip, k: z, w: s.w, back: () => page.pushOperators(popGraphicsState()) });
    }
  }

  // Contents, now the pages are known, and each page's foot.
  const total = doc.getPageCount();
  k.page = cover;
  let ty = Math.max(coverY, 250);
  k.text("Contents", L, ty, 11, { font: bold });
  ty -= 19;
  for (const s of k.sections) {
    k.text(s.title, L, ty, 9.5);
    k.text(String(s.page), R, ty, 9.5, { right: true });
    cover.drawLine({ start: { x: L, y: ty - 5 }, end: { x: R, y: ty - 5 }, thickness: 0.5, color: RULE });
    ty -= 18;
  }
  const drawn = new Set(strips.map((s) => s.page));
  doc.getPages().forEach((page, i) => {
    if (drawn.has(page)) return;
    k.page = page;
    if (i) {
      let t = plain(running);
      while (font.widthOfTextAtSize(t, 8) > 400) t = t.slice(0, -2);
      k.text(t, L, A4[1] - 40, 8, { color: QUIET });
      page.drawLine({ start: { x: L, y: A4[1] - 48 }, end: { x: R, y: A4[1] - 48 }, thickness: 0.5, color: RULE });
    }
    foot(k, co);
    k.text([co.name, date].filter(Boolean).join("  |  "), L, 30, 8, { color: QUIET });
    k.text(`Page ${i + 1} of ${total}`, R, 30, 8, { right: true, color: QUIET });
  });
  for (const s of strips) {
    k.page = s.page;
    k.text(`${date}  |  Page ${doc.getPages().indexOf(s.page) + 1} of ${total}`, s.w - 12 * s.k, s.h - 15 * s.k, 7 * s.k, { right: true, color: QUIET });
    s.back();
  }
  return doc.save();
}

/**
 * The quotation a client is sent: a letter's worth on headed paper, with what's included and one price. No rates, no
 * schedules, nothing of how it was worked out.
 */
export async function quotation(p: Project, co: Company, today = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const b = p.bid;
  const date = today.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const k = new Pack(doc, font, bold, "", dark(co.colour));
  doc.setTitle(`Quotation: ${p.name}`);
  doc.setAuthor(co.name || "Riser");
  doc.setCreator("Riser");
  doc.setProducer("Riser");
  const items = adopted(p);
  k.newPage();
  const first = k.page;
  const logo = await logoOf(doc, co.logo);
  k.y = letterhead(k, co, logo) - 26;

  // Who it's to on the left, its particulars on the right.
  const to = [b.to, ...(b.to.trim() === p.client.trim() ? [] : [p.client]), p.site].flatMap((x) => x.split(/\r?\n/)).filter((x) => x.trim());
  const facts = [["Date", date], ["Our reference", [b.reference, b.issue && `issue ${b.issue}`].filter(Boolean).join(", ")], ["Your project", p.number], ["Valid for", b.valid ?? ""]].filter(([, v]) => v!.trim());
  const top = k.y;
  let ly = top;
  for (const x of to) for (const l of k.wrap(x, 260, 10)) {
    k.text(l, L, ly, 10);
    ly -= 14;
  }
  let ry = top;
  for (const [a, v] of facts) {
    k.text(a!, 350, ry, 9, { color: QUIET });
    for (const l of k.wrap(v!, R - 430, 9)) {
      k.text(l, 430, ry, 9);
      ry -= 14;
    }
  }
  k.y = Math.min(ly, ry) - 18;
  k.text("Quotation", L, k.y, 22, { font: bold, color: k.main });
  k.y -= 20;
  for (const l of k.wrap([p.name, b.title].filter(Boolean).join(": "), R - L, 12, bold)) {
    k.text(l, L, k.y, 12, { font: bold });
    k.y -= 16;
  }
  k.y -= 6;
  k.para(b.scope.trim() || `Thank you for the opportunity to quote. Our price for the works at ${p.name} is below.`);

  // The price.
  const price = quoted(p);
  k.room(64);
  k.page.drawRectangle({ x: L, y: k.y - 50, width: R - L, height: 50, color: k.main });
  k.text("Our price", L + 14, k.y - 22, 11, { font: bold, color: WHITE });
  k.text("Excluding VAT", L + 14, k.y - 36, 8.5, { color: WHITE });
  k.text(price === undefined ? "To be confirmed" : money(price), R - 14, k.y - 33, price === undefined ? 16 : 22, { font: bold, color: WHITE, right: true });
  k.y -= 66;

  const kinds = p.types.filter((t) => t.kind !== "riser").map((t) => ({ t, n: items.filter((i) => i.typeId === t.id).length })).filter((x) => x.n);
  if (b.counts !== false && kinds.length) {
    k.heading("What's included", 70);
    // Two columns, read down.
    const rows = Math.ceil(kinds.length / 2);
    const w = (R - L - 24) / 2;
    for (let i = 0; i < rows; i++) {
      k.room(17);
      [kinds[i], kinds[i + rows]].forEach((x, c) => {
        if (!x) return;
        const x0 = L + c * (w + 24);
        let t = plain(x.t.name || x.t.code);
        while (font.widthOfTextAtSize(t, 9.5) > w - 40) t = t.slice(0, -1);
        k.text(t, x0, k.y - 10, 9.5);
        k.text(String(x.n), x0 + w, k.y - 10, 9.5, { font: bold, right: true });
        k.page.drawLine({ start: { x: x0, y: k.y - 15 }, end: { x: x0 + w, y: k.y - 15 }, thickness: 0.5, color: RULE });
      });
      k.y -= 17;
    }
    k.y -= 6;
  }
  const based = p.sheets.map((s) => [sheetName(s), s.rev && `rev ${s.rev}`].filter(Boolean).join(" "));
  const added = items.filter((i) => i.added).length;
  const bare = kinds.map(({ t }) => ({ t, n: items.filter((i) => i.typeId === t.id && untagged(i)).length })).filter((x) => x.n);
  k.heading("Basis of our price");
  k.bullets([
    ...(based.length ? [`Priced from ${based.length === 1 ? "drawing" : "drawings"} ${based.join(", ")}.`] : []),
    ...bare.map(({ t, n }) => `${n} of the ${t.name || t.code} items ${n === 1 ? "has" : "have"} no reference on the drawings and ${n === 1 ? "is" : "are"} included. Please confirm ${n === 1 ? "it's" : "they're"} required.`),
    ...(added ? [`${added} ${added === 1 ? "item that isn't" : "items that aren't"} shown on the drawings ${added === 1 ? "is" : "are"} included.`] : []),
    ...b.assumptions,
  ]);
  if (b.exclusions.some((x) => x.trim())) {
    k.heading("Not included");
    k.bullets(b.exclusions);
  }
  if (b.terms?.trim()) {
    k.heading("Terms");
    k.para(b.terms);
  }
  // Signed for us, and by them to accept.
  k.room(112);
  k.y -= 14;
  const half = (R - L - 30) / 2;
  const sign = (x: number, title: string, lines: string[]) => {
    k.text(title, x, k.y - 8, 9.5, { font: bold });
    lines.forEach((l, i) => {
      const [a, v] = l.split("|");
      const yy = k.y - 32 - i * 21;
      k.text(a!, x, yy, 8.5, { color: QUIET });
      if (v) k.text(v, x + 46, yy, 9);
      k.page.drawLine({ start: { x: x + 44, y: yy - 3 }, end: { x: x + half, y: yy - 3 }, thickness: 0.5, color: QUIET });
    });
  };
  sign(L, `For ${co.name || "us"}`, ["Signed", `Name|${co.contact}`, `Date|${date}`]);
  sign(L + half + 30, "Accepted for the client", ["Signed", "Name", "Date"]);

  const pages = doc.getPages();
  pages.forEach((page, i) => {
    k.page = page;
    foot(k, co);
    if (page !== first) {
      k.text([co.name, `Quotation: ${p.name}`, b.reference].filter(Boolean).join("  |  ").slice(0, 100), L, A4[1] - 40, 8, { color: QUIET });
      page.drawLine({ start: { x: L, y: A4[1] - 48 }, end: { x: R, y: A4[1] - 48 }, thickness: 0.8, color: k.main });
    }
    if (pages.length > 1) k.text(`Page ${i + 1} of ${pages.length}`, R, 32, 8, { right: true, color: QUIET });
  });
  return doc.save();
}

/**
 * Lengthen a page at its foot as it's viewed, and give the matrix from there (x right, y up, from the new bottom left) to
 * the page's own space, whichever way the page is turned.
 */
function extend(page: PDFPage, s: Sheet, strip: number): { m: number[]; strip: number } {
  const c = page.getCropBox();
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const u = (turn % 180 ? c.height : c.width) / s.w;
  const [x0, y0, x1, y1] = [c.x, c.y, c.x + c.width, c.y + c.height];
  const g = strip * u;
  // As viewed, right is (a, b) and up is (c, d) in the page's own space.
  const m =
    turn === 90 ? [0, u, -u, 0, x1 + g, y0]
    : turn === 180 ? [-u, 0, 0, -u, x1, y1 + g]
    : turn === 270 ? [0, -u, u, 0, x0 - g, y1]
    : [u, 0, 0, u, x0, y0 - g];
  const box: [number, number, number, number] =
    turn === 90 ? [x0, y0, c.width + g, c.height] : turn === 180 ? [x0, y0, c.width, c.height + g] : turn === 270 ? [x0 - g, y0, c.width + g, c.height] : [x0, y0 - g, c.width, c.height + g];
  page.setMediaBox(...box);
  page.setCropBox(...box);
  page.setBleedBox(...box);
  page.setTrimBox(...box);
  page.setArtBox(...box);
  return { m, strip };
}

function drawMarks(k: Pack, p: Project, s: Sheet, z: number, strip: number, runs: ReturnType<typeof computeRuns>["runs"], kinds: { t: DeviceType; list: Item[] }[], items: Item[], refs: Map<string, number>) {
  const page = k.page;
  const Y = (y: number) => s.h + strip - y;
  const line = (pts: { x: number; y: number }[]) => pts.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(2)},${q.y.toFixed(2)}`).join("");
  for (const r of p.routes.filter((r) => r.sheetId === s.id)) page.drawSvgPath(line(r.pts), { x: 0, y: s.h + strip, borderColor: hex(p.containment.find((c) => c.id === r.kindId)?.colour ?? "#5f6b76"), borderWidth: 5 * z, borderOpacity: 0.4 });
  for (const r of runs.filter((r) => r.sheetId === s.id)) {
    page.drawSvgPath(line(r.pts), { x: 0, y: s.h + strip, borderColor: hex(p.cables.find((c) => c.id === r.cableId)?.colour ?? "#444444"), borderWidth: 1.1 * z, borderOpacity: 0.7, borderLineCap: LineCapStyle.Round });
  }
  const size = 4.6 * z;
  // A number goes at whichever corner covers least of the drawing's own tags and the other numbers.
  const kept: Rect[] = items.filter((i) => i.sheetId === s.id && i.tagAt).map((i) => i.tagAt!);
  const badge = (t: DeviceType, i: Item, half: { w: number; h: number }) => {
    const n = String(refs.get(i.id) ?? "");
    const w = k.bold.widthOfTextAtSize(n, size) + 2.6 * z;
    const h = size + 1.6 * z;
    const [l, r, up, down] = [i.x - half.w, i.x + half.w, i.y - half.h, i.y + half.h];
    const spots: Rect[] = [{ x: l, y: up - h }, { x: r - w, y: up - h }, { x: r, y: up }, { x: l - w, y: up }, { x: l, y: down }, { x: r - w, y: down }, { x: r, y: down - h }, { x: l - w, y: down - h }].map((q) => ({ ...q, w, h }));
    const cover = (a: Rect) => kept.reduce((sum, b) => sum + Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)), 0);
    const at = spots.reduce((m, q) => (cover(q) < cover(m) - 0.01 ? q : m));
    kept.push(at);
    page.drawRectangle({ x: at.x, y: Y(at.y + h), width: w, height: h, color: hex(t.colour) });
    k.text(n, at.x + 1.3 * z, Y(at.y + h) + 1.4 * z, size, { font: k.bold, color: WHITE });
  };
  const risers = p.types.filter((t) => t.kind === "riser").map((t) => ({ t, list: items.filter((i) => i.typeId === t.id && i.sheetId === s.id) }));
  for (const { t, list } of [...kinds, ...risers])
    for (const i of list) {
      const c = hex(t.colour);
      if (i.added) {
        const r = 4.2 * z;
        page.drawSvgPath(`M0,${-r}L${r},0L0,${r}L${-r},0Z`, { x: i.x, y: Y(i.y), color: c, borderColor: WHITE, borderWidth: 0.5 * z });
        if (t.kind === "riser") k.text(i.tag, i.x + r + 1.5 * z, Y(i.y) - size / 3, size, { font: k.bold, color: c });
        else badge(t, i, { w: r, h: r });
        continue;
      }
      const g = 1.5 * z;
      page.drawRectangle({ x: i.x - i.w / 2 - g, y: Y(i.y + i.h / 2) - g, width: i.w + 2 * g, height: i.h + 2 * g, color: c, opacity: 0.16, borderColor: c, borderWidth: 0.9 * z, borderOpacity: 1 });
      badge(t, i, { w: i.w / 2 + g, h: i.h / 2 + g });
    }
}
