#!/usr/bin/env node
// Build a frame-snapped timeline.json (shots + captions + word timings) for reference-ad remakes.
// Supports both frame-exact cuts and v3 smooth re-anchoring (re-anchors each cut to its spoken word,
// enforces >= minShot by borrowing from the longer neighbour or merging, and prevents flash captions).
//
//   node remake-timeline.mjs --shots shots.json --words words.json --out timeline.json [options]
//
// shots.json shape:
//   [ { "at": 0, "v": "site", "layout": "split", "capY": 960, "cta": false }, ... ]
// words.json shape (either array of { w, s, e, seg } or transcribe.mjs { words: [{ text, start, end }] }):
//   [ { "w": "More", "s": 0.08, "e": 0.24, "seg": "A" }, ... ]

import "./lib/help.mjs";
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib/args.mjs";

export function normalizeWords(raw) {
  const list = Array.isArray(raw) ? raw : (raw?.words || []);
  return list
    .filter((w) => w && (w.type === undefined || w.type === "word"))
    .map((w) => ({
      w: String(w.w ?? w.text ?? "").trim(),
      s: Number(w.s ?? w.start ?? 0),
      e: Number(w.e ?? w.end ?? 0),
      seg: w.seg ?? "0",
    }))
    .filter((w) => w.w.length > 0);
}

export function snapToFrames(times, fps = 30) {
  return times.map((t) => Math.round(t * fps) / fps);
}

// Re-anchor reference cut times onto new word timings: keep the same word index and offset (±maxOffset).
export function remapCutsToWords(cutTimes, refWords, newWords, opts = {}) {
  const maxOffset = opts.maxOffset ?? 0.2;
  if (!refWords.length || !newWords.length) return cutTimes.slice();
  return cutTimes.map((c, idx) => {
    if (idx === 0) return 0;
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < refWords.length; i++) {
      const d = Math.abs(refWords[i].s - c);
      if (d < bestDiff) { bestDiff = d; best = i; }
    }
    const targetIdx = Math.min(best, newWords.length - 1);
    const delta = Math.max(-maxOffset, Math.min(maxOffset, c - refWords[best].s));
    return Math.max(0, newWords[targetIdx].s + delta);
  });
}

// Ensure every shot is at least minShot seconds long by borrowing time from the longer neighbour
// or merging the shortest shot into it. Returns { cuts, shots, fixes }.
export function enforceMinShot(cutBoundaries, shotSpecs, minShot = 1.0) {
  const cuts = cutBoundaries.slice();
  const shots = shotSpecs.slice();
  const fixes = [];

  while (shots.length > 1) {
    let minIdx = 0;
    let minDur = Infinity;
    for (let i = 0; i < shots.length; i++) {
      const dur = cuts[i + 1] - cuts[i];
      if (dur < minDur) { minDur = dur; minIdx = i; }
    }
    if (minDur >= minShot - 1e-9) break;

    const neighbors = [];
    if (minIdx > 0) neighbors.push(minIdx - 1);
    if (minIdx + 1 < shots.length) neighbors.push(minIdx + 1);
    const nb = neighbors.reduce((a, b) => ((cuts[b + 1] - cuts[b]) > (cuts[a + 1] - cuts[a]) ? b : a));

    const nbDur = cuts[nb + 1] - cuts[nb];
    const need = minShot - minDur;
    const edge = nb < minIdx ? minIdx : minIdx + 1;

    if (nbDur - need >= minShot - 1e-9) {
      cuts[edge] += nb < minIdx ? -need : need;
      fixes.push(`${shots[minIdx].v} +${need.toFixed(2)}s from ${shots[nb].v}`);
    } else {
      fixes.push(`${shots[minIdx].v} merged into ${shots[nb].v}`);
      cuts.splice(edge, 1);
      shots.splice(minIdx, 1);
    }
  }

  return { cuts, shots, fixes };
}

// Group words into concise captions (no cross-segment spans, no flash captions < minCap).
export function buildCaptions(words, end, opts = {}) {
  const maxWords = opts.maxWords ?? 4;
  const maxChars = opts.maxChars ?? 24;
  const minCap = opts.minCap ?? 0.7;
  const maxMergedChars = opts.maxMergedChars ?? 32;
  const tailHold = opts.tailHold ?? 0.45;

  const caps = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    caps.push({
      text: cur.map((x) => x.w).join(" "),
      a: cur[0].s,
      segEnd: cur[cur.length - 1].e,
      seg: cur[0].seg,
    });
    cur = [];
  };

  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (cur.length && cur[cur.length - 1].seg !== w.seg) flush();
    cur.push(w);
    const txt = cur.map((x) => x.w).join(" ");
    const nxt = k + 1 < words.length && words[k + 1].seg === w.seg ? words[k + 1] : null;
    const punct = /[.,?!]$/.test(w.w);
    const orphan = Boolean(nxt && /[.,?!]$/.test(nxt.w) && txt.length + nxt.w.length < 30);
    if ((punct && cur.length >= 2) || ((cur.length >= maxWords || txt.length >= maxChars) && !orphan) || cur.length >= 6) {
      flush();
    }
  }
  flush();

  let k = 0;
  while (k < caps.length) {
    const c = caps[k];
    const dur = c.segEnd - c.a;
    const mates = [k + 1, k - 1].filter(
      (m) => m >= 0 && m < caps.length && caps[m].seg === c.seg && caps[m].text.length + c.text.length + 1 <= maxMergedChars
    );
    if (dur < minCap && mates.length) {
      const [lo, hi] = [k, mates[0]].sort((a, b) => a - b);
      const a = caps[lo], b = caps[hi];
      caps.splice(lo, 2, { text: `${a.text} ${b.text}`, a: a.a, segEnd: b.segEnd, seg: a.seg });
      k = lo;
    } else {
      k++;
    }
  }

  for (let i = 0; i < caps.length; i++) {
    const nxt = i + 1 < caps.length ? caps[i + 1].a : end;
    caps[i].b = +Math.min(nxt, caps[i].segEnd + tailHold).toFixed(3);
    caps[i].a = +caps[i].a.toFixed(3);
    caps[i].segEnd = +caps[i].segEnd.toFixed(3);
  }
  return caps;
}

function main(argv) {
  const get = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  const shotsFile = get("shots");
  const wordsFile = get("words");
  const outFile = get("out");
  if (!shotsFile || !wordsFile || !outFile) {
    console.error("Usage: node remake-timeline.mjs --shots shots.json --words words.json --out timeline.json [--ref-words words_v1.json] [--placed placed.json | --end 45.5] [--fps 30] [--min-shot 1.0] [--drop flash]");
    process.exit(1);
  }

  const fps = +get("fps", "30");
  const minShot = +get("min-shot", "1.0");
  const dropSet = new Set((get("drop", "") || "").split(",").map((s) => s.trim()).filter(Boolean));

  const words = normalizeWords(JSON.parse(fs.readFileSync(wordsFile, "utf8")));
  const refWordsFile = get("ref-words");
  const refWords = refWordsFile ? normalizeWords(JSON.parse(fs.readFileSync(refWordsFile, "utf8"))) : null;

  const placedFile = get("placed");
  const rawEnd = get("end")
    ? +get("end")
    : placedFile
      ? JSON.parse(fs.readFileSync(placedFile, "utf8")).end
      : (words.length ? words[words.length - 1].e + 1.5 : 30);
  const end = Math.round(rawEnd * fps) / fps;

  let rawShots = JSON.parse(fs.readFileSync(shotsFile, "utf8"));
  if (!Array.isArray(rawShots) || !rawShots.length) throw new Error("shots.json must be a non-empty array");
  rawShots = rawShots.filter((s) => !dropSet.has(s.v));

  let startTimes = rawShots.map((s) => Number(s.at ?? s.a ?? 0));
  if (refWords) {
    startTimes = remapCutsToWords(startTimes, refWords, words);
  }
  // Keep cut times strictly non-decreasing before min-shot enforcement.
  for (let i = 1; i < startTimes.length; i++) {
    if (startTimes[i] < startTimes[i - 1]) startTimes[i] = startTimes[i - 1];
  }

  const enforced = minShot > 0
    ? enforceMinShot([...startTimes, end], rawShots, minShot)
    : { cuts: [...startTimes, end], shots: rawShots, fixes: [] };
  const snapped = snapToFrames(enforced.cuts, fps);

  const shots = enforced.shots.map((s, i) => ({
    i,
    a: snapped[i],
    b: snapped[i + 1],
    v: s.v,
    layout: s.layout || "full",
    capY: s.capY ?? (s.layout === "split" ? 960 : 1510),
    cta: Boolean(s.cta),
  }));

  const caps = buildCaptions(words, end, {
    minCap: +get("min-cap", "0.7"),
    maxMergedChars: +get("max-cap-chars", "32"),
  });

  const out = { shots, caps, words, end, fps };
  const absOut = path.resolve(outFile);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, JSON.stringify(out, null, 2));

  console.log(JSON.stringify({
    ok: true,
    out: absOut,
    shots: shots.length,
    caps: caps.length,
    end,
    frames: Math.round(end * fps),
    fixes: enforced.fixes,
  }));
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error("✖", e.message); process.exit(1); }
}
