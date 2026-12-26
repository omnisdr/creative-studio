#!/usr/bin/env node
// Adds sound effects to a film. The sounds are made here: free, offline, no licence to check.
//
//   node sfx.mjs list
//   node sfx.mjs make whoosh --out whoosh.wav
//   node sfx.mjs add film.mp4 --events events.json [--under -18] [--out film-sfx.mp4]
//
// events.json: [{ "at": 1.2, "sound": "whoosh" }, { "at": 3, "file": "door.wav", "gain": -4 }]
// "at" is the moment of the action; the loudest point of the sound lands exactly there. Effects sit --under dB
// below the voice and music, and dip further while someone is speaking. Use few: one per real movement.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readArgs, run } from "./lib/args.mjs";
import { ffmpegBin, needFfmpeg, pcmToWav } from "./lib/media.mjs";
import { lay, RATE, sound, SOUNDS } from "./lib/sfx.mjs";
import { probe } from "./lib/video/files.mjs";

const wav = (f32) => { const b = Buffer.alloc(f32.length * 2); for (let i = 0; i < f32.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, f32[i])) * 32767), i * 2); return pcmToWav(b, RATE); };
const load = (f) => { const r = spawnSync(ffmpegBin(), ["-v", "error", "-i", f, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`Couldn't read the sound ${f}.`); return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.length & ~3))); };

run(async (argv) => {
  const [cmd, ...rest] = argv, a = readArgs(rest);
  if (cmd === "list" || !cmd) return console.log(Object.entries(SOUNDS).map(([k, v]) => `${k.padEnd(9)} ${v.use}`).join("\n"));
  if (cmd === "make") { if (!a.out) throw new Error("Where to? --out sound.wav"); fs.writeFileSync(a.out, wav(sound(a._[0]))); return console.log(JSON.stringify({ out: path.resolve(a.out), hit: SOUNDS[a._[0]].hit })); }
  const film = a._[0]; if (cmd !== "add" || !film || !a.events) throw new Error("Usage: node sfx.mjs add film.mp4 --events events.json");
  needFfmpeg(); const i = probe(film); if (!i?.width) throw new Error(`${film} isn't a film.`);
  const events = JSON.parse(fs.readFileSync(a.events, "utf8")); for (const e of events) if (!(e.at >= 0 && e.at <= i.seconds)) throw new Error(`An effect at ${e.at} s is outside the film (${i.seconds} s).`);
  const out = path.resolve(a.out || film.replace(/(\.[^.]+)$/, "-sfx$1")); if (out === path.resolve(film)) throw new Error("Save it under a new name, so the original stays.");
  const { pcm, placed } = lay(events, i.seconds, (f) => load(path.resolve(path.dirname(a.events), f))), tmp = `${out}.sfx.wav`; fs.writeFileSync(tmp, wav(pcm.map((v) => v * 0.7)));
  const down = +(a.under ?? -18) + 14;   // the bed sits at about -14 LUFS; peaks of the effects at 0.63
  const graph = i.sound ? `[0:a]aresample=${RATE},aformat=channel_layouts=stereo,asplit[bed][key];[1:a]volume=${down}dB,aformat=channel_layouts=stereo[fx];[fx][key]sidechaincompress=threshold=0.05:ratio=3:attack=5:release=180[fxd];[bed][fxd]amix=inputs=2:normalize=0,alimiter=limit=0.84:level=0[a]` : `[1:a]volume=${down + 6}dB,alimiter=limit=0.84:level=0[a]`;
  try { const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", "-i", film, "-i", tmp, "-filter_complex", graph, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], { encoding: "utf8" }); if (r.status !== 0) throw new Error(`ffmpeg stopped: ${r.stderr.slice(0, 300)}`); } finally { fs.rmSync(tmp, { force: true }); }
  console.log(JSON.stringify({ out, placed }));
});
