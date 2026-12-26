/**
 * Put Riser's icon and details on the Windows exe, on any system: Bun sets them only when it builds on Windows.
 *
 * Bun keeps the program itself in a section after the resources, which resource editors won't touch. So the resources are
 * rebuilt on a copy without that section and written back over the old ones, in the room they already have: nothing else
 * in the file moves or changes.
 */
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";

const LANG = 1033;
const UNICODE = 1200;

export async function dress(exe: string, ico: string, version: string): Promise<void> {
  const file = new Uint8Array(await Bun.file(exe).arrayBuffer());
  const view = new DataView(file.buffer);
  const pe = view.getUint32(0x3c, true);
  const sections = view.getUint16(pe + 6, true);
  const table = pe + 24 + view.getUint16(pe + 20, true);
  const nameOf = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 8)).replace(/\0+$/, "");
  if (nameOf(file, table + (sections - 1) * 40) !== ".bun") throw new Error("This Bun lays its exe out another way: the icon isn't set");

  const copy = file.slice();
  new DataView(copy.buffer).setUint16(pe + 6, sections - 1, true);
  const nt = NtExecutable.from(copy.buffer, { ignoreCert: true });
  const res = NtExecutableResource.from(nt);
  for (const g of Resource.IconGroupEntry.fromEntries(res.entries)) res.removeResourceEntry(14, g.id);
  for (const e of res.entries.filter((e) => e.type === 3)) res.removeResourceEntry(3, e.id, e.lang);
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, LANG, Data.IconFile.from(await Bun.file(ico).arrayBuffer()).icons.map((i) => i.data));
  for (const e of res.entries.filter((e) => e.type === 16)) res.removeResourceEntry(16, e.id, e.lang);
  const v = Resource.VersionInfo.createEmpty();
  const [a = 1, b = 0, c = 0] = version.split(".").map(Number);
  v.setFileVersion(a, b, c, 0, LANG);
  v.setProductVersion(a, b, c, 0, LANG);
  v.setStringValues({ lang: LANG, codepage: UNICODE }, { FileDescription: "Riser", ProductName: "Riser", OriginalFilename: "riser.exe", FileVersion: version, ProductVersion: version });
  v.outputToResourceEntries(res.entries);
  res.outputResource(nt, true);

  const at = [...Array(sections - 1).keys()].map((i) => table + i * 40).find((h) => nameOf(file, h) === ".rsrc")!;
  const [size, start] = [view.getUint32(at + 16, true), view.getUint32(at + 20, true)];
  const fresh = nt.getAllSections().find((s) => s.info.name === ".rsrc")!;
  const data = new Uint8Array(fresh.data!);
  if (data.length > size || fresh.info.virtualAddress !== view.getUint32(at + 12, true)) throw new Error("The icon doesn't fit where the exe keeps it");
  file.fill(0, start, start + size);
  file.set(data, start);
  await Bun.write(exe, file);
}
