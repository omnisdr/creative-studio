#!/usr/bin/env node
// Voice-over from Gemini, on the same key as the images. No extra account.
//
//   node tts-gemini.mjs --out vo.wav --text "Script…" [--voice Charon] [--style "fast, energetic"] [--job name] [--max-cost 0.05]
//   node tts-gemini.mjs --out vo.wav --text-file script.txt
//   node tts-gemini.mjs --dry-run …        the price, without sending anything
//
// PAID, though tiny: a 40-second voice-over is about a cent. Needs an approved estimate or a budget (spend.mjs).
// Output: 24 kHz mono 16-bit WAV. Voices: Charon (informative), Puck (upbeat), Kore (firm), Orus (firm), Fenrir (excitable),
// Achird (friendly), Sadachbia (lively), Aoede (breezy). --style becomes an inline [tag]; never write direction into
// --text, because it gets spoken.
import fs from "node:fs";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { makeVoice } from "./lib/media.mjs";
import { VOICE_MODEL } from "./lib/models.mjs";
import { voiceItem } from "./lib/plan.mjs";
import { price, usd } from "./lib/spend.mjs";
export { pcmToWav, unwrapWav } from "./lib/media.mjs";

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["dry-run"] });
  const text = a.text ?? (a["text-file"] && fs.readFileSync(a["text-file"], "utf8").trim());
  if (!a.out || !text) throw new Error('Usage: node tts-gemini.mjs --out vo.wav (--text "…" | --text-file f.txt) [--voice Charon] [--style "…"]');
  if (a["dry-run"]) { const it = voiceItem(text, a.model || VOICE_MODEL), p = price(it); return console.log(JSON.stringify({ model: it.model, secs: it.units, price: p.known ? usd(p.totalMicro) : p.why })); }
  console.log(JSON.stringify(await makeVoice({ text, out: a.out, voice: a.voice, style: a.style, model: a.model, job: a.job, maxUsd: a["max-cost"] })));
});
