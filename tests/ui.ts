/**
 * The interface end to end in a real Chrome, on the made-up drawings in sheet.ts: `bun run test:ui`, after `bun run build`.
 * Set CHROME to the browser's path where it isn't found, and SHOTS to a folder to keep pictures of each step.
 */
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import type { Item, Project } from "../src/core/model";
import { OUTSTATION, VAVS, sheet } from "./sheet";

const chrome = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/chromium", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) throw new Error("No Chrome found: set CHROME to its path");
const dir = await mkdtemp(join(tmpdir(), "riser-ui-"));
const port = 4950;
const root = `http://127.0.0.1:${port}`;
const server = Bun.spawn([...(process.env.RISER ? [process.env.RISER] : ["bun", "src/server/main.ts"]), "--port", String(port), "--projects", join(dir, "projects"), "--no-open"], { stdout: "ignore", stderr: "inherit" });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"], defaultViewport: { width: 1500, height: 900 } });
let failed = 0;
const ok = (what: string, got: unknown, want: unknown = true) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  if (!good) failed++;
  console.log(`${good ? "ok  " : "FAIL"} ${what}${good ? "" : `: got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`}`);
};
try {
  for (let i = 0; i < 50 && !(await fetch(`${root}/api/health`).catch(() => null)); i++) await Bun.sleep(100);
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
  const id = () => pg.evaluate(() => location.hash.slice(4));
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
  const pick = async (label: string, value: string, sel = "aside.right select") =>
    pg.evaluate((label, value, sel) => {
      const s = [...document.querySelectorAll<HTMLSelectElement>(sel)].filter((x) => (x.getAttribute("aria-label") ?? x.closest("label")?.innerText ?? "").startsWith(label)).at(-1)!;
      s.value = [...s.options].find((o) => o.text.trim().startsWith(value))!.value;
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }, label, value, sel).then(() => Bun.sleep(120));
  const write = async (name: string, bytes: Uint8Array) => {
    const f = join(dir, name);
    await Bun.write(f, bytes);
    return f;
  };
  const upload = async (file: string, nth = 0) => {
    await (await pg.$$("input[type=file]"))[nth]!.uploadFile(file);
    await idle();
  };
  const start = async (name: string, file: string) => {
    await pg.goto("about:blank");
    await pg.goto(`${root}/`);
    await pg.waitForSelector("form input");
    await pg.type("form input", name);
    await click("Create project");
    await pg.waitForSelector(".drop");
    await upload(file);
    await click("Takeoff");
    await idle();
  };
  const takeOff = async (pattern: string) => {
    await pg.waitForFunction((p) => [...document.querySelectorAll("aside.left button")].some((x) => (x as HTMLElement).innerText.startsWith(p)), {}, pattern);
    await click(pattern, "aside.left button");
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
    ok("tags found", await pg.$eval(".review b", (x) => (x as HTMLElement).innerText), "4 to review");
    await example(VAVS[0]!.x, VAVS[0]!.y);
    await shot(`${name}-found`);
    ok("the one with no tag found too", await pg.$eval(".review b", (x) => (x as HTMLElement).innerText), "5 to review");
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
    await click("Variable air volume box", "aside.left button");
    await click("+ Cable");
    let s = await summary();
    ok("a run each, with no scale to measure by", [s.runs.length, s.cables[0].unscaled], [5, 5]);

    await pg.keyboard.press("Escape");
    await pg.keyboard.press("f");
    await click("Set scale");
    await pg.mouse.click(...(await on(120, 700)));
    await pg.mouse.click(...(await on(520, 700)));
    await pg.waitForSelector("dialog input");
    await pg.type("dialog input", "8");
    await click("Set scale", "dialog button");
    s = await summary();
    // 700 + 300 points at 20 mm each, and 3 m allowed.
    ok("measured", Math.abs(s.runs.find((r: any) => r.to === "VAV-01-001").totalM - 23) < 0.2);

    // Bend a route, and undo it.
    await pg.mouse.click(...(await on(450, OUTSTATION.y)));
    await Bun.sleep(200);
    ok("run picked", await pg.evaluate(() => (document.querySelector("aside.right") as HTMLElement).innerText.includes("Route, square")));
    const mid = await pg.$eval("circle.mid", (c) => { const r = c.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] as [number, number]; });
    await drag(mid, [mid[0], mid[1] + 60]);
    p = await state();
    ok("route drawn by hand", Object.keys(p.paths).length, 1);
    await shot("route");
    await click("↶");
    ok("undone as one", Object.keys((await state()).paths).length, 0);
    await click("↷");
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
    await pg.$eval("aside.right input[aria-label=Name]", (x) => { x.value = "Supply air sensor"; x.dispatchEvent(new Event("change", { bubbles: true })); });
    await pg.evaluate(() => { const x = [...document.querySelectorAll("aside.right label")].find((l) => (l as HTMLElement).innerText.startsWith("Code"))!.querySelector("input")!; x.value = "SAT"; x.dispatchEvent(new Event("change", { bubbles: true })); });
    await Bun.sleep(150);
    await click("+ Cable");
    await pick("Runs to", "to the nearest Variable");
    await pick("One beside every", "Variable");
    await click("Add", "aside.right button");
    p = await state();
    await shot("beside");
    ok("a sensor to every VAV", adopted(p, "SAT").map((i) => i.tag).sort(), ["VAV-01-001-SAT", "VAV-01-002-SAT", "VAV-01-003-SAT", "VAV-01-004-SAT", "VAV-A01-SAT"]);
    s = await summary();
    ok("each wired to its own", s.runs.filter((r: any) => r.to.endsWith("-SAT")).every((r: any) => r.to === `${r.from}-SAT`));

    // A run by hand.
    await click("Draw run");
    await pg.mouse.click(...(await on(100, 600)));
    await pg.mouse.click(...(await on(300, 600)));
    await pg.keyboard.press("Enter");
    s = await summary();
    ok("run drawn", Math.abs(s.runs.at(-1).routeM - 4) < 0.1);

    // Changed elsewhere while it's open.
    const url = `${root}/api/projects/${await id()}`;
    const theirs = await (await fetch(url)).json() as Project;
    await fetch(url, { method: "PUT", body: JSON.stringify({ ...theirs, client: "Changed elsewhere" }) });
    await Bun.sleep(600);
    await click("Drawings");
    ok("loaded again when changed elsewhere", await pg.evaluate(() => [...document.querySelectorAll("input")].some((x) => x.value === "Changed elsewhere")));

    // A new revision.
    const [chooser] = await Promise.all([pg.waitForFileChooser(), pg.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("New revision"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })))]);
    await chooser.accept([await write("rev.pdf", await sheet({ rev: "P2", shift: 40, gone: "VAV-01-003" }))]);
    await idle();
    p = await state();
    const flags = Object.fromEntries(p.items.filter((i) => i.flags?.length).map((i) => [i.tag, i.flags]));
    ok("new revision compared", [p.sheets[0]!.rev, flags["VAV-01-002"], flags["VAV-01-003"], p.sheets[0]!.history.length], ["P2", ["check-position"], ["gone"], 1]);
    ok("moved with its symbol", Math.abs(p.items.find((i) => i.tag === "VAV-01-002")!.x - VAVS[1]!.x - 40) < 3);
    ok("scale kept, the page being the same size", p.sheets[0]!.scale?.source, "measured");
    await shot("revision");
    for (const t of ["Runs", "Points", "Estimate", "Bid"]) {
      await click(t, "nav button");
      await shot(`tab-${t}`);
    }
    // The paper: a logo in any format the browser reads, and a price typed over an unfinished estimate.
    const made = () => pg.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.innerText === "Download PDF" && !b.disabled), { timeout: 30000 });
    await (await pg.$("input[type=file][accept='image/*']"))!.uploadFile(await write("logo.svg", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="90"><rect width="90" height="90" fill="#17456b"/><circle cx="180" cy="45" r="40" fill="#e8590c"/></svg>')));
    await Bun.sleep(500);
    ok("logo kept as a PNG", (await state()).company.logo?.startsWith("data:image/png;base64,"));
    ok("told there's no price", await pg.evaluate(() => document.body.innerText.includes("No price yet")));
    await pg.evaluate(() => { const x = [...document.querySelectorAll("label")].find((l) => l.innerText.startsWith("Price to quote"))!.querySelector("input")!; x.focus(); });
    await pg.keyboard.type("4950");
    await pg.keyboard.press("Tab");
    ok("price typed", (await state()).bid.price, 4950);
    await click("Make the quotation");
    await made();
    await Bun.sleep(1500);
    await shot("quotation");
    await click("Detailed pack");
    await click("Make the bid pack");
    await made();
    ok("quotation and bid pack made", true);
    // The clash: both change it before either saves.
    await click("Drawings");
    const now = await (await fetch(url)).json() as Project;
    await pg.evaluate(() => { const x = [...document.querySelectorAll("label")].find((l) => l.innerText.startsWith("Site"))!.querySelector("input")!; x.value = "Mine"; x.dispatchEvent(new Event("change", { bubbles: true })); });
    await fetch(url, { method: "PUT", body: JSON.stringify({ ...now, site: "Theirs" }) });
    await Bun.sleep(1200);
    await shot("clash");
    await click("Keep mine");
    ok("a clash asks, and mine is kept", (await state()).site, "Mine");
  }

  console.log("\nAwkward drawings");
  await start("Several pages", await write("pages.pdf", await sheet({ pages: 3 })));
  ok("a sheet to each page", (await state()).sheets.map((s) => s.page), [1, 2, 3]);
  await start("Scan", await write("scan.pdf", await sheet({ text: false })));
  ok("told it has no text", await pg.evaluate(() => document.body.innerText.includes("no text to read")));
  await click("+ Device");
  await example(VAVS[0]!.x, VAVS[0]!.y);
  ok("found by symbol alone", await pg.$eval(".review b", (x) => (x as HTMLElement).innerText), "5 to review");
  await state();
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
      await click("Bid", "nav button");
      await click("Detailed pack");
      await click("Make the bid pack");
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
