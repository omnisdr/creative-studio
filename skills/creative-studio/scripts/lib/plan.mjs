// Turn a short description of what a job needs into priced items. Shared by spend.mjs and the image server's estimate tool.
import fs from "node:fs";
import { imageModel, musicModel, speechSeconds, TRANSCRIBE_MODELS, VIDEO_MODEL, VOICE_MODEL } from "./models.mjs";

const num = (s, what) => { const n = Number(s); if (!(n > 0)) throw new Error(`"${s}" isn't a number of ${what}.`); return n; };
const secs = (s) => { const m = /^([\d.]+)\s*(s|sec|m|min)?$/i.exec(String(s).trim()); if (!m) throw new Error(`"${s}" isn't a length. Write 40s or 2m.`); return num(m[1], "seconds") * (/^m/i.test(m[2] || "") ? 60 : 1); };

// "6@2K", "6", "4@1K:flash"
export function parseImages(s) {
  const m = /^(\d+)(?:@([\w.]+))?(?::(.+))?$/.exec(String(s).trim()); if (!m) throw new Error(`--images ${s}: write it like 6@2K, or 6@2K:pro.`);
  return { kind: "image", count: num(m[1], "images"), tier: (m[2] || "2K").replace(/k$/, "K"), model: imageModel(m[3]) };
}
// "8s@720p", "2x8s@1080p", "3x5s:model-id"
export function parseVideo(s) {
  const m = /^(?:(\d+)\s*x\s*)?([\d.]+\s*s?)(?:@([\w.]+))?(?::(.+))?$/i.exec(String(s).trim()); if (!m) throw new Error(`--video ${s}: write it like 8s@720p, or 2x8s@1080p.`);
  return { kind: "video", count: m[1] ? num(m[1], "clips") : 1, units: secs(m[2]), tier: (m[3] || "720p").toLowerCase(), model: m[4] || VIDEO_MODEL };
}
export const voiceItem = (text, model = VOICE_MODEL) => ({ kind: "voice", model, units: speechSeconds(text), chars: String(text).length });
export function parseMusic(s) {
  const m = /^(\d+)?(?:[:x]?(clip|song|lyria[\w.-]+))?$/i.exec(String(s === true ? 1 : s).trim()); if (!m) throw new Error(`--music ${s}: write 1, 1:clip or 1:song.`);
  return { kind: "music", count: num(m[1] || 1, "tracks"), model: musicModel(m[2]) };
}
export const parseTranscribe = (s, provider = "gemini") => ({ kind: "transcribe", units: secs(s) / 60, model: TRANSCRIBE_MODELS[provider] || provider });

const all = (v) => (v === undefined ? [] : [].concat(v));
export function itemsFrom(a) {
  const items = [];
  if (a.plan) { const p = JSON.parse(fs.readFileSync(a.plan, "utf8")); items.push(...(Array.isArray(p) ? p : p.items)); }
  for (const v of [...all(a.images), ...all(a.stills)]) items.push(parseImages(v));
  for (const v of all(a.detailed)) items.push({ ...parseImages(v), thinking: "deep" });   // diagrams, layers, editable drawings
  for (const v of all(a.voice)) items.push({ kind: "voice", model: VOICE_MODEL, units: secs(v) });
  for (const v of all(a["voice-file"])) items.push(voiceItem(fs.readFileSync(v, "utf8")));
  for (const v of all(a.music)) items.push(parseMusic(v));
  for (const v of all(a.video)) items.push(parseVideo(v));
  for (const v of all(a.transcribe)) items.push(parseTranscribe(v, a["transcribe-with"]));
  if (a["cap-each"]) for (const it of items) it.capEachUsd = num(a["cap-each"], "dollars");
  return items;
}
