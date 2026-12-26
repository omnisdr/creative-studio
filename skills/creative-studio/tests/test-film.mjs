#!/usr/bin/env node
// Film check, repairs and sound effects, on small films with planted faults. $0, offline. Needs ffmpeg.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "films" }), { t, TMP } = h, D = path.join(TMP, "films"); fs.mkdirSync(D, { recursive: true });
const F = await h.imp("scripts/lib/film.mjs"), X = await h.imp("scripts/film-fix.mjs"), S = await h.imp("scripts/lib/sfx.mjs"), { ffmpegBin } = await h.imp("scripts/lib/media.mjs");
if (spawnSync(ffmpegBin(), ["-version"]).status !== 0) { console.log("  skipped: ffmpeg isn't installed, so the film tests can't run"); process.exit(0); }
const f = (n) => path.join(D, n), ff = (...a) => { const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", ...a], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
const cli = (s, a) => h.node([path.join(CORE, "scripts", s), ...a]), rep = (n) => JSON.parse(fs.readFileSync(f(n.replace(".mp4", ".film-check.json")), "utf8")), ids = (n) => rep(n).rows.filter((r) => r.status !== "pass").map((r) => r.id);
const enc = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"], tone = ["-f", "lavfi", "-i", "sine=440:d=6,volume=6dB"], moving = (d) => `testsrc2=s=320x568:r=30:d=${d}`;
ff("-f", "lavfi", "-i", moving(6), ...tone, "-shortest", ...enc, f("good.mp4"));

console.log("\n# film check");
await t("a sound film passes, at the right size and length", () => { const r = cli("film-check.mjs", [f("good.mp4"), "--size", "320x568", "--seconds", "6", "--fps", "30"]); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Independent review: not run/); assert.ok(fs.existsSync(f("good.check/brief.md"))); assert.ok(fs.readdirSync(f("good.check/overview")).length >= 6); });
await t("finds every planted fault: blank start, blank end, one-frame flash, long still, silence", () => {
  ff("-f", "lavfi", "-i", moving(12), "-f", "lavfi", "-i", "anullsrc=d=12", "-vf", "loop=loop=110:size=1:start=120,drawbox=c=black:t=fill:enable='lt(n,4)+gt(n,354)',drawbox=c=white:t=fill:enable='eq(n,60)'", "-t", "12", ...enc, f("bad.mp4"));
  assert.equal(cli("film-check.mjs", [f("bad.mp4")]).status, 1); const got = ids("bad.mp4"); for (const want of [/^blank-start/, /^blank-end/, /^flash-2$|^flash-1.9/, /^still-(3.9|4)/, /^sound$/]) assert.ok(got.some((g) => want.test(g)), `${want} in ${got}`);
});
await t("a cut-off file, a wrong size and distorted sound all fail", () => {
  ff("-i", f("good.mp4"), "-c", "copy", "-movflags", "+faststart", f("fast.mp4")); fs.writeFileSync(f("cut.mp4"), fs.readFileSync(f("fast.mp4")).subarray(0, fs.statSync(f("fast.mp4")).size * 0.6 | 0)); assert.equal(cli("film-check.mjs", [f("cut.mp4")]).status, 1); assert.ok(["plays", "length-mismatch"].some((i) => ids("cut.mp4").includes(i)));
  assert.equal(cli("film-check.mjs", [f("good.mp4"), "--size", "1080x1920"]).status, 1); ff("-i", f("good.mp4"), "-af", "volume=40dB", "-c:v", "copy", "-c:a", "aac", f("loud.mp4")); cli("film-check.mjs", [f("loud.mp4")]); assert.ok(ids("loud.mp4").includes("clipped"));
});
await t("dangerous flashing is a stop, not a question", () => { ff("-f", "lavfi", "-i", "color=white:s=320x180:r=30:d=3", "-vf", "drawbox=c=black:t=fill:enable='lt(mod(n,6),3)'", ...enc, f("strobe.mp4")); cli("film-check.mjs", [f("strobe.mp4"), "--silent"]); assert.ok(rep("strobe.mp4").rows.some((r) => r.id === "strobe" && r.status === "fail")); });
await t("moments can be explained, facts can't, and a changed film starts again", () => {
  ff("-f", "lavfi", "-i", moving(4), "-vf", "drawbox=c=white:t=fill:enable='eq(n,60)'", ...enc, f("look.mp4")); assert.equal(cli("film-check.mjs", [f("look.mp4"), "--silent"]).status, 2); const id = ids("look.mp4")[0];
  assert.notEqual(cli("film-check.mjs", ["answer", f("look.mp4"), id, "--words", "ok"]).status, 0); assert.equal(cli("film-check.mjs", ["answer", f("look.mp4"), id, "--words", "A white camera flash, on purpose, as the photo is taken."]).status, 0); assert.equal(rep("look.mp4").ready, true);
  assert.equal(cli("film-check.mjs", [f("look.mp4"), "--silent"]).status, 0, "kept on a second run"); ff("-i", f("look.mp4"), "-c", "copy", "-metadata", "title=x", f("tmp.mp4")); fs.renameSync(f("tmp.mp4"), f("look.mp4")); assert.equal(cli("film-check.mjs", [f("look.mp4"), "--silent"]).status, 2);
  assert.notEqual(cli("film-check.mjs", ["answer", f("strobe.mp4"), "strobe", "--words", "It is meant to be exciting for people"]).status, 0);
});
await t("captions too fast to read, from .srt and .json", () => { fs.writeFileSync(f("c.srt"), "1\n00:00:00,000 --> 00:00:02,000\nFresh bread\n\n2\n00:00:02,000 --> 00:00:02,500\nBaked every single morning\n"); assert.deepEqual(F.fastCaptions(F.readCaptions(f("c.srt"))).map((c) => c.at), [2]); fs.writeFileSync(f("c.json"), JSON.stringify({ captions: [{ text: "Hi", start: 0, end: 0.3 }] })); assert.equal(F.fastCaptions(F.readCaptions(f("c.json"))).length, 1); });
await t("a reference changes what counts as slow; a required spoken disclosure is checked too", () => {
  const r = cli("film-check.mjs", [f("good.mp4"), "--reference", f("good.mp4")]); assert.match(r.stdout, /Against the reference: length: 6/);
  const job = path.join(TMP, "creative/filmjob"); fs.mkdirSync(job, { recursive: true }); fs.writeFileSync(path.join(job, "ad.json"), JSON.stringify({ advert: true, industry: "other", platforms: ["meta"], ads: [{ name: "a", files: [], text: "x" }], spoken: "Fresh bread." })); fs.writeFileSync(path.join(job, "ai-use.json"), JSON.stringify({ items: [{ file: "v.wav", kind: "voice", realistic: true }] }));
  assert.equal(cli("film-check.mjs", [f("good.mp4"), "--job", job]).status, 1); assert.ok(ids("good.mp4").includes("disclosure-spoken"));
});
await t("the reviewer is never started by a script or the image server", () => { const dirs = [path.join(CORE, "scripts"), path.join(CORE, "../../nano-banana-mcp")]; for (const d of dirs) for (const x of fs.readdirSync(d, { recursive: true }).map(String).filter((x) => /\.m?js$/.test(x) && !x.includes("node_modules"))) assert.ok(!/claude (?:-p|--print)|film[- ]?critic|review(?:Film|_film)/i.test(fs.readFileSync(path.join(d, x), "utf8")), x); });

await t("missing sound, words that vanish, and captions kept in a timeline", () => {
  ff("-f", "lavfi", "-i", "color=navy:s=640x360:r=30:d=8", ...["-f", "lavfi", "-i", "sine=440:d=8,volume=6dB,volume=0:enable='between(t,2,7)'"], "-vf", "drawbox=x=100:y=100:w=300:h=90:c=white:t=fill:enable='between(n,90,92)',drawbox=x='mod(t*60,600)':y=300:w=30:h=30:c=red:t=fill", ...enc, f("pop.mp4"));
  cli("film-check.mjs", [f("pop.mp4")]); const got = ids("pop.mp4"); assert.ok(got.some((g) => /^quiet-(2|1.9)/.test(g)), got.join()); assert.ok(got.some((g) => /^flash-(3|2.9)/.test(g)), got.join());
  fs.writeFileSync(f("tl.json"), JSON.stringify({ caps: [{ text: "Fresh bread every day", a: 1, b: 1.3 }] })); assert.equal(F.fastCaptions(F.readCaptions(f("tl.json"))).length, 1); fs.writeFileSync(f("none.json"), "{}"); cli("film-check.mjs", [f("good.mp4"), "--captions", f("none.json")]); assert.ok(ids("good.mp4").includes("captions"));
});
await t("phone video: turned on its side, and with an uneven frame rate", async () => {
  ff("-f", "lavfi", "-i", "testsrc2=s=568x320:r=30:d=2", ...enc.slice(0, 6), f("flat.mp4")); ff("-display_rotation", "90", "-i", f("flat.mp4"), "-c", "copy", f("side.mp4")); const P = await h.imp("scripts/lib/video/files.mjs"), p = P.probe(f("side.mp4")); assert.deepEqual([p.width, p.height], [320, 568]);
  ff("-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=8", "-vf", "drawbox=c=black:t=fill:enable='between(t,6,6.3)',select='lt(t,4)+not(mod(n,3))'", "-fps_mode", "vfr", ...enc.slice(0, 6), f("vfr.mp4")); const m = await F.measure(f("vfr.mp4")), b = m.blanks.find((x) => x.dark); assert.ok(b && Math.abs(b.from - 6) < 0.2, JSON.stringify(m.blanks));
});
await t("the last step sees a failed film check however the folder is named, and asks for one that is missing", async () => {
  const E = await h.imp("scripts/finish.mjs"), job = path.join(TMP, "creative/closing"); fs.mkdirSync(job, { recursive: true }); fs.copyFileSync(f("bad.mp4"), path.join(job, "bad.mp4")); E.approve(job, ["bad.mp4"], "yes, good"); const rel = path.relative(process.cwd(), job);
  for (const d of [job, rel]) assert.ok(E.checkJob(d).rows.some((r) => !r.ok && /hasn't been through the film check/.test(r.what)), d); cli("film-check.mjs", [path.join(job, "bad.mp4")]); for (const d of [job, rel]) assert.equal(E.checkJob(d).complete, false, d); assert.ok(!E.checkJob(rel).rows.some((r) => /hasn't been/.test(r.what)));
});
await t("a rule nobody could measure isn't a pass, and a missing build folder isn't clean", () => {
  const r = { premise: "A baker makes one loaf from start to finish", signature: ["One long look"], rules: [{ id: "end", measure: "end-hold", pass: 1.5, from: "guessed", why: "x" }], sources: [{ file: "good.mp4", rights: "own", take: "pace", leave: "words" }] }; fs.writeFileSync(f("r.json"), JSON.stringify(r));
  const s = cli("recipe.mjs", ["score", f("r.json"), f("good.mp4")]); assert.equal(s.status, 2); assert.match(s.stdout, /couldn't be measured/); assert.equal(cli("recipe.mjs", ["clean", f("r.json"), f("nowhere")]).status, 1);
});

console.log("\n# repairs");
await t("poster swaps the first frame and keeps length and sound", async () => { ff("-i", f("good.mp4"), "-vf", "drawbox=c=black:t=fill:enable='lt(n,1)'", ...enc, f("dark.mp4")); assert.equal(cli("film-fix.mjs", ["poster", f("dark.mp4"), "--at", "3"]).status, 0); const a = await F.measure(f("dark.mp4")), b = await F.measure(f("dark-poster.mp4")); assert.equal(a.startsBlank, true); assert.equal(b.startsBlank, false); assert.equal(b.frames, a.frames); assert.equal(b.info.sound, true); });
await t("loud reaches the target without going over", async () => { X.loud(f("good.mp4"), -14, f("l.mp4")); const s = (await F.measure(f("l.mp4"))).sound; assert.ok(Math.abs(s.loudness + 14) < 1.2, s.loudness); assert.ok(s.peak <= 0); });
await t("joins fade, keep the right length, and list where they are", async () => { const r = X.joins(f("good.mp4"), [{ start: 0, end: 1.5 }, { start: 2, end: 3.5 }, { start: 4, end: 5 }], f("j.mp4")); assert.equal(r.joins, 2); assert.deepEqual(JSON.parse(fs.readFileSync(f("j.mp4.cuts.json"))), [1.5, 3]); assert.ok(Math.abs((await F.measure(f("j.mp4"))).seconds - 4) < 0.1); });
await t("compare: only the part asked for may change", () => {
  ff("-f", "lavfi", "-i", "testsrc2=s=400x300:d=0.04", "-frames:v", "1", f("a.png")); ff("-i", f("a.png"), "-vf", "drawbox=x=300:y=200:w=60:h=60:c=red:t=fill", f("b.png")); assert.equal(X.compare(f("a.png"), f("b.png"), { region: [290, 190, 80, 80] }).ok, true); const bad = X.compare(f("a.png"), f("b.png"), { region: [0, 0, 50, 50], out: f("d.png") }); assert.equal(bad.ok, false); assert.ok(fs.existsSync(bad.map));
  ff("-i", f("good.mp4"), "-vf", "drawbox=x=20:y=20:w=200:h=80:c=red:t=fill:enable='between(t,3,4)'", ...enc, f("e.mp4")); assert.equal(X.compare(f("good.mp4"), f("e.mp4"), { seconds: [3, 4] }).ok, true); assert.equal(X.compare(f("good.mp4"), f("e.mp4"), { seconds: [0, 1] }).ok, false);
});
await t("a film with no sound is cut anyway, and says there is no loudness to set", () => { assert.equal(X.joins(f("flat.mp4"), [{ start: 0, end: 0.8 }, { start: 1, end: 1.8 }], f("fj.mp4")).joins, 1); assert.match(cli("film-fix.mjs", ["loud", f("flat.mp4")]).stderr, /no sound track/); });
await t("the cut scripts work with the ffmpeg that is installed", () => {
  fs.writeFileSync(f("w.json"), JSON.stringify({ language_code: "en", audio_duration_secs: 6, words: [{ text: "Hello", start: 0.2, end: 0.8, type: "word" }, { text: "there", start: 4, end: 4.6, type: "word" }] }));
  const r = h.node([path.join(CORE, "vendor/herk-edit-kit/cut-silences/scripts/cut-silences.mjs"), f("w.json"), "--video", f("good.mp4"), "--output", f("cs.mp4"), "--out-dir", D, "--apply"]); assert.equal(r.status, 0, r.stderr); assert.ok(fs.statSync(f("cs.mp4")).size > 1000);
});
await t("a voice recorded in stereo keeps its speed", async () => { const V = await h.imp("scripts/remake-vo.mjs"), M = await h.imp("scripts/lib/media.mjs"), b = Buffer.alloc(24000 * 4); for (let i = 0; i < 24000; i++) { b.writeInt16LE(1000, i * 4); b.writeInt16LE(3000, i * 4 + 2); } const w = V.wavToFloat32(M.pcmToWav(b, 24000, 2)); assert.equal(w.samples.length, 24000); assert.equal(w.samples[5], 2000); });
await t("nothing overwrites the original", () => { for (const a of [["poster", f("good.mp4"), "--at", "1", "--out", f("good.mp4")], ["loud", f("good.mp4"), "--out", f("good.mp4")]]) assert.notEqual(cli("film-fix.mjs", a).status, 0); });

console.log("\n# sound effects");
await t("every sound is clean, and its loudest moment is where it says", () => { for (const [k, v] of Object.entries(S.SOUNDS)) { const p = S.sound(k); let top = 0; for (const x of p) { assert.ok(Number.isFinite(x), k); top = Math.max(top, Math.abs(x)); } assert.ok(top > 0.5 && top <= 0.91, `${k} ${top}`); assert.ok(Math.abs(S.hitOf(p) - v.hit) < 0.06, `${k}: says ${v.hit}, is ${S.hitOf(p)}`); assert.ok(Math.abs(p[p.length - 1]) < 0.01, `${k} ends in a click`); } });
await t("lands on the action, and leaves the picture alone", async () => { const { placed } = S.lay([{ at: 2, sound: "riser" }], 4); assert.ok(Math.abs(placed[0].starts - 0.51) < 0.01); fs.writeFileSync(f("ev.json"), '[{"at":2,"sound":"impact"}]'); assert.equal(cli("sfx.mjs", ["add", f("good.mp4"), "--events", f("ev.json")]).status, 0); assert.equal(X.compare(f("good.mp4"), f("good-sfx.mp4")).ok, true); fs.writeFileSync(f("ev.json"), '[{"at":99,"sound":"pop"}]'); assert.notEqual(cli("sfx.mjs", ["add", f("good.mp4"), "--events", f("ev.json")]).status, 0); });
await t("a stereo film stays stereo", () => {
  fs.writeFileSync(f("ev2.json"), '[{"at":2,"sound":"impact"}]');
  ff("-i", f("good.mp4"), "-f", "lavfi", "-i", "aevalsrc=0|0.3*sin(900*2*PI*t):d=6", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", f("st.mp4")); assert.equal(cli("sfx.mjs", ["add", f("st.mp4"), "--events", f("ev2.json"), "--out", f("st2.mp4")]).status, 0);
  const lvl = (n) => +/mean_volume: (-?[\d.]+)/.exec(spawnSync(ffmpegBin(), ["-i", f("st2.mp4"), "-t", "1", "-af", `pan=mono|c0=c${n},volumedetect`, "-f", "null", "-"], { encoding: "utf8" }).stderr)?.[1]; assert.ok(lvl(0) < -45 && lvl(1) > -20, `${lvl(0)} ${lvl(1)}`);
});
h.done();
