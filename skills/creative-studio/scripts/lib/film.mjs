// Measures a finished film with ffmpeg: every frame, shrunk to a small grey picture, plus the sound. Nothing leaves the computer.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ffmpegBin, needFfmpeg, NO_FFMPEG } from "./media.mjs";
import { probe } from "./video/files.mjs";

const STILL = 4;   // the most any point may change and still count as standing still (tuned on 30 finished films)
const W = 64, H = 36, PX = W * H;
const round = (n, d = 2) => (Number.isFinite(n) ? +n.toFixed(d) : null);

/** Every frame's change from the one before (0–255), its spread (0 = one flat colour), and a thumbnail. */
async function readFrames(file, even) {
  const ff = spawn(ffmpegBin(), ["-v", "error", "-xerror", "-i", file, "-map", "0:v:0", "-vf", `${even ? `fps=${even},` : ""}scale=${W}:${H}:flags=area,format=gray`, "-fps_mode", "passthrough", "-f", "rawvideo", "-"], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "", rest = Buffer.alloc(0), prev = null; const frames = [];
  ff.stderr.on("data", (d) => { if (err.length < 4000) err += d; });
  const ended = new Promise((ok, no) => { ff.on("error", () => no(new Error(NO_FFMPEG))); ff.on("close", ok); });
  for await (const chunk of ff.stdout) {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (rest.length >= PX) {
      const p = Buffer.from(rest.subarray(0, PX)); rest = rest.subarray(PX);
      let sum = 0, sq = 0, diff = 0, big = 0, top = 0; for (let i = 0; i < PX; i++) { sum += p[i]; sq += p[i] * p[i]; if (prev) { const d = Math.abs(p[i] - prev[i]); diff += d; if (d > 24) big++; if (d > top) top = d; } }
      const mean = sum / PX; frames.push({ mean, spread: Math.sqrt(Math.max(0, sq / PX - mean * mean)), change: prev ? diff / PX : 0, moved: big / PX, top, p }); prev = p;
    }
  }
  const code = await ended; return { frames, error: code || err.trim() ? err.trim().split("\n")[0] || `ffmpeg stopped with code ${code}` : null };
}
function readSound(file) {
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet,astats=measure_perchannel=none", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 }), s = r.stderr;
  const num = (re) => { const m = [...s.matchAll(re)].pop(); return m ? (m[1] === "-inf" ? -Infinity : +m[1]) : null; };
  const quiet = spawnSync(ffmpegBin(), ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "silencedetect=n=-50dB:d=2", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 }).stderr, from = [...quiet.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1])), long = [...quiet.matchAll(/silence_duration: ([\d.]+)/g)].map((m) => +m[1]);
  return { quiet: from.map((f, i) => ({ from: round(f), seconds: long[i] === undefined ? null : round(long[i]) })), loudness: num(/I:\s+(-?[\d.]+|-inf) LUFS/g), peak: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/g), level: num(/RMS level dB: (-?[\d.]+|-inf)/g), flat: num(/Flat factor: ([\d.]+)/g), peaks: num(/Peak count: ([\d.]+)/g) };
}
const alike = (a, b) => { let ma = 0, mb = 0; for (let i = 0; i < PX; i++) { ma += a[i]; mb += b[i]; } ma /= PX; mb /= PX; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < PX; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; } return aa && bb ? ab / Math.sqrt(aa * bb) : aa === bb ? 1 : 0; };

export async function measure(file) {
  needFfmpeg();
  const info = probe(file); if (!info?.width) return { info, frames: 0, error: "This isn't a video file, or it has no picture." };
  // Phone recordings often have an uneven frame rate. Space the frames evenly first, or every time below is wrong.
  const { frames, error } = await readFrames(file, info.uneven ? Math.min(60, Math.max(24, Math.round(info.fps))) : 0), n = frames.length, fps = n > 1 && info.seconds ? n / info.seconds : info.fps || 30, at = (i) => round(i / fps);
  if (!n) return { info, frames: 0, error: error || "No frames could be read." };
  // A cut: a big change across much of the picture, and much bigger than its neighbours.
  const cuts = []; for (let i = 1; i < n; i++) { const c = frames[i].change, near = Math.max(frames[i - 1].change, frames[i + 1]?.change ?? 0); if (c > 14 && frames[i].moved > 0.25 && (c > near * 2.2 || alike(frames[i].p, frames[i - 1].p) < 0.35)) cuts.push(i); }
  // A picture there for 1–3 frames is a flash. A long run of them is a fast move or a glitch, reported once.
  const flashes = []; for (let k = 0; k < cuts.length; ) { let j = k; while (j + 1 < cuts.length && cuts[j + 1] - cuts[j] <= 3) j++; if (j > k) flashes.push({ at: at(cuts[k]), frames: cuts[j] - cuts[k], run: j - k > 1 }); k = j + 1; }
  // Words or a badge that pop up in part of the picture and are gone again within a few frames.
  for (let i = 2; i < n - 1; i++) { if (frames[i].moved < 0.03 || frames[i - 1].moved > 0.005 || cuts.includes(i)) continue;
    for (let k = 1; k <= 5 && i + k < n; k++) { if (frames[i + k].moved < 0.03) continue; let left = 0; for (let j = 0; j < PX; j++) if (Math.abs(frames[i + k].p[j] - frames[i - 1].p[j]) > 24) left++;
      if (left / PX < frames[i].moved * 0.15) { flashes.push({ at: at(i), frames: k, run: false }); i += k; } break; } }
  const tail = cuts[cuts.length - 1]; if (n - tail <= 3 && !flashes.some((f) => f.at + f.frames / fps >= at(tail) - 0.01)) flashes.push({ at: at(tail), frames: n - tail, run: false });
  // Bright–dark–bright more than three times in a second can cause seizures (the WCAG 2.3.1 limit).
  const strobes = [], turns = []; for (let i = 1, dir = 0, ref = frames[0].mean; i < n; i++) { const d = frames[i].mean - ref; if (Math.abs(d) >= 25) { if (Math.sign(d) !== dir) turns.push(i); dir = Math.sign(d); ref = frames[i].mean; } else if (Math.sign(d) === dir) ref = frames[i].mean; }
  for (let k = 0; k + 6 < turns.length; k++) if (turns[k + 6] - turns[k] <= fps && (!strobes.length || at(turns[k]) - strobes[strobes.length - 1] > 1)) strobes.push(at(turns[k]));
  const still = (i) => frames[i].change < 0.12 && frames[i].top <= STILL, stills = [];
  for (let i = 1, s = null; i <= n; i++) { if (i < n && still(i)) s ??= i - 1; else if (s !== null) { if ((i - s) / fps >= 1) stills.push({ from: at(s), to: at(i), seconds: round((i - s) / fps) }); s = null; } }
  const blank = (f) => f.spread < 1.5, blanks = []; for (let i = 0, s = null; i <= n; i++) { if (i < n && blank(frames[i])) s ??= i; else if (s !== null) { blanks.push({ from: at(s), to: at(i), frames: i - s, dark: frames[s].mean < 20 }); s = null; } }
  const solid = cuts.filter((c, k) => (!k || c - cuts[k - 1] > 3) && n - c > 3), edges = [0, ...solid, n], shots = edges.slice(1).map((e, k) => ({ from: at(edges[k]), to: at(e), seconds: round((e - edges[k]) / fps), mid: Math.floor((edges[k] + e) / 2) }));
  // One framing used again and again: group shots whose middle frames look the same.
  const groups = []; for (const s of shots) { const g = groups.find((g) => alike(g.p, frames[s.mid].p) > 0.9); if (g) { g.seconds += s.seconds; g.shots++; } else groups.push({ p: frames[s.mid].p, seconds: s.seconds, shots: 1 }); }
  const top = groups.sort((a, b) => b.seconds - a.seconds)[0], early = frames.slice(0, Math.max(2, Math.round(1.5 * fps)));
  const perSecond = []; for (let i = 0; i < n; i += fps) { const f = frames.slice(Math.floor(i), Math.floor(i + fps)); if (f.length) perSecond.push(round(f.reduce((s, x) => s + x.change, 0) / f.length, 1)); }
  return {
    info: { ...info, fps: round(info.fps) }, frames: n, error, seconds: round(n / fps), cuts: solid.map(at), shots: shots.map(({ mid, ...s }) => ({ ...s, middle: at(mid) })), flashes, strobes, stills, blanks,
    startsBlank: blank(frames[0]), endsBlank: blank(frames[n - 1]), startMoves: early.some((f, i) => i && !still(i)) && early.reduce((s, f) => s + f.change, 0) > 1,
    repeated: { shots: top.shots, share: round(top.seconds / (n / fps)) }, cutsPerMinute: round(solid.length / (n / fps) * 60, 1), stillShare: round(stills.reduce((s, x) => s + x.seconds, 0) / (n / fps)), motion: perSecond,
    sound: info.sound ? readSound(file) : null,
  };
}

/** Captions from .srt, .vtt, or JSON ([{text,start,end}], or a remake timeline). */
export function readCaptions(file) {
  const t = fs.readFileSync(file, "utf8");
  if (/\.json$/i.test(file)) { const j = JSON.parse(t); return (Array.isArray(j) ? j : j.captions || j.caps || []).map((c) => ({ text: c.text, start: +(c.start ?? c.from ?? c.a), end: +(c.end ?? c.to ?? c.b) })); }
  const s = (x) => x.replace(",", ".").split(":").reduce((a, b) => a * 60 + +b, 0);
  return t.split(/\r?\n\r?\n/).map((b) => { const m = /([\d:.,]+)\s+-->\s+([\d:.,]+)[^\n]*\n([\s\S]+)/.exec(b); return m && { start: s(m[1]), end: s(m[2]), text: m[3].replace(/<[^>]+>/g, "").trim() }; }).filter(Boolean);
}
/** Too fast to read: over 20 characters a second, or on screen for under 0.7 s. */
export const fastCaptions = (caps) => caps.filter((c) => c.end - c.start < 0.7 || c.text.length / (c.end - c.start) > 20).map((c) => ({ at: round(c.start), seconds: round(c.end - c.start), text: c.text }));

export function saveFrames(file, times, dir) {
  fs.mkdirSync(dir, { recursive: true });
  return times.map((t) => { const out = path.join(dir, `${String(t.toFixed(2)).padStart(6, "0")}s.jpg`); const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", "-ss", String(Math.max(0, t)), "-i", file, "-frames:v", "1", "-vf", "scale='min(960,iw)':-2", "-q:v", "3", out], { encoding: "utf8" }); return r.status === 0 && fs.existsSync(out) ? { at: t, file: path.basename(out) } : null; }).filter(Boolean);
}
