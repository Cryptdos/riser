/**
 * What it comes to, as an estimator sets it out: sections of lines, each a quantity at a rate built up from materials,
 * labour, plant and work let to others, then overheads, contingency, profit and any discount on the whole.
 */
import { printedOf } from "./tags";
import { type Price, type Project, adopted, sheetName } from "./model";
import { type CableTotal, cableTotals, computeRuns, containmentTotals, metres, orderBySheet, routeLengths } from "./runs";
import { pointRows, pointTotals } from "./points";
import { toCsv } from "./csv";

/** What a line is of, so its rate is changed where it's kept. */
export type LineKind = "type" | "cable" | "containment" | "points" | "extra";
export const MEASURED = ["Devices", "Containment", "Cables", "Points"] as const;
export interface Line {
  section: string;
  /** Its number in the bill: 2.03. */
  ref: string;
  kind: LineKind;
  key: string;
  description: string;
  detail: string;
  /** Measured, before wastage. */
  net: number;
  wastePct: number;
  qty: number;
  unit: string;
  /** What one takes: hours, and pounds of each. Unset where it isn't filled in. */
  hours?: number;
  supply?: number;
  labour?: number;
  plant?: number;
  sub?: number;
  /** Which of those are the project's defaults, the line having none of its own. */
  given: (keyof Price)[];
  /** All of it, for one. Unset while it isn't priced. */
  cost?: number;
  costTotal?: number;
  /** Profit on it, and whether that's its own. */
  markupPct: number;
  ownMarkup: boolean;
  /** With overheads, contingency and profit, to the penny, so a line's sum can be checked by hand. */
  sell?: number;
  sellTotal?: number;
}
export interface EstimateSection {
  name: string;
  no: number;
  lines: Line[];
  hours: number;
  cost: number;
  sell: number;
}
export interface Estimate {
  sections: EstimateSection[];
  lines: Line[];
  hours: number;
  supply: number;
  labour: number;
  plant: number;
  sub: number;
  cost: number;
  overheads: number;
  contingency: number;
  profit: number;
  /** The lines' prices added up, before any discount. */
  gross: number;
  discount: number;
  /** What it's sold at, excluding VAT. */
  sell: number;
  vat: number;
  /** Of the price, how much isn't cost, in per cent. */
  marginPct: number;
  unpriced: Line[];
}
export const pence = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;

/** Two rings and five runs, say. */
export const pulled = (c: Pick<CableTotal, "runs" | "loops">): string => [c.loops && plural(c.loops, "loop"), c.runs - c.loops && plural(c.runs - c.loops, "run")].filter(Boolean).join(" and ");

export function estimate(p: Project): Estimate {
  const r = p.rates;
  const onCost = (r.overheadPct || 0) / 100;
  const risk = (r.contingencyPct || 0) / 100;
  const lines: Line[] = [];
  /** `per` is how many the hours are for: one device, or 100 m. */
  const add = (section: string, kind: LineKind, key: string, description: string, detail: string, q: { net: number; qty: number; wastePct?: number; unit: string }, own: Price, per = 1, fill: Price = {}) => {
    const given = (["supply", "hours", "plant", "sub"] as const).filter((k) => own[k] === undefined && fill[k] !== undefined);
    const x: Price = { ...own, ...Object.fromEntries(given.map((k) => [k, fill[k]])) };
    const line: Line = { section, ref: "", kind, key, description, detail, net: q.net, wastePct: q.wastePct ?? 0, qty: q.qty, unit: q.unit, given, markupPct: x.markup ?? r.markupPct ?? 0, ownMarkup: x.markup !== undefined };
    for (const k of ["supply", "plant", "sub"] as const) if (x[k] !== undefined) line[k] = x[k];
    if (x.hours !== undefined) line.hours = x.hours / per;
    if (line.hours !== undefined && r.labour !== undefined) line.labour = line.hours * r.labour;
    // Hours with no labour rate aren't a price.
    // Nor are the defaults on their own: a line with only those would look finished with its material missing.
    const priced = [own.supply, own.hours, own.plant, own.sub].some((v) => v !== undefined) && !(line.hours && r.labour === undefined);
    if (priced) {
      line.cost = (line.supply ?? 0) + (line.labour ?? 0) + (line.plant ?? 0) + (line.sub ?? 0);
      line.costTotal = line.cost * line.qty;
      line.sell = pence(line.cost * (1 + onCost) * (1 + risk) * (1 + line.markupPct / 100));
      line.sellTotal = pence(line.sell * line.qty);
    }
    lines.push(line);
  };
  const items = adopted(p);
  for (const t of p.types) {
    if (t.kind === "riser") continue;
    const n = items.filter((i) => i.typeId === t.id).length;
    if (n) add("Devices", "type", t.id, t.name || t.code, t.note, { net: n, qty: n, unit: "no." }, t, 1, r.defaults.type);
  }
  for (const c of containmentTotals(p)) {
    if (c.byOthers) continue;
    add("Containment", "containment", c.kindId, c.name, `${plural(c.lengths, "length")}, including ${c.wastePct}% wastage`, { net: c.netM, qty: c.orderM, wastePct: c.wastePct, unit: "m" }, p.containment.find((x) => x.id === c.kindId)!, 100, r.defaults.containment);
  }
  for (const c of cableTotals(p, computeRuns(p).runs)) add("Cables", "cable", c.cableId, c.name, `${pulled(c)}, including ${c.wastePct}% wastage`, { net: c.netM, qty: c.orderM, wastePct: c.wastePct, unit: "m" }, p.cables.find((x) => x.id === c.cableId)!, 100, r.defaults.cable);
  const pts = pointTotals(pointRows(p));
  const wired = pts.reduce((s, x) => s + x.wired, 0);
  const net = pts.reduce((s, x) => s + x.net, 0);
  if (wired) add("Points", "points", "wired", "Wired points", "Software, graphics and commissioning", { net: wired, qty: wired, unit: "no." }, r.wired);
  if (net) add("Points", "points", "net", "Network points", "Integration, graphics and commissioning", { net, qty: net, unit: "no." }, r.net);
  for (const x of p.extras) add(x.section, "extra", x.id, x.description, "", { net: x.qty || 0, qty: x.qty || 0, unit: x.unit }, x);

  const names = [...new Set([...MEASURED, ...p.sections, ...lines.map((l) => l.section)])];
  const sum = (list: Line[], f: (l: Line) => number | undefined) => list.reduce((s, l) => s + (f(l) ?? 0), 0);
  const sections: EstimateSection[] = [];
  for (const name of names) {
    const mine = lines.filter((l) => l.section === name);
    if (!mine.length) continue;
    const no = sections.length + 1;
    mine.forEach((l, i) => (l.ref = `${no}.${String(i + 1).padStart(2, "0")}`));
    sections.push({ name, no, lines: mine, hours: sum(mine, (l) => (l.hours ?? 0) * l.qty), cost: sum(mine, (l) => l.costTotal), sell: pence(sum(mine, (l) => l.sellTotal)) });
  }
  const sorted = sections.flatMap((s) => s.lines);
  const of = (k: "supply" | "labour" | "plant" | "sub") => sum(sorted, (l) => (l.cost === undefined ? 0 : (l[k] ?? 0) * l.qty));
  const cost = sum(sorted, (l) => l.costTotal);
  const gross = pence(sum(sorted, (l) => l.sellTotal));
  const overheads = cost * onCost;
  const contingency = (cost + overheads) * risk;
  const discount = pence((gross * (r.discountPct || 0)) / 100);
  const sell = pence(gross - discount);
  return {
    sections, lines: sorted, hours: sum(sorted, (l) => (l.hours ?? 0) * l.qty), supply: of("supply"), labour: of("labour"), plant: of("plant"), sub: of("sub"),
    cost, overheads, contingency, profit: gross - cost - overheads - contingency, gross, discount, sell, vat: pence((sell * (r.vatPct || 0)) / 100),
    marginPct: sell ? ((sell - cost) / sell) * 100 : 0,
    unpriced: sorted.filter((l) => l.cost === undefined),
  };
}
/** What each sheet has of a line: a level's share of the whole job. */
export function bySheet(p: Project, l: Line): { sheetId: string; name: string; qty: number }[] {
  const { runs } = computeRuns(p);
  const items = adopted(p);
  const typeOf = new Map(p.types.map((t) => [t.id, t]));
  return p.sheets
    .map((s) => {
      const here = items.filter((i) => i.sheetId === s.id);
      const qty =
        l.kind === "type" ? here.filter((i) => i.typeId === l.key).length
        : l.kind === "cable" ? runs.filter((r) => r.sheetId === s.id && r.cableId === l.key).reduce((n, r) => n + (r.totalM ?? 0), 0)
        : l.kind === "containment" ? p.routes.filter((r) => r.sheetId === s.id && r.kindId === l.key).reduce((n, r) => n + (metres(r.pts, s) ?? 0) + (s.scale ? r.allowance || 0 : 0), 0)
        : l.kind === "points" ? here.reduce((n, i) => n + typeOf.get(i.typeId)!.points.filter((q) => !!q.net === (l.key === "net")).length, 0)
        : 0;
      return { sheetId: s.id, name: sheetName(s), qty };
    })
    .filter((x) => x.qty);
}

/** The price a client is given: the one typed, or the estimate's own once every line of it is priced. */
export function quoted(p: Project): number | undefined {
  if (p.bid.price !== undefined) return p.bid.price;
  const e = estimate(p);
  return e.unpriced.length || !e.lines.length ? undefined : e.sell;
}
export function estimateCsv(p: Project): string {
  const e = estimate(p);
  const m = (x: number | undefined) => (x === undefined ? undefined : pence(x));
  const total = (what: string, cost: number | undefined, sell: number | undefined) => ["", "", what, "", ...Array(9).fill(undefined), m(cost), undefined, undefined, m(sell)];
  return toCsv(
    ["Ref", "Section", "Description", "Detail", "Quantity", "Unit", "Material each", "Hours each", "Labour each", "Plant each", "Subcontract each", "Wastage %", "Cost each", "Cost", "Profit %", "Price each", "Price"],
    [
      ...e.lines.map((l) => [l.ref, l.section, l.description, l.detail, l.qty, l.unit, l.supply, l.hours, m(l.labour), l.plant, l.sub, l.wastePct || undefined, m(l.cost), m(l.costTotal), l.markupPct, l.sell, l.sellTotal]),
      total("Total", e.cost, e.gross),
      ...(e.discount ? [total("Discount", undefined, -e.discount)] : []),
      total("Total, excluding VAT", undefined, e.sell),
    ],
  );
}

export function takeoffCsv(p: Project): string {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const types = new Map(p.types.map((t) => [t.id, t]));
  return toCsv(
    ["Type", "Tag", "Drawing", "Revision", "On the drawing", "Drawing says", "Note"],
    adopted(p).sort((a, b) => types.get(a.typeId)!.name.localeCompare(types.get(b.typeId)!.name) || a.tag.localeCompare(b.tag, "en", { numeric: true })).map((i) => {
      const s = sheets.get(i.sheetId)!;
      return [types.get(i.typeId)!.name, i.tag, sheetName(s), s.rev, i.added ? "No, added" : "Yes", printedOf(i), i.note];
    }),
  );
}

/** How a run's route was come by. */
export const wayOf = (r: { drawn: boolean; on?: unknown }): string => (r.drawn ? "Drawn" : r.on ? "Containment" : "Right-angle");
export function runsCsv(p: Project): string {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const cables = new Map(p.cables.map((c) => [c.id, c.name]));
  const m = (x: number | undefined) => (x === undefined ? undefined : Math.round(x * 10) / 10);
  return toCsv(
    ["Cable", "From", "To", "Loop", "Drawing", "Route", "Route m", "On containment m", "Allowance m", "Cables", "Total m"],
    computeRuns(p).runs.map((r) => [cables.get(r.cableId) ?? "", r.from, r.to, r.loop ?? "", sheetName(sheets.get(r.sheetId)!), wayOf(r), m(r.routeM), m(r.onM), m(r.allowanceM), r.qty, m(r.totalM)]),
  );
}

/** What to order, a sheet at a time and then for the whole job. */
export function orderCsv(p: Project): string {
  const { runs } = computeRuns(p);
  const name = new Map(p.sheets.map((s) => [s.id, sheetName(s)]));
  const row = (where: string, title: string, c: CableTotal) => [where, title, c.name, c.loops, c.runs - c.loops, Math.round(c.netM * 10) / 10, Math.round(c.allowanceM * 10) / 10, c.wastePct, c.orderM, c.drums];
  return toCsv(
    ["Drawing", "Title", "Cable", "Loops", "Separate runs", "Measured m", "Of which allowances m", "Wastage %", "To order m", "Drums"],
    [...orderBySheet(p, runs).flatMap((s) => s.cables.map((c) => row(name.get(s.sheetId)!, p.sheets.find((x) => x.id === s.sheetId)!.title, c))), ...cableTotals(p, runs).map((c) => row("Whole job", "", c))],
  );
}

export function containmentCsv(p: Project): string {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const kinds = new Map(p.containment.map((k) => [k.id, k]));
  const got = new Map(routeLengths(p, computeRuns(p).runs).map((r) => [r.routeId, r]));
  return toCsv(
    ["Containment", "Name", "Drawing", "Length m", "Most cables", "By others"],
    p.routes.map((r) => [kinds.get(r.kindId)?.name ?? "", r.name, sheetName(sheets.get(r.sheetId)!), got.get(r.id)?.m === undefined ? undefined : Math.round(got.get(r.id)!.m! * 10) / 10, got.get(r.id)?.cables, kinds.get(r.kindId)?.byOthers ? "Yes" : ""]),
  );
}
