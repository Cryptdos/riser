/**
 * Zip files, as much of them as a project kept as one file needs (`.riser`): written stored, since PDFs are packed
 * already, and read stored or deflated, so one zipped again by Windows opens too.
 */
import { inflateRawSync } from "node:zlib";
import { RiserError } from "../core/model";

export interface Entry {
  name: string;
  data: Uint8Array;
}

const crc = (d: Uint8Array) => Bun.hash.crc32(d) >>> 0;
/** MS-DOS's date and time, which is what a zip keeps. */
function dos(d: Date): { time: number; date: number } {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

export function zip(entries: Entry[], when = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const { time, date } = dos(when);
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const c = crc(e.data);
    const local = new Uint8Array(30 + name.length);
    const v = new DataView(local.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true); // names in UTF-8
    v.setUint16(10, time, true);
    v.setUint16(12, date, true);
    v.setUint32(14, c, true);
    v.setUint32(18, e.data.length, true);
    v.setUint32(22, e.data.length, true);
    v.setUint16(26, name.length, true);
    local.set(name, 30);
    const head = new Uint8Array(46 + name.length);
    const w = new DataView(head.buffer);
    w.setUint32(0, 0x02014b50, true);
    w.setUint16(4, 20, true);
    w.setUint16(6, 20, true);
    w.setUint16(8, 0x0800, true);
    w.setUint16(12, time, true);
    w.setUint16(14, date, true);
    w.setUint32(16, c, true);
    w.setUint32(20, e.data.length, true);
    w.setUint32(24, e.data.length, true);
    w.setUint16(28, name.length, true);
    w.setUint32(42, offset, true);
    head.set(name, 46);
    parts.push(local, e.data);
    central.push(head);
    offset += local.length + e.data.length;
    if (offset > 0xffffffff) throw new RiserError("This project is too big for one file: copy its folder instead", 413);
  }
  const size = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const x = new DataView(end.buffer);
  x.setUint32(0, 0x06054b50, true);
  x.setUint16(8, entries.length, true);
  x.setUint16(10, entries.length, true);
  x.setUint32(12, size, true);
  x.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const p of [...parts, ...central, end]) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** What's in a zip, checked as it's read: never more than `most` bytes in all. */
export function unzip(bytes: Uint8Array, most = 2 ** 31): Entry[] {
  const bad = (why = "it's damaged") => new RiserError(`That isn't a file Riser can open: ${why}`, 422);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw bad("it isn't a zip");
  const n = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  let total = 0;
  const out: Entry[] = [];
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw bad();
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const sum = v.getUint32(p + 16, true);
    const packed = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const [nl, xl, cl] = [v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true)];
    const off = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (flags & 1) throw bad("it's locked with a password");
    if (name.endsWith("/")) continue;
    if ((total += size) > most) throw bad("it's too big");
    if (off + 30 > bytes.length || v.getUint32(off, true) !== 0x04034b50) throw bad();
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const raw = bytes.subarray(start, start + packed);
    if (raw.length !== packed) throw bad();
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) {
      try {
        data = new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }));
      } catch {
        throw bad();
      }
    } else throw bad("it's packed in a way Riser doesn't read");
    if (data.length !== size || crc(data) !== sum) throw bad();
    out.push({ name, data });
  }
  return out;
}
