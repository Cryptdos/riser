/** The points list: every adopted device's points, by outstation, and the CSV Ferrule's Import reads. */
import { type Io, type Item, type Point, type Project, byTag, sheetName } from "./model";
import { resolver } from "./runs";
import { toCsv } from "./csv";

export interface PointRow {
  panel: string;
  system: string;
  tag: string;
  description: string;
  point: string;
  io: Io;
  signal: string;
  net: boolean;
  protocol: string;
  sheet: string;
  itemId: string;
}

const RESISTANCE = ["NTC 10k", "NTC 20k", "Pt100", "Pt1000", "Ni1000", "Potentiometer"];
export const VOLT_FREE = "Volt-free";
/** The signals offered for each IO type, spelt as Ferrule spells them. */
export const SIGNALS: Record<Io, string[]> = {
  AI: ["0–10 V", "2–10 V", "4–20 mA", "0–20 mA", ...RESISTANCE],
  AO: ["0–10 V", "2–10 V", "4–20 mA", "0–20 mA", "PWM"],
  DI: [VOLT_FREE, "24 V AC", "24 V DC", "230 V AC"],
  DO: [VOLT_FREE, "24 V AC", "24 V DC", "230 V AC"],
};
/** Ferrule's form for a point, named from the device's side: what the outstation reads, the device puts out. */
export function ferruleForm(pt: Pick<Point, "io" | "signal">): string {
  const dry = !pt.signal || pt.signal === VOLT_FREE;
  if (pt.io === "AI") return "analogue output";
  if (pt.io === "AO") return "analogue input";
  if (pt.io === "DI") return dry ? "volt-free contact" : "digital output (voltage)";
  return dry ? "dry input" : "digital input (voltage)";
}

export function pointRows(p: Project): PointRow[] {
  const R = resolver(p);
  const sheets = new Map(p.sheets.map((s) => [s.id, s]));
  const rows: PointRow[] = [];
  for (const i of [...R.all].sort(byTag)) {
    const t = R.types.get(i.typeId)!;
    for (const q of t.points)
      rows.push({ panel: R.panelOf(i)?.tag ?? "", system: t.system, tag: i.tag, description: t.name, point: q.name, io: q.io, signal: q.signal, net: !!q.net, protocol: q.net ? t.protocol : "", sheet: sheetName(sheets.get(i.sheetId)!), itemId: i.id });
  }
  return rows.sort((a, b) => a.panel.localeCompare(b.panel, "en", { numeric: true }));
}

export interface PanelTotal {
  panel: string;
  AI: number;
  DI: number;
  DO: number;
  AO: number;
  wired: number;
  net: number;
}
export function pointTotals(rows: PointRow[]): PanelTotal[] {
  const m = new Map<string, PanelTotal>();
  for (const r of rows) {
    const t = m.get(r.panel) ?? { panel: r.panel, AI: 0, DI: 0, DO: 0, AO: 0, wired: 0, net: 0 };
    if (r.net) t.net++;
    else {
      t[r.io]++;
      t.wired++;
    }
    m.set(r.panel, t);
  }
  return [...m.values()];
}

/** Every point as Riser has it. */
export function pointsCsv(p: Project): string {
  return toCsv(
    ["Outstation", "System", "Tag", "Description", "Point", "Type", "Signal", "Connection", "Protocol", "Drawing"],
    pointRows(p).map((r) => [r.panel, r.system, r.tag, r.description, r.point, r.io, r.net ? "" : r.signal, r.net ? "Network" : "Wired", r.protocol, r.sheet]),
  );
}

/**
 * Ferrule's own points layout, for its Import window: one panel's, or all. A networked device is one comms row, as Ferrule
 * takes it (a comms device has no wired point); its wired points, if any, follow it.
 */
export function ferruleCsv(p: Project, panel?: string): string {
  const R = resolver(p);
  const rows: string[][] = [];
  const mine = (i: Item) => R.types.get(i.typeId)!.kind === "device" && (panel === undefined || (R.panelOf(i)?.tag ?? "") === panel);
  for (const i of R.all.filter(mine).sort(byTag)) {
    const t = R.types.get(i.typeId)!;
    const head = [t.system, i.tag, t.name];
    const wired = t.points.filter((q) => !q.net);
    if (t.points.some((q) => q.net)) rows.push([...head, "", "comms", "", "", ""]);
    for (const q of wired) rows.push([...head, q.name, ferruleForm(q), q.signal, q.io, ""]);
  }
  return toCsv(["System", "Tag", "Description", "Point", "Form", "Signal", "Type", "Terminals"], rows);
}
