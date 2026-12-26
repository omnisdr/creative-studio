#!/usr/bin/env node
// Small repairs to a finished film. Free, local. The original is never overwritten.
//
//   node film-fix.mjs poster film.mp4 --at 4.2 [--out new.mp4]        put that moment on the first frame, so previews look finished
//   node film-fix.mjs loud   film.mp4 [--lufs -14] [--out new.mp4]    set the loudness for social feeds, with no distortion
//   node film-fix.mjs joins  raw.mp4 --edl raw.silence-edl.json [--fade 30] [--out new.mp4]   cut again with a tiny fade at every join
//   node film-fix.mjs compare old.mp4 new.mp4 [--region x,y,w,h] [--seconds 3-5] [--out diff.png]   did only that part change?
//
// "joins" also writes <out>.cuts.json. Pass it to film-check.mjs --cuts to look at every join.
// "compare" works on pictures too. Exit 2 = something outside the part you asked for changed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { ffmpegBin, needFfmpeg, NO_FFMPEG } from "./lib/media.mjs";
import { probe } from "./lib/video/files.mjs";

function ff(args) { const r = spawnSync(ffmpegBin(), ["-hide_banner", "-y", ...args], { encoding: "utf8", maxBuffer: 1 << 28 }); if (r.error) throw new Error(NO_FFMPEG); if (r.status !== 0) throw new Error(`ffmpeg stopped: ${r.stderr.trim().split("\n").slice(-2).join(" ").slice(0, 300)}`); return r.stderr; }
const graphFile = (f) => { const v = /version n?(\d+)\./.exec(spawnSync(ffmpegBin(), ["-version"], { encoding: "utf8" }).stdout || ""); return [v && +v[1] < 7 ? "-filter_complex_script" : "-/filter_complex", f]; };
const name = (f, what) => f.replace(/(\.[^.\\/]+)$/, `-${what}$1`);
const X264 = ["-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
function target(film, out, what) { out = path.resolve(out || name(film, what)); if (out === path.resolve(film)) throw new Error("Save it under a new name, so the original stays."); return out; }

/** Replaces frame 0. Adding a frame instead would push the sound out of step. */
export function poster(film, at, out) {
  const i = probe(film); if (!i?.width) throw new Error(`${film} isn't a film.`); if (!(at > 0 && at < i.seconds)) throw new Error(`--at has to be between 0 and ${i.seconds} seconds.`);
  const still = `${out}.poster.png`;
  try { ff(["-v", "error", "-ss", String(at), "-i", film, "-frames:v", "1", still]); ff(["-v", "error", "-i", film, "-i", still, "-filter_complex", "[0:v][1:v]overlay=enable='eq(n,0)':eof_action=repeat,format=yuv420p[v]", "-map", "[v]", "-map", "0:a?", "-c:a", "copy", ...X264, out]); } finally { fs.rmSync(still, { force: true }); }
  return out;
}
/** Two passes: measure, then correct by exactly that much. */
export function loud(film, lufs, out) {
  if (!probe(film)?.sound) throw new Error("This film has no sound track, so there is nothing to set.");
  const set = `loudnorm=I=${lufs}:TP=-1.5:LRA=11`, m = JSON.parse(/\{[^{}]*"input_i"[^{}]*\}/.exec(ff(["-i", film, "-map", "0:a:0", "-af", `${set}:print_format=json`, "-f", "null", "-"]))[0]);
  if (m.input_i === "-inf" || +m.input_i < -65) throw new Error("There is no sound to set: the track is silent.");
  ff(["-v", "error", "-i", film, "-map", "0:v?", "-map", "0:a:0", "-c:v", "copy", "-af", `${set}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]);
  return { out, from: +m.input_i, to: lufs };
}
export function joins(film, ranges, out, fadeMs = 30) {
  const sound = probe(film)?.sound, f = fadeMs / 1000, keep = ranges.filter((r) => r.end - r.start > 2 * f); if (!keep.length) throw new Error("There are no parts to keep in that file.");
  const lines = keep.flatMap((r, i) => { const d = r.end - r.start; return [`[0:v]trim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}];`, !sound ? "" : `[0:a]atrim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},asetpts=PTS-STARTPTS${i ? `,afade=t=in:d=${f}` : ""}${i < keep.length - 1 ? `,afade=t=out:st=${(d - f).toFixed(3)}:d=${f}` : ""}[a${i}];`]; });
  const script = `${out}.filter.txt`; fs.writeFileSync(script, [...lines, `${keep.map((_, i) => `[v${i}]${sound ? `[a${i}]` : ""}`).join("")}concat=n=${keep.length}:v=1:a=${sound ? "1[v][a]" : "0[v]"}`].join("\n"));
  try { ff(["-v", "error", "-i", film, ...graphFile(script), "-map", "[v]", ...(sound ? ["-map", "[a]"] : []), ...X264, "-c:a", "aac", "-b:a", "192k", out]); } finally { fs.rmSync(script, { force: true }); }
  let t = 0; const cuts = keep.slice(0, -1).map((r) => +(t += r.end - r.start).toFixed(3)); fs.writeFileSync(`${out}.cuts.json`, JSON.stringify(cuts)); return { out, joins: cuts.length };
}
/** Compares at up to 640 px wide. Film encoding moves every point a little, so only clear changes count. */
export function compare(a, b, { region, seconds, out } = {}) {
  const A = probe(a), B = probe(b); if (!A?.width || !B?.width) throw new Error("Both files have to be pictures or films."); if (A.width !== B.width || A.height !== B.height) throw new Error(`They are different sizes: ${A.width}×${A.height} and ${B.width}×${B.height}.`);
  const k = Math.min(1, 640 / A.width), w = Math.max(2, Math.round(A.width * k)), h = Math.max(2, Math.round(A.height * k)), still = !(A.seconds > 0.1), fps = still ? 1 : 4, px = w * h;
  const read = (f) => { const r = spawnSync(ffmpegBin(), ["-v", "error", "-i", f, "-vf", `${still ? "" : `fps=${fps},`}scale=${w}:${h}:flags=area,format=gray`, ...(still ? ["-frames:v", "1"] : []), "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 }); if (r.status !== 0) throw new Error(`Couldn't read ${f}.`); return r.stdout; };
  const p = read(a), q = read(b), n = Math.min(p.length, q.length) / px, [rx, ry, rw, rh] = (region || [0, 0, 0, 0]).map((v) => v * k), heat = Buffer.alloc(px); let outside = 0, inside = 0; const when = [];
  for (let f = 0; f < n; f++) { const t = f / fps, asked = seconds && t >= seconds[0] - 0.3 && t <= seconds[1] + 0.3; let here = 0; for (let i = 0; i < px; i++) { const d = Math.abs(p[f * px + i] - q[f * px + i]); if (d <= (still ? 10 : 18)) continue; const x = i % w, y = (i / w) | 0, inR = region ? x >= rx - 2 && x < rx + rw + 2 && y >= ry - 2 && y < ry + rh + 2 : false; if (region && seconds ? inR && asked : inR || asked) inside++; else { here++; heat[i] = Math.max(heat[i], Math.min(255, d * 3)); } } if (here / px > 0.002) when.push(+t.toFixed(2)); outside = Math.max(outside, here / px); }
  const longer = !still && Math.abs(A.seconds - B.seconds) > 0.2;
  if (out && outside > 0.002) { const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${w}x${h}`, "-i", "-", out], { input: heat }); if (r.status !== 0) out = undefined; } else out = undefined;
  return { ok: outside <= 0.002 && !longer, changedOutside: +(outside * 100).toFixed(2), changedInside: inside > 0, ...(when.length && !still ? { at: when.slice(0, 20) } : {}), ...(longer ? { length: [A.seconds, B.seconds] } : {}), ...(out ? { map: path.resolve(out) } : {}) };
}

if (isMain(import.meta.url)) run(async (argv) => {
  const [cmd, ...rest] = argv, a = readArgs(rest), film = a._[0]; if (!film || !fs.existsSync(film)) throw new Error("Usage: node film-fix.mjs poster|loud|joins|compare <film> …");
  needFfmpeg();
  if (cmd === "poster") return console.log(JSON.stringify({ out: poster(film, +a.at, target(film, a.out, "poster")), firstFrameFrom: +a.at }));
  if (cmd === "loud") return console.log(JSON.stringify(loud(film, +(a.lufs ?? -14), target(film, a.out, "loud"))));
  if (cmd === "joins") { const e = JSON.parse(fs.readFileSync(String(a.edl), "utf8")); return console.log(JSON.stringify(joins(film, e.keep_ranges || e, target(film, a.out, "clean"), +(a.fade ?? 30)))); }
  if (cmd !== "compare") throw new Error(`I don't know "${cmd}".`);
  if (!a._[1]) throw new Error("compare needs the old file and the new file.");
  const nums = (v, sep, n, what) => { if (!v) return undefined; const x = String(v).split(sep).map(Number); if (x.length !== n || x.some(Number.isNaN)) throw new Error(`--${what} should look like ${n === 4 ? "x,y,w,h" : "3-5"}.`); return x; };
  const r = compare(film, a._[1], { region: nums(a.region, ",", 4, "region"), seconds: nums(a.seconds, "-", 2, "seconds"), out: a.out });
  console.log(JSON.stringify(r)); if (!r.ok) process.exitCode = 2;
});
