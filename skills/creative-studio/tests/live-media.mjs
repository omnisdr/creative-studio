#!/usr/bin/env node
// Real voice, transcript, music and video from Google. COSTS MONEY (about $0.20). Run by hand, never in CI.
//
//   node tests/live-media.mjs --out <folder> [--budget 0.60] [--only voice,transcript,music,video]
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setBudget } from "../scripts/lib/spend.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), JOB = "live-media";
const argv = process.argv.slice(2), arg = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const OUT = path.resolve(arg("--out", "live-media")), BUDGET = Number(arg("--budget", "0.6")), only = arg("--only")?.split(","), rows = [];
fs.mkdirSync(OUT, { recursive: true });
// The person who runs this test and names its --budget is approving that much for this one job.
setBudget({ job: JOB, usd: BUDGET, via: "terminal", words: `live-media --budget ${BUDGET}` });

const at = (f) => path.join(OUT, f);
const must = (ok, m) => { if (!ok) throw new Error(m); };
function script(name, ...a) {
  const r = spawnSync(process.execPath, [path.join(SKILL, "scripts", name), ...a, "--job", JOB], { encoding: "utf8" });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout).slice(0, 700));
  return JSON.parse(r.stdout);
}
function probe(f) {
  return JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height,sample_rate:format=duration", "-of", "json", f], { encoding: "utf8" }).stdout);
}
function step(name, fn) {
  if (only && !only.includes(name)) return;
  const t = Date.now();
  try { const o = fn(); rows.push({ name, ok: true, usd: o.usd, secs: (Date.now() - t) / 1000, saw: o.saw }); console.log(`✓ ${name}  $${o.usd}  ${o.saw}`); }
  catch (e) { rows.push({ name, ok: false, error: e.message }); console.log(`✗ ${name}  ${e.message}`); process.exitCode = 1; }
}

const LINE = "Every loaf at Crumb Lane starts the night before. Come by at seven, while it's still warm.";
const letters = (s) => s.toLowerCase().replace(/[^a-z ]/g, "").split(" ").filter(Boolean);
step("voice", () => {
  const r = script("tts-gemini.mjs", "--out", at("vo.wav"), "--style", "warm, unhurried", "--text", LINE), s = +probe(at("vo.wav")).format.duration;
  must(s > 3 && s < 14, `spoken in ${s} s`);
  return { usd: r.usd, saw: `${s.toFixed(1)} s of speech` };
});
step("transcript", () => {
  const r = script("transcribe.mjs", at("vo.wav"), "--out", at("vo.json"), "--words", "Crumb Lane"), j = JSON.parse(fs.readFileSync(at("vo.json"), "utf8"));
  const want = letters(LINE), got = new Set(letters(j.text)), hit = want.filter((w) => got.has(w)).length / want.length;
  must(hit > 0.85, `heard: ${j.text}`);
  must(j.words.every((w, i) => w.end >= w.start && (!i || w.start >= j.words[i - 1].start - 0.05)), "word times go backwards");
  return { usd: r.usd, saw: `${j.words.length} timed words, ${Math.round(hit * 100)}% as written` };
});
step("music", () => {
  const r = script("lyria-music.mjs", "--out", at("bed.mp3"), "--prompt", "Instrumental only, no vocals. Warm acoustic guitar and soft brushed drums, unhurried morning feel, 92 BPM."), s = +probe(at("bed.mp3")).format.duration;
  must(s > 20, `only ${s} s`);
  return { usd: r.usd, saw: `${s.toFixed(0)} s of music` };
});
step("video", () => {
  const prompt = "A round loaf of bread on a floured wooden board, steam rising. Slow push in at table height. Early morning light from the left. Sound: quiet kitchen, crust crackling.";
  const r = script("video-gen.mjs", "make", "--prompt", prompt, "--people", "none", "--seconds", "4", "--shape", "9:16", "--draft", "--out", at("loaf.mp4")), p = probe(at("loaf.mp4")), v = p.streams.find((x) => x.codec_type === "video");
  must(v && v.height > v.width && +p.format.duration > 3, JSON.stringify(p));
  return { usd: r.usd, saw: `${v.width}x${v.height}, ${(+p.format.duration).toFixed(1)} s, ${p.streams.some((x) => x.codec_type === "audio") ? "with sound" : "silent"}` };
});
fs.writeFileSync(at("live-media.json"), JSON.stringify(rows, null, 2));
console.log(`Report: ${at("live-media.json")}`);
