// Zero-dependency pure-Node pixel QA & RGBA layer hygiene engine (built on ./png.mjs).
// Exports: cleanRgba, inspectAlpha, detectSolidBorder, compositeLayers, checkPixelContrast.

import { decodePng, encodePng } from "./png.mjs";

const LIN_LUT = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const SUPPORTED_RATIOS = {
  "1:1": 1, "2:3": 2 / 3, "3:2": 3 / 2, "3:4": 3 / 4,
  "4:3": 4 / 3, "9:16": 9 / 16, "16:9": 16 / 9,
};

export function rgbLuma(r, g, b) {
  return 0.2126 * LIN_LUT[r & 255] + 0.7152 * LIN_LUT[g & 255] + 0.0722 * LIN_LUT[b & 255];
}

export function wcagRatio(l1, l2) {
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function toRgba(img) {
  const { width, height, channels, data } = img;
  if (channels === 4) return new Uint8Array(data);
  const out = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    const s = i * channels;
    if (channels === 3) { out[j] = data[s]; out[j + 1] = data[s + 1]; out[j + 2] = data[s + 2]; out[j + 3] = 255; }
    else if (channels === 2) { out[j] = out[j + 1] = out[j + 2] = data[s]; out[j + 3] = data[s + 1]; }
    else { out[j] = out[j + 1] = out[j + 2] = data[s]; out[j + 3] = 255; }
  }
  return out;
}

// 2D integral image for O(1) box sum over radius R (25x25 when R=12).
function boxSum2d(mask, w, h, r) {
  const stride = w + 1;
  const sat = new Int32Array((h + 1) * stride);
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += mask[y * w + x];
      sat[(y + 1) * stride + (x + 1)] = sat[y * stride + (x + 1)] + row;
    }
  }
  const out = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r) + 1;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r) + 1;
      out[y * w + x] = sat[y1 * stride + x1] - sat[y0 * stride + x1] - sat[y1 * stride + x0] + sat[y0 * stride + x0];
    }
  }
  return out;
}

/**
 * Despeckle stray alpha halos using a 25x25 integral image and fill transparent RGB with bleedRgb.
 */
export function cleanRgba(pngBuf, { bleedRgb = [8, 22, 32], windowRadius = 12, minNeighbors = 80 } = {}) {
  const img = decodePng(pngBuf);
  if (!img) throw new Error("cleanRgba: unsupported or invalid PNG");
  const { width: w, height: h } = img;
  const rgba = toRgba(img);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = rgba[i * 4 + 3] > 10 ? 1 : 0;
  const neighbors = boxSum2d(mask, w, h, windowRadius);
  let removed = 0;
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    if (rgba[j + 3] > 0 && neighbors[i] < minNeighbors) { rgba[j + 3] = 0; removed++; }
    if (rgba[j + 3] === 0) { rgba[j] = bleedRgb[0]; rgba[j + 1] = bleedRgb[1]; rgba[j + 2] = bleedRgb[2]; }
  }
  return { buffer: encodePng(w, h, 4, rgba), width: w, height: h, removedSpecks: removed };
}

/**
 * Inspect RGBA alpha distribution, visible/solid spans, and 4px border anchors (floating-island check).
 */
export function inspectAlpha(pngBuf) {
  const img = decodePng(pngBuf);
  if (!img) throw new Error("inspectAlpha: unsupported or invalid PNG");
  const { width: w, height: h, channels, data } = img;
  const hasAlpha = channels === 2 || channels === 4;
  if (!hasAlpha) {
    return { width: w, height: h, hasAlpha: false, zeroPct: 0, transparentPct: 0, semiPct: 0, anchored: ["left", "right", "top", "bottom"], floatingIsland: false };
  }
  const n = w * h;
  let zeros = 0, trans = 0, semi = 0;
  let bL = 0, bR = 0, bT = 0, bB = 0;
  const edge = Math.min(4, w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * channels + (channels - 1)];
      if (a === 0) zeros++;
      if (a < 16) trans++;
      else if (a < 255) semi++;
      if (a > 200) {
        if (x < edge) bL++;
        if (x >= w - edge) bR++;
        if (y < edge) bT++;
        if (y >= h - edge) bB++;
      }
    }
  }
  const ratios = { left: bL / (h * edge), right: bR / (h * edge), top: bT / (w * edge), bottom: bB / (w * edge) };
  const anchored = Object.entries(ratios).filter(([, v]) => v > 0.06).map(([k]) => k);
  const opaquePct = ((n - trans) / n) * 100;
  return {
    width: w, height: h, hasAlpha: true,
    zeroPct: +(zeros / n * 100).toFixed(2),
    transparentPct: +(trans / n * 100).toFixed(2),
    semiPct: +(semi / n * 100).toFixed(2),
    anchored,
    floatingIsland: anchored.length === 0 && opaquePct > 0.5,
  };
}

/**
 * Detect and crop solid outer border (4 inset corners ±14, 2px strips >= 94% within ±16, 2px shave).
 */
export function detectSolidBorder(pngBuf) {
  const img = decodePng(pngBuf);
  if (!img) throw new Error("detectSolidBorder: unsupported or invalid PNG");
  const { width: w, height: h } = img;
  const rgba = toRgba(img);
  const snapRatio = (cw, ch) => {
    const r = cw / ch;
    return Object.entries(SUPPORTED_RATIOS).reduce((best, cur) =>
      Math.abs(cur[1] - r) < Math.abs(best[1] - r) ? cur : best)[0];
  };
  if (w < 16 || h < 16) return { cropped: false, width: w, height: h, aspectRatio: snapRatio(w, h), buffer: pngBuf };
  const px = (x, y) => { const j = (y * w + x) * 4; return [rgba[j], rgba[j + 1], rgba[j + 2]]; };
  const corners = [px(3, 3), px(w - 4, 3), px(3, h - 4), px(w - 4, h - 4)];
  const maxCornerDiff = Math.max(...corners.flatMap((c) => c.map((v, k) => Math.abs(v - corners[0][k]))));
  if (maxCornerDiff > 14) return { cropped: false, width: w, height: h, aspectRatio: snapRatio(w, h), buffer: pngBuf };
  const bg = [0, 1, 2].map((k) => Math.round(corners.reduce((s, c) => s + c[k], 0) / 4));
  const match = (x, y) => { const j = (y * w + x) * 4; return Math.max(Math.abs(rgba[j] - bg[0]), Math.abs(rgba[j + 1] - bg[1]), Math.abs(rgba[j + 2] - bg[2])) <= 16; };
  let t = 0, b = 0, l = 0, r = 0;
  for (let y = 0; y < 2; y++) for (let x = 0; x < w; x++) { if (match(x, y)) t++; if (match(x, h - 1 - y)) b++; }
  for (let y = 0; y < h; y++) for (let x = 0; x < 2; x++) { if (match(x, y)) l++; if (match(w - 1 - x, y)) r++; }
  if (Math.min(t / (2 * w), b / (2 * w), l / (2 * h), r / (2 * h)) < 0.94) {
    return { cropped: false, width: w, height: h, aspectRatio: snapRatio(w, h), buffer: pngBuf };
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    if (Math.max(Math.abs(rgba[j] - bg[0]), Math.abs(rgba[j + 1] - bg[1]), Math.abs(rgba[j + 2] - bg[2])) > 18) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 <= x0 || y1 <= y0) return { cropped: false, width: w, height: h, aspectRatio: snapRatio(w, h), buffer: pngBuf };
  x0 = Math.max(0, x0 + 2); y0 = Math.max(0, y0 + 2);
  x1 = Math.min(w, x1 - 1); y1 = Math.min(h, y1 - 1);
  const cw = x1 - x0, ch = y1 - y0;
  const trimPct = Math.max(x0 / w, (w - x1) / w, y0 / h, (h - y1) / h);
  if (cw < w * 0.6 || ch < h * 0.6 || trimPct < 0.015) {
    return { cropped: false, width: w, height: h, aspectRatio: snapRatio(w, h), buffer: pngBuf };
  }
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(rgba.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1) * 4), y * cw * 4);
  return { cropped: true, width: cw, height: ch, box: { x0, y0, x1, y1 }, aspectRatio: snapRatio(cw, ch), buffer: encodePng(cw, ch, 4, out) };
}

/**
 * Porter-Duff over alpha-composite L1..LN + side-by-side checkerboard QA sheet (pure Node PNG).
 */
export function compositeLayers(layerPngBufs) {
  if (!layerPngBufs.length) throw new Error("compositeLayers: no layers supplied");
  const decoded = layerPngBufs.map((b) => {
    const d = decodePng(b);
    if (!d) throw new Error("compositeLayers: invalid PNG layer");
    return { width: d.width, height: d.height, rgba: toRgba(d) };
  });
  const { width: w, height: h } = decoded[0];
  const comp = new Uint8Array(decoded[0].rgba);
  for (let li = 1; li < decoded.length; li++) {
    const src = decoded[li];
    if (src.width !== w || src.height !== h) throw new Error(`compositeLayers: size mismatch on layer ${li}`);
    for (let i = 0; i < w * h * 4; i += 4) {
      const a = src.rgba[i + 3] / 255;
      const inv = 1 - a;
      comp[i] = Math.round(src.rgba[i] * a + comp[i] * inv);
      comp[i + 1] = Math.round(src.rgba[i + 1] * a + comp[i + 1] * inv);
      comp[i + 2] = Math.round(src.rgba[i + 2] * a + comp[i + 2] * inv);
      comp[i + 3] = 255;
    }
  }
  // Build compact pure-Node QA contact sheet (N layers + recomposited, downscaled to thumbH <= 240).
  const cols = decoded.length + 1;
  const th = Math.min(h, 240);
  const tw = Math.max(16, Math.round((w / h) * th));
  const pad = 8;
  const sw = pad + cols * (tw + pad);
  const sh = pad * 2 + th;
  const sheet = new Uint8Array(sw * sh * 4);
  for (let i = 0; i < sw * sh * 4; i += 4) { sheet[i] = 12; sheet[i + 1] = 15; sheet[i + 2] = 24; sheet[i + 3] = 255; }
  const panels = [...decoded.map((d) => d.rgba), comp];
  for (let p = 0; p < panels.length; p++) {
    const ox = pad + p * (tw + pad), oy = pad;
    const showChk = p > 0 && p < decoded.length;
    for (let ty = 0; ty < th; ty++) {
      const sy = Math.min(h - 1, Math.floor((ty / th) * h));
      for (let tx = 0; tx < tw; tx++) {
        const sx = Math.min(w - 1, Math.floor((tx / tw) * w));
        const si = (sy * w + sx) * 4;
        const di = ((oy + ty) * sw + (ox + tx)) * 4;
        if (showChk) {
          const odd = (((tx >> 3) + (ty >> 3)) & 1) === 1;
          const cr = odd ? 34 : 20, cg = odd ? 40 : 24, cb = odd ? 56 : 36;
          const a = panels[p][si + 3] / 255;
          sheet[di] = Math.round(panels[p][si] * a + cr * (1 - a));
          sheet[di + 1] = Math.round(panels[p][si + 1] * a + cg * (1 - a));
          sheet[di + 2] = Math.round(panels[p][si + 2] * a + cb * (1 - a));
        } else {
          sheet[di] = panels[p][si]; sheet[di + 1] = panels[p][si + 1]; sheet[di + 2] = panels[p][si + 2];
        }
        sheet[di + 3] = 255;
      }
    }
  }
  return { width: w, height: h, recomposited: encodePng(w, h, 4, comp), sheet: encodePng(sw, sh, 4, sheet) };
}

function pctSorted(arr, p) {
  if (!arr.length) return 0;
  return arr[Math.min(arr.length - 1, Math.max(0, Math.floor((arr.length - 1) * p)))];
}

/**
 * 5-gate WCAG pixel contrast + background lumaStd busyness check on rendered PNGs.
 * boxes: [{ label, x, y, width, height, fg: [r,g,b], fgAlpha=1, fontSize=16, fontWeight=400, allowBusyBg=false }]
 */
export function checkPixelContrast(pngBuf, boxes, { maxLumaStd = 0.20, worstFactor = 0.85 } = {}) {
  const img = decodePng(pngBuf);
  if (!img) throw new Error("checkPixelContrast: unsupported or invalid PNG");
  const { width: w, height: h, channels, data } = img;
  const results = [];
  for (const box of boxes) {
    const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y));
    const x1 = Math.min(w, Math.ceil(box.x + box.width)), y1 = Math.min(h, Math.ceil(box.y + box.height));
    const bw = x1 - x0, bh = y1 - y0;
    if (bw <= 0 || bh <= 0) continue;
    const [fr, fg, fb] = box.fg;
    const fa = box.fgAlpha ?? 1;
    const large = (box.fontSize ?? 16) >= 24 || ((box.fontSize ?? 16) >= 18.66 && (box.fontWeight ?? 400) >= 700);
    const req = large ? 3.0 : 4.5;
    const reqWorst = req * worstFactor;
    const fgLuma = rgbLuma(fr, fg, fb);
    const ratios = [], lumas = [], lastLine = [];
    const botY = y0 + Math.round(bh * 0.7);
    const total = bw * bh;
    const allRatios = [], allLumas = [];
    // Glyph mask: pixels near the ink colour. Busyness is measured only on pixels at least 2px from any glyph
    // pixel and 3px inside the box edge, so anti-aliased text edges and the element's own border/corners on a
    // flat ground do not read as a "busy" background. Photographic grounds still vary in that sample.
    // Small text at 1x rarely reaches its nominal colour (thin strokes are all anti-aliasing), so a pixel also
    // counts as ink when it is closer to the ink colour than to the box's dominant (modal) ground colour.
    const bins = new Map();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * channels, k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
      const v = bins.get(k) || [0, 0, 0, 0]; v[0]++; v[1] += data[i]; v[2] += data[i + 1]; v[3] += data[i + 2]; bins.set(k, v);
    }
    let mode = [0, 0, 0, 0];
    for (const v of bins.values()) if (v[0] > mode[0]) mode = v;
    const [mr, mg, mb] = [mode[1] / mode[0], mode[2] / mode[0], mode[3] / mode[0]];
    const ink = new Uint8Array(bw * bh);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * channels;
      const dInk = (data[i] - fr) ** 2 + (data[i + 1] - fg) ** 2 + (data[i + 2] - fb) ** 2;
      const dGround = (data[i] - mr) ** 2 + (data[i + 1] - mg) ** 2 + (data[i + 2] - mb) ** 2;
      if (dInk <= 1444 || dInk < dGround) ink[(y - y0) * bw + (x - x0)] = 1;
    }
    const nearInk = (x, y) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x - x0 + dx, yy = y - y0 + dy;
        if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && ink[yy * bw + xx]) return true;
      }
      return false;
    };
    // The soft edge of a letter is a blend of ink and ground, not ground: how much of it there is depends on the font and
    // the computer. It is left out only where it is thin (ground and ink both within 2px) and its colour lies between
    // the two, so a real light or dark patch behind the words still counts.
    const span = (fr - mr) ** 2 + (fg - mg) ** 2 + (fb - mb) ** 2;
    const plain = new Uint8Array(bw * bh);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * channels;
      if ((data[i] - mr) ** 2 + (data[i + 1] - mg) ** 2 + (data[i + 2] - mb) ** 2 <= 300) plain[(y - y0) * bw + (x - x0)] = 1;
    }
    const softEdge = (x, y, r, g, b) => {
      if (plain[(y - y0) * bw + (x - x0)] || span < 1444) return false;
      const k = ((r - mr) * (fr - mr) + (g - mg) * (fg - mg) + (b - mb) * (fb - mb)) / span;
      if (k <= 0 || k >= 1 || (r - mr - k * (fr - mr)) ** 2 + (g - mg - k * (fg - mg)) ** 2 + (b - mb - k * (fb - mb)) ** 2 > 300) return false;
      if (!nearInk(x, y)) return false;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x - x0 + dx, yy = y - y0 + dy;
        if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && plain[yy * bw + xx]) return true;
      }
      return false;
    };
    const groundLumas = [];
    let notInk = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * channels;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const d2 = (r - fr) ** 2 + (g - fg) ** 2 + (b - fb) ** 2;
        const bl = rgbLuma(r, g, b);
        const effFg = fa < 0.999 ? rgbLuma(Math.round(fr * fa + r * (1 - fa)), Math.round(fg * fa + g * (1 - fa)), Math.round(fb * fa + b * (1 - fa))) : fgLuma;
        const cr = wcagRatio(effFg, bl);
        allRatios.push(cr); allLumas.push(bl);
        if (d2 > 1444) {
          notInk++; lumas.push(bl);
          if (!softEdge(x, y, r, g, b)) { ratios.push(cr); if (y >= botY) lastLine.push(cr); }
          if (!nearInk(x, y) && x - x0 > 2 && y - y0 > 2 && x1 - x > 3 && y1 - y > 3) groundLumas.push(bl);
        }
      }
    }
    const useR = notInk >= Math.max(20, Math.floor(0.45 * total)) && ratios.length >= 20 ? ratios : allRatios;
    const useL = groundLumas.length >= Math.min(40, Math.max(20, Math.floor(0.2 * total))) || groundLumas.length >= Math.floor(0.2 * total) ? groundLumas : notInk >= Math.max(20, Math.floor(0.45 * total)) ? lumas : allLumas;
    useR.sort((a, b) => a - b);
    const med = pctSorted(useR, 0.5), p15 = pctSorted(useR, 0.15);
    const llArr = lastLine.length ? lastLine.sort((a, b) => a - b) : useR;
    const lastP20 = pctSorted(llArr, 0.2);
    const meanL = useL.reduce((s, v) => s + v, 0) / useL.length;
    const lumaStd = Math.sqrt(useL.reduce((s, v) => s + (v - meanL) ** 2, 0) / useL.length);
    const failures = [];
    if (med < req) failures.push(`median ${med.toFixed(2)} < ${req}`);
    if (p15 < reqWorst) failures.push(`p15 ${p15.toFixed(2)} < ${reqWorst.toFixed(2)}`);
    if (lastP20 < reqWorst) failures.push(`lastLine p20 ${lastP20.toFixed(2)} < ${reqWorst.toFixed(2)}`);
    if (!box.allowBusyBg && lumaStd > maxLumaStd) failures.push(`busy bg lumaStd ${lumaStd.toFixed(3)} > ${maxLumaStd}`);
    results.push({ label: box.label || "text", ok: failures.length === 0, req, median: +med.toFixed(2), p15: +p15.toFixed(2), lastLineP20: +lastP20.toFixed(2), lumaStd: +lumaStd.toFixed(3), failures });
  }
  return { ok: results.every((r) => r.ok), results };
}
