/** Riser's API. The interface uses nothing else, so another program can do whatever the interface can (docs/API.md). */
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { existsSync } from "node:fs";
import { bidPack, quotation } from "../core/bidpdf";
import { checks } from "../core/checks";
import { estimate, containmentCsv, estimateCsv, orderCsv, runsCsv, takeoffCsv } from "../core/estimate";
import { type Project, RiserError } from "../core/model";
import { ferruleCsv, pointRows, pointsCsv } from "../core/points";
import { cableTotals, computeRuns, containmentTotals, loopTotals, orderBySheet } from "../core/runs";
import { type ConfigFile, givenKey, isLocal, newKey, sameKey, trustedOrigin } from "./access";
import type { AssetSource } from "./assets";
import { type Library, type Storage, slug } from "./storage";
import type { Updates } from "./updates";

export interface AppOptions {
  storage: Storage;
  library: Library;
  config: ConfigFile;
  assets: AssetSource;
  version: string;
  /** Whether this run answers other computers. */
  network: boolean;
  /** This computer's names and addresses on the network. */
  names: () => string[];
  port: () => number;
  quit?: () => void;
  /** Show a folder on this computer. */
  reveal?: (path: string) => void;
  /** Whether a newer Riser is out. */
  updates?: () => Updates;
}
type Env = { Bindings: { address?: string } };
const body = async (c: { req: { json(): Promise<unknown> } }): Promise<Record<string, unknown>> => ((await c.req.json()) ?? {}) as Record<string, unknown>;
const MAX_PDF = 300 * 1024 * 1024;
const MAX_FILE = 1024 * 1024 * 1024 + 64 * 1024 * 1024;

export function createApp(o: AppOptions) {
  const app = new Hono<Env>();
  const { storage } = o;
  app.onError((e, c) => {
    if (e instanceof RiserError) return c.json({ error: e.message }, e.status);
    if (e instanceof SyntaxError) return c.json({ error: "That isn't JSON" }, 400);
    console.error(e);
    return c.json({ error: "Something went wrong in Riser: its window has the details" }, 500);
  });
  // What's being answered now: a save under way is finished before Riser closes.
  let busy = 0;
  app.use(async (_, next) => {
    busy++;
    try {
      await next();
    } finally {
      busy--;
    }
  });
  /** The pages open on a project, each told when Riser is closing, and what they said. */
  const pages = new Map<string, { id: string; close: () => void; said?: boolean }>();
  const local = (c: { env: Env["Bindings"] }) => isLocal(c.env?.address);
  app.use(async (c, next) => {
    if (!trustedOrigin(c.req.raw, o.network, o.names())) return c.json({ error: "Not from here" }, 403);
    const open = !c.req.path.startsWith("/api/") || c.req.path === "/api/health" || c.req.path === "/api/key";
    if (!open && !local(c)) {
      if (!o.network) return c.json({ error: "This Riser is for its own computer only" }, 403);
      if (!sameKey(givenKey(c.req.raw), o.config.value.key)) return c.json({ error: "This Riser needs its access key" }, 401);
    }
    await next();
    c.header("x-content-type-options", "nosniff");
    c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "no-referrer");
  });
  const ownComputer = (c: { env: Env["Bindings"] }) => {
    if (!local(c)) throw new RiserError("That can only be done on the computer Riser runs on", 403);
  };

  app.get("/api/health", (c) => c.json({ ok: true, app: "riser", version: o.version }));
  app.get("/api/updates", (c) => c.json(o.updates?.() ?? { any: null, full: null }));
  // A browser on the network gives the key once.
  let tries = 0;
  setInterval(() => (tries = 0), 60_000).unref?.();
  app.post("/api/key", async (c) => {
    if (++tries > 20) return c.json({ error: "Too many tries: wait a minute" }, 401);
    const { key } = await body(c);
    if (!sameKey(String(key ?? "").trim(), o.config.value.key)) return c.json({ error: "That isn't the key" }, 401);
    c.header("set-cookie", `riser_key=${encodeURIComponent(o.config.value.key)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`);
    return c.json({ ok: true });
  });

  app.get("/api/status", (c) => {
    const mine = local(c);
    return c.json({ version: o.version, projects: mine ? storage.dir : "", local: mine, running: o.network, network: o.config.value.network, key: mine ? o.config.value.key : "", addresses: mine ? o.names().filter((n) => /^\d/.test(n)).map((a) => `http://${a}:${o.port()}/`) : [] });
  });
  app.put("/api/network", async (c) => {
    ownComputer(c);
    const { network, renew } = await body(c);
    const key = renew || !o.config.value.key ? newKey() : o.config.value.key;
    await o.config.save({ network: network === true, key });
    return c.json({ network: network === true, key, restart: (network === true) !== o.network });
  });
  // Closing: every open page saves first. One that can't, having clashed with another's changes, keeps Riser open.
  app.post("/api/quit", async (c) => {
    ownComputer(c);
    for (const p of pages.values()) {
      delete p.said;
      p.close();
    }
    for (const until = Date.now() + 5000; Date.now() < until; await new Promise((r) => setTimeout(r, 50))) if (busy <= 1 && [...pages.values()].every((p) => p.said !== undefined)) break;
    const stuck = [...pages.values()].find((p) => p.said === false);
    if (stuck) throw new RiserError(`${(await storage.load(stuck.id)).project.name} has changes that aren't saved. See to them in its page first`, 409);
    setTimeout(() => o.quit?.(), 200);
    return c.json({ ok: true });
  });
  app.post("/api/pages/:page", async (c) => {
    const p = pages.get(c.req.param("page"));
    if (p) p.said = (await body(c)).saved === true;
    return c.json({ ok: !!p });
  });

  // The company the bids are from, for every project.
  app.get("/api/paper", async (c) => c.json(await o.library.paper()));
  app.put("/api/paper", async (c) => c.json(await o.library.savePaper(await body(c))));

  app.get("/api/projects", async (c) => c.json(await storage.list()));
  app.post("/api/projects", async (c) => {
    const { name } = await body(c);
    return c.json({ id: await storage.create(String(name ?? ""), await o.library.starter()) }, 201);
  });
  app.get("/api/projects/:id", async (c) => {
    const { project, version } = await storage.load(c.req.param("id"));
    await o.library.adopt(project);
    delete project.company;
    c.header("etag", `"${version}"`);
    c.header("cache-control", "no-store");
    return c.json(project);
  });
  const ifMatch = (c: { req: { header(n: string): string | undefined } }) => c.req.header("if-match")?.replace(/^(W\/)?"|"$/g, "");
  app.put("/api/projects/:id", async (c) => {
    const version = await storage.save(c.req.param("id"), await c.req.json(), ifMatch(c));
    c.header("etag", `"${version}"`);
    return c.json({ ok: true, version });
  });
  // A project kept as one file (.riser): sent from anywhere, made a project here under its own name.
  app.post("/api/projects/upload", async (c) => {
    if (Number(c.req.header("content-length") ?? 0) > MAX_FILE) throw new RiserError("That file is over 1 GB: copy the project's folder instead", 413);
    const name = (c.req.query("name") ?? "Project.riser").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").slice(0, 200);
    return c.json({ id: await storage.unpack(name, new Uint8Array(await c.req.arrayBuffer())) }, 201);
  });
  app.get("/api/projects/:id/file", async (c) => {
    const { name, bytes } = await storage.pack(c.req.param("id"));
    return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
  });
  // Its backups: the copies by date, and one made into a new project under a name.
  app.get("/api/projects/:id/backups", async (c) => c.json(await storage.backups(c.req.param("id"))));
  app.post("/api/projects/:id/backups/restore", async (c) => {
    const { file, name } = await body(c);
    return c.json({ id: await storage.restoreBackup(c.req.param("id"), String(file ?? ""), String(name ?? "")) }, 201);
  });
  app.post("/api/projects/:id/duplicate", async (c) => c.json({ id: await storage.duplicate(c.req.param("id"), String((await body(c)).name ?? "")) }, 201));
  app.delete("/api/projects/:id", async (c) => {
    await storage.remove(c.req.param("id"));
    return c.json({ ok: true });
  });
  app.get("/api/deleted", async (c) => c.json(await storage.deleted()));
  app.post("/api/deleted/restore", async (c) => c.json({ id: await storage.restore(String((await body(c)).id ?? "")) }));
  app.post("/api/projects/:id/reveal", (c) => {
    ownComputer(c);
    o.reveal?.(storage.folder(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.post("/api/projects/:id/library", async (c) => {
    await o.library.write((await storage.load(c.req.param("id"))).project);
    return c.json({ ok: true });
  });
  // Tells an open page when its project is changed by something else.
  app.get("/api/projects/:id/events", (c) => {
    const id = c.req.param("id");
    return streamSSE(c, async (s) => {
      const stop = storage.watch(id, (v) => void s.writeSSE({ event: "saved", data: v }));
      const page = crypto.randomUUID();
      pages.set(page, { id, close: () => void s.writeSSE({ event: "closing", data: page }) });
      let on = true;
      s.onAbort(() => {
        on = false;
        stop();
        pages.delete(page);
      });
      await s.writeSSE({ event: "riser", data: o.version });
      await s.writeSSE({ event: "saved", data: (await storage.load(id)).version });
      while (on) {
        await s.sleep(25_000);
        if (on) await s.writeSSE({ event: "still", data: "" });
      }
    });
  });

  app.post("/api/projects/:id/drawings", async (c) => {
    if (Number(c.req.header("content-length") ?? 0) > MAX_PDF) throw new RiserError("That PDF is over 300 MB", 413);
    const name = (c.req.query("name") ?? "Drawing.pdf").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").slice(0, 200);
    return c.json(await storage.addDrawing(c.req.param("id"), name, new Uint8Array(await c.req.arrayBuffer())), 201);
  });
  app.get("/api/projects/:id/drawings/:file", (c) => new Response(Bun.file(storage.drawing(c.req.param("id"), c.req.param("file"))), { headers: { "content-type": "application/pdf", "cache-control": "private, max-age=31536000, immutable" } }));
  app.put("/api/projects/:id/drawings/:file/pages/:page", async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new RiserError("A page's picture has to be a JPEG", 422);
    await Bun.write(storage.pageImage(c.req.param("id"), c.req.param("file"), Number(c.req.param("page"))), bytes);
    return c.json({ ok: true });
  });

  // A small picture of a page, for the list of projects: made by the first page to want it.
  app.get("/api/projects/:id/drawings/:file/thumb/:page", (c) => {
    const f = storage.thumb(c.req.param("id"), c.req.param("file"), Number(c.req.param("page")));
    return existsSync(f) ? new Response(Bun.file(f), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } }) : c.json({ error: "Not made yet" }, 404);
  });
  app.put("/api/projects/:id/drawings/:file/thumb/:page", async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.length > 500_000) throw new RiserError("A page's picture has to be a small JPEG", 422);
    await Bun.write(storage.thumb(c.req.param("id"), c.req.param("file"), Number(c.req.param("page"))), bytes);
    return c.json({ ok: true });
  });

  // What a project comes to, worked out: for another program, or an agent.
  app.get("/api/projects/:id/summary", async (c) => {
    const { project: p } = await storage.load(c.req.param("id"));
    const { runs, problems } = computeRuns(p);
    const types = p.types.map((t) => ({ id: t.id, name: t.name, code: t.code, adopted: p.items.filter((i) => i.typeId === t.id && i.status === "adopted").length, suggested: p.items.filter((i) => i.typeId === t.id && i.status === "suggested").length }));
    return c.json({ name: p.name, types, cables: cableTotals(p, runs), loops: loopTotals(runs), order: orderBySheet(p, runs), containment: containmentTotals(p), runs, problems, points: pointRows(p), estimate: estimate(p), checks: checks(p, (await o.library.paper()).company) });
  });
  const csvs: Record<string, [string, (p: Project, q?: string) => string]> = { takeoff: ["Takeoff", takeoffCsv], runs: ["Cable schedule", runsCsv], order: ["Cable to order", orderCsv], containment: ["Containment schedule", containmentCsv], points: ["Points list", pointsCsv], ferrule: ["Ferrule points", ferruleCsv], estimate: ["Estimate", estimateCsv] };
  app.get("/api/projects/:id/csv/:what", async (c) => {
    const csv = Object.hasOwn(csvs, c.req.param("what")) ? csvs[c.req.param("what")] : undefined;
    if (!csv) throw new RiserError("No such list", 404);
    const { project } = await storage.load(c.req.param("id"));
    return new Response(csv[1](project, c.req.query("panel")), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${slug(project.name)} ${csv[0]}.csv"`, "cache-control": "no-store" } });
  });
  app.post("/api/projects/:id/bid", async (c) => {
    const id = c.req.param("id");
    const { project } = await storage.load(id);
    await o.library.adopt(project);
    const { company } = await o.library.paper();
    const client = c.req.query("for") === "client";
    const bytes = client ? await quotation(project, company) : await bidPack(project, company, {
      pdf: async (f) => new Uint8Array(await Bun.file(storage.drawing(id, f)).arrayBuffer()),
      image: async (f, n) => {
        const file = storage.pageImage(id, f, n);
        return existsSync(file) ? new Uint8Array(await Bun.file(file).arrayBuffer()) : null;
      },
    });
    const name = `${slug([project.number, project.name, project.bid.issue].filter(Boolean).join(" "))} ${client ? "Quotation" : "Bid pack"}.pdf`;
    // Only looked at: nothing is kept until it's exported.
    if (c.req.query("preview") !== undefined) return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": "application/pdf", "cache-control": "no-store" } });
    try {
      await storage.export(id, name, bytes);
    } catch {
      // The last one is open in a PDF reader: this one is still sent to the browser.
    }
    return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
  });
  app.all("/api/*", (c) => c.json({ error: "No such thing here" }, 404));

  app.get("*", (c) => o.assets.get(c.req.path) ?? c.text("Not found", 404));
  return app;
}
