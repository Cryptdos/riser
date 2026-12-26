/** What it comes to: each quantity at its cost, and at the price a bid shows. */
import { type Project, adopted, sheetName } from "./model";
import { cableTotals, computeRuns } from "./runs";
import { pointRows, pointTotals } from "./points";
import { toCsv } from "./csv";

export type Section = "Devices" | "Cables" | "Points" | "Other items";
export interface Line {
  section: Section;
  key: string;
  description: string;
  detail: string;
  qty: number;
  unit: string;
  /** Cost of one: materials, labour, and both. Unset while it isn't priced. */
  supply?: number;
  labour?: number;
  cost?: number;
  costTotal?: number;
  /** With overheads and mark-up, to the penny, so a line's sum can be checked by hand. */
  sell?: number;
  sellTotal?: number;
}
export interface Estimate {
  lines: Line[];
  cost: number;
  sell: number;
  hours: number;
  unpriced: Line[];
}
export const pence = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;

export function estimate(p: Project): Estimate {
  const r = p.rates;
  const up = (1 + (r.overheadPct || 0) / 100) * (1 + (r.markupPct || 0) / 100);
  const lines: Line[] = [];
  let hours = 0;
  /** `per` is how many the hours are for: one device, or 100 m. */
  const add = (section: Section, key: string, description: string, detail: string, qty: number, unit: string, supply?: number, hrs?: number, per = 1) => {
    // Hours with no labour rate aren't a price.
    const priced = (supply !== undefined || hrs !== undefined) && !(hrs && r.labour === undefined);
    const line: Line = { section, key, description, detail, qty, unit };
    if (hrs) hours += (hrs / per) * qty;
    if (priced) {
      line.supply = supply ?? 0;
      line.labour = ((hrs ?? 0) / per) * (r.labour ?? 0);
      line.cost = line.supply + line.labour;
      line.costTotal = line.cost * qty;
      line.sell = pence(line.cost * up);
      line.sellTotal = pence(line.sell * qty);
    }
    lines.push(line);
  };
  const items = adopted(p);
  for (const t of p.types) {
    if (t.kind === "riser") continue;
    const n = items.filter((i) => i.typeId === t.id).length;
    if (n) add("Devices", t.id, t.name || t.code, t.note, n, "no.", t.supply, t.hours);
  }
  for (const c of cableTotals(p, computeRuns(p).runs)) {
    const cable = p.cables.find((x) => x.id === c.cableId)!;
    add("Cables", c.cableId, c.name, `${c.runs} run${c.runs === 1 ? "" : "s"}, including ${r.wastePct || 0}% wastage`, c.orderM, "m", cable.supply, cable.hours, 100);
  }
  const pts = pointTotals(pointRows(p));
  const wired = pts.reduce((s, x) => s + x.wired, 0);
  const net = pts.reduce((s, x) => s + x.net, 0);
  if (wired) add("Points", "wired", "Wired points", "Software, graphics and commissioning", wired, "no.", r.pointWired);
  if (net) add("Points", "net", "Network points", "Integration, graphics and commissioning", net, "no.", r.pointNet);
  for (const x of p.extras) add("Other items", x.id, x.description, "", x.qty || 0, x.unit, x.rate);
  return {
    lines, hours,
    cost: lines.reduce((s, l) => s + (l.costTotal ?? 0), 0),
    sell: pence(lines.reduce((s, l) => s + (l.sellTotal ?? 0), 0)),
    unpriced: lines.filter((l) => l.cost === undefined),
  };
}

/** The price a client is given: the one typed, or the estimate's own once every line of it is priced. */
export function quoted(p: Project): number | undefined {
  if (p.bid.price !== undefined) return p.bid.price;
  const e = estimate(p);
  return e.unpriced.length || !e.lines.length ? undefined : e.sell;
}
export function estimateCsv(p: Project): string {
  const e = estimate(p);
  return toCsv(
    ["Section", "Description", "Detail", "Quantity", "Unit", "Supply each", "Labour each", "Cost", "Price each", "Price"],
    [...e.lines.map((l) => [l.section, l.description, l.detail, l.qty, l.unit, l.supply, l.labour === undefined ? undefined : pence(l.labour), l.costTotal === undefined ? undefined : pence(l.costTotal), l.sell, l.sellTotal]), ["", "Total", "", undefined, "", undefined, undefined, pence(e.cost), undefined, e.sell]],
  );
}

export function takeoffCsv(p: Project): string {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const types = new Map(p.types.map((t) => [t.id, t]));
  return toCsv(
    ["Type", "Tag", "Drawing", "Revision", "On the drawing", "Note"],
    adopted(p).sort((a, b) => types.get(a.typeId)!.name.localeCompare(types.get(b.typeId)!.name) || a.tag.localeCompare(b.tag, "en", { numeric: true })).map((i) => {
      const s = sheets.get(i.sheetId)!;
      return [types.get(i.typeId)!.name, i.tag, sheetName(s), s.rev, i.added ? "No, added" : "Yes", i.note];
    }),
  );
}

export function runsCsv(p: Project): string {
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const cables = new Map(p.cables.map((c) => [c.id, c.name]));
  const m = (x: number | undefined) => (x === undefined ? undefined : Math.round(x * 10) / 10);
  return toCsv(
    ["Cable", "From", "To", "Bus", "Drawing", "Route", "Route m", "Allowance m", "Cables", "Total m"],
    computeRuns(p).runs.map((r) => [cables.get(r.cableId) ?? "", r.from, r.to, r.bus ?? "", sheetName(sheets.get(r.sheetId)!), r.drawn ? "Drawn" : "Right-angle", m(r.routeM), m(r.allowanceM), r.qty, m(r.totalM)]),
  );
}
