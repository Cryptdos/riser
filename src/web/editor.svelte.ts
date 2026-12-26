/** The open project: every change goes through `edit`, which keeps the undo and saves. */
import { type Company, type Doubt, type DeviceType, type Item, type Loop, type LoopKind, type PdfFile, type Project, type Pt, type Sheet, newId, newType, nextColour, noCompany, tidyLoops } from "../core/model";
import { computeRuns, routeLengths } from "../core/runs";
import { checks } from "../core/checks";
import { adopt, mergeSuggestions, revise } from "../core/link";
import { doubts, retag, settle } from "../core/tags";
import { type Family, isGeneric, legendName, readTitleBlock } from "../core/text";
import { cableMax, usualName } from "../core/presets";
import { titleStrip } from "../core/strip";
import { ApiError, at, call, loadProject, saveProject, send, upload } from "./api";
import { greySheet, openPdf, sheetText } from "./pdf";
import { search } from "./detect";
import { drawingPages } from "./pages";
import { say } from "./ui.svelte";

export type Tool = "select" | "example" | "exclude" | "area" | "place" | "scale" | "measure" | "run" | "tray";
/** The workbenches. */
export type Tab = "drawings" | "takeoff" | "runs" | "points" | "estimate" | "bid";

const unread = (e: unknown) => ((e as Error).name === "PasswordException" ? "it needs a password to open. Save a copy without one and add that" : (e as Error).message);

export class Editor {
  // Replaced whole at each change, never altered in place: the undo is the ones before.
  project = $state.raw<Project>(null!);
  saving = $state<"saved" | "waiting" | "saving" | "failed" | "clash">("saved");
  tab = $state<Tab>("drawings");
  sheetId = $state("");
  typeId = $state("");
  picked = $state.raw<string[]>([]);
  runKey = $state("");
  routeId = $state("");
  /** The line of the estimate, or the point, picked in its grid. */
  lineKey = $state("");
  /** What containment is drawn as next. */
  kindId = $state("");
  /** For the bar along the foot: where the pointer is, how far it's zoomed, how many are picked in a grid. */
  pointer = $state.raw<Pt | null>(null);
  zoom = $state(0);
  gridPicked = $state(0);
  /** Renumber's window, open on these (none: a type's on this sheet). */
  renumbering = $state.raw<string[] | null>(null);
  savedAt = $state.raw<Date | null>(null);
  /** The company the bids are from, one for every project. */
  company = $state.raw<Company>(noCompany());
  tool = $state<Tool>("select");
  hidden = $state.raw<string[]>([]);
  busy = $state("");
  /** Which pages of a long document to add. */
  asking = $state.raw<{ name: string; sizes: { w: number; h: number }[]; guess: number[]; ok: (pages: number[] | null) => void } | null>(null);
  /** Ask the drawing to bring something into view. */
  look = $state.raw<{ ids: string[]; n: number } | null>(null);
  canUndo = $state(false);
  canRedo = $state(false);

  runs = $derived.by(() => computeRuns(this.project));
  checks = $derived.by(() => checks(this.project, this.company));
  /** What's doubtful about each item, by its id. */
  doubts = $derived.by(() => doubts(this.project));
  lengths = $derived.by(() => new Map(routeLengths(this.project, this.runs.runs).map((r) => [r.routeId, r])));
  sheet = $derived.by(() => this.project.sheets.find((s) => s.id === this.sheetId));
  type = $derived.by(() => this.project.types.find((t) => t.id === this.typeId));
  /** Waiting for an answer on this sheet, those to look hardest at first. */
  waiting = $derived.by(() =>
    this.project.items
      .filter((i) => i.sheetId === this.sheetId && i.status === "suggested" && (!this.typeId || i.typeId === this.typeId))
      .sort((a, b) => Number(this.doubts.has(b.id)) - Number(this.doubts.has(a.id)) || (a.score ?? 1) - (b.score ?? 1) || a.tag.localeCompare(b.tag, "en", { numeric: true })),
  );

  private undos: Project[] = [];
  private redos: Project[] = [];
  private lastKey = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;
  private events: EventSource | undefined;

  constructor(public readonly id: string, project: Project, private version: string) {
    this.project = Object.freeze(project);
    this.sheetId = project.sheets[0]?.id ?? "";
    if (project.sheets.length) this.tab = "takeoff";
    this.listen();
    void this.loadCompany();
    document.addEventListener("visibilitychange", this.listen);
    window.addEventListener("pagehide", this.deaf);
    window.addEventListener("pageshow", this.listen);
  }
  /**
   * Hear of changes made elsewhere, while this page is in sight. A browser allows six connections to one place, so pages
   * out of sight let theirs go; the server says where the project has got to when one comes back.
   */
  private listen = () => {
    if (document.hidden) {
      void this.flush();
      return this.deaf();
    }
    if (this.events) return;
    this.events = new EventSource(at(this.id, "/events"));
    this.events.addEventListener("saved", (e) => {
      if (e.data === this.version || this.inFlight) return;
      if (this.saving === "saved") void this.reload("Changed somewhere else, so it's been loaded again");
      else this.saving = "clash";
    });
    // Riser is closing: save what's waiting, and say whether it was.
    this.events.addEventListener("closing", async (e) => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      await this.flush();
      await send("POST", `/api/pages/${e.data}`, { saved: this.saving === "saved" }).catch(() => {});
    });
    // Another version in its place: its own page is needed.
    this.events.addEventListener("riser", (e) => {
      this.riser ||= e.data;
      if (e.data !== this.riser && this.saving === "saved") location.reload();
    });
  };
  private riser = "";
  private deaf = () => {
    this.events?.close();
    this.events = undefined;
  };
  loadCompany = async () => {
    try {
      this.company = ((await (await call("/api/paper")).json()) as { company: Company }).company;
    } catch {
      // Only a note in Check rests on it.
    }
  };
  static async open(id: string): Promise<Editor> {
    const { project, version } = await loadProject(id);
    return new Editor(id, project, version);
  }
  close() {
    document.removeEventListener("visibilitychange", this.listen);
    window.removeEventListener("pagehide", this.deaf);
    window.removeEventListener("pageshow", this.listen);
    this.deaf();
    void this.flush();
  }
  async reload(why?: string) {
    clearTimeout(this.timer);
    const { project, version } = await loadProject(this.id);
    this.project = Object.freeze(project);
    this.version = version;
    this.undos = [];
    this.redos = [];
    this.saving = "saved";
    this.settle();
    if (why) say(why);
  }
  private settle() {
    this.canUndo = this.undos.length > 0;
    this.canRedo = this.redos.length > 0;
    const p = this.project;
    if (!p.sheets.some((s) => s.id === this.sheetId)) this.sheetId = p.sheets[0]?.id ?? "";
    if (!p.types.some((t) => t.id === this.typeId)) this.typeId = "";
    if (!p.routes.some((r) => r.id === this.routeId)) this.routeId = "";
    if (!p.containment.some((k) => k.id === this.kindId)) this.kindId = p.containment[0]?.id ?? "";
    const ids = new Set(p.items.map((i) => i.id));
    if (this.picked.some((i) => !ids.has(i))) this.picked = this.picked.filter((i) => ids.has(i));
  }

  /** Change the project. Changes one after another with the same `key` (a drag, a spin) undo as one. */
  edit(change: (p: Project) => void, key = "") {
    const next = structuredClone(this.project);
    change(next);
    tidyLoops(next);
    if (!key || key !== this.lastKey) {
      this.undos.push(this.project);
      if (this.undos.length > 80) this.undos.shift();
    }
    this.lastKey = key;
    this.redos = [];
    this.project = Object.freeze(next);
    this.settle();
    this.later();
  }
  item(id: string, change: (i: Item) => void, key = "") {
    this.edit((p) => {
      const i = p.items.find((i) => i.id === id);
      if (i) change(i);
    }, key);
  }
  retag(id: string, tag: string) {
    this.edit((p) => retag(p, p.items.find((i) => i.id === id)!, tag));
  }
  /** Looked at, and right as it is: for two with one tag, both of them. */
  right(id: string, d: Doubt) {
    this.edit((p) => {
      const one = p.items.find((i) => i.id === id)!;
      for (const i of p.items) if (i === one || (d === "duplicate" && i.tag === one.tag)) settle(i, d);
    });
  }
  editType(id: string, change: (t: DeviceType) => void) {
    this.edit((p) => {
      const t = p.types.find((t) => t.id === id);
      if (t) change(t);
    });
  }
  editSheet(id: string, change: (s: Sheet) => void) {
    this.edit((p) => {
      const s = p.sheets.find((s) => s.id === id);
      if (s) change(s);
    });
  }
  undo() {
    const was = this.undos.pop();
    if (!was) return;
    this.redos.push(this.project);
    this.project = was;
    this.lastKey = "";
    this.settle();
    this.later();
  }
  redo() {
    const next = this.redos.pop();
    if (!next) return;
    this.undos.push(this.project);
    this.project = next;
    this.lastKey = "";
    this.settle();
    this.later();
  }
  private later() {
    if (this.saving === "clash") return;
    this.saving = "waiting";
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 600);
  }
  /** Save what's waiting, now. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    await this.inFlight;
    if (this.saving !== "waiting" && this.saving !== "failed") return;
    this.saving = "saving";
    const sent = this.project;
    this.inFlight = (async () => {
      try {
        this.version = await saveProject(this.id, sent, this.version);
        this.savedAt = new Date();
        if ((this.saving as string) === "saving") this.saving = "saved";
      } catch (e) {
        const clash = e instanceof ApiError && e.status === 409;
        this.saving = clash ? "clash" : "failed";
        if (!clash) {
          say(`Not saved: ${(e as Error).message}`, "error");
          this.timer = setTimeout(() => void this.flush(), 5000);
        }
      } finally {
        this.inFlight = undefined;
      }
    })();
    await this.inFlight;
    if ((this.saving as string) === "waiting") await this.flush();
  }
  /** Someone else saved while this had changes: keep these over theirs. */
  async keepMine() {
    this.version = (await loadProject(this.id)).version;
    this.saving = "waiting";
    await this.flush();
  }

  show(ids: string[]) {
    const first = this.project.items.find((i) => ids.includes(i.id));
    if (!first) return;
    if (this.tab !== "runs") this.tab = "takeoff";
    this.sheetId = first.sheetId;
    this.picked = ids.filter((id) => this.project.items.find((i) => i.id === id)?.sheetId === first.sheetId);
    this.runKey = this.routeId = "";
    this.look = { ids: this.picked.slice(0, 1), n: (this.look?.n ?? 0) + 1 };
  }
  /** One thing at a time in the properties: a sheet, a type, items, a run or a length of containment. */
  pick(what: { sheet?: string; type?: string; items?: string[]; run?: string; route?: string } = {}) {
    if (what.sheet) this.sheetId = what.sheet;
    this.typeId = what.type ?? "";
    this.picked = what.items ?? [];
    this.runKey = what.run ?? "";
    this.routeId = what.route ?? "";
    this.lineKey = "";
  }

  async addPdfs(files: File[]) {
    for (const f of files) {
      this.busy = `Reading ${f.name}…`;
      try {
        const kept = await upload(this.id, f);
        const doc = await openPdf(this.id, kept.id);
        kept.pages = doc.numPages;
        const sizes = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) => { const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 }); return { w: v.width, h: v.height }; }));
        let pages = drawingPages(sizes);
        // A set of drawings is added whole; a long document, or one with letters in it, is asked about.
        if (pages.length < sizes.length || sizes.length > 30) {
          this.busy = "";
          const said = await new Promise<number[] | null>((ok) => (this.asking = { name: f.name, sizes, guess: pages, ok }));
          this.asking = null;
          if (!said) continue;
          pages = said;
        }
        const sheets: Sheet[] = [];
        for (const [i, n] of pages.entries()) {
          if (pages.length > 1) this.busy = `Reading ${f.name}, page ${n}, ${i + 1} of ${pages.length}…`;
          sheets.push(await this.readSheet(kept, n));
        }
        this.edit((p) => {
          p.files.push(kept);
          p.sheets.push(...sheets);
        });
        if (!this.sheetId || !this.project.sheets.some((s) => s.id === this.sheetId)) this.sheetId = sheets[0]!.id;
        if (kept.locked) say(`${f.name} is locked against changes: it works as usual, but goes into the bid pack as a picture`);
      } catch (e) {
        say(`${f.name}: ${unread(e)}`, "error");
      }
    }
    this.busy = "";
  }
  private async readSheet(file: PdfFile, page: number): Promise<Sheet> {
    const vp = (await (await openPdf(this.id, file.id)).getPage(page)).getViewport({ scale: 1 });
    const s: Sheet = { id: newId(), fileId: file.id, page, w: vp.width, h: vp.height, number: "", title: "", rev: "", exclude: [], history: [] };
    const { lines } = await sheetText(this.id, s);
    const k = Math.min(1, 1600 / Math.max(s.w, s.h));
    // A4 is a letter or a schedule, whose columns look like a strip.
    const strip = Math.max(s.w, s.h) > 900 ? titleStrip(await greySheet(this.id, s, k), k) : undefined;
    if (strip) s.exclude.push(strip);
    const inStrip = strip ? lines.filter((l) => l.box.x + l.box.w / 2 >= strip.x && l.box.y + l.box.h / 2 >= strip.y) : lines;
    const t = readTitleBlock(inStrip);
    s.number = t.number;
    s.title = t.title;
    s.rev = t.rev;
    if (t.scale) s.statedScale = t.scale;
    if (!s.number && !s.title) s.title = file.name.replace(/\.pdf$/i, "") + (file.pages > 1 ? `, page ${page}` : "");
    return s;
  }
  async newRevision(sheetId: string, f: File) {
    const old = this.project.sheets.find((s) => s.id === sheetId)!;
    this.busy = `Reading ${f.name}…`;
    try {
      const kept = await upload(this.id, f);
      kept.pages = (await openPdf(this.id, kept.id)).numPages;
      const fresh = await this.readSheet(kept, old.page <= kept.pages ? old.page : 1);
      const { words } = await sheetText(this.id, fresh);
      const samePage = Math.abs(fresh.w - old.w) < 2 && Math.abs(fresh.h - old.h) < 2;
      let r = { moved: 0, gone: 0, fresh: 0, renamed: 0 };
      this.edit((p) => {
        const s = p.sheets.find((s) => s.id === sheetId)!;
        // Its examples and its own scale were of the old sheet: kept while the page is the same size.
        s.history.push({ fileId: s.fileId, page: s.page, rev: s.rev, replaced: new Date().toISOString() });
        Object.assign(s, { fileId: kept.id, page: fresh.page, w: fresh.w, h: fresh.h, rev: fresh.rev || s.rev, number: fresh.number || s.number, title: fresh.title || s.title, ...(fresh.statedScale ? { statedScale: fresh.statedScale } : {}) });
        if (!samePage) {
          s.exclude = fresh.exclude;
          delete s.scale;
        }
        p.files.push(kept);
        r = revise(p, s, words);
      });
      say(`Revision taken in: ${r.fresh} new, ${r.moved} moved, ${r.renamed ? `${r.renamed} renumbered, ` : ""}${r.gone} gone${samePage ? "" : ". The page is another size, so set its scale again"}`, "good");
    } catch (e) {
      say(`${f.name}: ${unread(e)}`, "error");
    }
    this.busy = "";
  }

  /** Start a type from a family of tags on the sheet, and suggest what's found. */
  async takeOff(f: Family, as?: string) {
    const s = this.sheet!;
    // Tagged another way on this sheet, AB/01 for AB-01: the same type still.
    const had = this.project.types.find((t) => (as ? t.id === as : t.code === f.code && t.pattern && !generic(t)));
    if (had && !isGeneric(f.pattern)) {
      this.editType(had.id, (t) => (t.pattern = `${t.pattern}, ${f.pattern}`));
      this.typeId = had.id;
      this.picked = [];
      return this.find([s.id]);
    }
    const { lines } = await sheetText(this.id, s);
    let name = legendName(lines, f.code, s.exclude) || usualName(f.code) || f.code;
    if (this.project.types.some((t) => t.name === name)) name += `, ${f.code}`;
    const t = newType({ code: f.code, name, pattern: f.pattern, kind: /outstation|control panel|bms panel/i.test(name) ? "panel" : "device" }, this.project.types);
    this.edit((p) => p.types.push(t));
    this.typeId = t.id;
    this.picked = [];
    await this.find([s.id]);
  }
  async find(sheetIds: string[], typeId = this.typeId) {
    if (this.busy) return;
    let added = 0;
    try {
      for (const id of sheetIds) {
        const s = this.project.sheets.find((s) => s.id === id)!;
        const t = this.project.types.find((t) => t.id === typeId)!;
        const say = (x: number) => (this.busy = `Looking for ${t.name} on ${s.number || s.title}… ${Math.round(x * 100)}%`);
        say(0);
        const fresh = await search(this.id, this.project, t, s, say);
        this.edit((p) => (added += mergeSuggestions(p, typeId, id, fresh).added), `find:${typeId}`);
      }
      say(added ? `${added} to review` : "Nothing new found", added ? "good" : "plain");
    } catch (e) {
      say(`The search didn't finish: ${(e as Error).message}`, "error");
    }
    this.lastKey = "";
    this.busy = "";
  }
  /**
   * Adopt or reject suggestions. With `onward`, the next on this sheet still waiting is picked and brought into sight, in
   * the review's order from the first answered, so a review goes on with A, A, A however each was answered.
   */
  answer(ids: string[], yes: boolean, onward = false) {
    const set = new Set(ids);
    const was = this.waiting;
    this.edit((p) => {
      const list = p.items.filter((i) => set.has(i.id));
      if (yes) adopt(p, list);
      else for (const i of list) i.status = "rejected";
    });
    if (!onward) return;
    const at = was.findIndex((i) => set.has(i.id));
    if (at < 0) {
      if (!yes) this.picked = this.picked.filter((id) => !set.has(id));
      return;
    }
    const left = new Set(this.waiting.map((i) => i.id));
    const next = [...was.slice(at + 1), ...was.slice(0, at)].find((i) => left.has(i.id));
    this.picked = next ? [next.id] : [];
    this.runKey = this.routeId = "";
    if (next) this.look = { ids: [next.id], n: (this.look?.n ?? 0) + 1 };
  }
  place(typeId: string, x: number, y: number) {
    const t = this.project.types.find((t) => t.id === typeId)!;
    const i: Item = { id: newId(), typeId, sheetId: this.sheetId, x, y, w: 14, h: 14, tag: "", status: "adopted", source: "manual", note: "", added: true };
    this.edit((p) => {
      p.items.push(i);
      adopt(p, [p.items.at(-1)!]);
    });
    if (t.kind === "riser") this.picked = [i.id];
  }
  /** One of a type beside every one of another, tagged after it: a supply air sensor to each VAV. */
  addBeside(typeId: string, hostId: string): number {
    const t = this.project.types.find((t) => t.id === typeId)!;
    const code = (t.code || t.name).toUpperCase().replace(/[^A-Z0-9]+/g, "-");
    const used = new Set(this.project.items.filter((i) => i.status !== "rejected").map((i) => i.tag));
    const hosts = this.project.items.filter((i) => i.typeId === hostId && i.status === "adopted" && !used.has(`${i.tag}-${code}`));
    if (hosts.length)
      this.edit((p) => {
        for (const h of hosts) {
          const from = Object.fromEntries(t.cables.filter((c) => c.to === "nearest" && c.targetTypeId === hostId).map((c) => [c.id, h.id]));
          p.items.push({ id: newId(), typeId, sheetId: h.sheetId, x: h.x + h.w / 2 + 12, y: h.y, w: 14, h: 14, tag: `${h.tag}-${code}`, status: "adopted", source: "manual", note: "", added: true, ...(Object.keys(from).length ? { from } : {}) });
        }
      });
    return hosts.length;
  }
  /** Put devices on one length of cable from their outstation, one after the next: a loop to a sheet, picked when it's made. */
  loop(ids: string[], as: LoopKind) {
    const p = this.project;
    const items = p.items.filter((i) => ids.includes(i.id) && i.status === "adopted" && p.types.find((t) => t.id === i.typeId)!.kind === "device");
    if (!items.length) return say("Pick devices that have been adopted", "error");
    // The cable their type already loops, or its power cable; it can be changed on the loop.
    const rules = [...new Set(items.map((i) => i.typeId))].flatMap((id) => p.types.find((t) => t.id === id)!.cables);
    const [pref, alt] = as === "chain" ? (["bus", "ring"] as const) : (["ring", "bus"] as const);
    const rule = as === "shared" ? (rules.find((c) => c.to === "shared") ?? rules.find((c) => c.to === "panel")) : rules.find((c) => c.to === pref) ?? rules.find((c) => c.to === alt) ?? rules.find((c) => p.cables.find((x) => x.id === c.cableId)?.name.startsWith("YY"));
    const cableId = rule?.cableId ?? (p.cables.find((c) => c.name.startsWith("YY")) ?? p.cables[0])?.id;
    if (!cableId) return say("There's no cable in this project yet", "error");
    // A bus cable's chain comes back to the outstation, as RS-485 is wired, unless its type says otherwise.
    const home = as === "chain" && (rule ? rule.to === "bus" && !!rule.home : !!p.cables.find((c) => c.id === cableId)?.busMax);
    const made: Loop[] = [];
    this.edit((p) => {
      const on = new Set(items.map((i) => i.id));
      for (const l of p.loops) if (l.cableId === cableId) l.itemIds = l.itemIds.filter((id) => !on.has(id));
      for (const sheetId of new Set(items.map((i) => i.sheetId))) {
        const word = { ring: "Ring", chain: "Chain", shared: "Radial" }[as];
        let n = 1;
        while (p.loops.some((l) => l.name === `${word} ${n}`)) n++;
        const l: Loop = { id: newId(), name: `${word} ${n}`, cableId, itemIds: items.filter((i) => i.sheetId === sheetId).map((i) => i.id), as, ...(home ? { home: true } : {}), ...(as === "shared" && rule?.linkCableId ? { linkCableId: rule.linkCableId } : {}), allowance: rule?.allowance ?? 1, qty: rule?.qty ?? 1 };
        p.loops.push(l);
        made.push(l);
      }
    });
    const first = this.runs.runs.find((r) => r.loopId === made[0]!.id);
    if (first) this.pick({ sheet: first.sheetId, run: first.key });
  }
  removeItems(ids: string[]) {
    const set = new Set(ids);
    this.edit((p) => {
      p.items = p.items.filter((i) => !set.has(i.id));
      for (const [k, v] of Object.entries(p.paths)) if (set.has(v.from) || set.has(v.to)) delete p.paths[k];
    });
  }
  removeType(id: string) {
    this.edit((p) => {
      p.types = p.types.filter((t) => t.id !== id);
      p.items = p.items.filter((i) => i.typeId !== id);
      for (const t of p.types) t.cables = t.cables.filter((c) => c.targetTypeId !== id);
    });
  }
  removeSheet(id: string) {
    this.edit((p) => {
      p.sheets = p.sheets.filter((s) => s.id !== id);
      p.items = p.items.filter((i) => i.sheetId !== id);
      p.runs = p.runs.filter((r) => r.sheetId !== id);
      p.routes = p.routes.filter((r) => r.sheetId !== id);
      for (const t of p.types) t.examples = t.examples.filter((e) => e.sheetId !== id);
    });
  }
}
/** A cable of the project's by its id, or one from the library (`lib:` and its name) added to it. */
/** A cable's id from a list's value: the usual ones, and one of any name typed, are added to the project the first time. */
export function cableFrom(p: Project, v: string): string {
  if (!v.startsWith("lib:")) return v;
  const name = v.slice(4).trim();
  const had = p.cables.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (had) return had.id;
  const id = newId();
  p.cables.push({ id, name, colour: nextColour(p.cables.map((c) => c.colour)), busMax: cableMax(name) });
  return id;
}
export const generic = (t: DeviceType) => isGeneric(t.pattern);
