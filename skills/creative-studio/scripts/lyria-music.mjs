#!/usr/bin/env node
// Instrumental music from Google Lyria, on the same key as the images.
//
//   node lyria-music.mjs --out bed.mp3 --prompt "Instrumental only, no vocals. … 128 BPM …"            30-second clip, $0.04
//   node lyria-music.mjs --out song.mp3 --model song --prompt "…"                                       full song, $0.10
//   node lyria-music.mjs --dry-run …        the model and price, without sending anything
//
// PAID. Needs an approved estimate or a budget (spend.mjs). [--job name] [--max-cost 0.10]
// Output is a 44.1 kHz stereo MP3 with Google's inaudible SynthID mark. Length and tempo are steered only by the words.
// Tested 2026-12-09: one clip in 11 s; asked for 128 BPM, measured 127.3.
// Next step for a showreel: music-grid → splice-music → re-measure (kick phase must be ≈ 0) → mix (workflow 07).
import path from "node:path";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { makeMusic } from "./lib/media.mjs";
import { musicModel } from "./lib/models.mjs";
import { price, priceRows } from "./lib/spend.mjs";
export { extractAudio } from "./lib/media.mjs";
export const PRICES = Object.fromEntries(priceRows().filter((r) => r.kind === "music").map((r) => [r.model, r.usd]));

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["dry-run"] });
  if (!a.prompt || !a.out) throw new Error('Usage: node lyria-music.mjs --out <file.mp3> --prompt "<instrumental prompt>" [--model clip|song|<id>] [--dry-run]');
  if (a["dry-run"]) { const model = musicModel(a.model), p = price({ kind: "music", model }); return console.log(JSON.stringify({ model, price: p.known ? p.totalMicro / 1e6 : "unknown", out: path.resolve(a.out) })); }
  const r = await makeMusic({ prompt: a.prompt, out: a.out, model: a.model, job: a.job, maxUsd: a["max-cost"] });
  for (const w of r.warnings || []) console.warn(`! ${w}`);
  console.log(JSON.stringify(r));
});
