// Draws a part from four sides into one PNG, so the assistant can look at its own work before showing it. No GPU, no browser.
import { encodePng } from "./core.mjs";

const VIEWS = [[-35, 28], [145, 28], [-35, -35], [0, 90]];   // front, back, from below, from above: turn and tilt in degrees
const INK = [92, 124, 150], RED = [214, 72, 52], BED = [226, 229, 232];

export function drawPart(tris, { lo, hi, steep, normal }, { size = 640, cut = null } = {}) {
  const S = size, W = S * 2, px = new Uint8Array(W * W * 3).fill(250), n = tris.length / 9, mid = lo.map((v, i) => (v + hi[i]) / 2), r = Math.hypot(...hi.map((v, i) => v - lo[i])) / 2 || 1;
  VIEWS.forEach(([turn, tilt], vi) => {
    const a = turn * Math.PI / 180, b = tilt * Math.PI / 180, depth = new Float32Array(S * S).fill(-Infinity), ox = (vi % 2) * S, oy = (vi >> 1) * S, k = S * 0.46 / r;
    const right = [Math.cos(a), Math.sin(a), 0], up = [-Math.sin(a) * Math.sin(b), Math.cos(a) * Math.sin(b), Math.cos(b)], eye = [Math.sin(a) * Math.cos(b), -Math.cos(a) * Math.cos(b), Math.sin(b)];
    const to = (x, y, z) => { const p = [x - mid[0], y - mid[1], z - mid[2]]; return [S / 2 + k * (p[0] * right[0] + p[1] * right[1]), S / 2 - k * (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]), p[0] * eye[0] + p[1] * eye[1] + p[2] * eye[2]]; };
    const fill = (A, B, C, col, raw) => {
      const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (Math.abs(det) < 1e-9) return;
      const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(S - 1, Math.ceil(Math.max(A[0], B[0], C[0]))), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(S - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((x + 0.5 - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y + 0.5 - A[1])) / det, v = ((B[0] - A[0]) * (y + 0.5 - A[1]) - (x + 0.5 - A[0]) * (B[1] - A[1])) / det; if (u < 0 || v < 0 || u + v > 1) continue;
        const z = A[2] + u * (B[2] - A[2]) + v * (C[2] - A[2]), i = y * S + x; if (z <= depth[i]) continue;
        if (cut && raw && raw[cut.axis] + u * (raw[3 + cut.axis] - raw[cut.axis]) + v * (raw[6 + cut.axis] - raw[cut.axis]) > cut.at) continue;
        depth[i] = z;
        const o = ((oy + y) * W + ox + x) * 3; px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2];
      }
    };
    if (tilt > 0) { const m = 0.12 * r, z = lo[2] - 0.02, c = [to(lo[0] - m, lo[1] - m, z), to(hi[0] + m, lo[1] - m, z), to(hi[0] + m, hi[1] + m, z), to(lo[0] - m, hi[1] + m, z)]; fill(c[0], c[1], c[2], BED); fill(c[0], c[2], c[3], BED); }
    for (let i = 0; i < n; i++) {
      const nn = [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]], light = 0.5 + 0.38 * Math.abs(nn[0] * eye[0] + nn[1] * eye[1] + nn[2] * eye[2]) + 0.22 * nn[2] * Math.sign(tilt), col = (steep[i] ? RED : INK).map((c) => Math.max(0, Math.min(255, c * light * 1.25)));
      fill(...[0, 1, 2].map((j) => to(tris[i * 9 + j * 3], tris[i * 9 + j * 3 + 1], tris[i * 9 + j * 3 + 2])), col, tris.subarray(i * 9, i * 9 + 9));
    }
    // Outlines where the depth jumps, or a flat part seen from above is one blank shape.
    for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { const i = y * S + x, z = depth[i], jump = Math.max(...[1, S].map((d) => { const l = depth[i - d], m = depth[i + d]; return l === -Infinity || m === -Infinity ? (z === -Infinity ? 0 : 1e9) : Math.abs(l + m - 2 * z); })); if (jump > 0.35 && z !== -Infinity) { const o = ((oy + y) * W + ox + x) * 3; for (let c = 0; c < 3; c++) px[o + c] *= 0.45; } }
  });
  for (let i = 0; i < W; i++) for (const o of [(S * W + i) * 3, (i * W + S) * 3]) px[o] = px[o + 1] = px[o + 2] = 205;
  return encodePng(W, W, 3, px);
}
