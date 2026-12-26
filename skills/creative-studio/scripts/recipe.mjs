#!/usr/bin/env node
// Make your own film with the craft of one you admire: measure how theirs works, write that down as rules, tell another story.
//
//   node recipe.mjs measure theirs.mp4 [--words theirs.words.json] [--out creative/<job>/reference.json]
//   node recipe.mjs check recipe.json                       is the recipe sound? Do its rules hold on the film they came from?
//   node recipe.mjs score recipe.json mine.mp4 [--words mine.words.json]      how well does ours follow it?
//   node recipe.mjs clean recipe.json creative/<job>/out    none of their pictures or sound may be in our build
//
// A recipe holds proportions, never clock times: { premise, signature: [≤3 lines], rules: [{ id, measure, pass, from, why }],
//   carry: [{ boundary, survives }], sources: [{ file, role, take, leave, rights: own|licensed|reference-only }], cant: [] }
// Exit 2 = a rule doesn't hold.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { measure } from "./lib/film.mjs";

const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), r2 = (n) => (Number.isFinite(n) ? +n.toFixed(2) : null);
/** Things a film can be measured on, all as proportions, so they carry over to a film of another length. */
export const MEASURES = {
  "cuts-on-words": ["Share of cuts that land on the start of a spoken word (within 0.15 s)", (m, w) => (w?.length && m.cuts.length ? m.cuts.filter((c) => w.some((x) => Math.abs(x.start - c) <= 0.15)).length / m.cuts.length : null)],
  "words-per-shot": ["Spoken words for each shot", (m, w) => (w?.length ? w.length / m.shots.length : null)],
  "end-hold": ["Last shot ÷ average shot", (m) => (m.shots.length > 1 ? m.shots.at(-1).seconds / avg(m.shots.slice(0, -1).map((s) => s.seconds)) : null)],
  "opening-pace": ["First shot ÷ average shot (under 1 = a quick start)", (m) => (m.shots.length > 1 ? m.shots[0].seconds / avg(m.shots.slice(1).map((s) => s.seconds)) : null)],
  "pace-change": ["Average shot in the second half ÷ the first half (under 1 = speeds up)", (m) => { const h = m.seconds / 2, a = m.shots.filter((s) => s.to <= h), b = m.shots.filter((s) => s.from >= h); return a.length && b.length ? avg(b.map((s) => s.seconds)) / avg(a.map((s) => s.seconds)) : null; }],
  "contrast": ["Longest shot ÷ shortest shot", (m) => (m.shots.length > 1 ? Math.max(...m.shots.map((s) => s.seconds)) / Math.min(...m.shots.map((s) => s.seconds)) : null)],
  "stillness": ["Share of the film where nothing moves", (m) => m.stillShare],
  "same-framing": ["Share of the film on its most-used framing", (m) => m.repeated.share],
  "peak-at": ["Where the most movement is (0 = start, 1 = end)", (m) => (m.motion.length > 2 ? m.motion.indexOf(Math.max(...m.motion)) / (m.motion.length - 1) : null)],
  "shots": ["Number of shots", (m) => m.shots.length],
};
export const wordsOf = (f) => { if (!f) return null; const j = JSON.parse(fs.readFileSync(f, "utf8")); return (j.words || j).filter((w) => w.type === undefined || w.type === "word").map((w) => ({ text: w.text ?? w.w ?? w.word, start: +(w.start ?? w.s), end: +(w.end ?? w.e) })); };
export const numbers = (m, words) => Object.fromEntries(Object.entries(MEASURES).map(([k, [, fn]]) => [k, r2(fn(m, words))]));
const holds = (v, pass) => (v === null || v === undefined ? null : Array.isArray(pass) ? v >= pass[0] && v <= pass[1] : v >= pass);

const CLOCK = /\b\d{1,2}:\d{2}(?:\.\d+)?\b|\bat \d+(?:\.\d+)? ?s(?:ec(?:ond)?s?)?\b|\b\d+(?:\.\d+)? ?(?:ms|seconds?|secs?|frames?)\b|\bt ?= ?\d/i;
export function faults(r) {
  const out = [], text = [r.premise, ...(r.signature || []), ...(r.rules || []).flatMap((x) => [x.rule, x.why])].filter(Boolean);
  if (!r.premise || r.premise.length < 12) out.push("Say what our film is about in a sentence (premise).");
  if (!r.signature?.length || r.signature.length > 3) out.push("Name one to three signature moves. More than three and nothing stands out.");
  for (const t of text) { const m = CLOCK.exec(t); if (m) out.push(`"${m[0]}" is a clock time. Say it as a share, a count, an order or a comparison, so it works at any length: "${t}"`); }
  if (!r.rules?.length) out.push("There are no rules to check.");
  for (const x of r.rules || []) {
    if (!["measured", "seen", "guessed"].includes(x.from)) out.push(`Rule "${x.id}": say how you know it (from: measured, seen or guessed).`);
    if (x.measure && !MEASURES[x.measure]) out.push(`Rule "${x.id}": there's no measure called "${x.measure}". There is: ${Object.keys(MEASURES).join(", ")}.`);
    if (x.measure && !(typeof x.pass === "number" || (Array.isArray(x.pass) && x.pass.length === 2))) out.push(`Rule "${x.id}": pass has to be a lowest number, or [lowest, highest].`);
    if (!x.measure && !x.rule) out.push(`Rule "${x.id}": either measure it, or describe what to look for (rule).`);
  }
  for (const c of r.carry || []) if (!c.survives) out.push(`Scene change ${c.boundary}: say what carries across, or write "hard cut on purpose".`);
  if (!r.sources?.length) out.push("List the films this comes from (sources).");
  for (const s of r.sources || []) { if (!["own", "licensed", "reference-only"].includes(s.rights)) out.push(`${s.file}: say what rights you have (own, licensed or reference-only).`); if (!s.take || !s.leave) out.push(`${s.file}: say what we take from it and what we leave alone.`); }
  return out;
}
export function score(r, nums) { return r.rules.map((x) => (x.measure ? { id: x.id, value: nums[x.measure] ?? null, pass: x.pass, ok: holds(nums[x.measure], x.pass), what: MEASURES[x.measure][0] } : { id: x.id, ok: null, what: x.rule, look: true })); }
const show = (rows) => rows.map((x) => `${x.ok === null ? "?" : x.ok ? "✔" : "✖"} ${x.id}: ${x.what}${x.look ? ". Look, and say what you see" : x.value === null ? ". Couldn't be measured (words missing, or only one shot)" : `: ${x.value} (wants ${Array.isArray(x.pass) ? x.pass.join(" to ") : `${x.pass} or more`})`}`).join("\n");

/** Files in our build that are byte-for-byte from a film we may only look at, or that sit in its folder. */
export function borrowed(r, base, dir) {
  const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"), walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name)) : []);
  const theirs = new Set(); for (const s of (r.sources || []).filter((s) => s.rights === "reference-only")) { const f = path.resolve(base, s.file); if (fs.existsSync(f)) theirs.add(sha(f)); for (const x of [...(s.parts || []).flatMap((p) => walk(path.resolve(base, p)))]) theirs.add(sha(x)); }
  return walk(dir).filter((f) => theirs.has(sha(f))).map((f) => path.relative(dir, f));
}

if (isMain(import.meta.url)) run(async (argv) => {
  const [cmd, file, film] = readArgs(argv)._, a = readArgs(argv);
  if (cmd === "measure") {
    const m = await measure(file); if (!m.frames) throw new Error(m.error); const n = numbers(m, wordsOf(a.words)), out = { film: path.basename(file), measured: n, seconds: m.seconds, shots: m.shots, sound: m.sound?.loudness ?? null };
    if (a.out) { fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true }); fs.writeFileSync(a.out, JSON.stringify(out, null, 2) + "\n"); }
    console.log(Object.entries(n).map(([k, v]) => `${k.padEnd(15)}${String(v ?? "–").padStart(6)}   ${MEASURES[k][0]}`).join("\n")); if (!a.words) console.log("\nFor the word measures, make a transcript first and pass it with --words."); return;
  }
  if (!["check", "score", "clean"].includes(cmd) || !file) throw new Error("Usage: node recipe.mjs measure|check|score|clean …");
  const r = JSON.parse(fs.readFileSync(file, "utf8")), base = path.dirname(path.resolve(file)), bad = faults(r); if (bad.length) { console.log(bad.map((x) => `✖ ${x}`).join("\n")); process.exitCode = 2; return; }
  if (cmd === "clean") { if (!film || !fs.existsSync(film)) throw new Error(`Which folder holds our build? ${film ? `There is no ${film}.` : ""}`); const b = borrowed(r, base, film); console.log(b.length ? b.map((x) => `✖ ${x} comes from a film we may only look at.`).join("\n") : "✔ Nothing of theirs is in the build."); if (b.length) process.exitCode = 2; return; }
  const src = cmd === "check" ? r.sources.find((s) => s.main) || r.sources[0] : null, target = cmd === "check" ? path.resolve(base, src.file) : film; if (!target || !fs.existsSync(target)) throw new Error(`Can't find ${target || "our film"}.`);
  const m = await measure(target); if (!m.frames) throw new Error(m.error); const rows = score(r, numbers(m, wordsOf(a.words || (src?.words && path.resolve(base, src.words)))));
  console.log(show(rows)); const no = rows.filter((x) => x.ok === false), blind = rows.filter((x) => x.ok === null && !x.look); if (!no.length && blind.length) { process.exitCode = 2; return console.log(`\nNot settled: ${blind.length} rule${blind.length > 1 ? "s" : ""} couldn't be measured. Soft fades between shots count as one shot. Look at the film, or use rules this film can be measured on.`); } if (!no.length) return console.log(cmd === "check" ? "\nThe recipe holds on its own source. Offer the user two or three different stories for it." : "\nOurs follows the recipe. Now the film check.");
  console.log(cmd === "check" ? "\nA rule that fails on the film it came from is wrong. Fix the rule, not the film." : `\n${no.length} rule${no.length > 1 ? "s don't" : " doesn't"} hold yet. After three rounds, stop and tell the user what still differs.`); process.exitCode = 2;
});
