#!/usr/bin/env node
// Video or audio → a word-by-word transcript, in the shape the cut tools read:
// { text, audio_duration_secs, words: [{ text, start, end, type: "word" }] }.
//
//   node transcribe.mjs <media> [--out file.json] [--provider gemini|groq|openai|elevenlabs] [--lang en-US]
//        [--words "Acme,TurboFold"] [--speakers] [--job name] [--max-cost 0.10] [--dry-run]
//
// Uses your Gemini key unless you name another provider: about $0.19 an hour, up to 8 hours, and it keeps every "um", which
// the cut tools need. Groq is about $0.04 an hour, ElevenLabs $0.20, OpenAI $0.36 (its whisper-1 stops on 26 Feb 2027).
// PAID. Needs an approved estimate or a budget (spend.mjs).
// Word timings are then corrected against real pauses measured with ffmpeg. --no-refine skips that; --silence-db -45 suits a
// noisy room. --words helps it spell names. --clean and --prompt apply to groq and openai only.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { ffmpegBin, needFfmpeg, pickProvider, transcribe } from "./lib/media.mjs";
import { TRANSCRIBE_MODELS } from "./lib/models.mjs";
import { price, usd } from "./lib/spend.mjs";
export { normalise, parseSilences, pickProvider, refineWithSilences, VERBATIM_PROMPT } from "./lib/media.mjs";

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["dry-run", "no-refine", "clean", "speakers"] }), media = a._[0];
  if (!media || !fs.existsSync(media)) throw new Error("usage: transcribe.mjs <media> [--out file.json] [--provider gemini|groq|openai|elevenlabs] [--lang en-US]");
  needFfmpeg();
  if (a["dry-run"]) {
    const secs = +execFileSync(ffmpegBin("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", media], { encoding: "utf8" });
    const model = a.model || TRANSCRIBE_MODELS[a.provider || pickProvider()], p = price({ kind: "transcribe", model, units: secs / 60 });
    return console.log(JSON.stringify({ model, minutes: +(secs / 60).toFixed(2), price: p.known ? usd(p.totalMicro) : p.why }));
  }
  console.log(JSON.stringify(await transcribe({ media, out: a.out, provider: a.provider, model: a.model, lang: a.lang, vocabulary: a.words ? String(a.words).split(",").map((s) => s.trim()).filter(Boolean) : undefined,
    speakers: a.speakers, clean: a.clean, prompt: a.prompt, refine: !a["no-refine"], silenceDb: Number(a["silence-db"] || -35), job: a.job, maxUsd: a["max-cost"] })));
});
