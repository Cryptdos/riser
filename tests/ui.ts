/**
 * The interface end to end in a real Chrome, on the made-up drawings in sheet.ts: `bun run test:ui`, after `bun run build`.
 * Set CHROME to the browser's path where it isn't found, and SHOTS to a folder to keep pictures of each step.
 */
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import puppeteer from "puppeteer-core";
import type { Item, Project } from "../src/core/model";
import { OUTSTATION, VAVS, sheet } from "./sheet";

const chrome = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/chromium", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) throw new Error("No Chrome found: set CHROME to its path");
const dir = await mkdtemp(join(tmpdir(), "riser-ui-"));
const port = 4950;
const root = `http://127.0.0.1:${port}`;
const run = () => Bun.spawn([...(process.env.RISER ? [process.env.RISER] : ["bun", "src/server/main.ts"]), "--port", String(port), "--projects", join(dir, "projects"), "--no-open"], { stdout: "ignore", stderr: "inherit", env: { ...process.env, RISER_RELEASES: "" } });
let server = run();
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"], defaultViewport: { width: 1600, height: 900 } });
let failed = 0;
const ok = (what: string, got: unknown, want: unknown = true) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  if (!good) failed++;
  console.log(`${good ? "ok  " : "FAIL"} ${what}${good ? "" : `: got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`}`);
};
try {
  const up = async () => { for (let i = 0; i < 50 && !(await fetch(`${root}/api/health`).catch(() => null)); i++) await Bun.sleep(100); };
  await up();
  const pg = await browser.newPage();
  pg.on("pageerror", (e) => ok(`no error on the page: ${(e as Error).message}`, false));
  const click = (t: string, sel = "button") =>
    pg.evaluate((t, sel) => {
      const x = [...document.querySelectorAll<HTMLButtonElement>(sel)].find((e) => e.innerText.trim().startsWith(t) && !e.disabled);
      if (!x) throw new Error(`No ${t} to click`);
      x.click();
    }, t, sel).then(() => Bun.sleep(150));
  const idle = async () => {
    await Bun.sleep(150);
    await pg.waitForFunction(() => !document.querySelector(".busy") && !document.querySelector(".viewer .loading"), { timeout: 60000 });
    await Bun.sleep(100);
  };
  const shot = async (n: string) => { if (process.env.SHOTS) await pg.screenshot({ path: join(process.env.SHOTS, `${n}.png`) }); };
  const id = () => pg.evaluate(() => location.hash.slice(4).split("/")[0]!);
  const state = async (): Promise<Project> => {
    await Bun.sleep(250);
    await pg.waitForFunction(() => !document.body.innerText.includes("Saving…"));
    return (await fetch(`${root}/api/projects/${await id()}`)).json() as Promise<Project>;
  };
  const summary = async () => (await state(), (await fetch(`${root}/api/projects/${await id()}/summary`)).json()) as Promise<any>;
  const adopted = (p: Project, code: string): Item[] => p.items.filter((i) => i.status === "adopted" && p.types.find((t) => t.id === i.typeId)?.code === code);
  /** Where a place on the sheet is on the screen. */
  const on = async (x: number, y: number) => {
    const v = await pg.evaluate(() => {
      const m = document.querySelector(".viewer svg g")!.getAttribute("transform")!.match(/-?\d[\d.e-]*/g)!.map(Number);
      const r = document.querySelector(".viewer")!.getBoundingClientRect();
      return { x: m[0]! + r.left, y: m[1]! + r.top, k: m[2]! };
    });
    return [v.x + x * v.k, v.y + y * v.k] as const;
  };
  const drag = async (a: readonly [number, number], b: readonly [number, number]) => {
    await pg.mouse.move(...a);
    await pg.mouse.down();
    await pg.mouse.move(...b, { steps: 6 });
    await pg.mouse.up();
    await Bun.sleep(150);
  };
  /** A row of a property grid, by its name: the last of them, as a type's cables have the same names. */
  const prop = (label: string, value: string | boolean) =>
    pg.evaluate((label, value) => {
      const row = [...document.querySelectorAll<HTMLElement>(".pgrid .row")].filter((x) => x.querySelector("label")!.textContent === label && x.querySelector("input, select, textarea, .choices")).at(-1);
      if (!row) throw new Error(`No ${label} in the properties`);
      const choice = [...row.querySelectorAll<HTMLButtonElement>(".choices button")];
      if (choice.length) {
        const b = choice.find((b) => b.innerText.trim().startsWith(value as string));
        if (!b) throw new Error(`No ${value} for ${label}`);
        return b.click();
      }
      const x = row.querySelector<HTMLInputElement | HTMLSelectElement>("input, select, textarea")!;
      // A long list typed into: what's typed narrows it, and Enter takes the first it finds.
      if (x.getAttribute("aria-autocomplete") === "list") {
        x.focus();
        x.value = value as string;
        x.dispatchEvent(new Event("input", { bubbles: true }));
        x.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        return x.blur();
      }
      if (x instanceof HTMLSelectElement) x.value = [...x.options].find((o) => o.text.trim().startsWith(value as string))!.value;
      else if (typeof value === "boolean") x.checked = value;
      else x.value = value;
      x.dispatchEvent(new Event("change", { bubbles: true }));
    }, label, value).then(() => Bun.sleep(150));
  const says = (label: string) => pg.evaluate((label) => [...document.querySelectorAll<HTMLElement>(".pgrid .row")].find((x) => x.querySelector("label")!.textContent === label)?.querySelector<HTMLElement>(".read")?.innerText, label);
  /** A grid's cell, by some of its row's words and its column. */
  const cell = async (row: string, col: string) => {
    const at = await pg.evaluate((row, col) => {
      const x = [...document.querySelectorAll<HTMLElement>(".dgrid tbody tr:not(.ghead)")].find((r) => r.innerText.includes(row))?.querySelector(`[data-col=${col}]`);
      if (!x) throw new Error(`No ${row} in the grid`);
      x.scrollIntoView({ block: "nearest" });
      const b = x.getBoundingClientRect();
      return [b.x + 12, b.y + b.height / 2] as [number, number];
    }, row, col);
    await pg.mouse.click(...at);
    await Bun.sleep(80);
  };
  const bench = (t: string) => click(t, ".benches button");
  const review = () => pg.$eval(".review b", (x) => (x as HTMLElement).innerText);
  const keys = async (mod: "Control" | "Alt" | "Shift", k: string) => {
    await pg.keyboard.down(mod);
    await pg.keyboard.press(k as "z");
    await pg.keyboard.up(mod);
    await Bun.sleep(150);
  };
  const write = async (name: string, bytes: Uint8Array) => {
    const f = join(dir, name);
    await Bun.write(f, bytes);
    return f;
  };
  const upload = async (file: string, asks = false) => {
    await (await pg.$("input[data-pdfs]"))!.uploadFile(file);
    if (!asks) await idle();
  };
  const start = async (name: string, file: string, asks = false) => {
    await pg.goto("about:blank");
    await pg.goto(`${root}/`);
    await pg.waitForSelector("form input");
    await pg.type("form input", name);
    await click("Create project");
    await pg.waitForSelector(".drop");
    await upload(file, asks);
    if (asks) return;
    await bench("Takeoff");
    await pg.waitForSelector(".viewer");
    await idle();
  };
  const takeOff = async (pattern: string) => {
    await pg.waitForFunction((p) => [...document.querySelectorAll(".browser button")].some((x) => (x as HTMLElement).innerText.startsWith(p)), {}, pattern);
    await click(pattern, ".browser button");
    await idle();
  };
  const example = async (x: number, y: number) => {
    await click("+ Example symbol");
    await drag(await on(x - 21.5, y - 10.5), await on(x + 21.5, y + 16));
    await idle();
  };

  for (const [name, rotate] of [["Upright", 0], ["Turned page", 90]] as const) {
    console.log(`\n${name}`);
    await start(name, await write(`${name}.pdf`, await sheet({ rotate })));
    let p = await state();
    ok("title block read", [p.sheets[0]!.number, p.sheets[0]!.title, p.sheets[0]!.rev, p.sheets[0]!.statedScale], ["EX-M-101", "LEVEL 1 CONTROLS LAYOUT", "P1", "1:50 @ A1"]);
    ok("sheet the way it's viewed", [p.sheets[0]!.w, p.sheets[0]!.h], [1200, 800]);
    await takeOff("VAV-*");
    ok("tags found", await review(), "4 to review");
    await example(VAVS[0]!.x, VAVS[0]!.y);
    await shot(`${name}-found`);
    ok("the one with no tag found too", await review(), "5 to review");
    await click("Adopt the");
    await pg.keyboard.press("a");
    await pg.keyboard.press("a");
    p = await state();
    ok("adopted", adopted(p, "VAV").map((i) => i.tag).sort(), ["VAV-01-001", "VAV-01-002", "VAV-01-003", "VAV-01-004", "VAV-A01"]);
    ok("on their symbols", adopted(p, "VAV").every((i) => VAVS.some((v) => Math.hypot(v.x - i.x, v.y - i.y) < 4)));
    ok("named from the legend", p.types[0]!.name, "Variable air volume box");
    if (rotate) {
      const bid = await (await fetch(`${root}/api/projects/${await id()}/bid`, { method: "POST" })).arrayBuffer();
      if (process.env.SHOTS) await Bun.write(join(process.env.SHOTS, "turned-bid.pdf"), bid);
      ok("bid made", bid.byteLength > 5000);
      continue;
    }

    // An outstation: its single tag makes no family, so it's placed or typed in.
    await takeOff("OS-*");
    ok("outstation suggested", (await state()).items.filter((i) => i.tag === OUTSTATION.tag).length, 1);
    await click("Adopt all 1");
    ok("taken as an outstation", (await state()).types[1]!.kind, "panel");
    await click("Variable air volume box", ".browser button");
    await click("+ Cable");
    ok("the browser folds out of the way", await pg.evaluate(async () => {
      (document.querySelector("[aria-label='Fold the browser away']") as HTMLElement).click();
      await new Promise((f) => setTimeout(f, 80));
      const gone = !document.querySelector(".browser");
      [...document.querySelectorAll("button")].find((b) => b.innerText.toUpperCase().includes("BROWSER"))!.click();
      return gone;
    }));
    let s = await summary();
    ok("a run each, with no scale to measure by", [s.runs.length, s.cables[0].unscaled], [5, 5]);

    await pg.keyboard.press("Escape");
    await pg.keyboard.press("f");
    await click("Set scale");
    await pg.mouse.click(...(await on(120, 700)));
    await pg.mouse.click(...(await on(520, 700)));
    await pg.waitForSelector("input[aria-label=Metres]");
    await pg.type("input[aria-label=Metres]", "8");
    ok("told what it makes the scale before it's set", await pg.evaluate(() => /1:56\.7.*13% longer/s.test(document.querySelector<HTMLElement>("form")!.innerText)));
    await click("Set scale", "form button");
    ok("and that it's set", await pg.evaluate(() => [...document.querySelectorAll<HTMLElement>(".toast")].some((x) => x.innerText.includes("EX-M-101 is 1:56.7"))));
    ok("the scale is on the drawing and in the footer", await pg.evaluate(() => [".viewer .scale", "footer .scale"].map((x) => document.querySelector<HTMLElement>(x)!.innerText.includes("1:56.7 measured"))), [true, true]);
    ok("and kept", Math.round((await state()).sheets[0]!.scale!.mmPerPt * 100) / 100, 20);
    /** The bar's length on the screen, against its metres on the sheet: 50 points to a metre here. */
    const bar = () => pg.evaluate(() => {
      const b = document.querySelector<HTMLElement>(".viewer .scale .bar")!;
      const k = Number(document.querySelector(".viewer svg g")!.getAttribute("transform")!.match(/scale\(([\d.e-]+)/)![1]);
      return { m: Number(b.dataset.m), out: Math.abs(parseFloat(b.style.width) / (50 * k) - Number(b.dataset.m)) };
    });
    const lengths: number[] = [];
    for (let i = 0; i < 7; i++) {
      const b = await bar();
      if (b.out > 0.001) ok(`the scale bar is right at ${b.m} m`, false);
      lengths.push(b.m);
      await pg.keyboard.press("+");
      await pg.keyboard.press("+");
      await Bun.sleep(60);
    }
    ok("the scale bar keeps to round lengths as it's zoomed", new Set(lengths).size > 2 && lengths.every((m) => [0.1, 0.2, 0.5, 1, 2, 5, 10, 20].includes(m)));
    await shot("scale");
    await pg.keyboard.press("f");
    await Bun.sleep(100);
    s = await summary();
    // 700 + 300 points at 20 mm each, and 3 m allowed.
    ok("measured", Math.abs(s.runs.find((r: any) => r.to === "VAV-01-001").totalM - 23) < 0.2);

    // Bend a route, and undo it.
    await pg.mouse.click(...(await on(450, OUTSTATION.y)));
    await Bun.sleep(200);
    ok("run picked", await says("Route"), "Square to the building");
    const mid = await pg.$eval("circle.mid", (c) => { const r = c.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] as [number, number]; });
    await drag(mid, [mid[0], mid[1] + 60]);
    p = await state();
    ok("route drawn by hand", Object.keys(p.paths).length, 1);
    await shot("route");
    await keys("Control", "z");
    ok("undone as one", Object.keys((await state()).paths).length, 0);
    await keys("Control", "y");
    ok("and redone", Object.keys((await state()).paths).length, 1);
    await click("Back to right-angle");
    ok("back to right-angle", Object.keys((await state()).paths).length, 0);

    // Move an item.
    await pg.keyboard.press("Escape");
    await pg.mouse.click(...(await on(VAVS[0]!.x, VAVS[0]!.y)));
    await drag(await on(VAVS[0]!.x, VAVS[0]!.y), await on(VAVS[0]!.x + 30, VAVS[0]!.y));
    p = await state();
    ok("moved", Math.abs(adopted(p, "VAV").find((i) => i.tag === "VAV-01-001")!.x - VAVS[0]!.x - 30) < 3);
    await pg.keyboard.down("Control");
    await pg.keyboard.press("z");
    await pg.keyboard.up("Control");
    ok("moved back", Math.abs(adopted(await state(), "VAV").find((i) => i.tag === "VAV-01-001")!.x - VAVS[0]!.x) < 3);

    // One beside every, on a cable to its own.
    await pg.keyboard.press("Escape");
    await click("+ Device");
    await prop("Name", "Supply air sensor");
    await prop("Code", "SAT");
    await click("+ Cable");
    await prop("Runs as", "To the nearest Variable");
    await prop("One beside every", "Variable");
    await click("Add them");
    p = await state();
    await shot("beside");
    ok("a sensor to every VAV", adopted(p, "SAT").map((i) => i.tag).sort(), ["VAV-01-001-SAT", "VAV-01-002-SAT", "VAV-01-003-SAT", "VAV-01-004-SAT", "VAV-A01-SAT"]);
    s = await summary();
    ok("each wired to its own", s.runs.filter((r: any) => r.to.endsWith("-SAT")).every((r: any) => r.to === `${r.from}-SAT`));

    // Rings: every one on a cable, from the drawing's right-click, then the type's own cable as one.
    await pg.keyboard.press("Escape");
    await pg.mouse.click(...(await on(VAVS[1]!.x, VAVS[1]!.y)), { button: "right" });
    await pg.waitForSelector(".menu");
    await shot("menu");
    await click("Pick every", ".menu button");
    await pg.mouse.click(...(await on(VAVS[1]!.x, VAVS[1]!.y)), { button: "right" });
    await click("Ring them", ".menu button");
    p = await state();
    ok("ringed on one cable", [p.loops.length, p.loops[0]!.itemIds.length, p.loops[0]!.as], [1, 5, "ring"]);
    ok("a loop is one run, with a length more than its devices", await (async () => { s = await summary(); const l = s.loops[0]; return [l.units, s.runs.filter((x: any) => x.loopId === l.loopId).length]; })(), [5, 6]);
    ok("its properties say what's on it", await says("Devices on it"), "5");
    await shot("ring");
    await prop("Runs as", "Daisy chain");
    ok("a chain hasn't the way back", (await summary()).runs.filter((x: any) => x.loopId).length, 5);
    await click("Undo this chain");
    ok("undone", (await state()).loops.length, 0);
    // Two at once, shared on a radial.
    for (const [i, v] of VAVS.slice(0, 2).entries()) {
      if (i) await pg.keyboard.down("Control");
      await pg.mouse.click(...(await on(v.x, v.y)));
      if (i) await pg.keyboard.up("Control");
      await Bun.sleep(120);
    }
    await click("Share one radial");
    ok("two on a shared radial, linked", await (async () => { s = await summary(); const l = s.loops[0]; return [l.as, l.units, s.runs.filter((x: any) => x.loopId === l.loopId).map((x: any) => x.from.slice(0, 3))]; })(), ["shared", 2, ["OS-", "VAV"]]);
    await click("Undo this radial");
    await pg.keyboard.press("Escape");
    await click("Variable air volume box", ".browser button");
    await click("+ Cable");
    await prop("Cable", "YY control cable, 3-core 1.5");
    await prop("Runs as", "Ring");
    await prop("Rings", "2");
    s = await summary();
    ok("a cable from the library, in two rings", [s.loops.length, s.loops[0].as, s.cables.find((c: any) => c.name === "YY control cable, 3-core 1.5 mm²").runs], [2, "ring", 2]);
    await bench("Runs");
    await Bun.sleep(300);
    await click("Cable to order");
    ok("what to order is listed", await pg.evaluate(() => /YY control cable, 3-core.*2 loops/s.test(document.querySelector<HTMLElement>(".dgrid")!.innerText)));
    await shot("order");
    await click("Cable runs");
    await bench("Takeoff");
    await pg.keyboard.press("Escape");
    await pg.keyboard.press("Escape");
    await click("Variable air volume box", ".browser button");
    await pg.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.innerText === "Take off").at(-1)!.click());
    ok("and taken off again", (await state()).types[0]!.cables.length, 1);

    // RS-485 as it's wired: a chain with its end back at the outstation, so measured as a ring.
    await click("+ Cable");
    await prop("Cable", "RS-485 bus cable");
    ok("RS-485 chained back to the outstation, 1 m on each length", ((r) => [r.to, r.home, r.allowance])((await state()).types[0]!.cables.at(-1)!), ["bus", true, 1]);
    ok("how many, said", await says("Worked out"), "1 chain: 5 devices");
    s = await summary();
    ok("its end comes back", ((l) => [l.units, s.runs.filter((x: any) => x.loopId === l.loopId).length])(s.loops.find((l: any) => l.home)), [5, 6]);
    // An area drawn round the top row, named North: those have a chain of their own.
    await pg.keyboard.press("Escape");
    await pg.keyboard.press("Escape");
    await click("+ Area", ".cact");
    await drag(await on(60, 60), await on(580, 180));
    ok("an area drawn", (await state()).sheets[0]!.areas?.map((a) => a.name), ["Area 1"]);
    await prop("Area 1", "North");
    s = await summary();
    ok("split by it", s.loops.map((l: any) => `${l.name}: ${l.units}`).sort(), ["OS-01-01 North chain: 3", "OS-01-01 chain 1: 2"]);
    await shot("area");
    await click("Variable air volume box", ".browser button");
    ok("and said so", [await says("Worked out"), await pg.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pgrid .note")].some((n) => n.innerText === "Split by the areas drawn: North."))], ["2 chains: 2 + 3 devices", true]);
    await pg.keyboard.press("Escape");
    await pg.keyboard.press("Escape");
    await pg.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pgrid .row")].find((x) => x.querySelector("label")?.textContent === "Area 1")!.querySelector<HTMLButtonElement>("button.after")!.click());
    await Bun.sleep(200);
    ok("the area removed", [(await state()).sheets[0]!.areas, (await summary()).loops.length], [[], 1]);
    await click("Variable air volume box", ".browser button");
    await pg.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.innerText === "Take off").at(-1)!.click());
    ok("RS-485 taken off", (await state()).types[0]!.cables.length, 1);

    // A run by hand.
    await click("Draw run");
    await pg.mouse.click(...(await on(100, 600)));
    await pg.mouse.click(...(await on(300, 600)));
    await pg.keyboard.press("Enter");
    s = await summary();
    ok("run drawn", Math.abs(s.runs.at(-1).routeM - 4) < 0.1);

    // Containment, which the cables then follow: along the middle and down to the outstation.
    await pg.keyboard.press("Escape");
    await bench("Runs");
    await Bun.sleep(400);
    await pg.keyboard.press("f");
    await Bun.sleep(100);
    const before = (await summary()).runs.find((r: any) => r.to === "VAV-01-003");
    await click("Containment", ".two button");
    for (const at of [[120, 200], [820, 203]] as const) await pg.mouse.click(...(await on(...at)));
    await pg.mouse.click(...(await on(822, 400)));
    await pg.keyboard.press("Enter");
    // A branch, ending near the first: it joins.
    await pg.mouse.click(...(await on(520, 150)));
    await pg.mouse.click(...(await on(521, 196)));
    await pg.keyboard.press("Enter");
    await pg.keyboard.press("Escape");
    p = await state();
    ok("containment drawn, kept square and joined", p.routes.map((r) => r.pts.map((q) => [Math.round(q.x / 10) * 10, Math.round(q.y / 10) * 10])), [[[120, 200], [820, 200], [820, 400]], [[520, 150], [520, 200]]]);
    s = await summary();
    const after = s.runs.find((r: any) => r.to === "VAV-01-003");
    ok("cables follow it", [before.onM, after.onM > 8, after.routeM >= after.onM], [undefined, true, true]);
    ok("and it's measured itself", Math.abs(s.containment[0].netM - 19) < 0.5);
    await shot("runs");
    // A cell of the grid, typed over: this run's own allowance.
    await cell("VAV-01-003", "allow");
    await pg.keyboard.type("2.5*2");
    await pg.keyboard.press("Enter");
    ok("a sum typed in a cell", (await summary()).runs.find((r: any) => r.to === "VAV-01-003" && r.from.startsWith("OS")).allowanceM, 5);
    await click("Containment routes");
    ok("containment in its grid", await pg.evaluate(() => (document.querySelector(".dgrid") as HTMLElement).innerText.includes("Route 1")));
    ok("the footer says where things are", await pg.$eval("footer", (x) => /picked.*Sheet 1 \/ 1.*%.*Saved/s.test((x as HTMLElement).innerText)));

    // Changed elsewhere while it's open.
    const url = `${root}/api/projects/${await id()}`;
    const theirs = await (await fetch(url)).json() as Project;
    await fetch(url, { method: "PUT", body: JSON.stringify({ ...theirs, client: "Changed elsewhere" }) });
    await Bun.sleep(600);
    await bench("Points");
    await keys("Alt", "6");
    ok("loaded again when changed elsewhere, and Alt and a number changes workbench", await pg.evaluate(() => [...document.querySelectorAll("input")].some((x) => x.value === "Changed elsewhere")));
    await bench("Drawings");

    // A new revision.
    await cell("EX-M-101", "title");
    const [chooser] = await Promise.all([pg.waitForFileChooser(), pg.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("New revision"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })))]);
    await chooser.accept([await write("rev.pdf", await sheet({ rev: "P2", shift: 40, gone: "VAV-01-003" }))]);
    await idle();
    p = await state();
    const flags = Object.fromEntries(p.items.filter((i) => i.flags?.length).map((i) => [i.tag, i.flags]));
    ok("new revision compared", [p.sheets[0]!.rev, flags["VAV-01-002"], flags["VAV-01-003"], p.sheets[0]!.history.length], ["P2", ["check-position"], ["gone"], 1]);
    ok("moved with its symbol", Math.abs(p.items.find((i) => i.tag === "VAV-01-002")!.x - VAVS[1]!.x - 40) < 3);
    ok("scale kept, the page being the same size", p.sheets[0]!.scale?.source, "measured");
    await shot("revision");
    // The estimate as a spreadsheet: a line's cells pasted, one undone, and a line added.
    await bench("Estimate");
    await cell("Variable air volume box", "supply");
    await pg.evaluate(() => {
      const d = new DataTransfer();
      d.setData("text/plain", "100\t0.5");
      document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    });
    p = await state();
    ok("pasted across", [p.types[0]!.supply, p.types[0]!.hours], [100, 0.5]);
    await prop("Labour", "40");
    await prop("Overheads", "10");
    await prop("Profit", "10");
    s = await summary();
    ok("priced", s.estimate.lines[0].cost, 120);
    await keys("Control", "z");
    ok("undone", (await state()).rates.markupPct, 0);
    // The defaults row: on every line that hasn't its own.
    await cell("Each device", "plant");
    await pg.keyboard.type("7");
    await pg.keyboard.press("Enter");
    s = await summary();
    ok("a default goes to every line of its kind", [s.estimate.lines[0].plant, s.estimate.lines[0].given, s.estimate.lines[1].plant, s.estimate.lines[1].cost === undefined], [7, ["plant"], 7, true]);
    await cell("Variable air volume box", "plant");
    await pg.keyboard.type("0");
    await pg.keyboard.press("Enter");
    ok("and a line's own is used instead", (await summary()).estimate.lines[0].plant, 0);
    await cell("Add a line", "what");
    await pg.keyboard.type("Commissioning");
    await pg.keyboard.press("Enter");
    ok("a line added", (await state()).extras.map((x) => x.description), ["Commissioning"]);
    await shot("estimate");
    await bench("Points");
    await cell("Name another point", "name");
    await pg.keyboard.type("Air flow");
    await pg.keyboard.press("Enter");
    ok("a point named", (await state()).types[0]!.points.map((x) => x.name), ["Air flow"]);
    await shot("points");
    await click("Check");
    await Bun.sleep(100);
    ok("Check lists by kind", await pg.evaluate(() => [...document.querySelectorAll(".ck .gh b")].map((x) => (x as HTMLElement).innerText).includes("Estimate")));
    await shot("check");
    await click("Check");
    // Your company, once for every project.
    await pg.click("[aria-label=Settings]");
    await pg.waitForSelector(".set .pgrid");
    await pg.evaluate(() => { const x = [...document.querySelectorAll<HTMLElement>(".set .pgrid .row")].filter((r) => r.querySelector("label")!.textContent === "Name")[1]!.querySelector("input")!; x.value = "Example Controls"; x.dispatchEvent(new Event("change", { bubbles: true })); });
    await bench("Bid");
    // The paper: a logo in any format the browser reads, and a price typed over an unfinished estimate.
    const previewed = () => pg.waitForFunction(() => document.querySelector(".view [role=status]")?.textContent?.startsWith("Preview") && document.querySelector(".pages canvas[data-drawn]"), { timeout: 30000 });
    const kept = () => (existsSync(join(dir, "projects")) ? [...new Bun.Glob("*/exports/*.pdf").scanSync(join(dir, "projects"))] : []);
    await (await pg.$("input[accept='image/*']"))!.uploadFile(await write("logo.svg", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="90"><rect width="90" height="90" fill="#17456b"/><circle cx="180" cy="45" r="40" fill="#e8590c"/></svg>')));
    await Bun.sleep(500);
    const paper = await (await fetch(`${root}/api/paper`)).json() as any;
    ok("company kept for every project, its logo as a PNG", [paper.company.name, paper.company.logo?.startsWith("data:image/png;base64,")], ["Example Controls", true]);
    await shot("settings");
    await pg.click(".benches ~ [aria-label=Settings]");
    await Bun.sleep(300);
    ok("told there's no price", await pg.evaluate(() => document.body.innerText.includes("No price yet")));
    await prop("Price to quote", "4950");
    await prop("Scope", "Controls to level 1");
    ok("price typed", (await state()).bid.price, 4950);
    await previewed();
    ok("the quotation is previewed, and nothing's kept yet", kept(), []);
    await shot("quotation");
    await click("Detailed pack");
    await previewed();
    ok("and the bid pack, every page of it", await pg.$$eval(".pages canvas", (x) => x.length > 5));
    await shot("pack");
    await click("Export bid pack PDF");
    await pg.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".toast")].some((x) => x.innerText.includes("exports folder")), { timeout: 30000 });
    ok("exported and kept", kept().length, 1);
    ok("the scope is there for both", await pg.evaluate(() => [...document.querySelectorAll("textarea")].some((x) => x.value === "Controls to level 1")));
    // The clash: both change it before either saves.
    const now = await (await fetch(url)).json() as Project;
    await prop("Site", "Mine");
    await fetch(url, { method: "PUT", body: JSON.stringify({ ...now, site: "Theirs" }) });
    await Bun.sleep(1200);
    await shot("clash");
    await click("Keep mine");
    ok("a clash asks, and mine is kept", (await state()).site, "Mine");
  }

  console.log("\nAwkward drawings");
  await start("Several pages", await write("pages.pdf", await sheet({ pages: 3 })));
  ok("a sheet to each page", (await state()).sheets.map((s) => s.page), [1, 2, 3]);
  {
    // A proposal: letters, then the drawings.
    const doc = await PDFDocument.load(await sheet({ pages: 2 }));
    for (let i = 0; i < 3; i++) doc.insertPage(0, [595, 842]);
    await start("Proposal", await write("proposal.pdf", await doc.save()), true);
    await pg.waitForSelector(".pages input");
    ok("the drawings picked out of a proposal", await pg.$eval(".pages input", (x) => (x as HTMLInputElement).value), "4-5");
    await shot("pages");
    await click("Add 2 pages");
    await idle();
    ok("and only those added", (await state()).sheets.map((s) => s.page), [4, 5]);
  }
  await pg.goto(`${root}/#/`);
  await pg.waitForSelector(".tri[aria-expanded]");
  await pg.click("[aria-label^='Several pages']");
  ok("sheets listed under their project", await pg.$$eval("a.sheet", (x) => x.length), 3);
  await shot("projects");
  await pg.evaluate(() => ([...document.querySelectorAll("a.sheet")][1] as HTMLElement).click());
  await pg.waitForSelector("footer");
  ok("and opened from there", await pg.$eval("footer", (x) => (x as HTMLElement).innerText.includes("Sheet 2 / 3")));
  // Opened at a sheet, what's picked stays picked as the project is changed.
  await click("+ Device");
  await prop("Name", "Damper");
  await click("+ Cable");
  ok("changes made keep what's picked", [await pg.$eval(".float .title", (x) => x.textContent), (await state()).types.find((t) => t.name === "Damper")?.cables.length], ["Properties: Type", 1]);
  // A drawing with mistakes in it: all of it taken off, what's doubtful said, and each put right by hand.
  const wrong = { "VAV-01-002": "VAV-01-001", "VAV-01-003": "VAB-01-003" };
  await start("Messy", await write("messy.pdf", await sheet({ tags: wrong })));
  await click("VAV-*", ".browser button");
  await idle();
  await example(VAVS[0]!.x, VAVS[0]!.y);
  ok("every one found, however it's tagged", await review(), "5 to review");
  ok("only what's sure offered together", await pg.evaluate(() => [...document.querySelectorAll<HTMLElement>(".review button")].some((b) => b.innerText === "Adopt the 1 unflagged")));
  let m = await state();
  const nth = (n: number) => m.items.find((i) => Math.hypot(i.x - VAVS[n]!.x, i.y - VAVS[n]!.y) < 12)!;
  const press = async (n: number) => { m = await state(); await pg.mouse.click(...(await on(nth(n).x, nth(n).y))); await Bun.sleep(200); };
  await press(2);
  ok("a misspelt tag's meaning offered", await pg.evaluate(() => document.querySelector<HTMLElement>(".review")!.innerText.includes("Make it VAV-01-003")));
  ok("and suggested beside its tag, as Ferrule suggests", await pg.$eval(".pgrid .sugg", (x) => (x as HTMLElement).innerText), "suggested VAV-01-003");
  await shot("messy");
  await click("Make it VAV-01-003", ".review button");
  ok("the drawing's own kept beside it", await says("Drawing says"), "VAB-01-003");
  await press(1);
  await prop("Tag", "VAV-01-002");
  await press(4);
  await prop("Tag", "VAV-01-005");
  await click("Variable air volume box", ".browser button");
  await click("Adopt all 5", ".review button");
  await click("Variable air volume box", ".browser button");
  const seen = () => m.items.filter((i) => i.status !== "rejected").map((i) => [i.tag, i.printed ?? null, i.status]).sort();
  const want = [["VAV-01-001", null, "adopted"], ["VAV-01-002", "VAV-01-001", "adopted"], ["VAV-01-003", "VAB-01-003", "adopted"], ["VAV-01-004", null, "adopted"], ["VAV-01-005", "", "adopted"]];
  m = await state();
  ok("corrected", seen(), want);
  await click("Find on this sheet");
  await idle();
  m = await state();
  ok("and still so after another search", seen(), want);
  await click("Check", "header button");
  ok("Check lists what was corrected", await pg.evaluate(() => document.querySelector<HTMLElement>("[role=dialog][aria-label=Check]")!.innerText.includes("VAB-01-003 is VAV-01-003")));
  await shot("messy-check");
  await click("Check", "header button");
  await click("Grid", "header button");
  await pg.type("[aria-label='Find in Items']", "VAV-01-00");
  await pg.type("[aria-label='Replace with']", "VAV-L1-00");
  await click("Replace 5");
  m = await state();
  ok("tags replaced together, as one to undo", m.items.map((i) => i.tag).sort(), ["VAV-L1-001", "VAV-L1-002", "VAV-L1-003", "VAV-L1-004", "VAV-L1-005"]);
  await shot("messy-grid");
  await pg.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await keys("Control", "z");
  m = await state();
  ok("undone", seen(), want);
  await bench("Drawings");
  await cell("EX-M-101", "title");
  const [again] = await Promise.all([pg.waitForFileChooser(), pg.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("New revision"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })))]);
  await again.accept([await write("messy2.pdf", await sheet({ rev: "P2", tags: { "VAV-01-003": "VAB-01-003" } }))]);
  await idle();
  m = await state();
  ok("a new revision keeps the corrections, and drops one the designer made too", seen(), [want[0], ["VAV-01-002", null, "adopted"], ...want.slice(2)]);
  // Ferrule's flag on a doubtful cell: what's wrong, and what it may be, to use.
  await bench("Takeoff");
  await pg.waitForSelector(".dgrid");
  await pg.$eval("[aria-label='Find in Items']", (x) => { (x as HTMLInputElement).value = ""; x.dispatchEvent(new Event("input", { bubbles: true })); });
  await cell("VAV-01-004", "tag");
  await pg.keyboard.type("VAV-01-003");
  await pg.keyboard.press("Enter");
  await Bun.sleep(300);
  await cell("VAV-01-003", "tag");
  ok("a repeated tag flagged under its cell, with what it may be", await pg.evaluate(() => document.querySelector<HTMLElement>(".cellflag")?.innerText.includes("You may want VAV-01-004")));
  await shot("messy-flag");
  await click("Use it", ".cellflag button");
  m = await state();
  ok("and used", m.items.map((i) => i.tag).sort(), ["VAV-01-001", "VAV-01-002", "VAV-01-003", "VAV-01-004", "VAV-01-005"]);
  // Renumber, as Ferrule's: every change seen first, then applied as one to undo.
  await click("Renumber…", ".dgrid button");
  await pg.waitForSelector("#rn-pattern");
  await pg.$eval("#rn-pattern", (x) => { (x as HTMLInputElement).value = "VAV-L1-###"; x.dispatchEvent(new Event("input", { bubbles: true })); });
  await Bun.sleep(200);
  ok("every change shown before it's made", await pg.$$eval("[aria-label=Renumber] tbody tr", (x) => x.length), 5);
  await shot("renumber");
  await click("Apply 5 changes");
  m = await state();
  ok("renumbered, what the drawing says kept", [m.items.map((i) => i.tag).sort(), m.items.filter((i) => i.printed === "VAB-01-003").length], [["VAV-L1-001", "VAV-L1-002", "VAV-L1-003", "VAV-L1-004", "VAV-L1-005"], 1]);
  await pg.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await keys("Control", "z");
  m = await state();
  ok("and undone as one", m.items.map((i) => i.tag).sort(), ["VAV-01-001", "VAV-01-002", "VAV-01-003", "VAV-01-004", "VAV-01-005"]);
  // Everything exported from one menu.
  await click("Export", "header button");
  ok("the lists and the project as one file, from Export", await pg.$eval(".menu", (x) => ["Takeoff", "Cable to order", "Points for Ferrule", "Estimate", "The whole project, as one file"].every((w) => (x as HTMLElement).innerText.includes(w))));
  await pg.keyboard.press("Escape");
  // Its backups: one made into a new project, this one left as it is.
  await click("", "header [aria-label=Backups]");
  await pg.waitForFunction(() => document.querySelector("[aria-label='Backups of Messy']")?.textContent?.includes("Restore…"));
  await shot("backups");
  await click("Restore…", "[aria-label='Backups of Messy'] button");
  await click("Restore as a new project");
  await pg.waitForFunction(() => document.querySelector("[aria-label='Backups of Messy']")?.textContent?.includes("is made"));
  ok("a backup restored as a new project", await pg.$eval("[aria-label='Backups of Messy'] .note a", (x) => (x as HTMLElement).innerText), "Open it");
  await click("", "[aria-label='Close Backups of Messy']");
  // Saved as one file, and opened from the list of projects.
  const one = await write("Messy.riser", new Uint8Array(await (await fetch(`${root}/api/projects/${await id()}/file`)).arrayBuffer()));
  // Deleted, and put back.
  await pg.goto(`${root}/#/`);
  await pg.waitForSelector(".card .pic img");
  await (await pg.$("input[aria-label='Open a file']"))!.uploadFile(one);
  await pg.waitForFunction(() => location.hash.startsWith("#/p/Messy-"));
  await pg.waitForSelector(".viewer, .drop, footer");
  ok("a project saved as one file opened again, with its drawings", [(await state()).items.length, await pg.$eval("input.name", (x) => (x as HTMLInputElement).value)], [5, "Messy"]);
  await pg.goto(`${root}/#/`);
  await pg.waitForSelector(".card .pic img");
  await click("", "[aria-label='More for Messy']");
  await click("Delete", ".menu button");
  await pg.waitForFunction(() => document.body.innerText.includes("Deleted projects…"));
  await click("Deleted projects");
  await click("Put back");
  await pg.waitForSelector("[aria-label='More for Messy']");
  ok("a deleted project put back", await pg.$$eval(".card", (x) => x.length), 7);
  await start("Scan", await write("scan.pdf", await sheet({ text: false })));
  ok("told it has no text", await pg.evaluate(() => document.body.innerText.includes("no text to read")));
  await click("+ Device");
  await example(VAVS[0]!.x, VAVS[0]!.y);
  ok("found by symbol alone", await review(), "5 to review");
  await state();
  // Reviewing one after another: however each is answered, the next is picked, so A, A, A goes on.
  console.log("\nReview");
  await start("Review", await write("review.pdf", await sheet({ tags: wrong })));
  await click("VAV-*", ".browser button");
  await idle();
  await example(VAVS[0]!.x, VAVS[0]!.y);
  ok("five to review", await review(), "5 to review");
  const answering = () => pg.evaluate(() => [...document.querySelectorAll<HTMLElement>(".review button")].some((b) => b.innerText === "Adopt (A)"));
  await pg.keyboard.press("ArrowRight");
  await Bun.sleep(150);
  await click("Adopt", ".pgrid .acts button");
  ok("adopted in its properties, and on to the next", [await review(), await answering()], ["4 to review", true]);
  await pg.keyboard.press("a");
  await Bun.sleep(150);
  ok("A for that one, and on again", [await review(), await answering()], ["3 to review", true]);
  const at = await pg.evaluate(() => { const b = document.querySelector(".viewer rect.picked")!.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] as [number, number]; });
  await pg.mouse.click(...at, { button: "right" });
  await pg.waitForSelector(".menu");
  await pg.keyboard.press("a");
  await Bun.sleep(150);
  ok("A in its menu, the menu gone, and on", [await review(), await answering(), !!(await pg.$(".menu"))], ["2 to review", true, false]);
  await pg.keyboard.press("r");
  await Bun.sleep(150);
  ok("R rejects and goes on", [await review(), await answering()], ["1 to review", true]);
  await pg.keyboard.press("a");
  m = await state();
  ok("every one answered as it was", [m.items.filter((i) => i.status === "adopted").length, m.items.filter((i) => i.status === "rejected").length, !!(await pg.$(".review"))], [4, 1, false]);
  // A cable typed to find it, or any cable typed.
  await click("Variable air volume box", ".browser button");
  await click("+ Cable");
  const cableBox = async () => {
    await pg.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    const x = await pg.evaluateHandle(() => [...document.querySelectorAll<HTMLElement>(".pgrid .row")].filter((x) => x.querySelector("label")?.textContent === "Cable").at(-1)!.querySelector("input")!);
    await x.asElement()!.click();
  };
  const ruleCable = async () => { m = await state(); return m.cables.find((c) => c.id === m.types.find((t) => t.code === "VAV")!.cables[0]!.cableId)?.name; };
  await cableBox();
  await pg.keyboard.type("5308 2pr");
  await Bun.sleep(150);
  ok("found as it's typed", await pg.$$eval(".combolist button", (x) => x.map((b) => (b as HTMLElement).innerText)), ["BS 5308 instrumentation cable, 2 pair 0.5 mm², overall screen", "BS 5308 instrumentation cable, 2 pair 0.5 mm², individual and overall screens", "BS 5308 armoured instrumentation cable, 2 pair 0.5 mm², overall screen", "Use “5308 2pr”, not on the list"]);
  await shot("cable-search");
  await pg.keyboard.press("Enter");
  ok("and picked", await ruleCable(), "BS 5308 instrumentation cable, 2 pair 0.5 mm², overall screen");
  await cableBox();
  await pg.keyboard.type("LV SWA 4-core 16 mm²");
  await pg.keyboard.press("Enter");
  ok("one on no list kept as it's typed", await ruleCable(), "LV SWA 4-core 16 mm²");
  console.log("\nClosing for another Riser");
  const mine = await id();
  await pg.evaluate(() => { const x = document.querySelector<HTMLInputElement>("input.name")!; x.value = "Named as it closed"; x.dispatchEvent(new Event("change", { bubbles: true })); });
  const quit = await fetch(`${root}/api/quit`, { method: "POST" });
  await server.exited;
  ok("what wasn't saved yet is, before it closes", [quit.status, JSON.parse(await Bun.file(join(dir, "projects", mine, "project.json")).text()).name], [200, "Named as it closed"]);
  if (process.env.EXTRA) {
    server = run();
    await up();
  }
  for (const f of (process.env.EXTRA ?? "").split(",").filter(Boolean)) {
    console.log(`\n${f}`);
    await pg.goto("about:blank");
    await pg.goto(`${root}/`);
    await pg.waitForSelector("form input");
    await pg.type("form input", f.replace(/.*\//, ""));
    await click("Create project");
    await pg.waitForSelector(".drop");
    await upload(f);
    await shot(`extra-${f.replace(/.*\//, "")}`);
    console.log(await pg.evaluate(() => document.body.innerText.slice(0, 600)));
    const p = await state();
    if (p.sheets.length) {
      await bench("Bid");
      await click("Detailed pack");
      await Bun.sleep(3000);
      const r = await fetch(`${root}/api/projects/${await id()}/bid`, { method: "POST" });
      if (process.env.SHOTS) await Bun.write(join(process.env.SHOTS, `extra-${f.replace(/.*\//, "")}`), await r.arrayBuffer());
    }
  }
} catch (e) {
  failed++;
  console.error(e);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  await rm(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
