/** What a Riser project holds. Lengths on a sheet are in PDF points from its top left as it's viewed; money is in pounds. */
export const FORMAT_VERSION = 1;

export interface Pt {
  x: number;
  y: number;
}
export interface Rect extends Pt {
  w: number;
  h: number;
}

export interface PdfFile {
  id: string;
  name: string;
  size: number;
  pages: number;
  added: string;
  /** Locked against copying: it can be viewed, but the bid pack has to use a picture of it. */
  locked?: boolean;
}

export interface Scale {
  /** Real millimetres to one PDF point. */
  mmPerPt: number;
  /** Measured against a known dimension, or only as the title block states it. */
  source: "measured" | "stated";
  /** What it was measured on: the two ends and the real length. */
  a?: Pt;
  b?: Pt;
  mm?: number;
  /** The scale stated, as 50 for 1:50. */
  ratio?: number;
}

export interface Sheet {
  id: string;
  fileId: string;
  /** From 1. */
  page: number;
  w: number;
  h: number;
  number: string;
  title: string;
  rev: string;
  /** What the title block says, for information. */
  statedScale?: string;
  scale?: Scale;
  /** Areas nothing is taken off from: the title block, the legend. */
  exclude: Rect[];
  /** Earlier revisions, oldest first. */
  history: { fileId: string; page: number; rev: string; replaced: string }[];
}

export type Io = "AI" | "DI" | "DO" | "AO";
export interface Point {
  id: string;
  name: string;
  io: Io;
  /** One of Ferrule's signals: NTC 10k, 0–10 V, Volt-free, 24 V AC. */
  signal: string;
  /** Read over the network rather than wired to the outstation. */
  net?: boolean;
}

export interface CableRule {
  id: string;
  cableId: string;
  /** Straight back to the outstation, along a bus from one device to the next, or to the nearest of another type. */
  to: "panel" | "bus" | "nearest";
  targetTypeId?: string;
  /** Metres added to every run: drops, rises and tails. */
  allowance: number;
  /** Cables side by side. */
  qty: number;
}

export interface DeviceType {
  id: string;
  name: string;
  code: string;
  colour: string;
  /** A device, an outstation, or where cables leave the sheet for an outstation elsewhere. */
  kind: "device" | "panel" | "riser";
  system: string;
  /** What its tags look like: `VAV-*`, `T`, several with commas. `*` is anything, `#` a number. */
  pattern: string;
  examples: { sheetId: string; box: Rect }[];
  /** The least likeness taken as the symbol, 0 to 1; unset, worked out from the scores. */
  strictness?: number;
  /** Its symbol is looked for larger and smaller too, and at any angle. */
  anySize?: boolean;
  anyAngle?: boolean;
  points: Point[];
  protocol: string;
  cables: CableRule[];
  /** Unset is not priced yet; 0 is free issue. */
  supply?: number;
  /** Hours to install one. */
  hours?: number;
  note: string;
}

export interface Cable {
  id: string;
  name: string;
  colour: string;
  /** Pounds a metre. */
  supply?: number;
  /** Hours to install 100 m. */
  hours?: number;
  /** The most devices on one bus; 0 is no limit. */
  busMax: number;
}

export type Flag = "no-tag" | "no-symbol" | "gone" | "check-position";
export interface Item {
  id: string;
  typeId: string;
  sheetId: string;
  /** Its middle, and its size. */
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
  /** Numbered by Riser, the drawing giving it no tag of its own. */
  autoTag?: boolean;
  /** Where its tag was read. */
  tagAt?: Rect;
  status: "suggested" | "adopted" | "rejected";
  source: "tag" | "match" | "manual";
  /** Added by hand and not shown on the drawing. */
  added?: boolean;
  score?: number;
  flags?: Flag[];
  note: string;
  /** The outstation it's on, where it isn't the nearest. */
  panelId?: string;
  /** What a cable of it comes from, by rule, where it isn't the nearest. */
  from?: Record<string, string>;
  /** A riser's metres from here to its outstation. */
  extraM?: number;
}

/** A route drawn by hand for one of the cables worked out, kept while its two ends stay the same. */
export interface Path {
  from: string;
  to: string;
  pts: Pt[];
}
/** A run of cable, containment or anything else drawn by hand and measured, belonging to no device. */
export interface FreeRun {
  id: string;
  sheetId: string;
  cableId: string;
  name: string;
  pts: Pt[];
  allowance: number;
  qty: number;
}

export interface Rates {
  /** Pounds an hour. */
  labour?: number;
  wastePct: number;
  overheadPct: number;
  markupPct: number;
  /** Engineering a point: software, graphics, commissioning. */
  pointWired?: number;
  pointNet?: number;
}
export interface Extra {
  id: string;
  description: string;
  qty: number;
  unit: string;
  /** Pounds each. */
  rate?: number;
}

export type Pricing = "none" | "blank" | "total" | "full";
export interface Bid {
  title: string;
  reference: string;
  issue: string;
  to: string;
  returnBy: string;
  scope: string;
  assumptions: string[];
  exclusions: string[];
  pricing: Pricing;
  /** What's in the pack. */
  devices: boolean;
  runs: boolean;
  points: boolean;
  drawings: boolean;
  /** The price the client's quotation gives; unset, the estimate's own total. */
  price?: number;
  /** How long the price stands, as "30 days". */
  valid?: string;
  /** What each device comes to is listed in the client's quotation, though never its price. */
  counts?: boolean;
  /** The quotation's payment and other terms. */
  terms?: string;
}
export interface Company {
  name: string;
  address: string;
  contact: string;
  phone: string;
  email: string;
  /** A PNG or JPEG, as a data URL. */
  logo?: string;
  /** The colour of its headings. */
  colour?: string;
  /** Its foot: the company's registered number and address, its VAT number. */
  foot?: string;
}

export interface Project {
  app: "riser";
  format: number;
  name: string;
  number: string;
  client: string;
  site: string;
  company: Company;
  files: PdfFile[];
  sheets: Sheet[];
  types: DeviceType[];
  cables: Cable[];
  items: Item[];
  paths: Record<string, Path>;
  runs: FreeRun[];
  rates: Rates;
  extras: Extra[];
  bid: Bid;
}

export const newId = (): string => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

export const COLOURS = ["#d6336c", "#1c7ed6", "#e8590c", "#2f9e44", "#7048e8", "#0c8599", "#c2255c", "#a67c00", "#5c4bd1", "#087f5b", "#c92a2a", "#495057", "#9c36b5", "#3b7a57", "#8d5524", "#0b5cad", "#b5179e", "#6b8e00"];
export const nextColour = (used: string[]): string => COLOURS.find((c) => !used.includes(c)) ?? COLOURS[used.length % COLOURS.length]!;

export function newType(p: Partial<DeviceType>, used: DeviceType[] = []): DeviceType {
  return {
    id: newId(), name: "", code: "", kind: "device", system: "", pattern: "", examples: [], points: [], protocol: "", cables: [], note: "",
    colour: nextColour(used.map((t) => t.colour)), ...p,
  };
}

export function newProject(name: string): Project {
  return {
    app: "riser", format: FORMAT_VERSION, name, number: "", client: "", site: "",
    company: { name: "", address: "", contact: "", phone: "", email: "" },
    files: [], sheets: [], types: [],
    cables: [
      { id: newId(), name: "Screened control cable, 2-core", colour: "#2f9e44", busMax: 0 },
      { id: newId(), name: "Screened control cable, 4-core", colour: "#1c7ed6", busMax: 0 },
      { id: newId(), name: "RS-485 bus cable", colour: "#7048e8", busMax: 32 },
      { id: newId(), name: "Cat 6A data cable", colour: "#e8590c", busMax: 0 },
    ],
    items: [], paths: {}, runs: [],
    rates: { wastePct: 10, overheadPct: 0, markupPct: 0 },
    extras: [],
    bid: {
      title: "Controls installation", reference: "", issue: "", to: "", returnBy: "", scope: "",
      assumptions: [], exclusions: [], pricing: "blank", devices: true, runs: true, points: true, drawings: true,
    },
  };
}

export class RiserError extends Error {
  constructor(message: string, public status: 400 | 401 | 403 | 404 | 409 | 413 | 422 = 400) {
    super(message);
  }
}

/** A project as read from a file or sent by anything: refused where it isn't one, rather than half taken. */
export function checkProject(x: unknown): Project {
  const p = x as Project;
  if (!p || typeof p !== "object" || p.app !== "riser") throw new RiserError("This isn't a Riser project");
  if (p.format !== FORMAT_VERSION) throw new RiserError(`This project is format ${p.format}; this Riser reads format ${FORMAT_VERSION}`);
  if (typeof p.name !== "string" || !p.name.trim()) throw new RiserError("The project has no name");
  for (const k of ["files", "sheets", "types", "cables", "items", "runs", "extras"] as const) if (!Array.isArray(p[k])) throw new RiserError(`The project's ${k} are missing`);
  for (const k of ["company", "paths", "rates", "bid"] as const) if (!p[k] || typeof p[k] !== "object") throw new RiserError(`The project's ${k} are missing`);
  const sheets = new Set(p.sheets.map((s) => s.id));
  const types = new Set(p.types.map((t) => t.id));
  for (const s of p.sheets) if (!Array.isArray(s.exclude) || !Array.isArray(s.history) || !(s.w > 0) || !(s.h > 0)) throw new RiserError(`Sheet ${s.number || s.id} is incomplete`);
  for (const t of p.types) if (!Array.isArray(t.points) || !Array.isArray(t.cables) || !Array.isArray(t.examples)) throw new RiserError(`Type ${t.name || t.id} is incomplete`);
  for (const i of p.items) {
    if (!sheets.has(i.sheetId) || !types.has(i.typeId)) throw new RiserError(`${i.tag || "An item"} is on a sheet or of a type the project doesn't have`);
    if (![i.x, i.y, i.w, i.h].every(Number.isFinite)) throw new RiserError(`${i.tag || "An item"} has no place on its sheet`);
  }
  return p;
}

export const adopted = (p: Project): Item[] => p.items.filter((i) => i.status === "adopted");
export const typeOf = (p: Project, i: Item): DeviceType => p.types.find((t) => t.id === i.typeId)!;
export const sheetName = (s: Sheet): string => s.number || s.title || `Page ${s.page}`;
export const rectOf = (i: { x: number; y: number; w: number; h: number }): Rect => ({ x: i.x - i.w / 2, y: i.y - i.h / 2, w: i.w, h: i.h });
export const within = (r: Rect, p: Pt): boolean => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
export const byTag = (a: { tag: string }, b: { tag: string }): number => a.tag.localeCompare(b.tag, "en", { numeric: true });
/** A PDF point is 25.4 / 72 mm on paper, so what a sheet's scale comes to on this PDF. */
export const ratioOf = (mmPerPt: number): string => {
  const r = mmPerPt / (25.4 / 72);
  return r >= 100 ? r.toFixed(0) : r.toFixed(1).replace(/\.0$/, "");
};
