#!/usr/bin/env node
// Checks a finished film: does it play, is it the right shape, is the sound there, and which moments need a second look. Free, local.
//
//   node film-check.mjs film.mp4 [--job creative/<job>] [--size 1080x1920] [--seconds 15] [--fps 30] [--silent]
//                                [--captions captions.srt] [--reference their-ad.mp4] [--cuts cuts.json] [--json]
//   node film-check.mjs answer film.mp4 <id> --words "<what the frame shows, and whether it is meant>"
//   node film-check.mjs reviewed film.mp4 --findings review.md        a fresh second agent looked at it
//
// ✖ has to be fixed. ? is a moment to look at: say what the frame shows, then keep it (answer) or change it.
// Writes <film>.film-check.json and a folder <film>.check/ with the frames and a brief for the second reviewer.
// Exit 0 ready · 1 something is broken · 2 moments still to look at.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { adPath, checkAd } from "./lib/ad-check.mjs";
import { readArgs, run } from "./lib/args.mjs";
import { fastCaptions, measure, readCaptions, saveFrames } from "./lib/film.mjs";

const base = (film) => film.replace(/\.[^.\\/]+$/, ""), sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
export const reportPath = (film) => `${base(film)}.film-check.json`;
const old = (film) => { try { const r = JSON.parse(fs.readFileSync(reportPath(film), "utf8")); return r.sha256 === sha(film) ? r : {}; } catch { return {}; } };

export function judge(m, want = {}, ref = null) {
  const rows = [], add = (id, status, what, { at, fix } = {}) => rows.push({ id, status, what, ...(at !== undefined ? { at: [].concat(at) } : {}), ...(fix ? { fix } : {}) });
  if (!m.frames) { add("plays", "fail", m.error); return rows; }
  add("plays", m.error ? "fail" : "pass", m.error ? `The file is damaged: ${m.error}` : `Plays to the end: ${m.seconds} s, ${m.info.width}×${m.info.height}, ${m.info.fps} fps.`, m.error ? { fix: "Render or export it again." } : {});
  if (!m.error && Math.abs(m.info.seconds - m.seconds) > 0.5) add("length-mismatch", "fail", `The file says ${m.info.seconds} s but the picture stops at ${m.seconds} s.`);
  if (want.size && want.size !== `${m.info.width}x${m.info.height}`) add("size", "fail", `It is ${m.info.width}×${m.info.height}; the brief says ${want.size}.`);
  if (want.seconds && Math.abs(m.seconds - want.seconds) > Math.max(0.5, want.seconds * 0.05)) add("seconds", "fail", `It is ${m.seconds} s long; the brief says ${want.seconds} s.`);
  if (want.fps && Math.abs(m.info.fps - want.fps) > 0.1) add("fps", "fail", `It is ${m.info.fps} fps; the brief says ${want.fps}.`);
  if (m.startsBlank) add("blank-start", "fail", "The first frame is blank, so the preview picture will be blank too.", { at: 0, fix: "film-fix.mjs poster <film> --at <a good moment> puts a real frame first." });
  if (m.endsBlank) add("blank-end", "fail", "It ends on an empty frame, which is what stays on screen.", { at: m.seconds - 0.05, fix: "End on the logo or the offer. If the fade to nothing is meant, say so with answer." });
  // Sound
  const s = m.sound; if (!s) { if (!want.silent) add("sound", "look", "There is no sound at all.", { fix: "Add --silent if that is meant." }); }
  else if (s.loudness === null || s.loudness <= -60) add("sound", "fail", "There is a sound track, but it is silent.", { fix: "Put the sound back in and export again." });
  else { if (s.peak > 1.5 || s.flat > 3) add("clipped", "fail", `The sound is distorted: peaks reach ${s.peak} dB.`, { fix: "Mix again with a limiter at −1 dB." }); else if (s.peak > 0) add("hot", "look", `The loudest moments go ${s.peak} dB over the top. Some phones will crackle.`, { fix: "Limit to −1 dB." }); if (s.loudness < -24 || s.loudness > -9) add("loudness", "look", `It is ${s.loudness < -24 ? "very quiet" : "very loud"} (${s.loudness} LUFS). Social feeds expect about −14.`, { fix: "loudnorm to −14 LUFS." }); }
  for (const q of s?.loudness > -60 ? s.quiet || [] : []) { const long = q.seconds ?? m.seconds - q.from; if (long >= 4 || (long >= 2 && long > m.seconds * 0.3)) add(`quiet-${q.from}`, "look", `No sound for ${+long.toFixed(1)} s, from ${q.from} s.`, { at: q.from + long / 2 }); }
  // Moments to look at
  const holdLimit = Math.max(3, ref ? Math.max(0, ...ref.stills.map((x) => x.seconds)) : 0), end = m.stills.find((x) => x.to >= m.seconds - 0.1);
  if (m.strobes.length) add("strobe", "fail", `Fast bright flashing at ${m.strobes.join(", ")} s. More than three flashes a second can cause seizures.`, { at: m.strobes, fix: "Slow it down or lower the contrast." });
  for (const f of m.flashes) add(`flash-${f.at}`, "look", f.run ? `The picture jumps about for ${f.frames} frames at ${f.at} s.` : `Something is on screen for only ${f.frames} frame${f.frames > 1 ? "s" : ""} at ${f.at} s.`, { at: f.at });
  for (const x of m.stills) if (x !== end && x.seconds > holdLimit) add(`still-${x.from}`, "look", `Nothing moves for ${x.seconds} s, from ${x.from} s.`, { at: (x.from + x.to) / 2 });
  if (end && end.seconds > 5 && end.seconds < m.seconds - 1) add("long-ending", "look", `The last picture stays still for ${end.seconds} s.`, { at: end.from });
  if (m.seconds > 3 && !m.startMoves) add("slow-start", "look", "Nothing changes in the first 1.5 seconds, which is when people scroll past.", { at: [0, 1.5] });
  for (const b of m.blanks) if (b.from > 0 && b.to < m.seconds - 0.05 && !m.flashes.some((f) => Math.abs(f.at - b.from) < 0.05)) add(`blank-${b.from}`, "look", `${b.dark ? "Black" : "Empty"} for ${b.frames} frame${b.frames > 1 ? "s" : ""} at ${b.from} s.`, { at: b.from });
  if (m.repeated.shots >= 4 && m.repeated.share > 0.6) add("same-framing", "look", `${m.repeated.shots} shots use the same framing: ${Math.round(m.repeated.share * 100)}% of the film.`);
  if (want.captions && !want.captions.length) add("captions", "fail", "There are no captions in that file.", { fix: "Pass the .srt, .vtt or timeline .json that has them." }); else if (want.captions) { const fast = fastCaptions(want.captions); for (const c of fast) add(`caption-${c.at}`, "look", `"${c.text}" is up for ${c.seconds} s, too short to read.`, { at: c.at + c.seconds / 2, fix: "Hold it longer or cut words." }); if (!fast.length) add("captions", "pass", "Every caption is up long enough to read."); }
  for (const c of want.cuts || []) add(`join-${c}`, "look", `A join you made at ${c} s. Listen and look, 1.5 s either side.`, { at: [Math.max(0, c - 0.1), c + 0.1] });
  return rows;
}
const versus = (m, r) => [["length", m.seconds, r.seconds, "s"], ["cuts a minute", m.cutsPerMinute, r.cutsPerMinute, ""], ["share of time standing still", Math.round(m.stillShare * 100), Math.round(r.stillShare * 100), "%"], ["loudness", m.sound?.loudness, r.sound?.loudness, " LUFS"]].filter(([, a, b]) => a !== null && a !== undefined && b !== null && b !== undefined).map(([what, a, b, u]) => `${what}: ${a}${u}, theirs ${b}${u}`);

const BRIEF = (film, r) => `# Second look: ${path.basename(film)}

You are seeing this film for the first time. You didn't make it, and nobody has told you what the maker was going for beyond the brief.
Only look and report: don't change files, start other agents, or call anything that costs money.

1. Read the brief${r.job ? ` in \`${r.job}\`` : ""}. Then open every picture in this folder, in time order. \`overview\` frames are the middle of each shot.
2. For each moment listed below, write what the picture shows **before** you judge it. Then: keep, or change (and how).
3. Then answer these, each with a time and a reason:
   - After three seconds, would someone who has never heard of this business keep watching? What did they learn?
   - Is there one clear idea? Which shot could go without anyone missing it?
   - Is every word readable, spelled right, and clear of the edges and the app's own buttons?
   - Does the product look the same, and real, in every shot? Hands, faces, text and logos: anything melted or changed?
   - Is any private information visible: an email, a phone number, a key, a customer's name, a private web address?
   - Is there any "AI" mark, sparkle or watermark on the picture?
   - Does the last frame tell people what to do next?
4. End with the three changes that would help most, best first. If it is good, say so and stop.

## Numbers

${r.rows.filter((x) => x.status !== "pass").map((x) => `- **${x.id}** ${x.what}`).join("\n") || "- Nothing was flagged."}
- ${r.summary}
${r.versus?.length ? `- Against the reference: ${r.versus.join("; ")}\n` : ""}`;

function settle(r) { for (const x of r.rows) { const a = r.answers?.[x.id]; if (a && (x.status === "look" || x.id.startsWith("blank-"))) { x.status = "kept"; x.answer = a; } } r.fail = r.rows.filter((x) => x.status === "fail").length; r.look = r.rows.filter((x) => x.status === "look").length; r.ready = !r.fail && !r.look; return r; }
const save = (film, r) => fs.writeFileSync(reportPath(film), JSON.stringify(r, null, 2) + "\n");

run(async (argv) => {
  const a = readArgs(argv, { flags: ["silent", "json"] });
  if (["answer", "reviewed"].includes(a._[0])) {
    const film = a._[1], r = old(film || ""); if (!r.sha256) throw new Error("Run the check on this exact file first.");
    if (a._[0] === "reviewed") { if (!a.findings || !fs.existsSync(a.findings)) throw new Error("Save what the second reviewer wrote to a file and pass it with --findings."); r.review = { findings: path.relative(path.dirname(path.resolve(film)), path.resolve(a.findings)).split(path.sep).join("/"), at: new Date().toISOString() }; }
    else { const x = r.rows.find((y) => y.id === a._[2]); if (!x) throw new Error(`There's no "${a._[2]}" in the report.`); if (String(a.words || "").length < 15 || a.words === true) throw new Error("Say what the frame shows and why it stays, in a sentence."); if (x.status === "fail" && !x.id.startsWith("blank-")) throw new Error("That one has to be fixed, not explained."); r.answers = { ...r.answers, [x.id]: a.words }; settle(r); }
    save(film, r); return console.log(a._[0] === "reviewed" ? "Noted: a second reviewer has looked at it." : `Noted. ${r.ready ? "Nothing left to look at." : `${r.look} left to look at.`}`);
  }
  const film = a._[0]; if (!film || !fs.existsSync(film)) throw new Error("Which film? node film-check.mjs film.mp4 [--job creative/<job>]");
  const m = await measure(film), ref = a.reference ? await measure(a.reference) : null; if (ref && !ref.frames) throw new Error(`Couldn't read the reference: ${ref.error}`);
  const cuts = a.cuts ? [].concat(JSON.parse(fs.readFileSync(a.cuts, "utf8"))).flat().map((c) => (typeof c === "number" ? c : c.at)) : [];
  const rows = judge(m, { size: a.size, seconds: +a.seconds || 0, fps: +a.fps || 0, silent: a.silent, captions: a.captions ? readCaptions(a.captions) : null, cuts }, ref);
  if (a.job && fs.existsSync(adPath(a.job))) for (const x of checkAd(a.job).rows.filter((x) => /^disclosure(-spoken|-words)?$/.test(x.id) && ["fail", "pass"].includes(x.status))) rows.push({ id: x.id, status: x.status, what: x.what, ...(x.fix ? { fix: x.fix } : {}) });
  const before = old(film), r = settle({ film: path.basename(film), sha256: sha(film), checked: new Date().toISOString(), ...(a.job ? { job: a.job } : {}), rows, answers: before.answers, review: before.review, summary: m.frames ? `${m.shots.length} shot${m.shots.length > 1 ? "s" : ""}, ${m.cutsPerMinute} cuts a minute, still ${Math.round(m.stillShare * 100)}% of the time${m.sound?.loudness > -60 ? `, ${m.sound.loudness} LUFS` : ""}. Movement each second: ${m.motion.join(" ")}` : "", versus: ref ? versus(m, ref) : undefined, measured: { seconds: m.seconds, shots: m.shots, cuts: m.cuts } });
  if (m.frames) {
    const dir = `${base(film)}.check`; fs.rmSync(dir, { recursive: true, force: true });
    const seen = m.shots.length > 24 ? m.shots.filter((_, i) => i % Math.ceil(m.shots.length / 24) === 0) : m.shots, shots = seen.length > 2 ? seen.map((s) => s.middle) : Array.from({ length: 8 }, (_, i) => +((i + 0.5) * m.seconds / 8).toFixed(2));
    saveFrames(film, shots, path.join(dir, "overview")); saveFrames(film, [...new Set([0, Math.max(0, m.seconds - 0.1), ...rows.filter((x) => x.at).flatMap((x) => x.at)])], path.join(dir, "look-here"));
    fs.writeFileSync(path.join(dir, "brief.md"), BRIEF(film, r)); r.folder = path.basename(dir);
  }
  save(film, r);
  if (a.json) console.log(JSON.stringify(r, null, 2));
  else {
    if (!r.review) console.log("Independent review: not run yet.\n");
    const sign = { fail: "✖", look: "?", pass: "✔", kept: "✔" }; for (const x of r.rows) { console.log(`${sign[x.status]} ${x.what}${x.answer ? ` Kept: ${x.answer}` : ""}`); if (["fail", "look"].includes(x.status)) console.log(`    ${x.fix ? `→ ${x.fix} ` : ""}(${x.id})`); }
    console.log(`\n${r.summary}${r.versus ? `\nAgainst the reference: ${r.versus.join("; ")}` : ""}\n\n${r.fail ? `Not ready: ${r.fail} to fix.` : r.look ? `${r.look} moment${r.look > 1 ? "s" : ""} to look at. Open ${base(film)}.check/look-here.` : "Ready."}`);
  }
  if (r.fail) process.exitCode = 1; else if (r.look) process.exitCode = 2;
});
