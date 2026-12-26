// Finds the beat in a piece of music, so cuts and moves can land on it. Free, on this computer, needs only ffmpeg.
import { spawnSync } from "node:child_process";

const RATE = 11025, HOP = 128, WIN = 512, FPS = RATE / HOP, LASTS = 0.4;
export function pcm(file, bin = "ffmpeg") {
  const r = spawnSync(bin, ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-t", "900", "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
  if (r.error?.code === "ENOENT") throw new Error("ffmpeg, the free tool that reads film and sound, isn't installed. To see how to add it, run: node scripts/doctor.mjs");
  if (r.status !== 0 || !r.stdout?.length) throw new Error(`There is no sound I can read in ${file}.`);
  return Float32Array.from(new Int16Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.length & ~1))), (v) => v / 32768);
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) for (let i = 0, a = -2 * Math.PI / len; i < n; i += len) for (let k = 0; k < len / 2; k++) {
    const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2, x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
    re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
  }
}
/** How suddenly the sound gets louder, in 24 bands, about 86 times a second. */
function onsets(x) {
  const edges = Array.from({ length: 25 }, (_, i) => Math.round(1 * (WIN / 2) ** (i / 24))).map((v, i) => Math.max(v, i + 1)), hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN));
  const n = Math.max(0, Math.floor((x.length - WIN) / HOP)), out = new Float32Array(n); let prev = null;
  for (let t = 0; t < n; t++) {
    const re = new Float64Array(WIN), im = new Float64Array(WIN); for (let i = 0; i < WIN; i++) re[i] = x[t * HOP + i] * hann[i]; fft(re, im);
    const now = edges.slice(1).map((hi, b) => { let e = 0; for (let k = edges[b]; k < Math.max(hi, edges[b] + 1) && k < WIN / 2; k++) e += Math.hypot(re[k], im[k]); return Math.log1p(20 * e); });
    if (prev) out[t] = now.reduce((s, v, b) => s + Math.max(0, v - prev[b]), 0); prev = now;
  }
  const w = Math.round(FPS * 0.5), sum = new Float64Array(n + 1); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + out[i];
  const flat = out.map((v, i) => { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); return Math.max(0, v - (sum[b] - sum[a]) / (b - a)); }), sd = Math.sqrt(flat.reduce((s, v) => s + v * v, 0) / (n || 1)) || 1;
  return flat.map((v) => v / sd);
}
/** { bpm, beats: [seconds], steady }. steady false = speech, ambience or a drifting tempo: don't cut to it. */
export function findBeats(samples) {
  const on = onsets(samples), n = on.length; if (n < FPS * 4) return { bpm: null, beats: [], steady: false };
  const ac = (lag) => { let s = 0; for (let i = lag; i < n; i++) s += on[i] * on[i - lag]; return s / (n - lag); }, zero = ac(0) || 1, lo = Math.round(FPS * 60 / 200), hi = Math.round(FPS * 60 / 50), row = []; for (let l = lo - 1; l <= Math.min(hi + 1, n >> 1); l++) row[l] = ac(l);
  let best = 0, P = 0; for (let l = lo; l <= hi && row[l + 1] !== undefined; l++) if (row[l] >= row[l - 1] && row[l] >= row[l + 1]) { const s = row[l] * Math.exp(-0.5 * (Math.log2(60 * FPS / l / 120) / 0.8) ** 2); if (s > best) { best = s; P = l; } }
  if (!P) return { bpm: null, beats: [], steady: false };
  const d = row[P - 1] - 2 * row[P] + row[P + 1], per = P + (d ? 0.5 * (row[P - 1] - row[P + 1]) / d : 0), strong = row[P] / zero;
  const score = new Float64Array(n), from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) { let b = 0, k = -1; for (let j = Math.max(0, Math.round(i - 2 * per)); j <= i - per / 2; j++) { const s = score[j] - 100 * Math.log((i - j) / per) ** 2; if (s > b) { b = s; k = j; } } score[i] = on[i] + b; from[i] = k; }
  let i = n - 1; for (let j = n - 1; j > n - 1 - per && j >= 0; j--) if (score[j] > score[i]) i = j;
  const at = []; for (; i >= 0; i = from[i]) at.push(i); at.reverse();
  const floor = 0.15; while (at.length && on[at[0]] < floor) at.shift(); while (at.length && on[at.at(-1)] < floor) at.pop();
  const near = (t) => Math.max(on[t - 1] || 0, on[t], on[t + 1] || 0), hit = at.filter((t) => near(t) > 0.5).length / (at.length || 1), gaps = at.slice(1).map((t, k) => t - at[k]).sort((a, b) => a - b), mid = gaps[gaps.length >> 1] || per;
  // The window's middle is where a hit is heard, and flux peaks just before it is fully inside.
  const beats = at.map((t) => +((t * HOP + WIN / 2) / RATE + 0.007).toFixed(3)), span = beats.length > 1 ? (beats.at(-1) - beats[0]) / (beats.length - 1) : per / FPS;
  // Any sound can be forced onto a grid. Music with a beat repeats: the peak at one beat stands out again at two and four.
  const again = [2, 4].map((k) => { const c = Math.round(per * k); if (c + 2 >= n / 2) return strong; return Math.max(...[-2, -1, 0, 1, 2].map((o) => ac(c + o))) / zero; }), lasting = Math.min(strong, ...again);
  return { bpm: +(60 / span).toFixed(1), beats, steady: lasting > LASTS && hit > 0.6 && beats.length >= 8, lasting: +lasting.toFixed(2) };
}
/** How far each cut is from the nearest beat. Under about 50 ms people feel it as together. */
export const offBeat = (cuts, beats) => cuts.map((c) => { const b = beats.reduce((x, y) => (Math.abs(y - c) < Math.abs(x - c) ? y : x), beats[0] ?? NaN); return { cut: c, beat: b, off: +(c - b).toFixed(3), on: Math.abs(c - b) <= 0.05 }; });
