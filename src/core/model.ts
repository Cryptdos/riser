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
  /** Areas drawn to split the cabling: the devices in one, North say, share their own rings and chains. */
  areas?: Area[];
  /** Earlier revisions, oldest first. */
  history: { fileId: string; page: number; rev: string; replaced: string }[];
}

/** A part of a sheet, by name. Boxes with the same name are one area, so it needn't be square. */
export interface Area {
  id: string;
  name: string;
  box: Rect;
}

/** What one of something costs, as an estimator builds a rate up. Unset is not priced yet; 0 is free issue. */
export interface Price {
  /** Materials: pounds each, or a metre. */
  supply?: number;
  /** Hours to install one. For cable and containment, 100 m. */
  hours?: number;
  /** Hired plant, and work let to others: pounds each. */
  plant?: number;
  sub?: number;
  /** Wastage on what's sold by the metre, where it isn't the project's own. */
  waste?: number;
  /** Mark-up, where it isn't the project's own. */
  markup?: number;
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
  /**
   * From the outstation: each on its own; in and out of one device after the next, ending at the last (a daisy chain) or
   * coming back to where it started (a ring); or a radial to the first of a few near each other, with a link on to the
   * next, each on cores of its own. Or to the nearest of another type.
   */
  to: "panel" | "bus" | "ring" | "shared" | "nearest";
  /** The type it goes to, for one that goes to the nearest. */
  targetTypeId?: string;
  /** How many chains or rings its devices are shared between at each outstation; more where the cable takes no more on one. */
  loops?: number;
  /**
   * A daisy chain's far end brought back to the outstation, so its end-of-line termination is there and not hidden in the
   * field, as RS-485 is wired: it's measured as a ring.
   */
  home?: boolean;
  /** Devices on one shared radial, and the cores each takes of it. */
  share?: number;
  cores?: number;
  /** The cable a shared radial's links are in, where it isn't the radial's own. */
  linkCableId?: string;
  /** Metres added to every run: drops, rises and tails. */
  allowance: number;
  /** Cables side by side. */
  qty: number;
  /** Off the containment, straight across: a short tail to something close by. */
  direct?: boolean;
}

export interface DeviceType extends Price {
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
  note: string;
}

export interface Cable extends Price {
  id: string;
  name: string;
  colour: string;
  /** The most devices on one chain or ring; 0 is no limit. */
  busMax: number;
  /** Metres on a drum, to say how many to order. */
  drum?: number;
}
export type LoopKind = "ring" | "chain" | "shared";
export const LOOPS: Record<LoopKind, string> = { ring: "Ring", chain: "Daisy chain", shared: "Shared radial" };
/** What a loop is called, a chain that comes back to the outstation told apart. */
export const loopWord = (as: LoopKind, home?: boolean): string => (as === "chain" && home ? "Daisy chain, back to the outstation" : LOOPS[as]);
/** How many cores a cable's name says it has. */
export const coresOf = (name: string | undefined): number | undefined => Number(/(\d+)[- ]?cores?\b/i.exec(name ?? "")?.[1]) || (/(\d+) pair/i.test(name ?? "") ? 2 * Number(/(\d+) pair/i.exec(name!)![1]) : undefined);
/** Devices on each shared radial: as many as were asked for, or as the cable has cores for. */
export const shareOf = (r: Pick<CableRule, "share" | "cores">, cable: { name: string } | undefined): number => Math.max(1, r.share ?? Math.floor((coresOf(cable?.name) ?? 4) / (r.cores ?? 2)));
/** Devices picked by hand to go on one length of cable from their outstation, in and out of each. It takes the place of their type's own cable of that kind. */
export interface Loop {
  id: string;
  name: string;
  cableId: string;
  itemIds: string[];
  /** Back to where it started; or ending at the last, on the same cores or on cores of their own. */
  as: LoopKind;
  /** A chain's far end brought back to the outstation. */
  home?: boolean;
  linkCableId?: string;
  /** Metres added between one and the next: drops, rises and tails. */
  allowance: number;
  qty: number;
}

/** A kind of containment: cable tray, basket, trunking, conduit. */
export interface Containment extends Price {
  id: string;
  name: string;
  colour: string;
  /** Put up by someone else: cables follow it, and it isn't in the price. */
  byOthers?: boolean;
}
/** A length of containment drawn on a sheet. Where two meet or cross, cables can pass from one to the other. */
export interface Route {
  id: string;
  sheetId: string;
  kindId: string;
  name: string;
  pts: Pt[];
  /** Metres added: rises and drops the plan doesn't show. */
  allowance: number;
}

export type Flag = "no-tag" | "no-symbol" | "gone" | "check-position" | "renumbered";
/** What's doubtful about an item: a flag kept with it, or something its tag shows among the others. */
export type Doubt = Flag | "duplicate" | "floor" | "odd";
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
  /** What the drawing says, where a person has called it something else. Empty: the drawing says nothing. */
  printed?: string;
  /** The type it was found as, where a person has said it's another. */
  was?: string;
  /** What a person has looked at and found right. */
  fine?: Doubt[];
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
  /** Metres added to a cable of it, by rule, where they aren't its type's. */
  allow?: Record<string, number>;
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
  /** Profit, on cost and overheads. */
  markupPct: number;
  contingencyPct: number;
  /** Off the total, shown as a line of its own. */
  discountPct: number;
  vatPct: number;
  /** What a line takes where it has none of its own: for a device, 100 m of cable, 100 m of containment. */
  defaults: { type: Price; cable: Price; containment: Price };
  /** Engineering a point: software, graphics, commissioning. */
  wired: Price;
  net: Price;
}
/** A line of the estimate typed in, in any of its sections. */
export interface Extra extends Price {
  id: string;
  section: string;
  description: string;
  qty: number;
  unit: string;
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
/** The company the bids are from: Riser's own setting, the same for every project. */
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
  /** Kept in each project before 1.1: now one of Riser's settings. */
  company?: Company;
  files: PdfFile[];
  sheets: Sheet[];
  types: DeviceType[];
  cables: Cable[];
  containment: Containment[];
  routes: Route[];
  items: Item[];
  paths: Record<string, Path>;
  runs: FreeRun[];
  loops: Loop[];
  rates: Rates;
  /** The estimate's sections for lines typed in. */
  sections: string[];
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

export const noCompany = (): Company => ({ name: "", address: "", contact: "", phone: "", email: "" });
const noDefaults = (): Rates["defaults"] => ({ type: {}, cable: {}, containment: {} });
export const SECTIONS = ["Preliminaries", "Design and commissioning", "Other items"];
const newContainment = (): Containment[] => [
  { id: newId(), name: "Cable basket", colour: "#5f6b76" },
  { id: newId(), name: "Trunking", colour: "#8d5524" },
  { id: newId(), name: "Conduit", colour: "#a67c00" },
  { id: newId(), name: "Containment by others", colour: "#7a8794", byOthers: true },
];

export function newProject(name: string): Project {
  return {
    app: "riser", format: FORMAT_VERSION, name, number: "", client: "", site: "",
    files: [], sheets: [], types: [],
    cables: [
      { id: newId(), name: "Screened control cable, 2-core", colour: "#2f9e44", busMax: 0 },
      { id: newId(), name: "Screened control cable, 4-core", colour: "#1c7ed6", busMax: 0 },
      { id: newId(), name: "RS-485 bus cable", colour: "#7048e8", busMax: 32 },
      { id: newId(), name: "YY control cable, 2-core 1.5 mm²", colour: "#e8590c", busMax: 0 },
      { id: newId(), name: "Cat 6A data cable", colour: "#0c8599", busMax: 0 },
    ],
    containment: newContainment(), routes: [], items: [], paths: {}, runs: [], loops: [],
    rates: { wastePct: 10, overheadPct: 0, markupPct: 0, contingencyPct: 0, discountPct: 0, vatPct: 20, defaults: noDefaults(), wired: {}, net: {} },
    sections: [...SECTIONS],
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

/** What a project from an earlier Riser hasn't got. */
function fill(p: Project): void {
  const was = p.rates as Rates & { pointWired?: number; pointNet?: number };
  p.containment ??= newContainment();
  p.routes ??= [];
  p.sections ??= [...SECTIONS];
  p.loops ??= [];
  p.rates = { ...was, defaults: { ...noDefaults(), ...was.defaults }, contingencyPct: was.contingencyPct ?? 0, discountPct: was.discountPct ?? 0, vatPct: was.vatPct ?? 20, wired: was.wired ?? (was.pointWired === undefined ? {} : { supply: was.pointWired }), net: was.net ?? (was.pointNet === undefined ? {} : { supply: was.pointNet }) };
  delete (p.rates as typeof was).pointWired;
  delete (p.rates as typeof was).pointNet;
  for (const x of p.extras as (Extra & { rate?: number })[]) {
    x.section ??= "Other items";
    if (x.rate !== undefined) x.supply ??= x.rate;
    delete x.rate;
  }
  // Added since the earliest: something sent by another program may leave them out.
  if (!Array.isArray(p.containment) || !Array.isArray(p.routes) || !Array.isArray(p.sections) || !Array.isArray(p.loops)) throw new RiserError("The project's containment, sections or loops are incomplete");
  const ids = new Set(p.sheets.map((s) => s.id));
  for (const l of p.loops) if (!l.id || !(l.as in LOOPS) || !Array.isArray(l.itemIds) || !p.cables.some((c) => c.id === l.cableId)) throw new RiserError(`Loop ${l.name || l.id} is incomplete`);
  for (const r of p.routes) if (!ids.has(r.sheetId) || !Array.isArray(r.pts) || r.pts.length < 2) throw new RiserError(`Containment ${r.name || r.id} is incomplete`);
}

/** Loops with what's gone taken off them, and those left with nothing on them gone too. */
export function tidyLoops(p: Project): void {
  if (!p.loops.length) return;
  const items = new Set(p.items.map((i) => i.id));
  for (const l of p.loops) l.itemIds = l.itemIds.filter((id) => items.has(id));
  p.loops = p.loops.filter((l) => l.itemIds.length);
}

/** A project as read from a file or sent by anything: refused where it isn't one, rather than half taken. */
export function checkProject(x: unknown): Project {
  const p = x as Project;
  if (!p || typeof p !== "object" || p.app !== "riser") throw new RiserError("This isn't a Riser project");
  if (p.format !== FORMAT_VERSION) throw new RiserError(`This project is format ${p.format}; this Riser reads format ${FORMAT_VERSION}`);
  if (typeof p.name !== "string" || !p.name.trim()) throw new RiserError("The project has no name");
  for (const k of ["files", "sheets", "types", "cables", "items", "runs", "extras"] as const) if (!Array.isArray(p[k])) throw new RiserError(`The project's ${k} are missing`);
  for (const k of ["paths", "rates", "bid"] as const) if (!p[k] || typeof p[k] !== "object") throw new RiserError(`The project's ${k} are missing`);
  fill(p);
  const sheets = new Set(p.sheets.map((s) => s.id));
  const types = new Set(p.types.map((t) => t.id));
  for (const s of p.sheets) if (!Array.isArray(s.exclude) || !Array.isArray(s.history) || !(s.w > 0) || !(s.h > 0) || (s.areas !== undefined && (!Array.isArray(s.areas) || s.areas.some((a) => !a?.id || typeof a.name !== "string" || !(a.box?.w >= 0))))) throw new RiserError(`Sheet ${s.number || s.id} is incomplete`);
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
/** The area a place on a sheet is in, by name: the first drawn of those it's in. */
export const areaAt = (s: Sheet | undefined, p: Pt): string => s?.areas?.find((a) => within(a.box, p))?.name ?? "";
export const byTag = (a: { tag: string }, b: { tag: string }): number => a.tag.localeCompare(b.tag, "en", { numeric: true });
/** What to say of a scale set from too short a distance: a millimetre out in picking its ends, across every run. */
export function shortScale(s: Pick<Sheet, "scale">): string {
  const { a, b, source } = s.scale ?? {};
  return source === "measured" && a && b ? shortSpan((Math.hypot(a.x - b.x, a.y - b.y) * 25.4) / 72) : "";
}
export const shortSpan = (paperMm: number): string => (paperMm >= 75 ? "" : `That's only ${Math.round(paperMm)} mm on the paper, so being 1 mm out makes every run ${Math.round(100 / paperMm)}% out. Measure something longer, such as between two grid lines.`);
/** A PDF point is 25.4 / 72 mm on paper, so what a sheet's scale comes to on this PDF. */
export const ratioOf = (mmPerPt: number): string => {
  const r = mmPerPt / (25.4 / 72);
  return r >= 100 ? r.toFixed(0) : r.toFixed(1).replace(/\.0$/, "");
};
