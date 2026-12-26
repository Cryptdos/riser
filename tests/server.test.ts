import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { bidPack, quotation } from "../src/core/bidpdf";
import { type Company, type Project, newProject, newType, noCompany } from "../src/core/model";
import { ConfigFile } from "../src/server/access";
import { createApp } from "../src/server/app";
import { answerOf, question, riserAt } from "../src/server/handover";
import { Library, Storage } from "../src/server/storage";
import { H, W, sheet } from "./sheet";

let dir: string;
let config: ConfigFile;
const make = async (network = false) => {
  const storage = new Storage(join(dir, "projects"));
  await storage.init();
  config = new ConfigFile(join(dir, "settings.json"));
  return createApp({ storage, config, network, version: "test", library: new Library(join(dir, "library.json")), assets: { get: () => null }, names: () => ["192.0.2.1"], port: () => 4820 });
};
let app: Awaited<ReturnType<typeof make>>;
const me = { address: "127.0.0.1" };
const call = (path: string, init: RequestInit = {}, env = me, a = app, host = "127.0.0.1:4820") => a.fetch(new Request(`http://${host}${path}`, { ...init, headers: { host, ...(init.headers as Record<string, string>) } }), env);
const post = (path: string, body: unknown) => call(path, { method: "POST", body: JSON.stringify(body) });
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "riser-test-"));
  app = await make();
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("projects", () => {
  let id = "";
  test("made, saved, and a stale save refused", async () => {
    id = ((await (await post("/api/projects", { name: "Example: job / 1" })).json()) as { id: string }).id;
    const r = await call(`/api/projects/${id}`);
    const etag = r.headers.get("etag")!;
    const p = (await r.json()) as Project;
    const save = (client: string) => call(`/api/projects/${id}`, { method: "PUT", body: JSON.stringify({ ...p, client }), headers: { "if-match": etag } });
    expect((await save("A")).status).toBe(200);
    expect((await save("B")).status).toBe(409);
    expect((await call(`/api/projects/${id}`, { method: "PUT", body: "{}" })).status).toBeGreaterThanOrEqual(400);
    expect(((await (await call(`/api/projects/${id}`)).json()) as Project).client).toBe("A");
  });
  test("a drawing taken in and given back, and what isn't a PDF refused", async () => {
    const pdf = await sheet({ pages: 2 });
    const f = (await (await call(`/api/projects/${id}/drawings?name=..%2F..%2Fa.pdf`, { method: "POST", body: pdf as Uint8Array<ArrayBuffer> })).json()) as { id: string; pages: number; name: string };
    expect(f.pages).toBe(2);
    expect(f.name).not.toContain("/");
    expect((await (await call(`/api/projects/${id}/drawings/${f.id}`)).arrayBuffer()).byteLength).toBe(pdf.length);
    expect((await call(`/api/projects/${id}/drawings?name=x.pdf`, { method: "POST", body: "not a PDF" })).status).toBeGreaterThanOrEqual(400);
  });
  test("no way out of the projects folder", async () => {
    for (const x of ["..", "..%2F..", "%2e%2e%2fsettings", ".", "C:"]) expect((await call(`/api/projects/${x}/summary`)).status).toBeGreaterThanOrEqual(400);
    expect((await call(`/api/projects/${id}/drawings/..%2F..%2Fsettings`)).status).toBeGreaterThanOrEqual(400);
  });
  test("lists as CSV, and the summary", async () => {
    for (const w of ["takeoff", "runs", "containment", "points", "ferrule", "estimate"]) expect((await call(`/api/projects/${id}/csv/${w}`)).status).toBe(200);
    expect((await call(`/api/projects/${id}/csv/toString`)).status).toBe(404);
    expect(await (await call(`/api/projects/${id}/summary`)).json()).toMatchObject({ runs: [], points: [] });
  });
  test("the company is Riser's own, taken from an older project once and never given back in one", async () => {
    const paper = async () => ((await (await call("/api/paper")).json()) as { company: Company }).company;
    const p = (await (await call(`/api/projects/${id}`)).json()) as Project;
    const co = { ...noCompany(), name: "Example Ltd" };
    await call(`/api/projects/${id}`, { method: "PUT", body: JSON.stringify({ ...p, company: co }) });
    expect(((await (await call(`/api/projects/${id}`)).json()) as Project).company).toBeUndefined();
    expect((await paper()).name).toBe("Example Ltd");
    await call("/api/paper", { method: "PUT", body: JSON.stringify({ company: { ...co, name: "Other Ltd", logo: "https://example.com/x.png" }, bid: { terms: "30 days" } }) });
    await call(`/api/projects/${id}`);
    expect(await paper()).toMatchObject({ name: "Other Ltd" });
    expect((await paper()).logo).toBeUndefined();
    const next = ((await (await post("/api/projects", { name: "Next" })).json()) as { id: string }).id;
    expect(((await (await call(`/api/projects/${next}`)).json()) as Project).bid.terms).toBe("30 days");
    await call(`/api/projects/${next}`, { method: "DELETE" });
  });
  test("deleting keeps it in Deleted", async () => {
    expect((await call(`/api/projects/${id}`, { method: "DELETE" })).status).toBe(200);
    expect(((await (await call("/api/projects")).json()) as unknown[]).length).toBe(0);
    expect((await readdir(join(dir, "projects"), { recursive: true })).some((f) => f.endsWith("project.json"))).toBe(true);
  });
});

describe("who may use it", () => {
  const there = { address: "192.0.2.9" };
  test("only this computer, to start with", async () => {
    expect((await call("/api/projects", {}, there)).status).toBe(403);
  });
  test("not a page elsewhere, through this computer's browser", async () => {
    expect((await call("/api/projects", {}, me, app, "evil.example")).status).toBe(403);
    expect((await call("/api/projects", { method: "POST", body: "{}", headers: { origin: "http://evil.example" } })).status).toBe(403);
    expect((await call("/api/projects", { method: "POST", body: "{}", headers: { origin: "null" } })).status).toBe(403);
  });
  test("on the network, with the key only", async () => {
    const net = await make(true);
    await config.save({ network: true, key: "abcd-efgh-jkmn" });
    const at = (init: RequestInit = {}, path = "/api/projects") => call(path, init, there, net, "192.0.2.1:4820");
    expect((await at()).status).toBe(401);
    expect((await at({ headers: { authorization: "Bearer wrong-key-here" } })).status).toBe(401);
    expect((await at({ headers: { authorization: "Bearer abcd-efgh-jkmn" } })).status).toBe(200);
    const cookie = (await at({ method: "POST", body: JSON.stringify({ key: "abcd-efgh-jkmn" }) }, "/api/key")).headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect((await at({ headers: { cookie: cookie.split(";")[0]! } })).status).toBe(200);
    // The key itself, and the settings, stay with the computer it runs on.
    const auth = { authorization: "Bearer abcd-efgh-jkmn" };
    expect(((await (await at({ headers: auth }, "/api/status")).json()) as { key: string }).key).toBe("");
    expect((await at({ method: "PUT", body: "{}", headers: auth }, "/api/network")).status).toBe(403);
  });
});

describe("bid pack", () => {
  const project = (locked = false) => {
    const p = newProject("Example");
    p.files.push({ id: "f", name: "a.pdf", size: 1, pages: 1, added: "2026-01-01T00:00:00Z", ...(locked ? { locked } : {}) });
    p.sheets.push({ id: "s", fileId: "f", page: 1, w: W, h: H, number: "EX-1", title: "Level 1", rev: "P1", exclude: [], history: [] });
    p.types.push(newType({ id: "t", name: "CO₂ sensor → “odd” Ω characters", code: "VAV", supply: 123.45, hours: 1 }));
    p.items.push({ id: "i", typeId: "t", sheetId: "s", x: 120, y: 120, w: 40, h: 20, tag: "VAV-1", status: "adopted", source: "tag", note: "" });
    return p;
  };
  const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z", "base64");
  const last = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages().at(-1)!;
  test("each way of pricing, with a turned page and an upright one", async () => {
    for (const rotate of [0, 90])
      for (const pricing of ["none", "blank", "total", "full"] as const) {
        const p = project();
        p.bid.pricing = pricing;
        const pdf = await sheet({ rotate });
        const page = await last(await bidPack(p, noCompany(), { pdf: async () => pdf, image: async () => null }));
        const { width, height } = page.getSize();
        // Longer by its key: at the foot as it's viewed.
        expect(rotate ? [height, width > H] : [width, height > H]).toEqual([W, true]);
        expect(page.getRotation().angle).toBe(rotate);
      }
  });
  test("a locked drawing goes in as its picture", async () => {
    const page = await last(await bidPack(project(true), noCompany(), { pdf: async () => { throw new Error("locked"); }, image: async () => new Uint8Array(JPEG) }));
    expect(page.getSize().width).toBe(W);
  });
  test("a client's quotation is a page, and runs on where there's more to say", async () => {
    const p = project();
    let co: Company = noCompany();
    const pages = async () => (await PDFDocument.load(await quotation(p, co))).getPageCount();
    expect(await pages()).toBe(1);
    co = { name: "Example Ltd", address: "1\n2\n3", contact: "", phone: "", email: "", colour: "#ffff00", foot: "No. 1" };
    p.bid.exclusions = Array.from({ length: 60 }, (_, i) => `Exclusion ${i}`);
    expect(await pages()).toBe(2);
  });
  test("no cost of ours in the PDF's own details", async () => {
    const doc = await PDFDocument.load(await bidPack(project(), noCompany(), { pdf: () => sheet(), image: async () => null }));
    expect(doc.getTitle()).toBe("Example: Controls installation");
  });
});

test("a second Riser asks what to do with the first", async () => {
  expect(["\r", "O", "\u001b", "x"].map(answerOf)).toEqual(["replace", "open", "leave", null]);
  const q = question([{ version: "1.1.0", address: "http://127.0.0.1:4820", projects: "/a" }], "1.2.0", "/b");
  for (const x of ["(this one is 1.2.0)", "http://127.0.0.1:4820/", "this one's are in /b"]) expect(q).toContain(x);
  const other = Bun.serve({ port: 0, fetch: () => Response.json({ app: "something else" }) });
  expect(await riserAt(`http://127.0.0.1:${other.port}`)).toBeNull();
  await other.stop(true);
});
