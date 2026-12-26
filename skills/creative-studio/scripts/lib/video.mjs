// Real AI video from any provider, through one door: check it for free, price it, get the yes, send it, wait, save it.
// A clip that can't be made is an error. It is never quietly replaced by a moving still.
import fs from "node:fs";
import path from "node:path";
import { jobDir, noteAiFile } from "./ai-use.mjs";
import { download } from "./http.mjs";
import { jobOf, MICRO, paid, readLedger, resolveCall } from "./spend.mjs";
import google from "./video/google.mjs";
import { customNames, customProvider, fal, hasKey, higgsfield, keyFor } from "./video/queued.mjs";
import { looksLikeVideo, mimeOf, probe } from "./video/files.mjs";

const BUILT_IN = { google, higgsfield, fal };
export const provider = (name) => BUILT_IN[name || process.env.CREATIVE_STUDIO_VIDEO_PROVIDER || "google"] || customProvider(name || process.env.CREATIVE_STUDIO_VIDEO_PROVIDER);
export const providers = () => [...Object.keys(BUILT_IN), ...customNames()].map((n) => { try { const p = provider(n); return { provider: n, name: p.name, ready: hasKey(p) }; } catch (e) { return { provider: n, ready: false, problem: e.message }; } });
const free = (m, extra) => Object.assign(new Error(m), { billed: false, ...extra });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const WAIT_MS = 25 * 60_000, REMEMBERED_DAYS = 55;

// Extra options go straight to the provider. Anything that decides what a clip costs has to come from the priced request.
const COSTS = /^(?:model(?:_?(?:id|name))?|endpoint|response_?(?:format|modalities)|resolution|(?:image_|video_|output_)?size|width|height|quality|duration(?:_?\w+)?|seconds|(?:video_)?length|(?:num_?)?frames|num_?\w+|n|count|fps|frame_?rate|batch(?:_?size)?|tools?|input|store|background|previous_interaction_id|agent)$/i;
export function changesPrice(o) {
  if (!o || typeof o !== "object") return null;
  for (const [k, v] of Object.entries(o)) { if (!Array.isArray(o) && COSTS.test(k)) return k; const deep = changesPrice(v); if (deep) return deep; }
  return null;
}

// ── one clip ────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * A request: { prompt, out, seconds, size, shape, draft, first, last, refs, change, extend, provider, model, options,
 *   people: "none"|"invented"|"real", consent, speech, cuts, words, job, maxUsd, capEachUsd }
 */
export function request(a) {
  const p = provider(a.provider), model = a.model || p.model, draft = Boolean(a.draft);
  const r = { ...a, prompt: String(a.prompt || "").trim(), refs: [].concat(a.refs || []).filter(Boolean), model, draft, seconds: Number(a.seconds || 8), shape: a.shape || "16:9", size: a.size || p.sizeFor?.(model, draft) || (draft ? p.draftSize : p.finalSize) };
  const bad = [];
  if (!r.prompt && !r.finishDraft) bad.push("Say what happens in the clip.");
  if (!["none", "invented", "real"].includes(r.people)) bad.push('Say who is in it with people: "none", "invented" (AI-made people) or "real". Ads with AI people need a disclosure, so this is kept with the file.');
  if (r.people === "real" && String(r.consent || "").trim().length < 8) bad.push("A real person's face needs their written yes first. Put who agreed and when in consent.");
  if (r.change && r.extend) bad.push("Change a clip or carry it on, one at a time.");
  for (const f of [r.first, r.last, r.change, r.extend, ...r.refs].filter(Boolean)) if (!fs.existsSync(f)) bad.push(`There's no file ${f}.`); else mimeOf(f);
  if (r.out && !/\.(mp4|mov|webm)$/i.test(r.out)) bad.push("Save the clip as .mp4.");
  const priced = p.optionsPriced ? null : changesPrice(r.options); if (priced) bad.push(`"${priced}" can't be set through options, because it would change the price after you agreed to it. Use the normal settings for length, size and model.`);
  if (!bad.length) bad.push(...p.problems(r));
  if (bad.length) throw free(`Nothing was sent or billed. ${bad.join(" ")}`);
  if (r.change || r.extend) r.previous = rememberedId(r.change || r.extend, p.id);
  return { p, r };
}

/** The priced item for the spending record. Asks the provider for its own price when it has a free way to tell us. */
export async function priced({ p, r }, { key, redo } = {}) {
  const item = { kind: "video", model: p.id === "google" ? r.model : `${p.id}:${r.model}`, tool: "video", redo, capEachUsd: r.capEachUsd, ...p.item(r) };
  if (p.quote) { const q = await p.quote(r, key || keyFor(p)); if (q !== null) item.quoteUsd = q; }
  return item;
}

export async function makeVideo(a, { waitMs = WAIT_MS, onWait } = {}) {
  const { p, r } = request(a); if (!r.out) throw free("Say where to save the clip.");
  const key = keyFor(p), item = await priced({ p, r }, { key }), t0 = Date.now(), ticket = `${r.out}.ticket.json`;
  if (fs.existsSync(ticket)) throw free(`An earlier try at ${path.basename(r.out)} may still be on its way. Collect it first, for free: video-gen.mjs resume ${ticket}`);
  if (fs.existsSync(r.out)) throw free(`${r.out} already exists. Give the new clip its own name, so a paid clip is never overwritten.`);
  let billed = false;
  const done = await paid(r.job || jobOf([r.out]), item, async (charge) => {
    const note = { provider: p.id, charge: charge.id, job: charge.job, request: { ...r, options: undefined }, at: new Date().toISOString() };
    let s = await p.submit(r, key, { ticket: charge.id });
    if (!s.data) { fs.mkdirSync(path.dirname(path.resolve(ticket)), { recursive: true }); fs.writeFileSync(ticket, JSON.stringify({ ...note, handle: s.handle }, null, 2), { mode: 0o600 }); }
    s = await wait(p, s, key, t0 + waitMs, onWait);
    if (s.state === "failed") { fs.rmSync(ticket, { force: true }); throw Object.assign(new Error(`${p.name} couldn't make it. ${s.why}`), { billed: s.billed }); }
    if (s.state === "working") throw new Error(`${p.name} is still working after ${Math.round(waitMs / 60000)} minutes. Collect it later, for free: video-gen.mjs resume ${ticket}`);
    try { await keep(s, r.out); }
    catch (e) { billed = true; throw Object.assign(new Error(`The clip was made and paid for, but saving it failed: ${e.message} Try again for free: video-gen.mjs resume ${ticket}`), { billedUsd: charge.micro / MICRO }); }
    return { value: s.handle, output: r.out };
  }, { maxUsd: r.maxUsd }).catch((e) => { if (e.billed === false && !billed) fs.rmSync(ticket, { force: true }); throw e; });
  fs.rmSync(ticket, { force: true });
  return finish(p, r, done.value, { usd: done.usd, leftUsd: done.leftMicro / MICRO, tookSecs: Math.round((Date.now() - t0) / 1000) });
}

async function wait(p, s, key, until, onWait) {
  while (s.state === "working" && Date.now() < until) {
    s = await p.poll(s.handle, key); if (s.state !== "working") break;
    onWait?.(); await nap(Number(process.env.CREATIVE_STUDIO_POLL_MS) || p.everyMs);
  }
  return s;
}
async function keep(s, out) {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  if (s.data) fs.writeFileSync(out, s.data);
  else { if (!s.url) throw new Error("The answer had no video in it."); await download(s.url, out, { headers: s.headers || {}, who: "The finished clip" }); }
  if (!looksLikeVideo(out)) { fs.renameSync(out, `${out}.not-a-video`); throw new Error("what came back isn't a video."); }
}

/** Collect a clip that was still being made. Costs nothing: it was paid for when it was asked for. */
export async function resume(ticket, { waitMs = WAIT_MS } = {}) {
  const t = JSON.parse(fs.readFileSync(ticket, "utf8")), p = provider(t.provider), key = keyFor(p), s = await wait(p, { state: "working", handle: t.handle }, key, Date.now() + waitMs);
  const open = ["reserved", "unknown"].includes(readLedger().calls.get(t.charge)?.state);
  if (s.state === "failed") { if (open && s.billed === false) resolveCall(t.charge, { billed: false }); fs.rmSync(ticket, { force: true }); throw new Error(`${p.name} couldn't make it. ${s.why}${s.billed === false ? " Nothing was charged." : ""}`); }
  if (s.state === "working") throw new Error("It's still being made. Try again in a few minutes; it costs nothing.");
  await keep(s, t.request.out); if (open) resolveCall(t.charge, { billed: true });
  fs.rmSync(ticket, { force: true });
  return finish(p, t.request, s.handle, { usd: (readLedger().calls.get(t.charge)?.micro || 0) / MICRO, collected: true });
}

function finish(p, r, handle, extra) {
  const file = probe(r.out), warnings = [];
  if (file && !r.change && !r.extend && Math.abs(file.seconds - r.seconds) > 1) warnings.push(`It is ${file.seconds.toFixed(1)} seconds long, not ${r.seconds}.`);
  noteAiFile(r.out, { kind: "video", tool: p.id, model: r.model, role: "clip", person: r.people === "none" ? false : r.people === "real" ? "real" : true, realistic: null, consent: r.people === "real" ? r.consent : undefined });
  remember(r.out, { provider: p.id, model: r.model, id: handle?.id, prompt: r.prompt, seconds: file?.seconds ?? r.seconds, size: r.size, draft: r.draft || undefined, first: r.first, last: r.last, refs: r.refs?.length ? r.refs : undefined, usd: extra.usd });
  return { ok: true, out: path.resolve(r.out), provider: p.id, model: r.model, size: file ? `${file.width}x${file.height}` : r.size, seconds: file ? +file.seconds.toFixed(2) : r.seconds, sound: file?.sound, ...extra, warnings: warnings.length ? warnings : undefined, next: "Watch it before using it: hands, faces, product shape, any lettering, and the first and last frame." };
}

// ── what we remember about each clip ────────────────────────────────────────────────────────────────────────────────
// creative/<job>/video-takes.json: how every clip was made, so it can be made again, changed, or accounted for.
const takesFile = (out) => path.join(jobDir(out) || path.dirname(path.resolve(out)), "video-takes.json");
export const readTakes = (out) => { try { return JSON.parse(fs.readFileSync(takesFile(out), "utf8")); } catch { return { takes: [] }; } };
function remember(out, rec) {
  try {
    const f = takesFile(out), all = readTakes(out), rel = (x) => path.relative(path.dirname(f), path.resolve(x)).split(path.sep).join("/"), file = rel(out);
    for (const k of ["first", "last"]) if (rec[k]) rec[k] = rel(rec[k]);
    if (rec.refs) rec.refs = rec.refs.map(rel);
    all.takes = [...all.takes.filter((t) => t.file !== file), { file, ...rec, at: new Date().toISOString() }];
    fs.writeFileSync(f, JSON.stringify(all, null, 2) + "\n");
  } catch { /* the clip matters more than its note */ }
}
function rememberedId(clip, providerId) {
  const f = takesFile(clip), rel = path.relative(path.dirname(f), path.resolve(clip)).split(path.sep).join("/"), t = readTakes(clip).takes.find((x) => x.file === rel);
  return t?.id && t.provider === providerId && Date.now() - Date.parse(t.at) < REMEMBERED_DAYS * 86_400_000 ? t.id : undefined;
}
