// Voice, music and transcripts from paid APIs. Used by the scripts and by the image server's tools.
// Every call goes through paid(): it needs an approval, reserves the money first, and records what happened.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { noteAiFile } from "./ai-use.mjs";
import { call, googleHeaders, googleUrl } from "./http.mjs";
import { findKey, needKey } from "./keys.mjs";
import { musicModel, speechSeconds, TRANSCRIBE_MODELS, VOICE_MODEL } from "./models.mjs";
import { jobOf, paid, priceRow } from "./spend.mjs";

const save = (out, buf) => { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, buf); return path.resolve(out); };
/** An error status is free at Google (its billing page says so), but an answer without the file may still have cost something, so it stays counted. */
const noFile = (what, json) => Object.assign(new Error(`The model answered without ${what}. ${blocked(json)}`.trim()), { answered: true });
const blocked = (json) => { const c = json?.candidates?.[0]?.finishReason || json?.promptFeedback?.blockReason || json?.status; return c && c !== "STOP" ? `Reason given: ${c}. Try different wording.` : "Try again, or change the wording."; };

// ── WAV ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// If buf is a RIFF/WAVE file, return its PCM "data" chunk and sample rate (other chunks, e.g. metadata, dropped).
export function unwrapWav(buf) {
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12, rate = 24000, channels = 1, pcm = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), size = buf.readUInt32LE(off + 4), body = off + 8;
    if (id === "fmt ") { rate = buf.readUInt32LE(body + 4); channels = buf.readUInt16LE(body + 2) || 1; }
    if (id === "data") pcm = buf.subarray(body, Math.min(buf.length, body + size));
    off = body + size + (size & 1);   // chunks are word-aligned
  }
  return pcm ? { pcm, rate, channels } : null;
}
export function pcmToWav(pcm, rate = 24000, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * bits / 8, 28); h.writeUInt16LE(channels * bits / 8, 32);
  h.writeUInt16LE(bits, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// ── voice ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export const VOICES = { Charon: "informative", Puck: "upbeat", Kore: "firm", Orus: "firm", Fenrir: "excitable", Achird: "friendly", Sadachbia: "lively", Aoede: "breezy" };

export async function makeVoice({ text, out, voice = "Charon", style, model = VOICE_MODEL, job = jobOf([out]), maxUsd }) {
  if (!text?.trim() || !out) throw new Error("A voice-over needs its words and a file to save to.");
  // Direction is an inline audio tag: "[fast, energetic] text". Tested 2026-12-09 on gemini-3.8-flash-tts: a prose
  // direction ("Say this quickly: …") is read ALOUD, systemInstruction is rejected (400), a [tag] is obeyed and not spoken.
  const prompt = style ? `[${style.replace(/^\[|\]$/g, "")}] ${text}` : text;
  const key = needKey("gemini"), t0 = Date.now(), secs = speechSeconds(text);
  const r = await paid(job, { kind: "voice", model, units: secs, chars: text.length, tool: "voice" }, async () => {
    const json = await call(googleUrl(`v1beta/models/${model}:generateContent`), {
      method: "POST", who: "Gemini voice", headers: { "x-goog-api-key": key },
      json: { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } },
    });
    const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part) throw noFile("any speech", json);
    let rate = +(/rate=(\d+)/.exec(part.inlineData.mimeType || "")?.[1] || 24000), pcm = Buffer.from(part.inlineData.data, "base64");
    // gemini-3.8-flash-tts returns a full WAV (RIFF header + a provenance metadata chunk), not raw PCM. Wrapping it
    // again played the header as a click and the metadata as ~170 ms of static at the end of every line (2026-12-09).
    const inner = unwrapWav(pcm); if (inner) ({ pcm, rate } = inner);
    const file = save(out, pcmToWav(pcm, rate)), real = pcm.length / (rate * 2), row = priceRow(model, "voice");
    return { value: { out: file, secs: +real.toFixed(2) }, output: file, actualUsd: row ? row.usd * real + (row.perThousandChars || 0) * text.length / 1000 : undefined };
  }, { maxUsd });
  noteAiFile(out, { kind: "voice", tool: "gemini-tts", model, role: "narration", realistic: true });
  return { ok: true, model, voice, ...r.value, usd: r.usd, leftUsd: r.leftMicro / 1e6, tookSecs: +((Date.now() - t0) / 1000).toFixed(1) };
}

// ── music ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Pull the first audio block (base64 + mime) and any text out of an Interactions response. */
export function extractAudio(json) {
  const blocks = (json?.steps ?? []).filter((s) => s?.type === "model_output").flatMap((s) => s.content ?? []);
  const audio = blocks.find((b) => b?.type === "audio") ?? json?.output_audio ?? null;
  const text = blocks.filter((b) => b?.type === "text").map((b) => b.text).join(" ") || json?.output_text || "";
  if (!audio?.data) return null;
  return { data: audio.data, mime: audio.mime_type ?? audio.mimeType ?? "audio/mpeg", text };
}

export async function makeMusic({ prompt, out, model, job = jobOf([out]), maxUsd }) {
  if (!prompt?.trim() || !out) throw new Error("Music needs a description and a file to save to.");
  const id = musicModel(model), key = needKey("gemini"), t0 = Date.now(), warnings = [];
  if (!/no vocals|instrumental/i.test(prompt)) warnings.push("The description doesn't say 'Instrumental only, no vocals', so it may sing.");
  const r = await paid(job, { kind: "music", model: id, tool: "music" }, async () => {
    const json = await call(googleUrl("v1beta/interactions"), { method: "POST", who: "Lyria", headers: googleHeaders(key), json: { model: id, input: prompt, store: false } });
    const audio = extractAudio(json); if (!audio) throw noFile("any music", json);
    const file = save(out, Buffer.from(audio.data, "base64"));
    return { value: { out: file, mime: audio.mime, text: audio.text.slice(0, 200) }, output: file };
  }, { maxUsd });
  noteAiFile(out, { kind: "music", tool: "lyria", model: id, role: "music bed", person: false, realistic: true });
  return { ok: true, model: id, ...r.value, usd: r.usd, leftUsd: r.leftMicro / 1e6, tookSecs: +((Date.now() - t0) / 1000).toFixed(1), warnings: warnings.length ? warnings : undefined };
}

// ── transcripts ─────────────────────────────────────────────────────────────────────────────────────────────────────
const STT = {
  groq: { url: "https://api.groq.com/openai/v1/audio/transcriptions", who: "Groq" },
  openai: { url: "https://api.openai.com/v1/audio/transcriptions", who: "OpenAI" },
  elevenlabs: { url: "https://api.elevenlabs.io/v1/speech-to-text", who: "ElevenLabs" },
  gemini: { who: "Gemini transcription" },
};
const ENV_OF = { gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY", openai: "OPENAI_API_KEY", elevenlabs: "ELEVENLABS_API_KEY" };
const ORDER = ["gemini", "groq", "openai", "elevenlabs"];
const MAX_UPLOAD = 25 * 1024 * 1024, MAX_INLINE = 14 * 1024 * 1024;
export const VERBATIM_PROMPT = "Umm, so so I- I was, like, the the thing is, uh, it it took, it took a while. Hmm, okay.";

export function pickProvider(requested, env) {
  const has = (p) => (env ? Boolean(env[ENV_OF[p]] || (p === "gemini" && env.GOOGLE_API_KEY)) : Boolean(findKey(p)));
  if (requested) {
    if (!STT[requested]) throw new Error(`unknown provider: ${requested} (${ORDER.join(" | ")})`);
    if (!has(requested)) throw new Error(`${ENV_OF[requested]} is not set`);
    return requested;
  }
  const found = ORDER.find(has);
  if (!found) throw new Error("No transcription key set. Your Gemini key covers it (GEMINI_API_KEY); GROQ_API_KEY, OPENAI_API_KEY and ELEVENLABS_API_KEY work too.");
  return found;
}

const secsOf = (v) => (typeof v === "number" ? v : parseFloat(String(v ?? "")));
// Every provider's answer in one shape: { text, audio_duration_secs, words: [{ text, start, end, type: "word", speaker? }] }.
export function normalise(provider, json) {
  let words, text = json.text;
  if (provider === "gemini") {
    const blocks = (json.steps || []).flatMap((s) => s.content || []);
    words = blocks.flatMap((b) => b.annotations || []).filter((a) => a.type === "word_info" && a.start_offset !== undefined)
      .map((a) => ({ text: String(a.text).trim(), start: secsOf(a.start_offset), end: secsOf(a.end_offset), type: "word", ...(a.speaker ? { speaker: a.speaker } : {}) }));
    text = json.output_text ?? blocks.filter((b) => b.type === "text").map((b) => b.text).join(" ");
  } else if (provider === "elevenlabs") {
    words = (json.words || []).filter((w) => w.type === undefined || w.type === "word").map((w) => ({ text: String(w.text).trim(), start: +w.start, end: +w.end, type: "word" }));
  } else {
    words = (json.words || []).map((w) => ({ text: String(w.word ?? w.text).trim(), start: +w.start, end: +w.end, type: "word" }));
  }
  words = words.filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
  const duration = +(json.duration ?? json.audio_duration_secs ?? (words.length ? words[words.length - 1].end : 0));
  return { text: String(text || words.map((w) => w.text).join(" ")).trim(), audio_duration_secs: duration, words };
}

// Parse `ffmpeg -af silencedetect` stderr into [{start, end}].
export function parseSilences(stderr, duration = Infinity) {
  const out = []; let open = null;
  for (const m of String(stderr).matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === "start") open = Math.max(0, +m[2]);
    else if (open !== null) { out.push({ start: open, end: +m[2] }); open = null; }
  }
  if (open !== null && Number.isFinite(duration)) out.push({ start: open, end: duration });
  return out;
}

// Whisper often stretches a word across the pause next to it ("And" 10.1–12.5 s when it is spoken at 12.2 s),
// which hides that pause from cut-silences. Clamp any word that overlaps a measured silence by more than
// `minOverlap` seconds: silence covering the word's start moves the start later; covering its end moves the end earlier.
export function refineWithSilences(words, silences, { minOverlap = 0.3, edge = 0.12, minWord = 0.08 } = {}) {
  let clamped = 0;
  const outWords = words.map((w) => {
    let { start, end } = w;
    for (const s of silences) {
      const ov = Math.min(end, s.end) - Math.max(start, s.start);
      if (ov < minOverlap) continue;
      if (s.start <= start + edge && s.end < end) start = s.end;          // pause swallowed at the front
      else if (s.end >= end - edge && s.start > start) end = s.start;     // pause swallowed at the back
    }
    if (end - start < minWord) return w;                                    // never shrink a word to nothing
    if (start !== w.start || end !== w.end) clamped++;
    return { ...w, start: +start.toFixed(3), end: +end.toFixed(3) };
  });
  return { words: outWords, clamped };
}

export function ffmpegBin(name = "ffmpeg") {
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const base = path.join(local, "Microsoft", "WinGet", "Packages");
    try {
      for (const d of fs.readdirSync(base).filter((n) => n.startsWith("Gyan.FFmpeg")))
        for (const v of fs.readdirSync(path.join(base, d))) { const exe = path.join(base, d, v, "bin", `${name}.exe`); if (fs.existsSync(exe)) return exe; }
    } catch { /* not a winget install */ }
  }
  // Apps opened from the Mac's Dock don't see what Homebrew installed.
  if (process.platform === "darwin" && !(process.env.PATH || "").split(":").some((d) => d && fs.existsSync(path.join(d, name)))) for (const d of process.env.HOMEBREW_PREFIX ? [path.join(process.env.HOMEBREW_PREFIX, "bin")] : ["/opt/homebrew/bin", "/usr/local/bin"]) if (fs.existsSync(path.join(d, name))) return path.join(d, name);
  return name;
}

export const NO_FFMPEG = "ffmpeg, the free tool that reads film and sound, isn't installed. To see how to add it, run: node scripts/doctor.mjs";
/** Ask before a job that needs ffmpeg, so a missing tool is never blamed on the person's file. */
export function needFfmpeg() { for (const n of ["ffmpeg", "ffprobe"]) if (spawnSync(ffmpegBin(n), ["-version"], { stdio: "ignore" }).error) throw new Error(NO_FFMPEG); }

/** Put a file on Google's side for a call to read (deleted there after 48 hours, or by us straight after). */
export async function uploadToGoogle(file, mime, key) {
  const size = fs.statSync(file).size;
  const start = await call(googleUrl("upload/v1beta/files"), { method: "POST", who: "Google upload", raw: true, idempotent: true,
    headers: { "x-goog-api-key": key, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(size), "X-Goog-Upload-Header-Content-Type": mime }, json: { file: { display_name: "studio-upload" } } });
  const url = start.headers.get("x-goog-upload-url"); if (!url) throw Object.assign(new Error("Google didn't accept the upload."), { billed: false });
  let { file: f } = await call(url, { method: "POST", who: "Google upload", idempotent: true, headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" }, body: await fs.openAsBlob(file) });
  for (let i = 0; f.state === "PROCESSING" && i < 120; i++) { await new Promise((r) => setTimeout(r, 2000)); f = await call(googleUrl(`v1beta/${f.name}`), { who: "Google upload", headers: { "x-goog-api-key": key } }); }
  if (f.state === "FAILED" || f.state === "PROCESSING") throw Object.assign(new Error("Google couldn't read that file."), { billed: false });
  return f;
}
export const deleteFromGoogle = (name, key) => call(googleUrl(`v1beta/${name}`), { method: "DELETE", who: "Google", headers: { "x-goog-api-key": key }, tries: 1 }).catch(() => {});

export async function transcribe({ media, out, provider: want, model, lang, vocabulary, speakers = false, clean = false, prompt, refine = true, silenceDb = -35, job = jobOf([out, media]), maxUsd }) {
  if (!media || !fs.existsSync(media)) throw new Error(`No such file: ${media}`);
  const provider = pickProvider(want), id = model || TRANSCRIBE_MODELS[provider];
  out = path.resolve(out || media.replace(/\.[^.\\/]+$/, "") + ".json");
  const tmp = path.join(os.tmpdir(), `transcribe-${process.pid}-${Date.now()}.mp3`), ff = ffmpegBin();
  try {
    const r = spawnSync(ff, ["-y", "-loglevel", "error", "-i", media, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "64k", tmp], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.error ? NO_FFMPEG : `ffmpeg couldn't read the sound in ${media}: ${r.stderr.slice(0, 300)}`);
    const bytes = fs.statSync(tmp).size, secs = +execFileSync(ffmpegBin("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", tmp], { encoding: "utf8" });
    if (provider !== "gemini" && bytes > MAX_UPLOAD) throw new Error(`That recording is too long for ${STT[provider].who} (25 MB of sound). Use --provider gemini, which takes up to 8 hours, or split it.`);
    // Measured pauses correct the word timings (-35 dB suits most voice recordings; -45 for a noisy room).
    const sd = refine ? spawnSync(ff, ["-hide_banner", "-i", tmp, "-af", `silencedetect=noise=${silenceDb}dB:d=0.3`, "-f", "null", "-"], { encoding: "utf8" }) : null;
    const key = needKey(provider), item = { kind: "transcribe", model: id, units: secs / 60, tool: "transcribe" };
    const done = await paid(job, item, async () => {
      let json;
      if (provider === "gemini") {
        const up = bytes > MAX_INLINE ? await uploadToGoogle(tmp, "audio/mpeg", key) : null;
        try {
          json = await call(googleUrl("v1beta/interactions"), { method: "POST", who: STT.gemini.who, headers: googleHeaders(key), timeoutMs: 1_800_000, json: {
            model: id, store: false,
            input: [up ? { type: "audio", uri: up.uri, mime_type: "audio/mpeg" } : { type: "audio", data: fs.readFileSync(tmp).toString("base64"), mime_type: "audio/mpeg" }],
            generation_config: { transcription_config: { mode: { type: "verbatim", timestamp_granularities: ["word"], ...(speakers && secs <= 900 ? { diarization_mode: "speaker" } : {}) }, ...(lang ? { language_codes: [lang] } : {}), ...(vocabulary?.length ? { custom_vocabulary: vocabulary } : {}) } },
          } });
        } finally { if (up) await deleteFromGoogle(up.name, key); }
      } else {
        const form = new FormData(), headers = {};
        form.append("file", new Blob([fs.readFileSync(tmp)], { type: "audio/mpeg" }), "audio.mp3");
        if (provider === "elevenlabs") {
          form.append("model_id", id); form.append("timestamps_granularity", "word"); if (lang) form.append("language_code", lang);
          headers["xi-api-key"] = key;
        } else {
          form.append("model", id); form.append("response_format", "verbose_json"); form.append("timestamp_granularities[]", "word"); if (lang) form.append("language", lang);
          // Whisper "cleans up" stutters and restarts unless its prompt shows disfluent speech; cut-mistakes needs those words.
          if (!clean) form.append("prompt", prompt || VERBATIM_PROMPT);
          headers.Authorization = `Bearer ${key}`;
        }
        json = await call(STT[provider].url, { method: "POST", who: STT[provider].who, headers, body: form });
      }
      return { value: json, output: out };
    }, { maxUsd });
    const result = normalise(provider, done.value);
    if (!result.audio_duration_secs || provider === "gemini") result.audio_duration_secs = +secs.toFixed(3);
    if (!result.words.length) throw new Error(`${STT[provider].who} heard no words, or sent no word timings. Check the recording has speech in it.`);
    let clamped = 0;
    if (sd?.status === 0) { const x = refineWithSilences(result.words, parseSilences(sd.stderr, result.audio_duration_secs)); result.words = x.words; clamped = x.clamped; }
    save(out, JSON.stringify(result, null, 2));
    return { ok: true, provider, model: id, out, words: result.words.length, seconds: result.audio_duration_secs, refinedWords: clamped, usd: done.usd, leftUsd: done.leftMicro / 1e6 };
  } finally { fs.rmSync(tmp, { force: true }); }
}
