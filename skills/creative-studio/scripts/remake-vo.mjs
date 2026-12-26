#!/usr/bin/env node
// Clickless voiceover pause compression + pacing assembler for reference-ad remakes.
// Pure Node.js (zero Python/numpy dependency); reuses unwrapWav/pcmToWav from tts-gemini.mjs.
//
//   node remake-vo.mjs --script script.json --seg-dir audio/seg --out audio/vo-fit.wav [options]
//
// script.json shape:
//   { "end": 39.25, "segments": [{ "id": "A", "at": 0.0, "text": "Opening line." }, ...] }
//
// Modes:
//   --mode smooth   (default) sequential natural delivery at --tempo (0.95) with punctuation breaths
//   --mode tight    frame-exact delivery squeezed into each segment's reference window (atempo <= --max-tempo)

import "./lib/help.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ffmpegBin as ffmpegPath, needFfmpeg } from "./lib/media.mjs";
import { unwrapWav, pcmToWav } from "./tts-gemini.mjs";
import { isMain } from "./lib/args.mjs";

export const DEFAULT_GAPS = { ".": 0.38, "?": 0.38, "!": 0.38, ",": 0.20, "": 0.06 };

export function wavToFloat32(buf) {
  const inner = unwrapWav(buf);
  if (!inner) throw new Error("Input is not a valid RIFF/WAVE file");
  const { pcm, rate, channels } = inner;
  const n = Math.floor(pcm.length / 2 / channels);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (let c = 0; c < channels; c++) v += pcm.readInt16LE((i * channels + c) * 2); samples[i] = v / channels; }
  return { samples, rate };
}

export function float32ToWav(samples, rate = 24000) {
  const pcm = Buffer.allocUnsafe(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-32768, Math.min(32767, Math.round(samples[i])));
    pcm.writeInt16LE(v, i * 2);
  }
  return pcmToWav(pcm, rate, 1, 16);
}

// Find sample ranges to keep: voiced region plus head/tail padding, with internal silences
// longer than maxPause compressed symmetrically (half kept on each side + crossfade margin).
export function findVoiceSpans(samples, sr, opts = {}) {
  const maxPause = opts.maxPause ?? 0.20;
  const frameSec = opts.frameSec ?? 0.01;
  const head = opts.head ?? 0.03;
  const tail = opts.tail ?? 0.10;
  const xfade = opts.xfade ?? 0.012;
  const threshDb = opts.threshDb ?? -40;

  const n = Math.max(1, Math.floor(sr * frameSec));
  const numFrames = Math.ceil(samples.length / n);
  const voiced = new Uint8Array(numFrames);
  let first = -1, last = -1;

  for (let f = 0; f < numFrames; f++) {
    const start = f * n;
    const end = Math.min(samples.length, start + n);
    let sumSq = 0;
    for (let i = start; i < end; i++) sumSq += samples[i] * samples[i];
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    const db = 20 * Math.log10(rms / 32768 + 1e-9);
    if (db > threshDb) {
      voiced[f] = 1;
      if (first === -1) first = f;
      last = f;
    }
  }

  if (first === -1) return [[0, samples.length]];

  const b = last + 1;
  const start = Math.max(0, first * n - Math.floor(head * sr));
  const end = Math.min(samples.length, b * n + Math.floor(tail * sr));
  const half = Math.floor((maxPause * sr) / 2) + Math.floor((xfade * sr) / 2);

  const spans = [];
  let cur = start;
  let k = first;
  while (k < b) {
    if (voiced[k]) { k++; continue; }
    let j = k;
    while (j < b && !voiced[j]) j++;
    const p0 = k * n, p1 = j * n;
    if (p1 - p0 > 2 * half) {
      spans.push([cur, p0 + half]);
      cur = p1 - half;
    }
    k = j;
  }
  spans.push([cur, end]);
  return spans;
}

// Join kept spans with equal-power (cos/sin) crossfades placed inside silence, plus edge fades.
export function joinSpansCrossfade(samples, spans, sr, opts = {}) {
  const xfade = opts.xfade ?? 0.012;
  const fadeIn = opts.fadeIn ?? 0.005;
  const fadeOut = opts.fadeOut ?? 0.07;

  const xf = Math.max(1, Math.floor(xfade * sr));
  const fo = new Float32Array(xf);
  const fi = new Float32Array(xf);
  for (let i = 0; i < xf; i++) {
    const t = xf === 1 ? 0 : (i / (xf - 1)) * (Math.PI / 2);
    fo[i] = Math.cos(t);
    fi[i] = Math.sin(t);
  }

  // Compute total output length up front.
  let total = spans[0][1] - spans[0][0];
  for (let s = 1; s < spans.length; s++) {
    const len = spans[s][1] - spans[s][0];
    const ov = Math.min(xf, total, len);
    total += len - ov;
  }

  const out = new Float32Array(total);
  let writePos = spans[0][1] - spans[0][0];
  out.set(samples.subarray(spans[0][0], spans[0][1]), 0);

  for (let s = 1; s < spans.length; s++) {
    const seg = samples.subarray(spans[s][0], spans[s][1]);
    const ov = Math.min(xf, writePos, seg.length);
    const base = writePos - ov;
    for (let i = 0; i < ov; i++) {
      const idx = ov === xf ? i : Math.floor((i / Math.max(1, ov - 1)) * (xf - 1));
      out[base + i] = out[base + i] * fo[idx] + seg[i] * fi[idx];
    }
    if (seg.length > ov) {
      out.set(seg.subarray(ov), writePos);
      writePos += seg.length - ov;
    }
  }

  const a = Math.min(Math.floor(fadeIn * sr), out.length);
  for (let i = 0; i < a; i++) out[i] *= a <= 1 ? 1 : i / (a - 1);

  const b = Math.min(Math.floor(fadeOut * sr), out.length);
  const tailStart = out.length - b;
  for (let i = 0; i < b; i++) {
    const c = Math.cos((i / Math.max(1, b - 1)) * (Math.PI / 2));
    out[tailStart + i] *= c * c;
  }

  return out;
}

export function gapAfterText(text, gaps = DEFAULT_GAPS) {
  const m = /([.,?!])$/.exec(String(text || "").trim());
  const key = m ? m[1] : "";
  return gaps[key] ?? gaps[""] ?? 0.06;
}

export function planSmoothPlacements(segments, durations, opts = {}) {
  const tempo = opts.tempo ?? 0.95;
  const tail = opts.tail ?? 0.10;
  const start = opts.start ?? 0.08;
  const hold = opts.hold ?? 1.9;
  const gaps = opts.gaps ?? DEFAULT_GAPS;

  let at = start;
  const lines = [];
  for (let i = 0; i < segments.length; i++) {
    const speech = Math.max(0.05, durations[i] - tail / tempo);
    lines.push({
      id: segments[i].id,
      at: +at.toFixed(3),
      end: +(at + speech).toFixed(3),
      tempo,
    });
    at += speech + gapAfterText(segments[i].text, gaps);
  }
  const end = lines.length ? +(lines[lines.length - 1].end + hold).toFixed(3) : +(start + hold).toFixed(3);
  return { end, lines };
}

function runAtempo(ff, srcPath, outPath, tempo, sr) {
  // Chain atempo filters if outside [0.5, 2.0].
  const filters = [];
  let rem = tempo;
  while (rem > 2.0) { filters.push("atempo=2.0"); rem /= 2.0; }
  while (rem < 0.5) { filters.push("atempo=0.5"); rem /= 0.5; }
  filters.push(`atempo=${rem.toFixed(4)}`);
  const r = spawnSync(ff, ["-v", "error", "-y", "-i", srcPath, "-af", filters.join(","), "-ar", String(sr), "-ac", "1", outPath], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg atempo failed on ${srcPath}: ${r.stderr}`);
}

function main(argv) {
  const get = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  const scriptFile = get("script");
  const segDir = get("seg-dir");
  const outWav = get("out");
  if (!scriptFile || !segDir || !outWav) {
    console.error("Usage: node remake-vo.mjs --script script.json --seg-dir audio/seg --out audio/vo-fit.wav [--mode smooth|tight] [--tempo 0.95] [--max-pause 0.20] [--max-tempo 1.31] [--hold 1.9] [--placed audio/placed.json]");
    process.exit(1);
  }

  const mode = get("mode", "smooth");
  const tempo = +get("tempo", mode === "smooth" ? "0.95" : "1.0");
  const maxPause = +get("max-pause", mode === "smooth" ? "0.20" : "0.07");
  const maxTempo = +get("max-tempo", "1.31");
  const start = +get("start", "0.08");
  const hold = +get("hold", "1.9");
  const tail = +get("tail", "0.10");
  const sr = +get("sr", "24000");
  const placedFile = get("placed", path.join(path.dirname(path.resolve(outWav)), "placed.json"));

  const spec = JSON.parse(fs.readFileSync(scriptFile, "utf8"));
  const segs = spec.segments || [];
  if (!segs.length) throw new Error("script.json has no segments");

  needFfmpeg();
  const ff = ffmpegPath();
  const absSegDir = path.resolve(segDir);
  const clips = [];
  const fitReport = [];

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const rawPath = path.join(absSegDir, `${s.id}.wav`);
    const tightPath = path.join(absSegDir, `${s.id}.tight.wav`);
    const fitPath = path.join(absSegDir, `${s.id}.fit.wav`);

    const { samples, rate } = wavToFloat32(fs.readFileSync(rawPath));
    const spans = findVoiceSpans(samples, rate, { maxPause, tail });
    const tightened = joinSpansCrossfade(samples, spans, rate);
    fs.writeFileSync(tightPath, float32ToWav(tightened, rate));

    let segTempo = tempo;
    if (mode === "tight") {
      const nxt = i + 1 < segs.length ? segs[i + 1].at : spec.end;
      const win = Math.max(0.1, nxt - s.at - 0.06);
      const speech = tightened.length / rate - tail;
      segTempo = speech > win ? Math.min(maxTempo, speech / win) : 1.0;
      fitReport.push({
        id: s.id,
        win: +win.toFixed(2),
        dur: +(tightened.length / rate).toFixed(2),
        joins: spans.length - 1,
        factor: +(speech / win).toFixed(2),
        appliedTempo: +segTempo.toFixed(3),
      });
    } else {
      fitReport.push({
        id: s.id,
        dur: +(tightened.length / rate).toFixed(2),
        joins: spans.length - 1,
        appliedTempo: segTempo,
      });
    }

    runAtempo(ff, tightPath, fitPath, segTempo, sr);
    const fitted = wavToFloat32(fs.readFileSync(fitPath)).samples;
    clips.push({ id: s.id, samples: fitted, dur: fitted.length / sr, tempo: segTempo, refAt: s.at });
  }

  let placed, totalEnd;
  if (mode === "smooth") {
    const plan = planSmoothPlacements(segs, clips.map((c) => c.dur), { tempo, tail, start, hold });
    placed = plan.lines;
    totalEnd = plan.end;
  } else {
    totalEnd = +(spec.end ?? (clips[clips.length - 1].refAt + clips[clips.length - 1].dur)).toFixed(3);
    placed = clips.map((c) => ({
      id: c.id,
      at: +c.refAt.toFixed(3),
      end: +(c.refAt + Math.max(0.05, c.dur - tail / c.tempo)).toFixed(3),
      tempo: +c.tempo.toFixed(3),
    }));
  }

  const totalSamples = Math.ceil(totalEnd * sr);
  const track = new Float32Array(totalSamples + sr);
  for (let i = 0; i < clips.length; i++) {
    const offset = Math.floor(placed[i].at * sr);
    const x = clips[i].samples;
    for (let k = 0; k < x.length && offset + k < track.length; k++) track[offset + k] += x[k];
  }

  const absOut = path.resolve(outWav);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, float32ToWav(track.subarray(0, totalSamples), sr));
  fs.writeFileSync(path.resolve(placedFile), JSON.stringify({ mode, end: totalEnd, sr, lines: placed, fit: fitReport }, null, 2));

  console.log(JSON.stringify({ ok: true, mode, out: absOut, placed: path.resolve(placedFile), end: totalEnd, lines: placed.length }));
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error("✖", e.message); process.exit(1); }
}
