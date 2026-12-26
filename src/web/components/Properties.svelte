<script lang="ts">
  /** What's picked, as a property grid: items, a run, a length of containment, a type, a line of the estimate, a sheet or the project. */
  import { type Editor, cableFrom } from "../editor.svelte";
  import { corrected, freeTags, printedOf, retype } from "../../core/tags";
  import { type CableRule, type DeviceType, type LoopKind, loopWord, type Price, type Project, byTag, coresOf, within, newId, ratioOf, shareOf, sheetName, shortScale as short } from "../../core/model";
  import { bySheet, estimate } from "../../core/estimate";
  import { CABLES, presetPoints, presetsFor } from "../../core/presets";
  import { loopTotals, resolver } from "../../core/runs";
  import { picture } from "../pdf";
  import { money, say } from "../ui.svelte";
  import FloatBox from "./FloatBox.svelte";
  import PropGrid, { type CatAction, type Of, type PropRow } from "./PropGrid.svelte";

  let { e, top = 10, onclose }: { e: Editor; top?: number; onclose: () => void } = $props();
  const p = $derived(e.project);
  const items = $derived(p.items.filter((i) => e.picked.includes(i.id)));
  const run = $derived(e.runs.runs.find((r) => r.key === e.runKey));
  const route = $derived(p.routes.find((r) => r.id === e.routeId));
  const est = $derived(e.tab === "estimate" ? estimate(p) : undefined);
  const line = $derived(est?.lines.find((l) => l.key === e.lineKey));
  const what = $derived(
    e.tab === "estimate" ? "estimate"
    : run ? "run"
    : route ? "route"
    : items.length ? "items"
    : e.type ? "type"
    : e.sheet && e.tab !== "points" && e.tab !== "bid" ? "sheet"
    : "project",
  );
  const m = (x: number | undefined) => (x === undefined ? "No scale" : `${x.toFixed(1)} m`);
  /** Cables are typed to find one, and one of any name can be typed: it's added to the project's. */
  const anyCable = { search: true, other: (name: string) => `lib:${name}` } as const;
  /** The project's cables, then the usual ones it hasn't: picking one of those adds it. */
  const cableOptions = $derived([...p.cables.map((c) => ({ v: c.id, label: c.name })), ...CABLES.flatMap((g) => g.names.filter((n) => !p.cables.some((c) => c.name === n)).map((n) => ({ v: `lib:${n}`, label: n, group: `Add: ${g.group}` })))]);
  let deleting = $state("");
  $effect(() => {
    void [e.typeId, e.sheetId];
    deleting = "";
  });

  const priceRows = (cat: string, x: Price, per: string, set: (k: keyof Price, v: number | undefined) => void, metre = false): PropRow[] => [
    { key: "supply", cat, label: "Material", kind: "number", unit: `£ ${per}`, value: x.supply, set: (v) => set("supply", v), why: "What one costs you to buy. Empty is not priced yet, and 0 is free issue." },
    { key: "hours", cat, label: "Labour", kind: "number", unit: metre ? "h per 100 m" : `h ${per}`, value: x.hours, set: (v) => set("hours", v), why: "Hours to install, at the project's labour rate." },
    { key: "plant", cat, label: "Plant", kind: "number", unit: `£ ${per}`, value: x.plant, set: (v) => set("plant", v), why: "Hired plant, such as access equipment." },
    { key: "sub", cat, label: "Subcontract", kind: "number", unit: `£ ${per}`, value: x.sub, set: (v) => set("sub", v), why: "Work let to someone else." },
    ...(metre ? [{ key: "waste", cat, label: "Wastage", kind: "number", unit: "%", value: x.waste, hint: String(p.rates.wastePct), set: (v) => set("waste", v), why: "Left empty, it's the project's own.", from: ownOr(x.waste, () => set("waste", undefined)) } satisfies PropRow] : []),
    { key: "markup", cat, label: "Profit", kind: "number", unit: "%", value: x.markup, hint: String(p.rates.markupPct), set: (v) => set("markup", v), why: "Left empty, it's the project's own.", from: ownOr(x.markup, () => set("markup", undefined)) },
  ];
  /** A rate of its own, or the project's. */
  const ownOr = (v: number | undefined, reset: () => void) => (v === undefined ? { elsewhere: "the project's rates" } : { here: true, elsewhere: "the project's rates", reset });
  const put = (o: Price, k: keyof Price, v: number | undefined) => {
    if (v === undefined) delete o[k];
    else o[k] = v;
  };

  const projectRows = (): PropRow[] => [
    { key: "name", cat: "Project", label: "Name", kind: "text", value: p.name, set: (v) => v && e.edit((p) => (p.name = v)) },
    { key: "number", cat: "Project", label: "Number", kind: "text", value: p.number, set: (v) => e.edit((p) => (p.number = v)) },
    { key: "client", cat: "Project", label: "Client", kind: "text", value: p.client, set: (v) => e.edit((p) => (p.client = v)) },
    { key: "site", cat: "Project", label: "Site", kind: "area", value: p.site, set: (v) => e.edit((p) => (p.site = v)) },
    { key: "sheets", cat: "In it", label: "Sheets", kind: "read", value: String(p.sheets.length) },
    { key: "devices", cat: "In it", label: "Adopted", kind: "read", value: `${p.items.filter((i) => i.status === "adopted").length} items` },
    { key: "cable", cat: "In it", label: "Cable", kind: "read", value: m(e.runs.runs.reduce((s, r) => s + (r.totalM ?? 0), 0)) },
  ];

  function itemRows(): PropRow[] {
    const R = resolver(p);
    const one = items.length === 1 ? items[0]! : undefined;
    const ids = new Set(e.picked);
    const each = (f: (i: (typeof items)[number]) => void) => e.edit((p) => { for (const i of p.items) if (ids.has(i.id)) f(i); });
    const alike = <T,>(f: (i: (typeof items)[number]) => T) => items.every((i) => f(i) === f(items[0]!));
    const type = alike((i) => i.typeId) ? p.types.find((t) => t.id === items[0]!.typeId) : undefined;
    const waits = items.some((i) => i.status === "suggested");
    const rows: PropRow[] = [];
    if (waits) rows.push({ key: "answer", cat: "Item", kind: "acts", acts: [{ label: one ? "Adopt" : `Adopt ${items.length}`, primary: true, run: () => e.answer(e.picked, true, true) }, { label: "Reject", run: () => e.answer(e.picked, false, true) }] });
    for (const d of (one && e.doubts.get(one.id)) ?? []) {
      rows.push({ key: `f-${d.kind}`, cat: "Item", kind: "note", tone: "warn", value: `${d.text}.` });
      const acts: Extract<PropRow, { kind: "acts" }>["acts"] = [{ label: "It's right", title: "Looked at: don't say it again", run: () => e.right(one!.id, d.kind) }];
      if (d.kind === "duplicate") acts.push({ label: "Drawn twice", title: "It's the same one: leave this one out of the count", run: () => e.answer([one!.id], false, true) });
      rows.push({ key: `s-${d.kind}`, cat: "Item", kind: "acts", acts });
    }
    if (one) {
      const printed = printedOf(one);
      const meant = (e.doubts.get(one.id) ?? []).find((d) => d.meant);
      rows.push({
        key: "tag", cat: "Item", label: "Tag", kind: "text", value: one.tag, list: [...new Set([...(corrected(one) ? [printed] : []), ...(one.tag ? freeTags(p, one) : [])])],
        ...(meant ? { suggested: { value: meant.meant!, why: meant.kind === "duplicate" ? "The next number not in use" : "What it was probably meant to be" }, warn: true } : {}),
        why: "Type what it really is. What the drawing says is kept beside it, and it stays with this symbol on a new search or revision.", set: (v) => v && e.retag(one.id, v),
      });
      if (one.source !== "manual") rows.push({ key: "printed", cat: "Item", label: "Drawing says", kind: "read", value: printed || "No tag", why: "As it's printed on the drawing.", ...(corrected(one) ? { warn: true } : {}) });
      if (corrected(one)) rows.push({ key: "back", cat: "Item", kind: "acts", acts: [{ label: `Back to ${printed}`, run: () => e.retag(one.id, printed) }] });
    }
    rows.push({ key: "type", cat: "Item", label: "Type", kind: "select", value: type?.id ?? "", mixed: !type, options: p.types.map((t) => ({ v: t.id, label: t.name || t.code })), set: (v) => each((i) => retype(i, v)), why: "Drawn or tagged as the wrong thing? Say what it really is.", ...(type ? { after: { label: "Open", title: `The ${type.name || type.code} type's properties`, run: () => e.pick({ type: type.id }) } } : {}) });
    if (one) {
      rows.push({ key: "status", cat: "Item", label: "Status", kind: "read", value: one.status === "suggested" ? "To review" : "Adopted" });
      rows.push({ key: "source", cat: "Item", label: "Found by", kind: "read", value: (one.source === "tag" ? "Its tag" : one.source === "match" ? `Its shape, ${Math.round((one.score ?? 0) * 100)}% alike` : "Added by hand") + (one.autoTag ? ", our number" : "") });
    }
    rows.push({ key: "note", cat: "Item", label: "Note", kind: "area", value: items[0]!.note, mixed: !alike((i) => i.note), set: (v) => each((i) => (i.note = v)), why: "It goes in the device schedule." });
    if (one?.source === "manual") rows.push({ key: "shown", cat: "Item", label: "On the drawing", kind: "tick", value: !one.added, set: (v) => e.item(one.id, (i) => (i.added = !v)), why: "Items that aren't on the drawing are marked with a diamond, and the bid says they were added." });
    if (type && type.kind !== "panel")
      rows.push({
        key: "panel", cat: "Wiring", label: type.kind === "riser" ? "Leads to" : "Outstation", kind: "select", value: items[0]!.panelId ?? "", mixed: !alike((i) => i.panelId),
        options: [{ v: "", label: type.kind === "riser" ? (R.panels.length === 1 ? R.panels[0]!.tag : "Pick one") : `Nearest${one && !one.panelId && R.panelOf(one) ? ` (${R.panelOf(one)!.tag})` : ""}` }, ...[...R.panels].sort(byTag).map((x) => ({ v: x.id, label: x.tag }))],
        set: (v) => each((i) => { if (v) i.panelId = v; else delete i.panelId; }),
        ...(type.kind === "riser" ? {} : { from: items.some((i) => i.panelId) ? { here: true, elsewhere: "the nearest outstation", reset: () => each((i) => delete i.panelId) } : { elsewhere: "the nearest outstation" } }),
      });
    if (one && type?.kind === "riser") rows.push({ key: "extra", cat: "Wiring", label: "From here to it", kind: "number", unit: "m", value: one.extraM, set: (v) => e.item(one.id, (i) => (i.extraM = v)), why: "Metres from this sheet's riser to the outstation on the other sheet." });
    if (one?.status === "adopted" && type)
      for (const c of type.cables.filter((c) => c.to === "nearest"))
        rows.push({
          key: `from-${c.id}`, cat: "Wiring", label: "Wired to", kind: "select", value: one.from?.[c.id] ?? "",
          options: [{ v: "", label: `Nearest (${R.parent({ ...one, from: undefined }, c)?.tag ?? "none"})` }, ...R.all.filter((x) => x.typeId === c.targetTypeId && x.sheetId === one.sheetId).sort(byTag).map((x) => ({ v: x.id, label: x.tag }))],
          set: (v) => e.item(one.id, (i) => { i.from = { ...i.from }; if (v) i.from[c.id] = v; else delete i.from[c.id]; }),
          from: one.from?.[c.id] ? { here: true, elsewhere: "the nearest", reset: () => e.item(one.id, (i) => { i.from = { ...i.from }; delete i.from[c.id]; }) } : { elsewhere: "the nearest" },
        });
    const wired = items.filter((i) => i.status === "adopted" && p.types.find((t) => t.id === i.typeId)?.kind === "device");
    if (wired.length > 1)
      rows.push({ key: "loop", cat: "Wiring", kind: "acts", acts: [
        { label: `Ring all ${wired.length} on one cable`, title: "From the outstation, in and out of each, and back to it", run: () => e.loop(wired.map((i) => i.id), "ring") },
        { label: "Daisy chain them", title: "From the outstation, in and out of each, ending at the last", run: () => e.loop(wired.map((i) => i.id), "chain") },
        { label: "Share one radial", title: "One run to the first, with a link on to the next, each on cores of its own", run: () => e.loop(wired.map((i) => i.id), "shared") },
      ] });
    if (one)
      for (const r of e.runs.runs.filter((r) => r.itemId === one.id && r.loopId))
        rows.push({ key: `on-${r.key}`, cat: "Wiring", kind: "acts", acts: [{ label: `On ${r.loop}`, title: p.cables.find((c) => c.id === r.cableId)?.name, run: () => e.pick({ run: r.key }) }] });
    rows.push({ key: "del", cat: "Item", kind: "acts", acts: [...(one ? [] : [{ label: "Renumber…", title: "Number them in the order they read, to a pattern, seeing every change first", run: () => (e.renumbering = [...e.picked]) }]), { label: one ? "Delete" : `Delete ${items.length}`, danger: true, run: () => e.removeItems(e.picked) }] });
    return rows;
  }

  function runRows(): PropRow[] {
    const r = run!;
    const free = p.runs.find((x) => x.id === r.freeId);
    const set = (f: (x: NonNullable<typeof free>) => void) => e.edit((p) => f(p.runs.find((x) => x.id === r.freeId)!));
    const cable = p.cables.find((c) => c.id === r.cableId);
    const rows: PropRow[] = free
      ? [
          { key: "name", cat: "Run", label: "Name", kind: "text", value: free.name, set: (v) => set((x) => (x.name = v)) },
          { key: "cable", cat: "Run", label: "Cable", kind: "select", value: free.cableId, options: cableOptions, ...anyCable, set: (v) => e.edit((p) => (p.runs.find((x) => x.id === r.freeId)!.cableId = cableFrom(p, v))) },
        ]
      : [
          { key: "from", cat: "Run", label: "From", kind: "read", value: r.from },
          { key: "to", cat: "Run", label: "To", kind: "read", value: r.to },
          { key: "cable", cat: "Run", label: "Cable", kind: "read", value: cable?.name ?? "" },
        ];
    if (r.loopId) rows.unshift(...loopRows());
    const rule = r.ruleId!;
    rows.push(
      { key: "way", cat: "Length", label: "Route", kind: "read", value: r.drawn ? "As drawn" : r.on ? "Along the containment" : "Square to the building", why: "Drag a blue dot to bend it, and a square to move a corner. Drawn by hand, it stays as you left it." },
      { key: "len", cat: "Length", label: "Measured", kind: "read", value: m(r.routeM) },
      ...(r.onM !== undefined ? [{ key: "on", cat: "Length", label: "On containment", kind: "read", value: m(r.onM) } satisfies PropRow] : []),
      r.back ? { key: "allow", cat: "Length", label: "Allowance", kind: "read", value: m(r.allowanceM) } : { key: "allow", cat: "Length", label: "Allowance", kind: "number", unit: "m", value: r.allowanceM, why: "For drops, rises and tails. Changed here, it's this run's alone; a type's own is in its properties.", set: (v) => (free ? set((x) => (x.allowance = v ?? 0)) : e.item(r.itemId!, (i) => { i.allow = { ...i.allow }; if (v === undefined) delete i.allow[rule]; else i.allow[rule] = v; })), ...(free ? {} : { from: p.items.find((i) => i.id === r.itemId)?.allow?.[rule] !== undefined ? { here: true, elsewhere: "its type", reset: () => e.item(r.itemId!, (i) => { i.allow = { ...i.allow }; delete i.allow[rule]; }) } : { elsewhere: "its type" } }) },
      free ? { key: "qty", cat: "Length", label: "Cables", kind: "number", min: 1, value: free.qty, set: (v) => set((x) => (x.qty = Math.max(1, Math.round(v ?? 1)))) } : { key: "qty", cat: "Length", label: "Cables", kind: "read", value: String(r.qty) },
      { key: "total", cat: "Length", label: "Total", kind: "read", strong: true, value: m(r.totalM) },
      {
        key: "acts", cat: "Length", kind: "acts",
        acts: [
          ...(free ? [{ label: "Delete run", danger: true, run: () => { e.edit((p) => (p.runs = p.runs.filter((x) => x.id !== r.freeId))); e.runKey = ""; } }] : r.drawn ? [{ label: p.routes.some((x) => x.sheetId === r.sheetId) ? "Back to the containment" : "Back to right-angle", run: () => e.edit((p) => delete p.paths[r.key]) }] : []),
          ...(p.containment.length ? [{ label: "Make this the containment", title: "Draw containment along this route, for every cable to follow", run: () => {
            const id = newId();
            const pts = r.pts.map((q) => ({ ...q }));
            e.edit((p) => {
              p.routes.push({ id, sheetId: r.sheetId, kindId: e.kindId, name: `Route ${p.routes.length + 1}`, pts, allowance: 0 });
              delete p.paths[r.key];
            });
            e.pick({ route: id });
          } }] : []),
        ],
      },
    );
    return rows.filter((r) => r.kind !== "acts" || r.acts.length);
  }

  /** The chain, ring or shared radial a run is one length of: one Riser made from its devices' type, or one picked by hand. */
  function loopRows(): PropRow[] {
    const r = run!;
    const cat = loopWord(r.as!, r.home);
    const t = loopTotals(e.runs.runs).find((l) => l.loopId === r.loopId)!;
    const own = p.loops.find((l) => l.id === r.loopId);
    const ids = e.runs.runs.filter((x) => x.loopId === r.loopId && x.itemId).map((x) => x.itemId!);
    const set = (f: (l: NonNullable<typeof own>) => void) => { e.edit((p) => f(p.loops.find((l) => l.id === own!.id)!)); keep(own!.id); };
    /** Its lengths change with it, so one of them is picked again. */
    const keep = (id: string) => { const x = e.runs.runs.find((x) => x.loopId === id); if (x) e.runKey = x.key; };
    const rule = p.types.flatMap((t) => t.cables).find((c) => c.id === r.ruleId);
    return [
      ...(own
        ? [
            { key: "lname", cat, label: "Name", kind: "text", value: own.name, set: (v) => set((l) => (l.name = v || l.name)) },
            { key: "lcable", cat, label: "Cable", kind: "select", value: own.cableId, options: cableOptions, ...anyCable, set: (v) => { e.edit((p) => (p.loops.find((l) => l.id === own.id)!.cableId = cableFrom(p, v))); keep(own.id); } },
            { key: "lring", cat, label: "Runs as", kind: "choices", value: own.as === "chain" && own.home ? "home" : own.as, options: [{ v: "ring", label: "Ring" }, { v: "chain", label: "Daisy chain" }, { v: "home", label: "Chain, back home", title: "A daisy chain whose far end comes back to the outstation, for its termination there, as RS-485 is wired" }, { v: "shared", label: "Shared radial" }], set: (v) => set((l) => { l.as = v === "home" ? "chain" : (v as LoopKind); if (v === "home") l.home = true; else delete l.home; }) },
            ...(own.as === "shared" ? [linkRow("llink", cat, own.linkCableId, (v) => { e.edit((p) => link(p, p.loops.find((l) => l.id === own.id)!, v)); keep(own.id); })] : []),
            { key: "lallow", cat, label: "Allowance", kind: "number", unit: "m each length", value: own.allowance, set: (v) => set((l) => (l.allowance = v ?? 0)), why: "Added between each device and the next, and on the way home, for drops and tails." },
          ] satisfies PropRow[]
        : [{ key: "lname", cat, label: "Name", kind: "read", value: t.name } satisfies PropRow]),
      { key: "lunits", cat, label: "Devices on it", kind: "read", value: String(t.units) },
      { key: "ltotal", cat, label: "Whole length", kind: "read", strong: true, value: m(t.totalM) },
      { key: "lacts", cat, kind: "acts", acts: [
        { label: "Pick its devices", run: () => e.pick({ items: ids }) },
        own
          ? { label: `Undo this ${{ ring: "ring", chain: "chain", shared: "radial" }[r.as!]}`, danger: true, title: "Its devices go back to their type's own cable", run: () => { e.edit((p) => (p.loops = p.loops.filter((l) => l.id !== own.id))); e.runKey = ""; } }
          : { label: "Fix what's on it", title: "Keep these devices together, to change by hand", run: () => {
              const id = newId();
              e.edit((p) => p.loops.push({ id, name: t.name, cableId: t.cableId, itemIds: ids, as: r.as!, ...(r.home ? { home: true } : {}), ...(rule?.linkCableId ? { linkCableId: rule.linkCableId } : {}), allowance: rule?.allowance ?? 0, qty: r.qty }));
              keep(id);
            } },
      ] },
    ];
  }

  function routeRows(): PropRow[] {
    const r = route!;
    const k = p.containment.find((x) => x.id === r.kindId)!;
    const set = (f: (x: typeof r) => void) => e.edit((p) => f(p.routes.find((x) => x.id === r.id)!));
    const got = e.lengths.get(r.id);
    return [
      { key: "name", cat: "Containment", label: "Name", kind: "text", value: r.name, set: (v) => set((x) => (x.name = v)) },
      { key: "kind", cat: "Containment", label: "Kind", kind: "select", value: r.kindId, options: p.containment.map((c) => ({ v: c.id, label: c.name })), set: (v) => { set((x) => (x.kindId = v)); e.kindId = v; }, why: "Kinds, their prices, and which are put up by others are listed under Runs, Cable and containment." },
      { key: "allow", cat: "Containment", label: "Rises and drops", kind: "number", unit: "m", value: r.allowance, set: (v) => set((x) => (x.allowance = v ?? 0)), why: "Added to its length for what the plan doesn't show." },
      { key: "len", cat: "Containment", label: "Length", kind: "read", strong: true, value: m(got?.m) },
      { key: "most", cat: "Containment", label: "Most cables", kind: "read", value: String(got?.cables ?? 0), why: "The most side by side anywhere along it, to size it by." },
      { key: "others", cat: "Containment", label: "By others", kind: "read", value: k.byOthers ? "Yes, not priced" : "No" },
      { key: "acts", cat: "Containment", kind: "acts", acts: [{ label: "Delete", danger: true, run: () => { e.edit((p) => (p.routes = p.routes.filter((x) => x.id !== r.id))); } }] },
    ];
  }

  const link = (p: Project, x: { linkCableId?: string }, v: string) => { if (v) x.linkCableId = cableFrom(p, v); else delete x.linkCableId; };
  const linkRow = (key: string, cat: string, value: string | undefined, set: (v: string) => void): PropRow => ({ key, cat, label: "Link in", kind: "select", value: value ?? "", options: [{ v: "", label: "The same cable" }, ...cableOptions], ...anyCable, set, why: "The cable from the first device on to the next." });
  function sharedRows(c: CableRule, cat: string, at: (f: (c: CableRule) => void) => void, setLink: (v: string) => void): PropRow[] {
    const cable = p.cables.find((x) => x.id === c.cableId);
    return [
      { key: `${c.id}-share`, cat, label: "Devices on each", kind: "number", min: 1, hint: String(shareOf({ ...c, share: undefined }, cable)), value: c.share, set: (v) => at((c) => { if (v) c.share = Math.round(v); else delete c.share; }), why: "Left empty, as many as the cable has cores for. Near ones are put together; to choose, pick them on the drawing and share one radial." },
      { key: `${c.id}-cores`, cat, label: "Cores each", kind: "number", min: 1, value: c.cores ?? 2, set: (v) => at((c) => (c.cores = Math.max(1, Math.round(v ?? 2)))), why: `${cable?.name ?? "The cable"}: ${coresOf(cable?.name) ?? "its name doesn't say how many"} cores.` },
      linkRow(`${c.id}-link`, cat, c.linkCableId, setLink),
    ];
  }

  /** How a rule runs: from the list's value, and the allowance with it while it's still the other's usual one. */
  const loopy = (to: CableRule["to"]) => to === "bus" || to === "ring" || to === "shared";
  function runAs(c: CableRule, v: string) {
    const was = c.to;
    if (v.startsWith("n:")) {
      c.to = "nearest";
      c.targetTypeId = v.slice(2);
    } else {
      c.to = v === "home" ? "bus" : (v as "panel" | "bus" | "ring" | "shared");
      delete c.targetTypeId;
    }
    if (v === "home") c.home = true;
    else delete c.home;
    // 3 m each for a run of its own, 1 m between one device and the next on a loop: the usual, until it's set by hand.
    if (!loopy(was) && loopy(c.to) && c.allowance === 3) c.allowance = 1;
    else if (loopy(was) && !loopy(c.to) && c.allowance === 1) c.allowance = 3;
  }
  /** What a rule's chains, rings or radials came to, and why there are more than were asked for. */
  function madeRows(c: CableRule, cat: string): PropRow[] {
    const made = loopTotals(e.runs.runs.filter((r) => r.ruleId === c.id));
    if (!made.length) return [];
    const word = c.to === "ring" ? "ring" : c.to === "bus" ? "chain" : "radial";
    const cable = p.cables.find((x) => x.id === c.cableId);
    const areas = [...new Set(made.flatMap((l) => l.area ?? []))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const more = made.some((l) => l.more);
    const split = areas.length ? `Split by the areas drawn: ${areas.join(", ")}.` : "";
    const over = more ? `More ${word}s than asked: ${cable?.name ?? "this cable"} takes ${cable?.busMax} devices on each.` : "";
    return [
      { key: `${c.id}-made`, cat, label: "Worked out", kind: "read", value: `${made.length} ${word}${made.length === 1 ? "" : "s"}: ${made.map((l) => l.units).join(" + ")} devices`, warn: more, info: [split, over, ...made.map((l) => `${l.name}: ${l.units}${l.more ? ", more than asked" : ""}`)].filter(Boolean).join("\n") },
      ...(split ? [{ key: `${c.id}-split`, cat, kind: "note", tone: "plain", value: split } satisfies PropRow] : []),
      ...(over ? [{ key: `${c.id}-over`, cat, kind: "note", tone: "warn", value: over } satisfies PropRow] : []),
    ];
  }

  /** Each category's own button, made with its rows. */
  let catActs: Record<string, CatAction> = {};
  let host = $state("");
  function typeRows(): PropRow[] {
    const t = e.type!;
    const set = (f: (t: DeviceType) => void) => e.editType(t.id, f);
    const others = p.types.filter((x) => x.id !== t.id && x.kind === "device");
    const n = p.items.filter((i) => i.typeId === t.id && i.status === "adopted").length;
    const can = !e.busy && (!!t.pattern || t.examples.length > 0);
    const rows: PropRow[] = [
      { key: "name", cat: "Type", label: "Name", kind: "text", value: t.name, set: (v) => set((x) => (x.name = v || t.name)), why: "As it reads in the bid." },
      { key: "code", cat: "Type", label: "Code", kind: "text", value: t.code, set: (v) => set((t) => (t.code = v)) },
      { key: "kind", cat: "Type", label: "Is", kind: "choices", value: t.kind, options: [{ v: "device", label: "Device", title: "A device, wired back" }, { v: "panel", label: "Outstation", title: "An outstation: cables go back to it" }, { v: "riser", label: "Riser", title: "A riser to an outstation on another sheet" }], set: (v) => set((t) => (t.kind = v as DeviceType["kind"])), why: "Cables go back to an outstation, or to a riser where the outstation is on another sheet." },
      { key: "colour", cat: "Type", label: "Colour", kind: "colour", value: t.colour, set: (v) => set((t) => (t.colour = v)) },
      { key: "count", cat: "Type", label: "Adopted", kind: "read", value: String(n) },
      { key: "note", cat: "Type", label: "Note", kind: "area", value: t.note, set: (v) => set((t) => (t.note = v)), why: "It goes beside the line in the bid." },
    ];
    if (t.kind !== "riser" && e.tab === "takeoff") {
      const cat = "Find on the drawing";
      rows.push(
        { key: "pattern", cat, label: "Tags like", kind: "text", hint: "VAV-*", value: t.pattern, set: (v) => set((t) => (t.pattern = v)), why: "* is anything and # a number. Several go with commas." },
        { key: "examples", cat, kind: "held", body: examples },
      );
      if (t.examples.length)
        rows.push(
          { key: "strict", cat, label: "At least alike", kind: "number", unit: "%", hint: "Worked out", value: t.strictness === undefined ? undefined : Math.round(t.strictness * 100), set: (v) => { set((t) => { if (v === undefined) delete t.strictness; else t.strictness = Math.min(0.98, Math.max(0.5, v / 100)); }); void e.find([e.sheetId]); }, why: "Lower finds more, and more that's wrong. Empty, it's worked out from the results.", from: t.strictness === undefined ? { elsewhere: "the results" } : { here: true, elsewhere: "what's worked out from the results", reset: () => { set((t) => delete t.strictness); void e.find([e.sheetId]); } } },
          { key: "size", cat, label: "Any size", kind: "tick", value: !!t.anySize, set: (v) => set((t) => (t.anySize = v)), why: "Looks for it larger and smaller too, which is slower." },
          { key: "angle", cat, label: "Any angle", kind: "tick", value: !!t.anyAngle, set: (v) => set((t) => (t.anyAngle = v)), why: "Looks for it at slants too, which is slower. Quarter turns and mirrors are always looked for." },
        );
      rows.push({ key: "find", cat, kind: "acts", acts: [{ label: "Find on this sheet", primary: true, off: !can, run: () => void e.find([e.sheetId]) }, ...(p.sheets.length > 1 ? [{ label: "On every sheet", off: !can, run: () => void e.find(p.sheets.map((s) => s.id)) }] : [])] });
    }
    if (e.tab === "takeoff") {
      const cat = "Add what isn't drawn";
      rows.push({ key: "place", cat, kind: "acts", acts: [{ label: "Place by hand", on: e.tool === "place", run: () => (e.tool = e.tool === "place" ? "select" : "place") }] });
      if (others.length && t.kind === "device") {
        rows.push({ key: "host", cat, label: "One beside every", kind: "select", value: host, options: [{ v: "", label: "Pick a type" }, ...others.map((o) => ({ v: o.id, label: o.name || o.code }))], set: (v) => (host = v), why: "A sensor to every VAV, say: each is tagged after the one it's beside." });
        if (host) rows.push({ key: "beside", cat, kind: "acts", acts: [{ label: "Add them", run: () => { const n = e.addBeside(t.id, host); say(n ? `${n} added, tagged after their ${p.types.find((x) => x.id === host)?.code}` : "Each has one already, or none is adopted yet", n ? "good" : "plain"); host = ""; } }] });
      }
    }
    if (t.kind === "device") {
      const cat = "Points";
      rows.push(
        { key: "system", cat, label: "System", kind: "text", hint: "Ventilation", value: t.system, set: (v) => set((t) => (t.system = v)) },
        { key: "protocol", cat, label: "Protocol", kind: "text", value: t.protocol, list: ["BACnet MS/TP", "BACnet/IP", "Modbus RTU", "Modbus TCP", "KNX", "M-Bus", "DALI", "LonWorks"], set: (v) => set((t) => (t.protocol = v)), why: "For its points read over the network." },
        { key: "points", cat, label: "Points each", kind: "read", value: String(t.points.length) },
      );
      if (!t.points.length) rows.push({ key: "preset", cat, label: "Start from", kind: "select", value: "", options: [{ v: "", label: "Usual points for…" }, ...presetsFor(t.code).map((x) => ({ v: String(x.i), label: x.name }))], set: (v) => { if (!v) return; const from = presetsFor(t.code).find((x) => x.i === Number(v)); set((t) => { t.points = presetPoints(Number(v)); t.protocol ||= from?.protocol ?? ""; }); } });
      if (e.tab !== "points") rows.push({ key: "topoints", cat, kind: "acts", acts: [{ label: "Edit its points…", run: () => (e.tab = "points") }] });
      t.cables.forEach((c, i) => {
        const cat = `Cable ${i + 1}`;
        const at = (f: (c: DeviceType["cables"][number]) => void) => set((t) => f(t.cables.find((x) => x.id === c.id)!));
        rows.push(
          { key: `${c.id}-cable`, cat, label: "Cable", kind: "select", value: c.cableId, options: cableOptions, ...anyCable, set: (v) => e.edit((p) => {
            const rule = p.types.find((x) => x.id === t.id)!.cables.find((x) => x.id === c.id)!;
            rule.cableId = cableFrom(p, v);
            // A bus cable run on its own to each is never what's meant: as RS-485 is wired, a chain with its end back home.
            if (rule.to === "panel" && p.cables.find((x) => x.id === rule.cableId)?.busMax) runAs(rule, "home");
          }) },
          { key: `${c.id}-to`, cat, label: "Runs as", kind: "select", value: c.to === "nearest" ? `n:${c.targetTypeId}` : c.to === "bus" && c.home ? "home" : c.to, options: [{ v: "panel", label: "Separate runs" }, { v: "bus", label: "Daisy chain" }, { v: "home", label: "Daisy chain, back to the outstation" }, { v: "ring", label: "Ring" }, { v: "shared", label: "Shared radials" }, ...others.map((o) => ({ v: `n:${o.id}`, label: `To the nearest ${o.name || o.code}` }))], set: (v) => at((c) => runAs(c, v)), why: "Separate runs, chains and rings all start at the outstation. A chain goes in and out of each device and ends at the last, or comes back to the outstation for its termination there, as RS-485 is wired; a ring comes back. A shared radial runs to the first of a pair, say, with a link on to the next, each on cores of its own." },
          ...(c.to === "shared" ? sharedRows(c, cat, at, (v) => e.edit((p) => link(p, p.types.find((x) => x.id === t.id)!.cables.find((x) => x.id === c.id)!, v))) : []),
          ...(c.to === "bus" || c.to === "ring" ? [{ key: `${c.id}-loops`, cat, label: c.to === "ring" ? "Rings" : "Chains", kind: "number", unit: "at each outstation", min: 1, value: c.loops ?? 1, set: (v) => at((c) => { if (v && v > 1) c.loops = Math.round(v); else delete c.loops; }), why: "Its devices are shared between them, near ones together. Where areas are drawn on a sheet, each area has its own instead, so the split is yours. To choose what's on one by hand, pick devices on the drawing and ring them." } satisfies PropRow] : []),
          ...(c.to === "bus" || c.to === "ring" || c.to === "shared" ? madeRows(c, cat) : []),
          { key: `${c.id}-by`, cat, label: "By", kind: "choices", value: c.direct ? "direct" : "tray", options: [{ v: "tray", label: "Containment", title: "Along the containment, where it's drawn" }, { v: "direct", label: "Straight", title: "Straight across, square to the building" }], set: (v) => at((c) => { if (v === "direct") c.direct = true; else delete c.direct; }), why: "Along the containment, a cable takes the shortest way on to it, along it and off by the outstation." },
          { key: `${c.id}-allow`, cat, label: "Allowance", kind: "number", unit: c.to !== "panel" && c.to !== "nearest" ? "m each length" : "m each", value: c.allowance, set: (v) => at((c) => (c.allowance = v ?? 0)), why: "Added to every run for drops, rises and tails; on a chain, a ring or a shared radial, to each length between two devices." },
          { key: `${c.id}-qty`, cat, label: "Side by side", kind: "number", unit: "cables", min: 1, value: c.qty, set: (v) => at((c) => (c.qty = Math.max(1, Math.round(v ?? 1)))) },
          { key: `${c.id}-del`, cat, kind: "acts", acts: [{ label: "Take off", danger: true, run: () => set((t) => (t.cables = t.cables.filter((x) => x.id !== c.id))) }] },
        );
      });
      if (!t.cables.length) rows.push({ key: "nocable", cat: "Cable", kind: "note", tone: "plain", value: "No cable runs from it, so it isn't measured." });
      catActs[t.cables.length ? `Cable ${t.cables.length}` : "Cable"] = { label: "+ Cable", title: "Another cable from each of them", run: () => set((t) => t.cables.push({ id: newId(), cableId: p.cables[0]!.id, to: "panel", allowance: 3, qty: 1 })), off: !p.cables.length };
    }
    if (t.kind !== "riser") rows.push(...priceRows("Price", t, "each", (k, v) => set((t) => put(t, k, v))));
    if (t.kind !== "riser" && n > 1) catActs["Type"] = { label: "Renumber…", title: `Number its ${n} in the order they read, to a pattern, seeing every change first`, run: () => (e.renumbering = []) };
    rows.push({ key: "del", cat: "Type", kind: "acts", acts: deleting === t.id ? [{ label: `Delete it and its ${p.items.filter((i) => i.typeId === t.id).length} items`, danger: true, run: () => e.removeType(t.id) }, { label: "Keep", run: () => (deleting = "") }] : [{ label: "Delete type", danger: true, run: () => (deleting = t.id) }] });
    return rows;
  }

  function sheetRows(): PropRow[] {
    const s = e.sheet!;
    const areas = s.areas ?? [];
    const acat = "Areas, to split the cabling";
    catActs[acat] = { label: e.tool === "area" ? "Drawing one…" : "+ Area", title: "Draw a box round a part of the sheet, North say: the devices in it get rings and chains of their own", run: () => { if (e.tab !== "runs") e.tab = "takeoff"; e.tool = e.tool === "area" ? "select" : "area"; } };
    catActs["Left out of the search"] = { label: e.tool === "exclude" ? "Drawing a box…" : "+ Leave out", title: "Draw a box round what the search should leave out", run: () => { e.tab = "takeoff"; e.tool = e.tool === "exclude" ? "select" : "exclude"; } };
    const set = (f: (x: typeof s) => void) => e.editSheet(s.id, f);
    const stated = Number(/1:(\d+)/.exec(s.statedScale ?? "")?.[1]) || undefined;
    // Measured on this PDF against what the title block says: far apart, one of them is wrong.
    const off = s.scale?.source === "measured" && stated ? s.scale.mmPerPt / ((stated * 25.4) / 72) - 1 : 0;
    const f = p.files.find((f) => f.id === s.fileId);
    return [
      { key: "number", cat: "Sheet", label: "Number", kind: "text", value: s.number, set: (v) => set((s) => (s.number = v)) },
      { key: "title", cat: "Sheet", label: "Title", kind: "text", value: s.title, set: (v) => set((s) => (s.title = v)) },
      { key: "rev", cat: "Sheet", label: "Revision", kind: "text", value: s.rev, set: (v) => set((s) => (s.rev = v)) },
      { key: "file", cat: "Sheet", label: "PDF", kind: "read", value: `${f?.name ?? ""}${(f?.pages ?? 1) > 1 ? `, page ${s.page}` : ""}` },
      { key: "size", cat: "Sheet", label: "Page", kind: "read", value: `${Math.round((s.w * 25.4) / 72)} × ${Math.round((s.h * 25.4) / 72)} mm` },
      s.scale?.source === "measured" ? { key: "snote", cat: "Scale", kind: "note", tone: "good", value: `Measured: ${((s.scale.mm ?? 0) / 1000).toLocaleString("en-GB")} m on the drawing, so 1:${ratioOf(s.scale.mmPerPt)} on this PDF.` }
        : s.scale ? { key: "snote", cat: "Scale", kind: "note", tone: "warn", value: `Using 1:${s.scale.ratio} as stated. Measure a known dimension to check it.` }
        : { key: "snote", cat: "Scale", kind: "note", tone: "warn", value: "Not set, so nothing on this sheet can be measured." },
      ...(Math.abs(off) > 0.03 ? [{ key: "soff", cat: "Scale", kind: "note", tone: "warn", value: `The title block says ${s.statedScale}, which is ${Math.abs(off * 100).toFixed(0)}% ${off > 0 ? "smaller" : "larger"}. Measure a second dimension to be sure.` } satisfies PropRow] : []),
      ...(short(s) ? [{ key: "sshort", cat: "Scale", kind: "note", tone: "warn", value: short(s) } satisfies PropRow] : []),
      { key: "ratio", cat: "Scale", label: "Scale is 1 to", kind: "number", min: 1, value: s.scale ? Number(ratioOf(s.scale.mmPerPt)) : undefined, hint: "Not set", set: (v) => set((s) => { if (v) s.scale = { mmPerPt: (v * 25.4) / 72, source: "stated", ratio: v }; else delete s.scale; }), why: "Type it where you know it, or measure a dimension. A PDF that's been resized isn't at the scale its title block says." },
      { key: "stated", cat: "Scale", label: "Title block says", kind: "read", value: s.statedScale ?? "Nothing" },
      { key: "sacts", cat: "Scale", kind: "acts", acts: [
        { label: "Measure a known dimension", primary: s.scale?.source !== "measured", on: e.tool === "scale", run: () => { if (e.tab !== "runs") e.tab = "takeoff"; e.tool = "scale"; } },
        ...(stated && s.scale?.ratio !== stated ? [{ label: `Use 1:${stated}`, run: () => set((s) => (s.scale = { mmPerPt: (stated * 25.4) / 72, source: "stated" as const, ratio: stated })) }] : []),
        ...(s.scale ? [{ label: "Clear", run: () => set((s) => delete s.scale) }] : []),
      ] },
      { key: "areas", cat: acat, kind: "note", tone: "plain", value: areas.length ? "Each area's devices have rings and chains of their own, more only where a cable takes no more on one. Boxes with the same name are one area." : "None yet. Draw one round each part, such as North and South, and the devices in each get rings and chains of their own." },
      ...areas.map((a, i): PropRow => {
        const n = p.items.filter((x) => x.sheetId === s.id && x.status === "adopted" && p.types.find((t) => t.id === x.typeId)?.kind === "device" && within(a.box, x)).length;
        return {
          key: `area-${a.id}`, cat: acat, label: `Area ${i + 1}`, kind: "text", value: a.name, list: [...new Set(areas.map((x) => x.name))].filter((x) => x !== a.name), info: `${n} ${n === 1 ? "device" : "devices"} in it`,
          set: (v) => v && set((s) => (s.areas!.find((x) => x.id === a.id)!.name = v)),
          after: { label: "Remove", danger: true, run: () => set((s) => (s.areas = s.areas!.filter((x) => x.id !== a.id))) },
          why: "Named as the site names it. Give two boxes the same name to make one area of a part that isn't square.",
        };
      }),
      { key: "out", cat: "Left out of the search", kind: "note", tone: "plain", value: "The title block and legend, so their symbols aren't counted." },
      ...s.exclude.map((z, i): PropRow => ({ key: `z${i}`, cat: "Left out of the search", kind: "acts", acts: [{ label: `Remove box ${i + 1}, ${Math.round((z.w / s.w) * 100)}% × ${Math.round((z.h / s.h) * 100)}%`, run: () => set((s) => s.exclude.splice(i, 1)) }] })),
    ];
  }

  function estimateRows(): PropRow[] {
    const x = est!;
    const r = p.rates;
    const pct = (k: "wastePct" | "overheadPct" | "markupPct" | "contingencyPct" | "discountPct" | "vatPct", label: string, why: string): PropRow => ({ key: k, cat: "Rates", label, kind: "number", unit: "%", value: r[k], set: (v) => e.edit((p) => (p.rates[k] = v ?? 0)), why });
    const read = (key: string, label: string, v: number, strong = false): PropRow => ({ key, cat: "Summary", label, kind: "read", value: `£${money(v)}`, strong });
    const rows: PropRow[] = [];
    if (line) {
      const cat = `${line.ref} ${line.description}`;
      for (const s of bySheet(p, line)) rows.push({ key: `sh-${s.sheetId}`, cat, label: s.name, kind: "read", value: `${s.qty.toLocaleString("en-GB", { maximumFractionDigits: 1 })} ${line.unit}` });
      if (line.cost !== undefined) rows.push({ key: "each", cat, label: "Cost of one", kind: "read", value: `£${money(line.cost)}` }, { key: "sell", cat, label: "Price of one", kind: "read", strong: true, value: `£${money(line.sell)}` });
    }
    rows.push(
      { key: "labour", cat: "Rates", label: "Labour", kind: "number", unit: "£ an hour", value: r.labour, set: (v) => e.edit((p) => { if (v === undefined) delete p.rates.labour; else p.rates.labour = v; }), why: "What every line's hours are priced at." },
      pct("wastePct", "Wastage", "On cable and containment, where a line hasn't its own."),
      pct("overheadPct", "Overheads", "On cost."),
      pct("contingencyPct", "Contingency", "On cost and overheads."),
      pct("markupPct", "Profit", "On all of that, where a line hasn't its own."),
      pct("discountPct", "Discount", "Off the total, shown as a line of its own."),
      pct("vatPct", "VAT", "Only shown here: bids are priced excluding VAT."),
      { key: "hours", cat: "Summary", label: "Labour hours", kind: "read", value: x.hours.toLocaleString("en-GB", { maximumFractionDigits: 1 }) },
      read("supply", "Material", x.supply), read("lab", "Labour", x.labour), read("plant", "Plant", x.plant), read("sub", "Subcontract", x.sub),
      read("cost", "Cost", x.cost, true),
      read("oh", "Overheads", x.overheads), read("risk", "Contingency", x.contingency), read("profit", "Profit", x.profit),
      ...(x.discount ? [read("disc", "Discount", -x.discount)] : []),
      read("total", "Total, excluding VAT", x.sell, true),
      read("vat", "VAT", x.vat), read("inc", "Including VAT", x.sell + x.vat),
      { key: "margin", cat: "Summary", label: "Margin", kind: "read", value: x.sell ? `${x.marginPct.toFixed(1)}% of the price` : "", why: "How much of the price isn't cost, after any discount." },
      { key: "price", cat: "Quoted", label: "Price to quote", kind: "number", unit: "£", hint: x.unpriced.length ? "Not all priced" : money(x.sell), value: p.bid.price, set: (v) => e.edit((p) => { if (v === undefined) delete p.bid.price; else p.bid.price = v; }), why: "The client quotation's price. Empty, it's the total above once every line is priced." },
      ...(p.bid.price ? [{ key: "qm", cat: "Quoted", label: "Margin at that", kind: "read", value: `${(((p.bid.price - x.cost) / p.bid.price) * 100).toFixed(1)}%` } satisfies PropRow] : []),
    );
    return rows;
  }

  /** The rows of what's picked, with their categories' own buttons. */
  const view = $derived.by(() => {
    catActs = {};
    const v = build();
    return { ...v, actions: catActs };
  });
  function build(): { of: Of; colour?: string; rows: PropRow[] } {
    if (what === "items") {
      // Several picked: a list at the top steps to one of them, as Ferrule's does.
      const of: Of = items.length === 1 ? items[0]!.tag || "Not tagged" : { value: "", options: [{ v: "", label: `${items.length} items` }, ...[...items].sort(byTag).map((i) => ({ v: i.id, label: i.tag || "Not tagged" }))], step: (v) => v && e.pick({ items: [v] }) };
      return { of, colour: p.types.find((t) => t.id === items[0]!.typeId)?.colour, rows: itemRows() };
    }
    if (what === "run") return { of: run!.freeId ? "Drawn run" : run!.loop ? `${run!.loop}: ${run!.from} to ${run!.to}` : `${run!.from} to ${run!.to}`, colour: p.cables.find((c) => c.id === run!.cableId)?.colour, rows: runRows() };
    if (what === "route") return { of: route!.name || "Containment", colour: p.containment.find((c) => c.id === route!.kindId)?.colour, rows: routeRows() };
    if (what === "type") return { of: e.type!.name || e.type!.code, colour: e.type!.colour, rows: typeRows() };
    if (what === "sheet") return { of: sheetName(e.sheet!), rows: sheetRows() };
    if (what === "estimate") return { of: "Whole project", rows: estimateRows() };
    return { of: p.name, rows: projectRows() };
  }
  const NAMES = { items: "Item", run: "Run", route: "Containment", type: "Type", sheet: "Sheet", estimate: "Estimate", project: "Project" };
  const pic = (x: DeviceType["examples"][number]) => {
    const s = p.sheets.find((s) => s.id === x.sheetId);
    return s ? picture(e.id, s, x.box, 220) : Promise.reject(new Error("Gone"));
  };
</script>

{#snippet examples()}
  {@const t = e.type!}
  <div class="examples">
    {#each t.examples as x, i (x.sheetId + x.box.x + x.box.y)}
      <div class="ex">
        {#await pic(x) then src}<img {src} alt="Example {i + 1}" />{:catch}<span class="muted">?</span>{/await}
        <button class="small" aria-label="Remove example {i + 1}" onclick={() => e.editType(t.id, (t) => t.examples.splice(i, 1))}>✕</button>
      </div>
    {/each}
    <button class="small" class:on={e.tool === "example"} onclick={() => (e.tool = e.tool === "example" ? "select" : "example")}>+ Example symbol</button>
  </div>
  <p class="muted">{t.examples.length ? "Found by shape, with or without a tag, turned and mirrored too." : "Draw a tight box round one symbol, without its tag, to find every shape like it."}</p>
{/snippet}

<FloatBox title="Properties: {NAMES[what]}" store="properties" {top} width={310} {onclose}>
  {#key `${what}:${e.sheetId}:${e.typeId}:${e.picked.join()}:${e.runKey}:${e.routeId}`}<PropGrid rows={view.rows} of={view.of} colour={view.colour} actions={view.actions} store="p" />{/key}
</FloatBox>

<style>
  .examples { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 5px; }
  .ex { position: relative; border: 1px solid var(--line); border-radius: 4px; background: #fff; padding: 3px; }
  .ex img { display: block; max-width: 92px; max-height: 54px; }
  .ex button { position: absolute; right: -6px; top: -6px; padding: 0 4px; font-size: 10px; border-radius: 50%; }
  p { margin: 0; }
</style>
