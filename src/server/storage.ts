/**
 * Projects on disk: a folder each, holding `project.json`, its drawings, its exports and its backups, so a project can be
 * copied, zipped or put on a shared drive as it stands.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { PDFDocument, EncryptedPDFError } from "pdf-lib";
import { type PdfFile, type Project, RiserError, checkProject, newId, newProject } from "../core/model";

const BACKUPS = 30;
const BACKUP_EVERY = 10 * 60 * 1000;
const WINDOWS_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function slug(name: string): string {
  const s = name.normalize("NFKD").replace(/[^A-Za-z0-9 _.-]+/g, "").trim().replace(/\s+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 80);
  return !s ? "project" : WINDOWS_NAMES.test(s) ? `${s}-1` : s;
}
const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/[:T]/g, "-");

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
  saved: string;
  problem?: string;
}

export class Storage {
  private queue = new Map<string, Promise<unknown>>();
  private backed = new Map<string, number>();
  private listeners = new Map<string, Set<(version: string) => void>>();
  constructor(public readonly dir: string) {}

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
        out.push({ id: e.name, name: p.name, number: p.number, client: p.client, sheets: p.sheets.length, items: p.items.filter((i) => i.status === "adopted").length, saved });
      } catch (err) {
        out.push({ id: e.name, name: e.name, number: "", client: "", sheets: 0, items: 0, saved, problem: (err as Error).message });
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
      await writeSafe(join(this.folder(id), "project.json"), JSON.stringify({ ...newProject(name.trim()), ...from, name: name.trim() }, null, 1));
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
    if (Date.now() - (this.backed.get(id) ?? 0) < BACKUP_EVERY) return;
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
    for (const f of project.files) await Bun.write(join(this.folder(to), "drawings", `${f.id}.pdf`), Bun.file(this.drawing(id, f.id)));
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
  async export(id: string, name: string, data: Uint8Array): Promise<string> {
    const dir = join(this.folder(id), "exports");
    await mkdir(dir, { recursive: true });
    const file = join(dir, name);
    await writeSafe(file, data);
    return file;
  }
}

/** What new projects start with, kept beside the projects: device types with their points and rates, cables, company. */
export class Library {
  constructor(private readonly file: string) {}
  async read(): Promise<Partial<Project>> {
    if (!existsSync(this.file)) return {};
    try {
      const x = JSON.parse(await readFile(this.file, "utf8"));
      return x && typeof x === "object" ? x : {};
    } catch {
      console.warn(`${this.file} can't be read, so new projects start empty`);
      return {};
    }
  }
  /** Only its paper: the company's details and the terms it quotes on. */
  async company(p: Project): Promise<void> {
    const was = await this.read();
    const bid = { ...(was.bid ?? newProject("x").bid), valid: p.bid.valid, terms: p.bid.terms, exclusions: p.bid.exclusions };
    await writeSafe(this.file, JSON.stringify({ ...was, company: p.company, bid }, null, 1));
  }
  async write(p: Project): Promise<void> {
    const { types, cables, rates, company, bid } = p;
    // The types without what belongs to this project's own sheets.
    const keep: Partial<Project> = { types: types.map((t) => ({ ...t, examples: [], strictness: undefined })), cables, rates, company, bid: { ...bid, title: "Controls installation", reference: "", issue: "", to: "", returnBy: "", scope: "", price: undefined } };
    await writeSafe(this.file, JSON.stringify(keep, null, 1));
  }
}
