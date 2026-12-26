#!/usr/bin/env node
// Where the beats fall in a track, and whether a film's cuts land on them. Free, needs ffmpeg.
//   node beats.mjs music.mp3 [--json]
//   node beats.mjs finished.mp4 --film finished.mp4        its own sound against its own cuts
// Prints seconds and, at 30 frames a second, frame numbers. Exit 3 = no steady beat (talk, ambience, a drifting tempo).
import path from "node:path";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { findBeats, offBeat, pcm } from "./lib/beats.mjs";
import { ffmpegBin } from "./lib/media.mjs";

async function main(argv) {
  const a = readArgs(argv, { flags: ["json"] }), [file] = a._; if (!file) throw new Error("Name a music file.");
  const b = findBeats(pcm(file, ffmpegBin()));
  if (a.film) { const { measure } = await import("./lib/film.mjs"), cuts = (await measure(path.resolve(a.film))).cuts; b.cuts = b.beats.length ? offBeat(cuts, b.beats) : []; }
  if (!b.steady) process.exitCode = 3;
  if (a.json) return console.log(JSON.stringify(b, null, 1));
  if (!b.steady) return console.log("No steady beat here, so don't cut to it. Cut on the words or the action.");
  console.log(`${b.bpm} beats a minute, one every ${(60 / b.bpm).toFixed(3)} s\nBeats (s): ${b.beats.join(", ")}\nFrames at 30 fps: ${b.beats.map((t) => Math.round(t * 30)).join(", ")}`);
  if (a.film && !b.cuts.length) console.log("No hard cuts found in the film, so there is nothing to line up. Soft fades don't count.");
  for (const c of b.cuts || []) console.log(`Cut at ${c.cut} s: ${c.on ? "on the beat" : `${Math.abs(c.off * 1000).toFixed(0)} ms ${c.off > 0 ? "late" : "early"}, the beat is at ${c.beat} s`}`);
}
if (isMain(import.meta.url)) run(main);
