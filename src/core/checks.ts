/** What's worth a look before a bid goes out. It reports; it changes nothing. */
import { type Company, type Project, adopted, coresOf, ratioOf, shareOf, sheetName, shortScale } from "./model";
import { computeRuns, loopTotals } from "./runs";
import { corrected, doubts } from "./tags";
import { estimate } from "./estimate";

/** What it's about, as Check lists it. */
export type About = "Drawings" | "Takeoff" | "Runs" | "Points" | "Estimate" | "Bid";
export interface Check {
  about: About;
  level: "stop" | "warn" | "note";
  text: string;
  itemIds?: string[];
  sheetId?: string;
  /** What one item's tag was probably meant to be. */
  fix?: { id: string; tag: string };
  tab?: "drawings" | "takeoff" | "runs" | "points" | "estimate" | "bid";
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function checks(p: Project, company?: Company): Check[] {
  const out: Check[] = [];
  const items = adopted(p);
  const { runs, problems, apart } = computeRuns(p);
  const waiting = p.items.filter((i) => i.status === "suggested");
  if (waiting.length) out.push({ about: "Takeoff", level: "stop", text: `${some(waiting.length, "suggestion")} not adopted or rejected yet, so not counted`, itemIds: waiting.map((i) => i.id) });
  for (const s of p.sheets) {
    const n = runs.filter((r) => r.sheetId === s.id).length;
    if (!s.scale && n) out.push({ about: "Drawings", level: "stop", text: `${sheetName(s)} has no scale: ${some(n, "run")} on it can't be measured`, sheetId: s.id });
    else if (s.scale?.source === "stated" && n) out.push({ about: "Drawings", level: "warn", text: `${sheetName(s)} uses the scale it states, not one measured on it`, sheetId: s.id });
    const stated = Number(/1:(\d+)/.exec(s.statedScale ?? "")?.[1]);
    if (s.scale?.source === "measured" && stated) {
      const is = Number(ratioOf(s.scale.mmPerPt));
      if (Math.abs(is / stated - 1) > 0.03) out.push({ about: "Drawings", level: "warn", text: `${sheetName(s)} measures 1:${is}, and its title block says 1:${stated}: runs would be ${Math.round(Math.abs(is / stated - 1) * 100)}% ${is < stated ? "shorter" : "longer"} than at that. Measure a second dimension to see which is right`, sheetId: s.id });
    }
    const short = shortScale(s);
    if (short) out.push({ about: "Drawings", level: "warn", text: `${sheetName(s)}: its scale was set from a short distance. ${short}`, sheetId: s.id });
  }
  for (const id of apart) {
    const s = p.sheets.find((s) => s.id === id)!;
    out.push({ about: "Runs", level: "warn", text: `The containment on ${sheetName(s)} is in pieces that don't meet, so cables can't pass between them`, sheetId: id });
  }
  const open = p.sheets.filter((s) => !p.routes.some((r) => r.sheetId === s.id) && runs.some((r) => r.sheetId === s.id && !r.drawn));
  if (open.length) out.push({ about: "Runs", level: "note", text: `No containment drawn on ${open.length === 1 ? sheetName(open[0]!) : open.length === p.sheets.length ? "any sheet" : `${open.length} sheets`}: ${open.length === 1 ? "its" : "their"} cables are measured square to the building`, ...(open.length === 1 ? { sheetId: open[0]!.id } : {}) });
  const doubtful = doubts(p);
  const having = (k: string, all = items) => all.flatMap((i) => (doubtful.get(i.id) ?? []).filter((d) => d.kind === k).map((d) => ({ i, d })));
  const gone = having("gone").map((x) => x.i.id);
  if (gone.length) out.push({ about: "Takeoff", level: "stop", text: `${some(gone.length, "item")} adopted earlier ${gone.length === 1 ? "isn't" : "aren't"} on the new revision`, itemIds: gone });
  const moved = having("check-position").map((x) => x.i.id);
  if (moved.length) out.push({ about: "Takeoff", level: "warn", text: `${some(moved.length, "item")} moved with the new revision: see ${moved.length === 1 ? "it's still on its symbol" : "they're still on their symbols"}`, itemIds: moved });
  const renamed = having("renumbered").map((x) => x.i.id);
  if (renamed.length) out.push({ about: "Takeoff", level: "warn", text: `${some(renamed.length, "item")} tagged differently on the new revision`, itemIds: renamed });
  const tags = new Map<string, string[]>();
  for (const { i } of having("duplicate")) tags.set(i.tag, [...(tags.get(i.tag) ?? []), i.id]);
  for (const [tag, ids] of tags) out.push({ about: "Takeoff", level: "warn", text: ids.length > 1 ? `${tag} is on ${ids.length} items: give one its own number, or leave out one drawn twice` : `${tag} is on another item too, still to review`, itemIds: ids });
  for (const [k, one, more] of [["odd", "a tag that reads unlike the others", "tags that read unlike the others"], ["floor", "a tag numbered for somewhere else", "tags numbered for somewhere else"]] as const) {
    const list = having(k);
    if (list.length > 6) out.push({ about: "Takeoff", level: "warn", text: `${list.length} ${more}, such as ${list[0]!.i.tag}`, itemIds: list.map((x) => x.i.id) });
    else for (const { i, d } of list) out.push({ about: "Takeoff", level: "warn", text: d.meant ? `${d.text}. Probably ${d.meant}` : `${i.tag} is ${one}`, itemIds: [i.id], ...(d.meant ? { fix: { id: i.id, tag: d.meant } } : {}) });
  }
  const bareTag = having("no-tag").map((x) => x.i.id);
  if (bareTag.length) out.push({ about: "Takeoff", level: "warn", text: `${some(bareTag.length, "symbol")} on the drawing with no tag, numbered by Riser. Type over ${bareTag.length === 1 ? "its number if you know it" : "their numbers if you know them"}`, itemIds: bareTag });
  const bare = having("no-symbol").map((x) => x.i.id);
  if (bare.length) out.push({ about: "Takeoff", level: "warn", text: `${some(bare.length, "tag")} with no symbol found beside ${bare.length === 1 ? "it" : "them"}`, itemIds: bare });
  const changed = items.filter(corrected);
  if (changed.length) out.push({ about: "Takeoff", level: "note", text: `${some(changed.length, "tag")} corrected from what the drawing says: ${changed.slice(0, 4).map((i) => `${i.printed} is ${i.tag}`).join(", ")}${changed.length > 4 ? "…" : ""}`, itemIds: changed.map((i) => i.id) });
  if (problems.length) out.push({ about: "Runs", level: "stop", text: problems.length === 1 ? problems[0]!.text : `${some(problems.length, "cable")} with nowhere to run to, such as ${problems[0]!.text}`, itemIds: problems.map((x) => x.itemId) });
  for (const l of loopTotals(runs)) {
    const c = p.cables.find((c) => c.id === l.cableId)!;
    if (c.busMax && l.units > c.busMax) out.push({ about: "Runs", level: "warn", text: `${l.name} has ${l.units} on it, and ${c.name} takes ${c.busMax}`, itemIds: runs.filter((r) => r.loopId === l.loopId && r.itemId).map((r) => r.itemId!) });
  }
  for (const t of p.types)
    for (const r of t.cables) {
      const c = p.cables.find((c) => c.id === r.cableId);
      const has = coresOf(c?.name);
      if (r.to === "shared" && has && shareOf(r, c) * (r.cores ?? 2) > has) out.push({ about: "Runs", level: "warn", text: `${t.name || t.code}: ${shareOf(r, c)} on each shared radial need ${shareOf(r, c) * (r.cores ?? 2)} cores, and ${c!.name} has ${has}`, tab: "runs" });
    }
  const measured = runs.reduce((s, r) => s + (r.totalM ?? 0), 0);
  const allowed = runs.reduce((s, r) => s + (r.totalM === undefined ? 0 : r.allowanceM * r.qty), 0);
  if (measured > 50 && allowed > measured * 0.35) out.push({ about: "Runs", level: "note", text: `${Math.round((allowed / measured) * 100)}% of the cable is allowances for drops and tails, ${Math.round(allowed).toLocaleString("en-GB")} m of it: worth seeing they suit how it's run`, tab: "runs" });
  const e = estimate(p);
  if (e.unpriced.length && (p.bid.pricing === "total" || p.bid.pricing === "full")) out.push({ about: "Estimate", level: "stop", text: `${some(e.unpriced.length, "line")} with no price, so the total is short: ${e.unpriced.slice(0, 4).map((l) => l.description).join(", ")}${e.unpriced.length > 4 ? "…" : ""}`, tab: "estimate" });
  else if (e.unpriced.length && e.unpriced.length < e.lines.length) out.push({ about: "Estimate", level: "warn", text: `${some(e.unpriced.length, "line")} of the estimate not priced yet`, tab: "estimate" });
  const coded = p.types.filter((t) => t.kind !== "riser" && (!t.name || t.name === t.code) && items.some((i) => i.typeId === t.id));
  if (coded.length) out.push({ about: "Takeoff", level: "warn", text: `${coded.map((t) => t.code || "One type").join(", ")} ${coded.length === 1 ? "has" : "have"} no name, only a code: a client would read that in the bid`, tab: "takeoff" });
  const noPoints = p.types.filter((t) => t.kind === "device" && !t.points.length && items.some((i) => i.typeId === t.id));
  if (noPoints.length) out.push({ about: "Points", level: "note", text: `No points on ${noPoints.map((t) => t.name).join(", ")}`, tab: "points" });
  const wired = new Set(runs.map((r) => r.itemId));
  const noCable = p.types.filter((t) => t.kind === "device" && !t.cables.length && items.some((i) => i.typeId === t.id) && !items.some((i) => i.typeId === t.id && wired.has(i.id)));
  if (noCable.length) out.push({ about: "Runs", level: "note", text: `No cable on ${noCable.map((t) => t.name).join(", ")}`, tab: "runs" });
  if (items.length && company && !company.name) out.push({ about: "Bid", level: "note", text: "No company name for the bid: it's in Settings, for every project", tab: "bid" });
  const order = { stop: 0, warn: 1, note: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
