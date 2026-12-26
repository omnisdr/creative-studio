// Sound effects made from arithmetic: no downloads, no licences, no cost, the same every time. 48 kHz mono, peak at 0.9.
// Each has a "hit": the moment inside the sound that should land on the action.
export const RATE = 48000;
const TAU = Math.PI * 2;
function noise(seed) { let x = seed | 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 2147483648 - 1; }; }
/** A resonant filter whose pitch can move while it plays. */
function filter(kind, q) { let lo = 0, band = 0; return (x, hz) => { const f = 2 * Math.sin(Math.PI * Math.min(hz, RATE / 6.5) / RATE); lo += f * band; const hi = x - lo - band / q; band += f * hi; return kind === "low" ? lo : kind === "high" ? hi : band / q; }; }
const make = (secs, fn) => { const n = Math.round(secs * RATE), out = new Float32Array(n); let top = 0; for (let i = 0; i < n; i++) { out[i] = fn(i / RATE, i); top = Math.max(top, Math.abs(out[i])); } const tail = Math.min(n, RATE * 0.01); for (let i = 0; i < n; i++) out[i] *= 0.9 / (top || 1) * (i > n - tail ? (n - i) / tail : 1); return out; };
const glide = (from, to, k) => from * (to / from) ** Math.min(1, Math.max(0, k));
const tone = (hz) => { let ph = 0; return (h = hz) => { ph += h / RATE; return Math.sin(TAU * ph); }; };

const RECIPES = {
  whoosh: ["something flies past or slides in", 0.28, (s) => { const r = noise(s), f = filter("band", 1.6); return make(0.6, (t) => { const k = t / 0.6, env = Math.sin(Math.PI * k ** 0.9) ** 2.2; return f(r(), glide(350, 2600, 1 - Math.abs(k - 0.47) * 1.9)) * env; }); }],
  swish: ["a quick, light move; a card or a line of text", 0.09, (s) => { const r = noise(s + 3), f = filter("band", 1.2); return make(0.22, (t) => f(r(), glide(1800, 6000, t / 0.22)) * Math.sin(Math.PI * (t / 0.22) ** 0.8) ** 2); }],
  pop: ["something appears", 0.012, () => { const o = tone(); return make(0.13, (t) => o(glide(900, 260, t / 0.05)) * Math.exp(-t * 38) * Math.min(1, t / 0.002)); }],
  click: ["a button press", 0.002, (s) => { const r = noise(s + 5), f = filter("band", 3), o = tone(); return make(0.06, (t) => (f(r(), 3400) * 1.4 + o(1700) * 0.35) * Math.exp(-t * 190) + (t > 0.028 ? f(r(), 2400) * 0.5 * Math.exp(-(t - 0.028) * 240) : 0)); }],
  type: ["one key on a keyboard; repeat for typing", 0.002, (s) => { const r = noise(s * 7 + 11), f = filter("low", 0.9), o = tone(); return make(0.07, (t) => f(r(), 2600) * Math.exp(-t * 130) + o(190) * 0.3 * Math.exp(-t * 90)); }],
  tick: ["a counter or a small step", 0.001, () => { const o = tone(); return make(0.04, (t) => o(2100) * Math.exp(-t * 160)); }],
  ding: ["success, a tick, a price", 0.004, () => { const a = tone(1318.5), b = tone(2637), c = tone(3951); return make(1.1, (t) => Math.min(1, t / 0.003) * (a() * Math.exp(-t * 4.5) + b() * 0.4 * Math.exp(-t * 7) + c() * 0.18 * Math.exp(-t * 11))); }],
  chime: ["a message, a gentle arrival", 0.1, () => { const v = [[1046.5, 0], [1568, 0.09]].map(([h, d]) => [tone(h), tone(h * 2.01), d]); return make(1.0, (t) => v.reduce((s, [x, y, d]) => (t < d ? s : s + Math.min(1, (t - d) / 0.004) * (x() + 0.25 * y()) * Math.exp(-(t - d) * 5)), 0)); }],
  thud: ["something heavy lands", 0.008, (s) => { const o = tone(), r = noise(s + 9), f = filter("low", 0.8); return make(0.45, (t) => o(glide(140, 46, t / 0.12)) * Math.exp(-t * 11) * Math.min(1, t / 0.003) + f(r(), 700) * 0.5 * Math.exp(-t * 55)); }],
  impact: ["the big reveal, a logo", 0.01, (s) => { const o = tone(), r = noise(s + 13), f = filter("low", 0.7); return make(1.6, (t) => o(glide(110, 34, t / 0.2)) * Math.exp(-t * 3.4) * Math.min(1, t / 0.004) + f(r(), glide(4200, 240, t / 0.6)) * 0.7 * Math.exp(-t * 6)); }],
  riser: ["building up to a reveal", 1.49, (s) => { const r = noise(s + 17), f = filter("band", 2.2), o = tone(); return make(1.6, (t) => { const k = Math.min(1, t / 1.5), end = t > 1.5 ? Math.exp(-(t - 1.5) * 70) : 1; return (f(r(), glide(300, 5200, k)) + o(glide(110, 440, k)) * 0.22) * k ** 2.4 * end; }); }],
  shutter: ["a photo is taken", 0.004, (s) => { const r = noise(s + 21), f = filter("band", 1.4); return make(0.16, (t) => f(r(), 3000) * (Math.exp(-t * 120) + (t > 0.07 ? 0.8 * Math.exp(-(t - 0.07) * 90) : 0))); }],
};
export const SOUNDS = Object.fromEntries(Object.entries(RECIPES).map(([k, [use, hit]]) => [k, { use, hit }]));
export function sound(name, take = 1) { const r = RECIPES[name]; if (!r) throw new Error(`There's no sound called "${name}". There is: ${Object.keys(RECIPES).join(", ")}. Or give a file.`); return r[2](take * 7919); }
/** Where a recorded sound is loudest, so files can be lined up the same way. */
export function hitOf(pcm) { let best = 0, at = 0; const w = Math.round(RATE * 0.005); for (let i = 0; i + w < pcm.length; i += w) { let e = 0; for (let j = 0; j < w; j++) e += pcm[i + j] ** 2; if (e > best) { best = e; at = i; } } return at / RATE; }

/** One mono track with every sound in place. events: [{ at, sound|file, gain (dB) }] */
export function lay(events, seconds, load) {
  const out = new Float32Array(Math.ceil(seconds * RATE)), placed = [];
  events.forEach((e, n) => { const pcm = e.file ? load(e.file) : sound(e.sound, n + 1), hit = e.file ? hitOf(pcm) : SOUNDS[e.sound].hit, start = Math.round((e.at - hit) * RATE), g = 10 ** ((e.gain ?? 0) / 20); for (let i = Math.max(0, -start); i < pcm.length && start + i < out.length; i++) out[start + i] += pcm[i] * g; placed.push({ at: e.at, sound: e.sound || e.file, starts: +(start / RATE).toFixed(3) }); });
  return { pcm: out, placed };
}
