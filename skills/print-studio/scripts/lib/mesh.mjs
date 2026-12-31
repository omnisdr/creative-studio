// Reads STL and 3MF shapes and measures what matters for printing. Everything is in millimetres; Z is up.
import fs from "node:fs";
import path from "node:path";
import { readZip } from "./zip.mjs";

const UNIT = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

/** The parts in a file, each a flat list of numbers: nine per triangle. */
export function readParts(file) {
  const buf = fs.readFileSync(file), ext = path.extname(file).toLowerCase(), name = path.basename(file, path.extname(file));
  const parts = (ext === ".stl" ? [{ name, tris: stl(buf) }] : ext === ".3mf" ? threeMf(buf, name) : null)?.filter((p) => p.tris.length);
  if (!parts) throw new Error(`Can't read ${ext || "this"} files. Use an .stl or .3mf.`);
  if (!parts.length) throw new Error("There is no shape in this file.");
  for (const { tris } of parts) for (let i = 0; i < tris.length; i++) if (!Number.isFinite(tris[i])) throw new Error("This file has broken coordinates in it.");
  return parts;
}
export function joined(parts) { const all = new Float64Array(parts.reduce((n, p) => n + p.tris.length, 0)); let o = 0; for (const p of parts) { all.set(p.tris, o); o += p.tris.length; } return all; }
export const readMesh = (file) => joined(readParts(file));
function stl(buf) {
  const n = buf.length >= 84 ? buf.readUInt32LE(80) : 0;
  if (n && 84 + n * 50 === buf.length) {
    const out = new Float64Array(n * 9);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out[i * 9 + k] = buf.readFloatLE(84 + i * 50 + 12 + k * 4);
    return out;
  }
  const v = [...buf.toString("latin1").matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)];
  if (!v.length || v.length % 3) throw new Error("This STL is damaged or cut short.");
  return Float64Array.from(v.flatMap((m) => [+m[1], +m[2], +m[3]]));
}
const attrs = (s) => Object.fromEntries([...s.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1].replace(/^.*:/, ""), m[2]]));
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const mat = (s) => { if (!s) return ID; const m = s.trim().split(/\s+/).map(Number); if (m.length !== 12) throw new Error("This 3MF has a broken position in it."); return m; };
/** Do a, then b. 3MF writes row vectors: [x y z 1] · M. */
const times = (a, b) => { const o = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] + (r === 3 ? b[9 + c] : 0)); return o; };
function threeMf(buf, name) {
  const zip = readZip(buf), models = new Map();
  const load = (name) => {
    name = name.replace(/^\/+/, ""); if (models.has(name)) return models.get(name);
    if (!zip.has(name)) throw new Error(`This 3MF is missing ${name}.`);
    const xml = zip.get(name)().toString("utf8"), objects = new Map();
    for (const m of xml.matchAll(/<(?:\w+:)?object\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?object>/g)) {
      const v = [...m[2].matchAll(/<(?:\w+:)?vertex\b([^>]*)>/g)].map((x) => { const a = attrs(x[1]); return [+a.x, +a.y, +a.z]; });
      const t = [...m[2].matchAll(/<(?:\w+:)?triangle\b([^>]*)>/g)].map((x) => { const a = attrs(x[1]); return [+a.v1, +a.v2, +a.v3]; });
      objects.set(attrs(m[1]).id, { type: attrs(m[1]).type, name: attrs(m[1]).name, v, t, parts: [...m[2].matchAll(/<(?:\w+:)?component\b([^>]*)>/g)].map((x) => attrs(x[1])) });
    }
    const unit = UNIT[/<(?:\w+:)?model\b[^>]*\bunit="(\w+)"/.exec(xml)?.[1] || "millimeter"]; if (!unit) throw new Error("This 3MF uses an unknown unit.");
    const out = { objects, unit, items: [...xml.matchAll(/<(?:\w+:)?item\b([^>]*)>/g)].map((x) => attrs(x[1])).filter((a) => a.printable !== "0") };
    models.set(name, out); return out;
  };
  const root = [...zip.keys()].find((n) => /^3D\/[^/]+\.model$/i.test(n)); if (!root) throw new Error("There is no model in this 3MF.");
  let out; const parts = [], top = load(root);
  const place = (file, id, m, depth) => {
    const model = load(file), o = model.objects.get(id); if (!o) throw new Error("This 3MF points at a part it doesn't hold.");
    if (depth > 20) throw new Error("This 3MF nests parts inside themselves.");
    if (o.type && !["model", "solidsupport"].includes(o.type)) return;
    for (const t of o.t) for (const i of t) { const p = o.v[i]; if (!p) throw new Error("This 3MF is damaged."); for (let c = 0; c < 3; c++) out.push((p[0] * m[c] + p[1] * m[3 + c] + p[2] * m[6 + c] + m[9 + c]) * top.unit); }
    for (const c of o.parts) place(c.path || file, c.objectid, times(mat(c.transform), m), depth + 1);
  };
  for (const i of top.items) { out = []; place(i.path || root, i.objectid, mat(i.transform), 0); parts.push({ name: load(i.path || root).objects.get(i.objectid).name || `${name} ${parts.length + 1}`, tris: Float64Array.from(out) }); }
  return parts;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const at = (t, i, k) => [t[i * 9 + k * 3], t[i * 9 + k * 3 + 1], t[i * 9 + k * 3 + 2]];

/** Boxes inside boxes, so "what is behind this point?" doesn't have to look at every triangle. */
function tree(tris, n) {
  const mid = new Float64Array(n * 3), order = Uint32Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) mid[i * 3 + c] = (tris[i * 9 + c] + tris[i * 9 + 3 + c] + tris[i * 9 + 6 + c]) / 3;
  const build = (a, b) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = a; k < b; k++) for (let j = 0; j < 9; j++) { const v = tris[order[k] * 9 + j], c = j % 3; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
    if (b - a <= 8) return { lo, hi, a, b };
    const s = sub(hi, lo), c = s.indexOf(Math.max(...s)); order.subarray(a, b).sort((x, y) => mid[x * 3 + c] - mid[y * 3 + c]);
    const m = (a + b) >> 1; return { lo, hi, l: build(a, m), r: build(m, b) };
  };
  return { root: build(0, n), order };
}
function hit(tris, { root, order }, o, d, skip) {
  let best = Infinity, who = -1; const stack = [root];
  while (stack.length) {
    const n = stack.pop(); let t0 = 0, t1 = best;
    for (let c = 0; c < 3 && t0 <= t1; c++) {
      if (Math.abs(d[c]) < 1e-12) { if (o[c] < n.lo[c] || o[c] > n.hi[c]) t0 = Infinity; continue; }
      const x = (n.lo[c] - o[c]) / d[c], y = (n.hi[c] - o[c]) / d[c]; t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y));
    }
    if (t0 > t1 + 1e-9) continue;
    if (n.l) { stack.push(n.l, n.r); continue; }
    for (let k = n.a; k < n.b; k++) {
      const i = order[k]; if (i === skip) continue;
      const a = at(tris, i, 0), e1 = sub(at(tris, i, 1), a), e2 = sub(at(tris, i, 2), a), p = cross(d, e2), det = dot(e1, p); if (Math.abs(det) < 1e-12) continue;
      const s = sub(o, a), u = dot(s, p) / det; if (u < -1e-9 || u > 1 + 1e-9) continue;
      const q = cross(s, e1), v = dot(d, q) / det; if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const t = dot(e2, q) / det; if (t > 1e-6 && t < best) { best = t; who = i; }
    }
  }
  return who < 0 ? null : { t: best, i: who };
}

/** Everything the checker reports, as plain numbers. `overhang` is degrees away from vertical. */
export function measure(tris, { overhang = 45, samples = 4000, layer = 0.2 } = {}) {
  const n = tris.length / 9, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i++) { const c = i % 3; if (tris[i] < lo[c]) lo[c] = tris[i]; if (tris[i] > hi[c]) hi[c] = tris[i]; }
  const ids = new Map(), weld = new Uint32Array(n * 3), normal = new Float64Array(n * 3), area = new Float64Array(n);
  let volume = 0, total = 0;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => at(tris, i, k)), c = cross(sub(p[1], p[0]), sub(p[2], p[0])), len = Math.hypot(...c);
    for (let k = 0; k < 3; k++) { const key = p[k].map((v) => Math.round(v * 5000)).join(); let id = ids.get(key); if (id === undefined) ids.set(key, id = ids.size); weld[i * 3 + k] = id; }
    area[i] = len / 2; total += len / 2; if (len) for (let k = 0; k < 3; k++) normal[i * 3 + k] = c[k] / len;
    volume += dot(sub(p[0], lo), cross(sub(p[1], lo), sub(p[2], lo))) / 6;
  }
  // Every edge of a solid is shared by exactly two triangles, running in opposite directions.
  const parent = Uint32Array.from({ length: ids.size }, (_, i) => i), find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  const edges = new Map();
  for (let i = 0; i < n; i++) {
    const w = weld.subarray(i * 3, i * 3 + 3); if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
    for (let k = 0; k < 3; k++) {
      const a = w[k], b = w[(k + 1) % 3], key = a < b ? a * ids.size + b : b * ids.size + a, e = edges.get(key) || [0, 0]; e[a < b ? 0 : 1]++; edges.set(key, e); parent[find(a)] = find(b);
    }
  }
  let open = 0, crowded = 0, flipped = 0;
  for (const [f, b] of edges.values()) { if (f === b) { if (f > 1) crowded++; } else if (f + b === 2) flipped++; else if (f + b === 1) open++; else crowded++; }
  const box = tree(tris, n), centre = (i, c) => (tris[i * 9 + c] + tris[i * 9 + 3 + c] + tris[i * 9 + 6 + c]) / 3;
  /** Is this underside lying on the top of another piece, like a logo on its base? */
  const resting = (i) => { const h = hit(tris, box, [centre(i, 0), centre(i, 1), centre(i, 2) + 0.05], [0, 0, -1], i); return !!h && h.t < 0.1 && normal[h.i * 3 + 2] > 0.7; };
  const shells = new Map(), held = new Set(); let bed = 0, over = 0; const foot = [Infinity, Infinity, -Infinity, -Infinity], steep = new Uint8Array(n), limit = Math.sin((overhang + 0.5) * Math.PI / 180);
  for (let i = 0; i < n; i++) {
    if (!area[i]) continue;
    const z = [0, 1, 2].map((k) => tris[i * 9 + k * 3 + 2]), s = find(weld[i * 3]); shells.set(s, Math.min(shells.get(s) ?? Infinity, ...z));
    const down = -normal[i * 3 + 2], top = Math.max(...z) - lo[2];
    if (down > 0.999 && top < layer / 4) { bed += area[i]; for (let k = 0; k < 3; k++) { const x = tris[i * 9 + k * 3], y = tris[i * 9 + k * 3 + 1]; foot[0] = Math.min(foot[0], x); foot[1] = Math.min(foot[1], y); foot[2] = Math.max(foot[2], x); foot[3] = Math.max(foot[3], y); } }
    else if (down > 0.999 && resting(i)) held.add(s);
    else if (down > limit && top > layer * 1.5) { over += area[i]; steep[i] = 1; }
  }
  // Thickness: from points spread over the surface, straight in, to the far side facing the other way.
  const thin = []; const step = total / samples; let run = 0, next = step / 2, seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    run += area[i];
    while (area[i] && next < run) {
      next += step; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const p = [0, 1, 2].map((k) => at(tris, i, k)), o = [0, 1, 2].map((c) => p[0][c] + u * (p[1][c] - p[0][c]) + v * (p[2][c] - p[0][c])), nn = [...normal.subarray(i * 3, i * 3 + 3)];
      const h = hit(tris, box, o, nn.map((x) => -x), i); if (!h || dot(nn, [...normal.subarray(h.i * 3, h.i * 3 + 3)]) > -0.9) continue;
      thin.push({ mm: h.t, flat: Math.abs(nn[2]) > 0.7, at: o });
    }
  }
  return { triangles: n, lo, hi, size: sub(hi, lo), volume, area: total, open, crowded, flipped, shells: shells.size, floating: [...shells].filter(([s, z]) => z > lo[2] + layer && !held.has(s)).length,
    bed, foot: bed ? [foot[2] - foot[0], foot[3] - foot[1]] : [0, 0], overhang: over, steep, normal, thickness: thin };
}
