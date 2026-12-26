/**
 * Projects on disk: a folder each, holding `project.json`, its drawings, its exports and its backups, so a project can be
 * copied, zipped or put on a shared drive as it stands.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { PDFDocument, EncryptedPDFError } from "pdf-lib";
import { type Bid, type Company, type PdfFile, type Project, RiserError, checkProject, newId, newProject, noCompany, sheetName } from "../core/model";
import { type Entry, unzip, zip } from "./zip";

const BACKUPS = 30;
const BACKUP_EVERY = 10 * 60 * 1000;
const WINDOWS_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function slug(name: string): string {
  const s = name.normalize("NFKD").replace(/[^A-Za-z0-9 _.-]+/g, "").trim().replace(/\s+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 80);
  return !s ? "project" : WINDOWS_NAMES.test(s) ? `${s}-1` : s;
}
const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/[:T]/g, "-");
const STAMPED = /^(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)-(\d\d)\.json$/;
/** A drawing kept with a project: its PDF, or a picture of one of its pages for the bid pack. Never a path of anyone's choosing. */
const DRAWING = /^([a-z0-9]{6,40})(\.pdf|-\d{1,4}\.jpg)$/i;
/** A project kept as one file: what's in it, and the most it may hold. */
export const ONE_FILE = ".riser";
const MOST = 1024 * 1024 * 1024;

export interface Backups {
  /** Minutes at least between copies, and how many are kept. */
  every: number;
  keep: number;
  /** The newest first. */
  copies: { file: string; taken: string; sheets: number; items: number; error?: string }[];
}

/** Written beside and then moved over, so a cut in power never leaves half a file. */
async function writeSafe(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${file}.${newId()}.tmp`;
  await writeFile(tmp, data);
  // Windows can hold a file a moment (a virus scan, a sync client).
  for (let n = 0; ; n++) {
    try {
      return await rename(tmp, file);
    } catch (e) {
      if (n >= 5) {
        await rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 60 * (n + 1)));
    }
  }
}

export interface Listed {
  id: string;
  name: string;
  number: string;
  client: string;
  sheets: number;
  items: number;
  /** How many wait to be reviewed. */
  waiting: number;
  /** The page its picture is of. */
  first?: { fileId: string; page: number; w: number; h: number };
  /** Its sheets, to look into it without opening it. */
  list: { id: string; name: string; title: string; rev: string; items: number; waiting: number }[];
  saved: string;
  problem?: string;
}

export class Storage {
  private queue = new Map<string, Promise<unknown>>();
  private backed = new Map<string, number>();
  private listeners = new Map<string, Set<(version: string) => void>>();
  /** `every`: the least time between two backups of a project. */
  constructor(public readonly dir: string, private readonly every = BACKUP_EVERY) {}

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }
  folder(id: string): string {
    const full = resolve(this.dir, id);
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(id) || id === "Deleted" || !full.startsWith(resolve(this.dir) + sep)) throw new RiserError("No such project", 404);
    return full;
  }
  private file(id: string): string {
    const f = join(this.folder(id), "project.json");
    if (!existsSync(f)) throw new RiserError("No such project", 404);
    return f;
  }
  /** One thing at a time to each project. */
  private turn<T>(id: string, job: () => Promise<T>): Promise<T> {
    const next = (this.queue.get(id) ?? Promise.resolve()).then(job, job);
    this.queue.set(id, next.catch(() => {}));
    return next;
  }

  async list(): Promise<Listed[]> {
    const out: Listed[] = [];
    for (const e of await readdir(this.dir, { withFileTypes: true })) {
      if (!e.isDirectory() || !existsSync(join(this.dir, e.name, "project.json"))) continue;
      const file = join(this.dir, e.name, "project.json");
      const saved = (await stat(file)).mtime.toISOString();
      try {
        const p = checkProject(JSON.parse(await readFile(file, "utf8")));
        out.push({ id: e.name, name: p.name, number: p.number, client: p.client, sheets: p.sheets.length, items: p.items.filter((i) => i.status === "adopted").length, saved, waiting: p.items.filter((i) => i.status === "suggested").length,
          ...(p.sheets[0] ? { first: { fileId: p.sheets[0].fileId, page: p.sheets[0].page, w: p.sheets[0].w, h: p.sheets[0].h } } : {}),
          list: p.sheets.map((s) => {
            const mine = p.items.filter((i) => i.sheetId === s.id);
            return { id: s.id, name: sheetName(s), title: s.title, rev: s.rev, items: mine.filter((i) => i.status === "adopted").length, waiting: mine.filter((i) => i.status === "suggested").length };
          }) });
      } catch (err) {
        out.push({ id: e.name, name: e.name, number: "", client: "", sheets: 0, items: 0, waiting: 0, list: [], saved, problem: (err as Error).message });
      }
    }
    return out.sort((a, b) => b.saved.localeCompare(a.saved));
  }

  async create(name: string, from?: Partial<Project>): Promise<string> {
    if (!name.trim()) throw new RiserError("Give the project a name");
    const base = slug(name);
    return this.turn("*new", async () => {
      let id = base;
      for (let n = 2; existsSync(join(this.dir, id)); n++) id = `${base}-${n}`;
      await mkdir(join(this.folder(id), "drawings"), { recursive: true });
      await writeSafe(join(this.folder(id), "project.json"), JSON.stringify(checkProject({ ...newProject(name.trim()), ...from, name: name.trim() }), null, 1));
      return id;
    });
  }

  async load(id: string): Promise<{ project: Project; version: string }> {
    const text = await readFile(this.file(id), "utf8");
    return { project: checkProject(JSON.parse(text)), version: Bun.hash(text).toString(36) };
  }

  /** Save, unless someone else has since the version given. */
  save(id: string, project: unknown, version?: string): Promise<string> {
    const p = checkProject(project);
    return this.turn(id, async () => {
      const file = this.file(id);
      const now = await readFile(file, "utf8");
      if (version && Bun.hash(now).toString(36) !== version) throw new RiserError("This project was changed somewhere else since you opened it", 409);
      const text = JSON.stringify(p, null, 1);
      if (text !== now) {
        await this.backup(id, now);
        await writeSafe(file, text);
      }
      const v = Bun.hash(text).toString(36);
      if (text !== now) for (const f of this.listeners.get(id) ?? []) f(v);
      return v;
    });
  }
  private async backup(id: string, text: string): Promise<void> {
    if (Date.now() - (this.backed.get(id) ?? 0) < this.every) return;
    this.backed.set(id, Date.now());
    const dir = join(this.folder(id), "backups");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${stamp()}.json`), text);
    const old = (await readdir(dir)).filter((f) => /^\d{4}-.*\.json$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - BACKUPS))) await rm(join(dir, f), { force: true });
  }
  watch(id: string, f: (version: string) => void): () => void {
    this.file(id);
    const set = this.listeners.get(id) ?? new Set();
    this.listeners.set(id, set.add(f));
    return () => set.delete(f);
  }

  async duplicate(id: string, name: string): Promise<string> {
    const { project } = await this.load(id);
    const to = await this.create(name, project);
    await this.copyDrawings(id, to, project);
    return to;
  }
  /** A project's PDFs and the pictures of their pages, for another project made from it. */
  private async copyDrawings(from: string, to: string, p: Project): Promise<void> {
    const src = join(this.folder(from), "drawings");
    const ids = new Set(p.files.map((f) => f.id));
    await mkdir(join(this.folder(to), "drawings"), { recursive: true });
    for (const f of existsSync(src) ? await readdir(src) : []) {
      const m = DRAWING.exec(f);
      if (m && ids.has(m[1]!)) await copyFile(join(src, f), join(this.folder(to), "drawings", f));
    }
  }

  /** A project's backups, the newest first: when each was taken, and what was in it. */
  async backups(id: string): Promise<Backups> {
    this.file(id);
    const dir = join(this.folder(id), "backups");
    const copies: Backups["copies"] = [];
    for (const f of (existsSync(dir) ? await readdir(dir) : []).filter((f) => STAMPED.test(f)).sort().reverse()) {
      const m = STAMPED.exec(f)!;
      const taken = `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`;
      try {
        const p = checkProject(JSON.parse(await readFile(join(dir, f), "utf8")));
        copies.push({ file: f, taken, sheets: p.sheets.length, items: p.items.filter((i) => i.status === "adopted").length });
      } catch {
        copies.push({ file: f, taken, sheets: 0, items: 0, error: "It can't be read" });
      }
    }
    return { every: Math.round(this.every / 60_000), keep: BACKUPS, copies };
  }
  /** One of a project's backups made into a new project, under a name; the project itself is left alone. */
  async restoreBackup(id: string, file: string, name: string): Promise<string> {
    if (!STAMPED.test(file) || !existsSync(join(this.folder(id), "backups", file))) throw new RiserError("That isn't one of this project's backups", 404);
    let project: Project;
    try {
      project = checkProject(JSON.parse(await readFile(join(this.folder(id), "backups", file), "utf8")));
    } catch {
      throw new RiserError("That backup can't be read", 422);
    }
    const to = await this.create(name.trim() || project.name, project);
    await this.copyDrawings(id, to, project);
    return to;
  }

  /** The project as one file: its project.json and its drawings, zipped, to keep or send anywhere. */
  async pack(id: string): Promise<{ name: string; bytes: Uint8Array }> {
    const text = await readFile(this.file(id), "utf8");
    const project = checkProject(JSON.parse(text));
    const entries: Entry[] = [{ name: "project.json", data: new TextEncoder().encode(text) }];
    const dir = join(this.folder(id), "drawings");
    const ids = new Set(project.files.map((f) => f.id));
    for (const f of (existsSync(dir) ? await readdir(dir) : []).sort()) {
      const m = DRAWING.exec(f);
      if (m && ids.has(m[1]!)) entries.push({ name: `drawings/${f}`, data: new Uint8Array(await readFile(join(dir, f))) });
    }
    if (entries.reduce((a, e) => a + e.data.length, 0) > MOST) throw new RiserError("This project is over 1 GB, too big for one file: copy its folder instead", 413);
    return { name: `${slug(project.name)}${ONE_FILE}`, bytes: zip(entries) };
  }
  /** A project from one file, made a project of its own here: under its own name, or another where that's taken. */
  async unpack(fileName: string, bytes: Uint8Array): Promise<string> {
    const entries = unzip(bytes, MOST);
    const json = entries.find((e) => e.name === "project.json");
    if (!json) throw new RiserError(`${fileName} isn't a Riser project: there's no project in it`, 422);
    let project: Project;
    try {
      project = checkProject(JSON.parse(new TextDecoder().decode(json.data)));
    } catch (e) {
      throw new RiserError(`${fileName} can't be opened: ${e instanceof RiserError ? e.message : "its project can't be read"}`, 422);
    }
    const ids = new Set(project.files.map((f) => f.id));
    const to = await this.create(project.name || fileName.replace(/\.riser$/i, ""), project);
    const dir = join(this.folder(to), "drawings");
    for (const e of entries) {
      const m = /^drawings\/(.+)$/.exec(e.name);
      const d = m && DRAWING.exec(m[1]!);
      if (!d || !ids.has(d[1]!)) continue;
      const pdf = d[2] === ".pdf";
      // What it says it is: a PDF, or a JPEG.
      if (pdf ? !new TextDecoder("latin1").decode(e.data.subarray(0, 1024)).includes("%PDF-") : e.data[0] !== 0xff || e.data[1] !== 0xd8) continue;
      await writeSafe(join(dir, m![1]!), e.data);
    }
    return to;
  }
  /** Moved to `Deleted`, to be put back or cleared out by hand. */
  remove(id: string): Promise<void> {
    return this.turn(id, async () => {
      this.file(id);
      await mkdir(join(this.dir, "Deleted"), { recursive: true });
      await rename(this.folder(id), join(this.dir, "Deleted", `${id} ${stamp()}`));
    });
  }

  /** What's in `Deleted`, the last first. */
  async deleted(): Promise<{ id: string; name: string; deleted: string }[]> {
    const dir = join(this.dir, "Deleted");
    const out: { id: string; name: string; deleted: string }[] = [];
    for (const e of existsSync(dir) ? await readdir(dir, { withFileTypes: true }) : []) {
      const m = /^(.+) (\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)-(\d\d)$/.exec(e.name);
      if (!m || !e.isDirectory()) continue;
      const name = await readFile(join(dir, e.name, "project.json"), "utf8").then((t) => String(JSON.parse(t).name || m[1]), () => "");
      if (name) out.push({ id: e.name, name, deleted: `${m[2]}T${m[3]}:${m[4]}:${m[5]}Z` });
    }
    return out.sort((a, b) => b.deleted.localeCompare(a.deleted));
  }
  /** Back among the projects, under another folder's name where its own has been taken since. */
  restore(gone: string): Promise<string> {
    return this.turn("*new", async () => {
      if (!(await this.deleted()).some((d) => d.id === gone)) throw new RiserError("That isn't in Deleted", 404);
      const base = gone.replace(/ [\d-]+$/, "");
      let id = base;
      for (let n = 2; existsSync(join(this.dir, id)); n++) id = `${base}-${n}`;
      await rename(join(this.dir, "Deleted", gone), this.folder(id));
      return id;
    });
  }

  drawing(id: string, fileId: string): string {
    if (!/^[a-z0-9]{6,40}$/i.test(fileId)) throw new RiserError("No such drawing", 404);
    const f = join(this.folder(id), "drawings", `${fileId}.pdf`);
    if (!existsSync(f)) throw new RiserError("No such drawing", 404);
    return f;
  }
  /** Keep a PDF with its project. What it is goes into the project when the project is next saved. */
  async addDrawing(id: string, name: string, bytes: Uint8Array): Promise<PdfFile> {
    this.file(id);
    if (!new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")) throw new RiserError(`${name} isn't a PDF`, 422);
    let pages = 0;
    let locked = false;
    try {
      pages = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
    } catch (e) {
      // It may still open in the viewer: locked, or put together in a way pdf-lib can't take apart.
      locked = true;
      if (!(e instanceof EncryptedPDFError) && !/encrypt/i.test(String(e))) console.warn(`${name}: ${(e as Error).message}`);
    }
    const file: PdfFile = { id: newId(), name, size: bytes.length, pages, added: new Date().toISOString(), ...(locked ? { locked } : {}) };
    const dir = join(this.folder(id), "drawings");
    await mkdir(dir, { recursive: true });
    await writeSafe(join(dir, `${file.id}.pdf`), bytes);
    return file;
  }
  /** A picture of a locked drawing's page, sent by the browser for the bid pack. */
  pageImage(id: string, fileId: string, page: number): string {
    this.drawing(id, fileId);
    return join(this.folder(id), "drawings", `${fileId}-${Math.max(1, Math.floor(page))}.jpg`);
  }
  /** A small picture of a page, for the list of projects. */
  thumb(id: string, fileId: string, page: number): string {
    this.drawing(id, fileId);
    return join(this.folder(id), "drawings", `${fileId}-${Math.max(1, Math.floor(page))}.thumb.jpg`);
  }
  async export(id: string, name: string, data: Uint8Array): Promise<string> {
    const dir = join(this.folder(id), "exports");
    await mkdir(dir, { recursive: true });
    const file = join(dir, name);
    await writeSafe(file, data);
    return file;
  }
}

/** What's Riser's own rather than any project's: the company its bids are from, and how they usually read. */
export interface Paper {
  company: Company;
  /** What a new project's bid starts with. */
  bid: Pick<Bid, "valid" | "terms" | "assumptions" | "exclusions">;
}
/** Kept beside the projects: that, and the device types, cables, containment and rates new projects start with. */
export class Library {
  constructor(private readonly file: string) {}
  private async read(): Promise<Partial<Project>> {
    if (!existsSync(this.file)) return {};
    try {
      const x = JSON.parse(await readFile(this.file, "utf8"));
      return x && typeof x === "object" ? x : {};
    } catch {
      console.warn(`${this.file} can't be read, so new projects start empty`);
      return {};
    }
  }
  async starter(): Promise<Partial<Project>> {
    const { company: _, ...rest } = await this.read();
    return rest;
  }
  async paper(): Promise<Paper> {
    const { company, bid } = await this.read();
    return { company: { ...noCompany(), ...company }, bid: { valid: bid?.valid ?? "", terms: bid?.terms ?? "", assumptions: bid?.assumptions ?? [], exclusions: bid?.exclusions ?? [] } };
  }
  async savePaper(x: Partial<Paper>): Promise<Paper> {
    const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s.trim()) : []);
    const c = (x.company ?? {}) as Partial<Company>;
    const company: Company = { name: text(c.name, 200), address: text(c.address, 1000), contact: text(c.contact, 200), phone: text(c.phone, 100), email: text(c.email, 200), foot: text(c.foot, 1000) };
    if (c.logo && /^data:image\/(png|jpe?g);base64,/.test(c.logo)) company.logo = text(c.logo, 6_000_000);
    if (c.colour && /^#[0-9a-f]{6}$/i.test(c.colour)) company.colour = c.colour;
    const was = await this.read();
    const bid = { ...newProject("x").bid, ...was.bid, valid: text(x.bid?.valid, 200), terms: text(x.bid?.terms, 5000), assumptions: list(x.bid?.assumptions), exclusions: list(x.bid?.exclusions) };
    await writeSafe(this.file, JSON.stringify({ ...was, company, bid }, null, 1));
    return this.paper();
  }
  /** A project from before the company was Riser's own: its company is taken on, if none has been set. */
  async adopt(p: Project): Promise<void> {
    if (!p.company?.name) return;
    const now = await this.paper();
    if (!now.company.name) await this.savePaper({ ...now, company: p.company });
  }
  async write(p: Project): Promise<void> {
    const { types, cables, containment, rates, sections } = p;
    // The types without what belongs to this project's own sheets.
    await writeSafe(this.file, JSON.stringify({ ...(await this.read()), types: types.map((t) => ({ ...t, examples: [], strictness: undefined })), cables, containment, rates, sections }, null, 1));
  }
}
