// Reads files out of a .3mf, which is a zip. Reading only, with limits, because models come from strangers.
import zlib from "node:zlib";

const MAX = 1024 * 1024 * 1024;

/** Map of name → function returning the file's bytes. */
export function readZip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("This isn't a readable .3mf file.");
  const files = new Map(), big = (o) => Number(buf.readBigUInt64LE(o)); let count = buf.readUInt16LE(end + 10), p = buf.readUInt32LE(end + 16);
  // zip64, which the 3MF consortium's own writer (and so build123d) uses even for small files
  if (end >= 20 && buf.readUInt32LE(end - 20) === 0x07064b50) { const e = big(end - 12); if (buf.readUInt32LE(e) !== 0x06064b50) throw new Error("This .3mf file is damaged."); count = big(e + 32); p = big(e + 48); }
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("This .3mf file is damaged.");
    const method = buf.readUInt16LE(p + 10), n = buf.readUInt16LE(p + 28); let packed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24), at = buf.readUInt32LE(p + 42);
    for (let x = p + 46 + n, stop = x + buf.readUInt16LE(p + 30); x + 4 <= stop; x += 4 + buf.readUInt16LE(x + 2)) if (buf.readUInt16LE(x) === 1) {
      let o = x + 4; if (size === 0xffffffff) { size = big(o); o += 8; } if (packed === 0xffffffff) { packed = big(o); o += 8; } if (at === 0xffffffff) at = big(o);
    }
    const name = buf.toString("utf8", p + 46, p + 46 + n).replace(/\\/g, "/").replace(/^\/+/, "");
    if (files.has(name)) throw new Error(`This .3mf holds two files called ${name}, so what would print is unclear.`);
    files.set(name, () => {
      if (size > MAX) throw new Error(`${name} inside this file is too large to read.`);
      const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(from, from + packed);
      if (method === 0) return raw;
      if (method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
      throw new Error(`${name} is packed in a way that isn't supported.`);
    });
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}
