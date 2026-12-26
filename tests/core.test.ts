import { describe, expect, test } from "bun:test";
import { checks } from "../src/core/checks";
import { toCsv } from "../src/core/csv";
import { bySheet, estimate, quoted } from "../src/core/estimate";
import { adopt, cutOff, mergeSuggestions, revise, suggest } from "../src/core/link";
import { crop, findSimilar, reshaped } from "../src/core/match";
import { type Item, type Project, checkProject, newProject, newType } from "../src/core/model";
import { ferruleCsv, pointRows } from "../src/core/points";
import { busOrder, cableTotals, computeRuns, lengthOf, routeLengths } from "../src/core/runs";
import { type Word, families, legendName, patternTest, readTitleBlock, splitLine } from "../src/core/text";
import { VAVS, raster } from "./sheet";

const word = (text: string, x: number, y: number, w = 40, h = 8): Word => ({ text, box: { x, y, w, h } });
const item = (typeId: string, sheetId: string, tag: string, x: number, y: number, more: Partial<Item> = {}): Item => ({ id: `i-${tag}`, typeId, sheetId, x, y, w: 20, h: 10, tag, status: "adopted", source: "tag", note: "", ...more });
/** Two devices and an outstation on a sheet at 1 m to 10 points. */
function job(): { p: Project; dev: Project["types"][number]; os: Project["types"][number] } {
  const p = newProject("Example");
  p.sheets.push({ id: "s1", fileId: "f1", page: 1, w: 1000, h: 800, number: "EX-1", title: "Level 1", rev: "P1", exclude: [], history: [], scale: { mmPerPt: 100, source: "measured", mm: 10000 } });
  const dev = newType({ id: "dev", name: "Fan coil unit", code: "FCU", pattern: "FCU-*", system: "Ventilation" });
  const os = newType({ id: "os", name: "Outstation", code: "OS", kind: "panel" });
  p.types.push(dev, os);
  p.items.push(item("os", "s1", "OS-1", 100, 100), item("dev", "s1", "FCU-1", 200, 200), item("dev", "s1", "FCU-2", 300, 100));
  return { p, dev, os };
}

describe("find similar", () => {
  test("every turn and mirror of a symbol, and nothing else", () => {
    const list = [...VAVS.map((v) => ({ ...v, tag: "" })), { x: 600, y: 300, turn: 1, tag: "" }];
    const g = raster(list, 700, 500);
    const ex = crop(g, { x: (120 - 22) * 2, y: (120 - 11) * 2, w: 88, h: 54 });
    const m = findSimilar(g, [ex], { threshold: 0.7 });
    expect(m.length).toBe(list.length);
    for (const v of list) expect(m.some((f) => Math.hypot(f.x / 2 + f.w / 4 - v.x, f.y / 2 + f.h / 4 - v.y) < 5)).toBe(true);
  });
  test("larger, smaller and at an angle, once asked", () => {
    const g = raster([VAVS[0]!], 700, 500);
    const ex = crop(g, { x: 196, y: 218, w: 88, h: 54 });
    const paste = (s: typeof ex, x: number, y: number) => { for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) g.data[(y + j) * g.w + x + i] = s.data[j * s.w + i]!; };
    paste(reshaped(ex, 1.4, 0), 600, 200);
    paste(reshaped(ex, 0.7, 0), 900, 200);
    paste(reshaped(ex, 1, 45), 600, 600);
    expect(findSimilar(g, [ex], { threshold: 0.7 }).length).toBe(1);
    expect(findSimilar(g, [ex], { threshold: 0.7, sizes: true }).length).toBe(3);
    expect(findSimilar(g, [ex], { threshold: 0.7, sizes: true, angles: true }).length).toBe(4);
  });
  test("left alone where it's excluded", () => {
    const g = raster(VAVS, 700, 500);
    const ex = crop(g, { x: 196, y: 218, w: 88, h: 54 });
    expect(findSimilar(g, [ex], { threshold: 0.7, exclude: [{ x: 0, y: 600, w: 1400, h: 400 }] }).length).toBe(3);
  });
  test("cuts off at the gap in the scores", () => {
    expect(cutOff([0.98, 0.95, 0.93, 0.6, 0.58])).toBeCloseTo(0.765);
    expect(cutOff([])).toBe(0.65);
  });
});

describe("text", () => {
  test("patterns", () => {
    const t = patternTest("VAV-*, T#, T(C)");
    expect(["VAV-01", "T12", "T(C)", "vav-1"].map(t)).toEqual([true, true, true, true]);
    expect(["VAV", "T", "XVAV-1", "TC"].map(t)).toEqual([false, false, false, false]);
    expect(patternTest("")("")).toBe(false);
  });
  test("families of tags, without the legend's", () => {
    const f = families([word("FCU-01-001", 0, 0), word("FCU-01-002", 0, 50), word("FCU-XX-XX", 0, 90), word("T", 1, 1), word("T", 9, 90), word("FCU-9", 900, 0)], [{ x: 800, y: 0, w: 200, h: 200 }]);
    expect(f.map((x) => [x.pattern, x.count])).toEqual([["FCU-*", 2], ["T", 2]]);
  });
  test("a line cut into words along the way it runs", () => {
    expect(splitLine(word("AA BB", 0, 0, 50, 8), { x: 1, y: 0 })[1]!.box).toEqual({ x: 30, y: 0, w: 20, h: 8 });
    expect(splitLine(word("AA BB", 0, 0, 8, 50), { x: 0, y: -1 })[1]!.box).toEqual({ x: 0, y: 0, w: 8, h: 20 });
  });
  test("legend and title block", () => {
    const lines = [word("FCU/XX/XX", 0, 0), word("FAN COIL UNIT REFERENCE", 60, 0, 90), word("Drawing no:", 0, 100), word("EX-M-101", 0, 112), word("Rev:", 100, 100, 20), word("P2", 100, 112, 10), word("Scale: 1:100 @ A1", 0, 200)];
    expect(legendName(lines, "FCU", [])).toBe("Fan coil unit");
    expect(readTitleBlock(lines)).toEqual({ number: "EX-M-101", title: "", rev: "P2", scale: "1:100 @ A1" });
  });
});

describe("suggestions", () => {
  const { p } = job();
  const type = newType({ id: "v", code: "VAV", pattern: "VAV-*", examples: [{ sheetId: "s1", box: { x: 0, y: 0, w: 1, h: 1 } }] });
  const at = (x: number, y: number, score: number) => ({ x, y, w: 40, h: 20, score });
  test("tags go to their symbols, and what's left over is flagged", () => {
    const s = suggest(type, p.sheets[0]!, [word("VAV-1", 100, 85), word("VAV-2", 300, 85), word("VAV-3", 700, 700)], [at(100, 100, 0.97), at(300, 100, 0.95), at(500, 100, 0.94), at(500, 500, 0.5)]);
    expect(s.map((i) => [i.tag, i.flags?.[0]])).toEqual([["VAV-1", undefined], ["VAV-2", undefined], ["", "no-tag"], ["VAV-3", "no-symbol"]]);
  });
  test("a clear match takes a tag before a lookalike nearer to it", () => {
    const s = suggest(type, p.sheets[0]!, [word("VAV-1", 100, 100, 40, 8)], [at(100, 135, 0.97), at(100, 109, 0.55)]);
    expect([s.length, s[0]!.y]).toEqual([1, 145]);
  });
  test("a new search leaves what was adopted and rejected", () => {
    const { p } = job();
    p.items.push(item("dev", "s1", "", 500, 500, { id: "no", status: "rejected" }), item("dev", "s1", "FCU-9", 600, 600, { id: "old", status: "suggested" }));
    const r = mergeSuggestions(p, "dev", "s1", [item("dev", "s1", "FCU-1", 200, 200, { id: "a", status: "suggested", source: "match", score: 0.9 }), item("dev", "s1", "", 501, 500, { id: "b", status: "suggested" }), item("dev", "s1", "FCU-3", 700, 100, { id: "c", status: "suggested" })]);
    expect(r).toEqual({ added: 1, kept: 2 });
    expect(p.items.find((i) => i.tag === "FCU-1")!.source).toBe("match");
    expect(p.items.some((i) => i.id === "old")).toBe(false);
  });
  test("one with no tag is numbered, never with a number in use", () => {
    const { p } = job();
    p.items.push(item("dev", "s1", "FCU-A01", 1, 1), item("dev", "s1", "", 9, 9, { id: "n", status: "suggested" }));
    adopt(p, [p.items.at(-1)!]);
    expect(p.items.at(-1)).toMatchObject({ tag: "FCU-A02", autoTag: true, status: "adopted" });
  });
  test("a new revision: moved, gone, new, and what was added going with its device", () => {
    const { p } = job();
    for (const i of p.items) if (i.typeId === "dev") i.tagAt = { x: i.x - 20, y: i.y - 20, w: 40, h: 8 };
    p.items.push(item("os", "s1", "FCU-1-SAT", 220, 200, { added: true, from: { r: "i-FCU-1" } }));
    const r = revise(p, p.sheets[0]!, [word("FCU-1", 230, 180), word("FCU-3", 600, 600)]);
    expect(r).toEqual({ moved: 1, gone: 1, fresh: 1 });
    const by = (t: string) => p.items.find((i) => i.tag === t)!;
    expect([by("FCU-1").x, by("FCU-1-SAT").x, by("FCU-2").flags, by("FCU-3").status]).toEqual([250, 270, ["gone"], "suggested"]);
  });
});

describe("runs", () => {
  test("back to the outstation, square to the building, with allowance and wastage", () => {
    const { p, dev } = job();
    dev.cables.push({ id: "r", cableId: p.cables[0]!.id, to: "panel", allowance: 3, qty: 2 });
    const { runs } = computeRuns(p);
    // 20 m of route each way round, 3 m allowed, two cables.
    expect(runs.map((r) => [r.from, r.to, r.routeM, r.totalM])).toEqual([["OS-1", "FCU-1", 20, 46], ["OS-1", "FCU-2", 20, 46]]);
    expect(cableTotals(p, runs)[0]).toMatchObject({ netM: 92, orderM: 102 });
  });
  test("with no scale there's no length, and it's said", () => {
    const { p, dev } = job();
    dev.cables.push({ id: "r", cableId: p.cables[0]!.id, to: "panel", allowance: 3, qty: 1 });
    delete p.sheets[0]!.scale;
    const { runs } = computeRuns(p);
    expect(runs.every((r) => r.totalM === undefined)).toBe(true);
    expect(cableTotals(p, runs)[0]).toMatchObject({ netM: 0, unscaled: 2 });
    expect(checks(p).some((c) => c.level === "stop" && c.text.includes("no scale"))).toBe(true);
  });
  test("a bus goes from one to the next, and splits at its most", () => {
    const { p, dev } = job();
    p.cables[2]!.busMax = 2;
    dev.cables.push({ id: "r", cableId: p.cables[2]!.id, to: "bus", allowance: 0, qty: 1 });
    p.items.push(item("dev", "s1", "FCU-3", 400, 100));
    const { runs } = computeRuns(p);
    expect(new Set(runs.map((r) => r.bus)).size).toBe(2);
    expect(runs.filter((r) => r.from === "OS-1").length).toBe(2);
    const line = [3, 1, 2].map((n) => item("dev", "s1", `${n}`, n * 100, 0));
    expect(busOrder({ x: 0, y: 0 }, line).map((i) => i.tag)).toEqual(["1", "2", "3"]);
  });
  test("a route drawn by hand is measured, and dropped once an end changes", () => {
    const { p, dev } = job();
    dev.cables.push({ id: "r", cableId: p.cables[0]!.id, to: "panel", allowance: 0, qty: 1 });
    p.paths["r:i-FCU-2"] = { from: "i-OS-1", to: "i-FCU-2", pts: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 0, y: 0 }] };
    const run = () => computeRuns(p).runs.find((r) => r.to === "FCU-2")!;
    expect(run().drawn).toBe(true);
    expect(run().routeM).toBeCloseTo((2 * Math.hypot(100, 100)) / 10);
    p.paths["r:i-FCU-2"]!.from = "other";
    expect([run().drawn, run().routeM]).toEqual([false, 20]);
    expect(lengthOf([{ x: 0, y: 0 }, { x: 3, y: 4 }])).toBe(5);
  });
  test("a riser takes cables to the outstation on another sheet", () => {
    const { p, dev } = job();
    dev.cables.push({ id: "r", cableId: p.cables[0]!.id, to: "panel", allowance: 0, qty: 1 });
    p.sheets.push({ ...p.sheets[0]!, id: "s2", number: "EX-2" });
    p.types.push(newType({ id: "rise", name: "Riser", kind: "riser" }));
    p.items.push(item("dev", "s2", "FCU-20", 200, 100));
    expect(computeRuns(p).problems.length).toBe(1);
    p.items.push(item("rise", "s2", "RISER-1", 100, 100, { extraM: 12 }));
    const r = computeRuns(p);
    expect(r.problems).toEqual([]);
    expect(r.runs.at(-1)).toMatchObject({ from: "RISER-1", to: "FCU-20", routeM: 10, totalM: 22 });
  });
});

describe("containment", () => {
  /** An outstation at 100,100, a tray along y = 300 with a leg up to it, and a device off each end. */
  const laid = () => {
    const { p, dev } = job();
    dev.cables.push({ id: "r", cableId: p.cables[0]!.id, to: "panel", allowance: 0, qty: 1 });
    p.items = [item("os", "s1", "OS-1", 100, 100), item("dev", "s1", "FCU-1", 600, 350), item("dev", "s1", "FCU-2", 150, 110)];
    const kindId = p.containment[0]!.id;
    p.routes.push({ id: "main", sheetId: "s1", kindId, name: "Main", pts: [{ x: 120, y: 300 }, { x: 900, y: 300 }], allowance: 0 }, { id: "leg", sheetId: "s1", kindId, name: "Leg", pts: [{ x: 120, y: 110 }, { x: 120, y: 302 }], allowance: 2 });
    return p;
  };
  test("a cable goes to it, along it past a junction, and off by the outstation", () => {
    const p = laid();
    const far = computeRuns(p).runs.find((r) => r.to === "FCU-1")!;
    // Up 5 m, 48 m along, 19 m of leg, and 3 m to the outstation.
    expect([far.routeM, far.onM]).toEqual([75, 67]);
    expect(far.on!.filter(Boolean)).toEqual(["leg", "main"]);
    // Nobody goes round by the tray to something next to it.
    expect(computeRuns(p).runs.find((r) => r.to === "FCU-2")!.on).toBeUndefined();
  });
  test("straight across where it's asked, and by hand where it's drawn", () => {
    const p = laid();
    p.types[0]!.cables[0]!.direct = true;
    expect(computeRuns(p).runs.every((r) => !r.on)).toBe(true);
    delete p.types[0]!.cables[0]!.direct;
    p.paths["r:i-FCU-1"] = { from: "i-OS-1", to: "i-FCU-1", pts: [{ x: 0, y: 0 }, { x: 600, y: 100 }, { x: 0, y: 0 }] };
    expect(computeRuns(p).runs.find((r) => r.to === "FCU-1")).toMatchObject({ drawn: true, routeM: 75 });
  });
  test("pieces that don't meet are said, and measured, priced and counted apart", () => {
    const p = laid();
    expect(computeRuns(p).apart).toEqual([]);
    expect(routeLengths(p, computeRuns(p).runs)).toEqual([{ routeId: "main", m: 78, cables: 1 }, { routeId: "leg", m: 21.2, cables: 1 }]);
    const line = () => estimate(p).lines.find((l) => l.section === "Containment");
    expect(line()).toMatchObject({ qty: 110, unit: "m" });
    p.containment[0]!.byOthers = true;
    expect(line()).toBeUndefined();
    p.routes[0]!.pts[0]!.x = 200;
    expect(computeRuns(p).apart).toEqual(["s1"]);
    expect(checks(p).some((c) => c.text.includes("in pieces"))).toBe(true);
  });
  test("a bus follows it too", () => {
    const p = laid();
    p.types[0]!.cables[0]!.to = "bus";
    p.items.push(item("dev", "s1", "FCU-3", 800, 250));
    expect(computeRuns(p).runs.map((r) => r.to)).toEqual(["FCU-2", "FCU-1", "FCU-3"]);
    expect(computeRuns(p).runs.at(-1)!.routeM).toBe(30);
  });
});

describe("points and money", () => {
  test("a rate built up, a line's own profit, wastage and discount, over every sheet", () => {
    const { p, dev } = job();
    p.sheets.push({ ...p.sheets[0]!, id: "s2", number: "EX-2" });
    p.items = [item("dev", "s1", "FCU-1", 0, 0), item("dev", "s2", "FCU-2", 0, 0)];
    p.rates = { ...p.rates, labour: 50, contingencyPct: 10, markupPct: 20, discountPct: 5 };
    Object.assign(dev, { supply: 70, hours: 0.5, plant: 3, sub: 2 });
    p.extras.push({ id: "x", section: "Preliminaries", description: "Site set-up", qty: 2, unit: "days", supply: 100, markup: 0 });
    const e = estimate(p);
    expect(e.lines.map((l) => [l.ref, l.cost, l.sell, l.sellTotal])).toEqual([["1.01", 100, 132, 264], ["2.01", 100, 110, 220]]);
    expect(e).toMatchObject({ hours: 1, supply: 340, labour: 50, plant: 6, sub: 4, cost: 400, gross: 484, discount: 24.2, sell: 459.8 });
    expect(bySheet(p, e.lines[0]!).map((x) => [x.name, x.qty])).toEqual([["EX-1", 1], ["EX-2", 1]]);
  });
  test("Ferrule's columns: a row a wired point, one comms row a networked device", () => {
    const { p, dev } = job();
    dev.points.push({ id: "a", name: "Enable", io: "DO", signal: "Volt-free" }, { id: "b", name: "Fault", io: "DI", signal: "", net: true });
    dev.protocol = "BACnet MS/TP";
    expect(pointRows(p).map((r) => [r.net, r.point])).toHaveLength(4);
    const rows = ferruleCsv(p).replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    expect(rows[0]).toBe("System,Tag,Description,Point,Form,Signal,Type,Terminals");
    expect(rows.filter((r) => r.includes("FCU-1") && r.includes("Enable"))).toHaveLength(1);
    expect(rows.filter((r) => r.includes("FCU-1") && /comms/i.test(r))).toHaveLength(1);
  });
  test("a formula in a tag stays text in a spreadsheet", () => {
    expect(toCsv(["A"], [["=1+1"], ['a "b", c']])).not.toMatch(/(^|\n)=/);
  });
  test("priced to the penny, and unpriced is never nothing", () => {
    const { p, dev } = job();
    p.rates = { ...p.rates, labour: 40, overheadPct: 10, markupPct: 10 };
    dev.supply = 100;
    dev.hours = 0.5;
    p.extras.push({ id: "x", section: "Other items", description: "Panel", qty: 1, unit: "item" }, { id: "y", section: "Preliminaries", description: "Free issue", qty: 1, unit: "item", supply: 0 });
    const e = estimate(p);
    expect(e.lines.find((l) => l.description === "Fan coil unit")!.sellTotal).toBe(290.4);
    expect(e.unpriced.map((l) => l.description).sort()).toEqual(["Outstation", "Panel"]);
    // A client is never quoted a total that's short.
    expect(quoted(p)).toBeUndefined();
    p.bid.price = 500;
    expect(quoted(p)).toBe(500);
    delete p.bid.price;
    p.types.find((t) => t.id === "os")!.supply = 0;
    p.extras[0]!.supply = 10;
    expect(quoted(p)).toBe(estimate(p).sell);
  });
});

test("a project from an earlier Riser is filled in", () => {
  const { p } = job();
  const old = structuredClone(p) as unknown as Record<string, unknown>;
  for (const k of ["containment", "routes", "sections"]) delete old[k];
  old.rates = { wastePct: 10, overheadPct: 0, markupPct: 0, pointWired: 12 };
  old.extras = [{ id: "x", description: "Panel", qty: 1, unit: "item", rate: 9 }];
  const now = checkProject(old);
  expect(now.rates).toMatchObject({ wired: { supply: 12 }, net: {}, vatPct: 20 });
  expect(now.extras[0]).toEqual({ id: "x", section: "Other items", description: "Panel", qty: 1, unit: "item", supply: 9 });
  expect(now.routes).toEqual([]);
});

test("a project that isn't whole is refused", () => {
  const { p } = job();
  expect(checkProject(structuredClone(p)).name).toBe("Example");
  for (const x of [null, {}, { ...p, format: 99 }, { ...p, items: undefined }, { ...p, types: [] }]) expect(() => checkProject(x)).toThrow();
});
