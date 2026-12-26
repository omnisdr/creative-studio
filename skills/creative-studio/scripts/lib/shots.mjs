// A film made of several AI clips. creative/<job>/shots.json holds the plan; the takes go in creative/<job>/clips/.
//   plan (free) → price all of it at once → cheap drafts → pick → full quality for the kept shots only
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ffmpegBin } from "./media.mjs";
import { cleanJob, estimate } from "./spend.mjs";
import { makeVideo, priced, readTakes, request } from "./video.mjs";
import { frame, probe } from "./video/files.mjs";

export function readShots(file) {
  const s = JSON.parse(fs.readFileSync(file, "utf8")), dir = path.dirname(path.resolve(file)), ids = new Set(), bad = [];
  if (!Array.isArray(s.shots) || !s.shots.length) throw new Error(`${file} has no shots.`);
  if (s.motion !== "real") bad.push('shots.json needs "motion": "real". A film of moving stills is made in workflow 07, and the client is told which of the two they get.');
  for (const [i, x] of s.shots.entries()) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(x.id || "")) bad.push(`Shot ${i + 1} needs an id such as "open" or "s1".`);
    if (ids.has(x.id)) bad.push(`Two shots are called "${x.id}".`);
    if (x.continues && !ids.has(x.continues)) bad.push(`"${x.id}" carries on from "${x.continues}", which has to come before it.`);
    if (x.continues && x.first) bad.push(`"${x.id}" has both a first picture and "continues". Keep one.`);
    ids.add(x.id);
  }
  if (bad.length) throw Object.assign(new Error(bad.join(" ")), { billed: false });
  return { ...s, dir, file: path.resolve(file), job: cleanJob(s.job || path.basename(dir)) };
}
const save = (s) => { const { dir, file, ...rest } = s; fs.writeFileSync(file, JSON.stringify(rest, null, 2) + "\n"); };
const at = (s, f) => (f ? path.resolve(s.dir, f) : undefined);

function ask(s, x, { draft, first, finishDraft }) {
  return { prompt: [s.look, x.prompt, x.sound && `Sound: ${x.sound}`].filter(Boolean).join(" "), seconds: x.seconds, shape: s.shape, provider: x.provider || s.provider, model: x.model || s.model, draft, size: draft ? s.draftSize : x.size || s.size,
    first: first || at(s, x.first), last: at(s, x.last), refs: (x.refs || []).map((f) => at(s, f)), people: x.people || s.people, consent: x.consent || s.consent, speech: x.speech, cuts: x.cuts, words: x.words, options: x.options, capEachUsd: x.mostEachUsd || s.mostEachUsd, finishDraft, job: s.job };
}

/** One price for the whole film: a cheap draft and a retake or two of every shot, then full quality once. */
export async function priceShots(s, { retakes = 1, drafts = true } = {}) {
  const items = [];
  for (const x of s.shots) {
    // The frame a shot carries on from doesn't exist yet; it is priced as one picture.
    const stand = x.continues ? standIn(s) : undefined;
    if (drafts) { const q = request(ask(s, x, { draft: true, first: stand })); items.push({ ...(await priced(q, { redo: 1 + retakes })), label: `Shot ${x.id}, draft` }); }
    const q = request(ask(s, x, { draft: false, first: stand })); items.push({ ...(await priced(q, { redo: drafts ? 1 : 1 + retakes })), label: `Shot ${x.id}, ${drafts ? "final" : "full quality"}` });
  }
  return estimate(s.job, items);
}
function standIn(s) { const f = path.join(s.dir, "clips", ".next-frame.jpg"); fs.mkdirSync(path.dirname(f), { recursive: true }); if (!fs.existsSync(f)) fs.writeFileSync(f, ""); return f; }

export const takesOf = (s, id) => (s.takes?.[id] || []);
/** The take a shot stands on right now: the final one, else the one picked, else the newest. */
export function current(s, id) { const t = takesOf(s, id); return t.findLast((k) => k.final) || t.find((k) => k.kept) || t.at(-1) || null; }

export async function makeShots(file, { pass = "draft", only, onDone } = {}) {
  let s = readShots(file); const todo = s.shots.filter((x) => !only || only.includes(x.id)), made = [];
  if (only) for (const id of only) if (!s.shots.some((x) => x.id === id)) throw new Error(`There is no shot "${id}".`);
  if (pass === "final") { const none = todo.filter((x) => !takesOf(s, x.id).some((k) => k.kept)); if (none.length) throw Object.assign(new Error(`Pick a draft first for: ${none.map((x) => x.id).join(", ")}. Full quality is only paid for on shots you've chosen.`), { billed: false }); }
  // One after another: a shot that carries on needs the last frame of the finished clip before it, not a drawing of it.
  for (const x of todo) {
    s = readShots(file); let first;
    if (x.continues) {
      const before = current(s, x.continues); if (!before) throw Object.assign(new Error(`"${x.id}" carries on from "${x.continues}", which hasn't been made yet.`), { billed: false });
      first = frame(at(s, before.file), path.join(s.dir, "clips", `${x.id}-start.jpg`), before.to ?? "last");
    }
    const n = takesOf(s, x.id).length + 1, rel = `clips/${x.id}-${pass === "final" ? "final" : `take${n}`}${pass === "final" && takesOf(s, x.id).some((k) => k.final) ? `-${n}` : ""}.mp4`, kept = takesOf(s, x.id).find((k) => k.kept);
    // A clip collected later with `resume` is already here: take it in rather than pay for it twice.
    const there = path.join(s.dir, rel), old = fs.existsSync(there) && readTakes(there).takes.find((t) => t.file === rel);
    const r = old ? { ok: true, out: there, provider: old.provider, model: old.model, seconds: old.seconds, usd: old.usd || 0 } : await makeVideo({ ...ask(s, x, { draft: pass === "draft", first, finishDraft: pass === "final" && kept?.exact ? kept.id : undefined }), out: there });
    const id = readTakes(r.out).takes.find((t) => t.file === rel)?.id;
    s = readShots(file); s.takes ||= {};
    s.takes[x.id] = [...takesOf(s, x.id), { file: rel, take: n, id, usd: r.usd, seconds: r.seconds, ...(pass === "final" ? { final: true } : { exact: r.provider === "higgsfield" && /^kling($|-video\/v4\.5)/.test(r.model) ? true : undefined }) }];
    save(s); made.push({ shot: x.id, ...r }); onDone?.(made.at(-1));
  }
  return made;
}

/** Choose a take, and the part of it that's good. Costs nothing. */
export function pick(file, id, take, { from, to } = {}) {
  const s = readShots(file), t = takesOf(s, id), k = t.find((x) => x.take === Number(take)); if (!k) throw new Error(`Shot "${id}" has no take ${take}. It has: ${t.map((x) => x.take).join(", ") || "none"}.`);
  for (const x of t) delete x.kept;
  k.kept = true; if (from !== undefined) k.from = Number(from); if (to !== undefined) k.to = Number(to);
  const len = k.seconds ?? Infinity; if ((k.from ?? 0) < 0 || (k.to ?? len) > len + 0.05 || (k.from ?? 0) >= (k.to ?? len)) throw new Error(`That part isn't inside the clip, which is ${len} seconds long.`);
  save(s); return k;
}

/** A picture to choose from: every take of every shot, at its start, middle and end. Free. */
export function sheet(file, out) {
  const s = readShots(file), rows = s.shots.flatMap((x) => takesOf(s, x.id).map((k) => ({ x, k }))); if (!rows.length) throw new Error("There are no takes yet.");
  const tmp = fs.mkdtempSync(path.join(s.dir, "clips", ".sheet-")), W = s.shape === "9:16" ? 200 : 360, H = s.shape === "9:16" ? 356 : 202;
  try {
    let n = 0;
    for (const { k } of rows) { const f = at(s, k.file), len = probe(f)?.seconds || 1; for (const t of [0.04, len / 2, "last"]) frame(f, path.join(tmp, `${String(n++).padStart(4, "0")}.png`), t); }
    out ||= path.join(s.dir, "clips", "sheet.jpg");
    const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", "-framerate", "1", "-i", path.join(tmp, "%04d.png"), "-vf", `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x222222,tile=3x${rows.length}:padding=6:margin=6:color=0x111111`, "-frames:v", "1", "-q:v", "2", out], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`Couldn't build the sheet: ${r.stderr.trim().slice(0, 200)}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { out, rows: rows.map(({ x, k }, i) => ({ row: i + 1, shot: x.id, take: k.take, kept: k.kept || undefined, final: k.final || undefined, usd: k.usd })), columns: "start, middle, end" };
}
