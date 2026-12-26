/** What's worth a look before a bid goes out. It reports; it changes nothing. */
import { type Project, adopted, sheetName } from "./model";
import { computeRuns } from "./runs";
import { estimate } from "./estimate";

export interface Check {
  level: "stop" | "warn" | "note";
  text: string;
  itemIds?: string[];
  sheetId?: string;
  tab?: "drawings" | "takeoff" | "points" | "estimate" | "bid";
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function checks(p: Project): Check[] {
  const out: Check[] = [];
  const items = adopted(p);
  const { runs, problems } = computeRuns(p);
  const types = new Map(p.types.map((t) => [t.id, t]));
  const waiting = p.items.filter((i) => i.status === "suggested");
  if (waiting.length) out.push({ level: "stop", text: `${some(waiting.length, "suggestion")} not adopted or rejected yet, so not counted`, itemIds: waiting.map((i) => i.id) });
  for (const s of p.sheets) {
    const n = runs.filter((r) => r.sheetId === s.id).length;
    if (!s.scale && n) out.push({ level: "stop", text: `${sheetName(s)} has no scale: ${some(n, "run")} on it can't be measured`, sheetId: s.id });
    else if (s.scale?.source === "stated" && n) out.push({ level: "warn", text: `${sheetName(s)} uses the scale it states, not one measured on it`, sheetId: s.id });
  }
  const seen = new Map<string, string[]>();
  for (const i of items) if (types.get(i.typeId)!.kind !== "riser") seen.set(i.tag, [...(seen.get(i.tag) ?? []), i.id]);
  for (const [tag, ids] of seen) if (ids.length > 1) out.push({ level: "warn", text: `${tag} is on ${ids.length} items`, itemIds: ids });
  const flagged = (f: string) => items.filter((i) => i.flags?.includes(f as never)).map((i) => i.id);
  const gone = flagged("gone");
  if (gone.length) out.push({ level: "stop", text: `${some(gone.length, "item")} adopted earlier ${gone.length === 1 ? "isn't" : "aren't"} on the new revision`, itemIds: gone });
  const moved = flagged("check-position");
  if (moved.length) out.push({ level: "warn", text: `${some(moved.length, "item")} moved with the new revision: see they're still on their symbols`, itemIds: moved });
  const untagged = flagged("no-tag");
  if (untagged.length) out.push({ level: "warn", text: `${some(untagged.length, "symbol")} on the drawing with no tag, numbered by Riser: worth asking the designer`, itemIds: untagged });
  const bare = flagged("no-symbol");
  if (bare.length) out.push({ level: "warn", text: `${some(bare.length, "tag")} with no symbol found beside ${bare.length === 1 ? "it" : "them"}`, itemIds: bare });
  if (problems.length) out.push({ level: "stop", text: problems.length === 1 ? problems[0]!.text : `${some(problems.length, "cable")} with nowhere to run to, such as ${problems[0]!.text}`, itemIds: problems.map((x) => x.itemId) });
  const e = estimate(p);
  if (e.unpriced.length && (p.bid.pricing === "total" || p.bid.pricing === "full")) out.push({ level: "stop", text: `${some(e.unpriced.length, "line")} with no price, so the total is short: ${e.unpriced.slice(0, 4).map((l) => l.description).join(", ")}${e.unpriced.length > 4 ? "…" : ""}`, tab: "estimate" });
  const coded = p.types.filter((t) => t.kind !== "riser" && (!t.name || t.name === t.code) && items.some((i) => i.typeId === t.id));
  if (coded.length) out.push({ level: "warn", text: `${coded.map((t) => t.code || "One type").join(", ")} ${coded.length === 1 ? "has" : "have"} no name, only a code: a client would read that in the bid`, tab: "takeoff" });
  const noPoints = p.types.filter((t) => t.kind === "device" && !t.points.length && items.some((i) => i.typeId === t.id));
  if (noPoints.length) out.push({ level: "note", text: `No points on ${noPoints.map((t) => t.name).join(", ")}`, tab: "points" });
  const noCable = p.types.filter((t) => t.kind === "device" && !t.cables.length && items.some((i) => i.typeId === t.id));
  if (noCable.length) out.push({ level: "note", text: `No cable on ${noCable.map((t) => t.name).join(", ")}`, tab: "takeoff" });
  if (items.length && !p.company.name) out.push({ level: "note", text: "The bid has no company name on it", tab: "bid" });
  const order = { stop: 0, warn: 1, note: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
