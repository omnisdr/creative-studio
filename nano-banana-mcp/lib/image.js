// Dependency-free image inspection: format sniffing, dimensions, and real alpha
// measurement. Used to validate mask edits before spending an API call and to
// verify that "transparent" outputs actually contain transparent pixels.
import * as zlib from "node:zlib";

export function sniffMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "image/jpeg";
  if (buffer.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buffer.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (buffer.toString("ascii", 4, 8) === "ftyp") { const b = buffer.toString("ascii", 8, 12); if (/^(?:hei[cxms]|hev[cx]|mif1|msf1)$/.test(b)) return "image/heic"; if (/^avi[fs]$/.test(b)) return "image/avif"; }
  const head = buffer.toString("utf8", 0, Math.min(buffer.length, 512)).trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

/** Width/height for PNG and JPEG (the formats masks and bases arrive in). */
export function imageDimensions(buffer) {
  const mime = sniffMime(buffer);
  if (mime === "image/png") {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), mime };
  }
  if (mime === "image/jpeg") {
    let i = 2;
    while (i + 9 < buffer.length) {
      if (buffer[i] !== 0xff) { i++; continue; }
      const marker = buffer[i + 1];
      // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC) carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7), mime };
      }
      i += 2 + buffer.readUInt16BE(i + 2);
    }
  }
  return null;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 }; // gray, RGB, gray+alpha, RGBA

/** Decode a non-interlaced 8-bit PNG to raw pixels. Returns null for unsupported variants. */
export function decodePng(buffer) {
  if (sniffMime(buffer) !== "image/png") return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  const channels = CHANNELS[colorType];
  if (!channels || bitDepth !== 8 || buffer[28] !== 0) return null;
  const idat = [];
  for (let off = 8; off + 8 <= buffer.length; ) {
    const len = buffer.readUInt32BE(off);
    const type = buffer.toString("ascii", off + 4, off + 8);
    if (type === "IDAT") idat.push(buffer.subarray(off + 8, off + 8 + len));
    if (type === "IEND") break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const base = y * (stride + 1);
    const filter = raw[base];
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[base + 1 + x];
      const a = x >= channels ? data[row + x - channels] : 0;
      const b = y > 0 ? data[row - stride + x] : 0;
      const c = x >= channels && y > 0 ? data[row - stride + x - channels] : 0;
      data[row + x] = (filter === 0 ? v : filter === 1 ? v + a : filter === 2 ? v + b
        : filter === 3 ? v + ((a + b) >> 1) : v + paeth(a, b, c)) & 0xff;
    }
  }
  return { width, height, channels, colorType, data };
}

function crc32(buf) {
  return zlib.crc32 ? zlib.crc32(buf) >>> 0 : (() => {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
      c = (crc ^ buf[n]) & 0xff;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
  })();
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** Encode raw 8-bit pixels (channels 1 = gray, 3 = RGB, 4 = RGBA) as a PNG. */
export function encodePng(width, height, channels, data) {
  const colorType = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Binary edit mask (white = edit, black = keep) at an exact pixel size.
 * Each region is { x, y, width, height } in pixels, or in 0–1 fractions when all values <= 1.
 */
export function makeRectMask(width, height, regions) {
  const data = new Uint8Array(width * height);
  for (const r of regions) {
    const frac = [r.x, r.y, r.width, r.height].every((v) => v <= 1);
    const x0 = Math.max(0, Math.round(frac ? r.x * width : r.x));
    const y0 = Math.max(0, Math.round(frac ? r.y * height : r.y));
    const x1 = Math.min(width, x0 + Math.round(frac ? r.width * width : r.width));
    const y1 = Math.min(height, y0 + Math.round(frac ? r.height * height : r.height));
    for (let y = y0; y < y1; y++) data.fill(255, y * width + x0, y * width + x1);
  }
  return encodePng(width, height, 1, data);
}

/**
 * Real alpha statistics. Returns { hasAlphaChannel, minAlpha, maxAlpha, transparentPct }
 * where transparentPct counts pixels with alpha < 16 (visually empty).
 * An RGBA file whose minAlpha is 255 is NOT transparent.
 */
export function pngAlphaStats(buffer) {
  if (sniffMime(buffer) !== "image/png") return null;
  const colorType = buffer[25];
  if (colorType !== 6 && colorType !== 4) return { hasAlphaChannel: false, colorType };
  const img = decodePng(buffer);
  if (!img) return { hasAlphaChannel: true, colorType, note: "unsupported bit depth/interlace; not measured" };
  let minAlpha = 255, maxAlpha = 0, empty = 0, solid = 0;
  for (let i = img.channels - 1; i < img.data.length; i += img.channels) {
    const al = img.data[i];
    if (al < minAlpha) minAlpha = al;
    if (al > maxAlpha) maxAlpha = al;
    if (al < 16) empty++;
    else if (al >= 240) solid++;
  }
  return {
    hasAlphaChannel: true,
    minAlpha,
    maxAlpha,
    transparentPct: Number(((empty / (img.width * img.height)) * 100).toFixed(1)),
    // Share of pixels that are solid content. A layer with maxAlpha < 240 is a
    // shadow/glow/refraction pass, not an object.
    opaquePct: Number(((solid / (img.width * img.height)) * 100).toFixed(1)),
  };
}
