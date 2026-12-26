// Creative Studio editor server: one command router for the UI, agents (HTTP) and MCP.
// Engine: @hyperframes/sdk + @hyperframes/producer (Apache-2.0, https://github.com/heygen-com/hyperframes)
// used as libraries only; the editor UI, routing and live sync are ours so it can be embedded in any host app.
//
// Usage: node server.mjs [projectDir] [port]
//   GET  /api/files                 index.html + compositions/*.html (scenes)
//   GET  /api/state?file=           elements + timings + rev for one file (default index.html)
//   POST /api/cmd                   { file?, op } | { file?, ops: [...] } | { file?, action: "undo"|"redo" }
//   POST /api/scenes                { name, duration } -> new compositions/<slug>.html + clip on the master
//   GET  /api/assets                media bin;  POST /api/assets?name=  raw upload;  GET /api/peaks?name=  waveform
//   POST /api/export                { format, fps, quality } -> render job;  GET /api/export  jobs
//   GET  /api/comments              what the person pointed at (comments.jsonl);  POST { do: "open"|"take"|"done"|"accept"|"reopen"|"withdraw", … }
//   GET  /api/beats?name=           where the beats fall in a music file
//   GET  /api/events                SSE: { rev, source, file } | { type: "export", ... } | { type: "assets" } | { type: "comments" }
//   GET  /project/*                 the composition and its assets (live files)
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, renameSync, watch, existsSync, mkdirSync, readdirSync, statSync, createWriteStream, copyFileSync, unlinkSync } from 'node:fs';
import { join, resolve, extname, dirname, sep, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { openComposition } from '@hyperframes/sdk';
import { parseHTML } from 'linkedom';
import { comments, move, open as openComment, readLog } from '../skills/creative-studio/scripts/lib/comments.mjs';
import { findBeats, pcm as musicPcm } from '../skills/creative-studio/scripts/lib/beats.mjs';
import { findChrome } from '../skills/creative-studio/scripts/lib/browser.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const projectDir = resolve(process.argv[2] || join(here, 'projects/sample'));
const port = Number(process.argv[3] || 4317);
const MAX_UPLOAD = 512 * 1024 * 1024;
// Origins allowed to embed/drive the editor (e.g. a host app dev server at http://localhost:5173).
const ORIGINS = new Set((process.env.STUDIO_EDITOR_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean));

let rev = 0;
const clients = new Set();
const sessions = new Map(); // rel path -> { comp }
const selfWrites = new Map(); // rel path -> exact content we last wrote (so our own saves are not echoed as hand edits)

// ── files and sessions ───────────────────────────────────────────────────────
const FILE_RE = /^(index\.html|compositions\/[a-z0-9][a-z0-9-]{0,62}\.html)$/;
function checkFile(rel = 'index.html') {
  if (!FILE_RE.test(rel)) throw Object.assign(new Error(`bad file "${rel}" (index.html or compositions/<slug>.html)`), { status: 400 });
  if (!existsSync(join(projectDir, rel))) throw Object.assign(new Error(`no such file ${rel}`), { status: 404 });
  return rel;
}
async function session(rel) {
  rel = checkFile(rel);
  if (!sessions.has(rel)) sessions.set(rel, { comp: await openComposition(readFileSync(join(projectDir, rel), 'utf8')) });
  return sessions.get(rel);
}
async function reload(rel) {
  sessions.get(rel)?.comp.dispose();
  sessions.delete(rel);
  if (existsSync(join(projectDir, rel))) await session(rel);
}
function save(rel, comp, source) {
  const file = join(projectDir, rel);
  const tmp = file + '.tmp';
  const html = comp.serialize();
  selfWrites.set(rel, html);
  writeFileSync(tmp, html);
  renameSync(tmp, file);
  broadcast({ source, file: rel });
}
function broadcast(msg) {
  if (!msg.type) msg.rev = ++rev;
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(line);
}

function kindOf(e) {
  const a = e.attributes || {};
  if (a['data-composition-src']) return 'scene';
  if (e.tag === 'audio') return 'audio';
  if (e.tag === 'video') return 'video';
  if (e.tag === 'img') return 'image';
  return e.text ? 'text' : 'shape';
}
async function state(rel) {
  const { comp } = await session(rel);
  const timings = comp.getElementTimings();
  const elements = comp.getElements().map((e) => {
    const a = e.attributes || {};
    return {
      id: e.id, tag: e.tag, kind: kindOf(e), text: e.text || '', name: a.id || '',
      start: e.start ?? null, duration: e.duration ?? null,
      track: e.trackIndex ?? (a['data-track-index'] != null ? Number(a['data-track-index']) : null),
      src: a.src || a['data-composition-src'] || null, volume: a['data-volume'] != null ? Number(a['data-volume']) : null, ...('muted' in a ? { muted: true } : {}), playbackStart: a['data-playback-start'] != null ? Number(a['data-playback-start']) : null,
      parent: e.parentId ?? null, styles: e.inlineStyles || {}, timing: timings[e.id] || null,
    };
  });
  const root = elements.find((e) => e.start != null && e.track == null) || elements[0];
  const box = (k) => Number(comp.getElements().find((e) => e.attributes?.[k])?.attributes[k]) || null;
  return { file: rel, size: { width: box('data-width') || 1920, height: box('data-height') || 1080 }, rev, canUndo: comp.canUndo(), canRedo: comp.canRedo(), rootId: root?.id ?? null, elements };
}

async function runCommand(body) {
  const rel = body.file || 'index.html';
  const { comp } = await session(rel);
  if (body.action === 'undo') { if (!comp.canUndo()) return { ok: false, error: 'nothing to undo' }; comp.undo(); return { ok: true, rel, comp }; }
  if (body.action === 'redo') { if (!comp.canRedo()) return { ok: false, error: 'nothing to redo' }; comp.redo(); return { ok: true, rel, comp }; }
  const ops = body.ops || (body.op ? [body.op] : []);
  if (!ops.length) return { ok: false, error: 'send { op }, { ops: [] } or { action }' };
  for (const op of ops) {
    const check = comp.can(op);
    if (!check.ok) return { ok: false, error: check.reason || check.message || 'op rejected', op };
  }
  // The master's root duration is the video length: grow it in the same undo step when clips reach past it.
  comp.batch(() => { for (const op of ops) comp.dispatch(op); if (rel === 'index.html') growRoot(comp); });
  return { ok: true, applied: ops.length, rel, comp };
}

function listFiles() {
  const out = [{ file: 'index.html', label: 'Main' }];
  const dir = join(projectDir, 'compositions');
  if (existsSync(dir)) for (const f of readdirSync(dir).sort()) if (FILE_RE.test(`compositions/${f}`)) out.push({ file: `compositions/${f}`, label: basename(f, '.html') });
  return out;
}

// ── scenes ───────────────────────────────────────────────────────────────────
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'scene';
function sceneTemplate(id, duration, { width: w, height: h }) {
  const px = (n) => Math.round(n * Math.min(w, h) / 1080);
  return `<template id="${id}-template">
<div data-composition-id="${id}" data-start="0" data-duration="${duration}" data-width="${w}" data-height="${h}" style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
<h2 id="${id}-title" class="clip" data-start="0" data-duration="${duration}" data-track-index="0" style="position:absolute;left:${Math.round(w * 0.073)}px;right:${Math.round(w * 0.073)}px;top:${Math.round(h * 0.39)}px;margin:0;font:600 ${px(110)}px/1.05 Georgia,serif;color:#1A1412">${id.replace(/-/g, ' ')}</h2>
</div>
<script>
(() => { const tl = gsap.timeline({ paused: true });
tl.from('#${id}-title', { opacity: 0, y: 30, duration: 0.6, ease: 'power2.out' }, 0);
tl.set({}, {}, ${duration});
window.__timelines = window.__timelines || {}; window.__timelines['${id}'] = tl; })();
</script>
</template>
`;
}
async function createScene({ name, duration = 4 }) {
  duration = Math.max(0.5, Math.min(600, Number(duration) || 4));
  let id = slug(name); let n = 2;
  while (existsSync(join(projectDir, 'compositions', `${id}.html`))) id = `${slug(name)}-${n++}`;
  mkdirSync(join(projectDir, 'compositions'), { recursive: true });
  const rel = `compositions/${id}.html`;
  const st = await state('index.html'), page = sceneTemplate(id, duration, st.size);
  selfWrites.set(rel, page); writeFileSync(join(projectDir, rel), page);
  // Put the scene on the master's scene track (0 if free, else the track scenes already use), after the last scene.
  const scenes = st.elements.filter((e) => e.kind === 'scene');
  const track = scenes[0]?.track ?? Math.max(-1, ...st.elements.filter((e) => e.track != null).map((e) => e.track)) + 1;
  const start = scenes.reduce((m, e) => Math.max(m, e.start + e.duration), 0);
  const html = `<div id="${id}" data-composition-id="${id}" data-composition-src="${rel}" data-start="${start}" data-duration="${duration}" data-track-index="${track}"></div>`;
  const r = await runCommand({ file: 'index.html', ops: [{ type: 'addElement', parent: st.rootId, index: 999, html }] });
  if (!r.ok) { unlinkSync(join(projectDir, rel)); return r; }
  save('index.html', r.comp, `scene: ${id}`);
  return { ok: true, file: rel, id, start, duration };
}
// Keep the master long enough to hold every clip. Call inside the edit's batch.
function growRoot(comp) {
  const els = comp.getElements();
  const root = els.find((e) => e.start != null && e.trackIndex == null && e.attributes?.['data-track-index'] == null);
  if (!root || root.duration == null) return;
  const end = Math.max(0, ...els.filter((e) => e !== root && e.start != null && e.duration != null).map((e) => e.start + e.duration));
  if (end > root.duration + 1e-6) comp.dispatch({ type: 'setTiming', target: root.id, duration: +end.toFixed(3) });
}

// ── assets ───────────────────────────────────────────────────────────────────
const MEDIA = { image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'], audio: ['.mp3', '.wav', '.m4a', '.ogg', '.aac'], video: ['.mp4', '.webm', '.mov'], font: ['.woff2', '.woff', '.ttf', '.otf'] };
const kindOfExt = (ext) => Object.keys(MEDIA).find((k) => MEDIA[k].includes(ext)) || null;
const assetsDir = () => join(projectDir, 'assets');
function probeDuration(path) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], { encoding: 'utf8' });
  const d = parseFloat(r.stdout); return Number.isFinite(d) ? +d.toFixed(3) : null;
}
function hasSound(path) { return Boolean(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', path], { encoding: 'utf8' }).stdout?.trim()); }
function probeSize(path) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', path], { encoding: 'utf8' });
  const m = /^(\d+)x(\d+)/.exec(r.stdout || ''); return m ? { width: +m[1], height: +m[2] } : null;
}
const metaCache = new Map();
function listAssets() {
  if (!existsSync(assetsDir())) return [];
  return readdirSync(assetsDir()).filter((f) => !f.startsWith('.') && kindOfExt(extname(f).toLowerCase())).sort().map((f) => {
    const p = join(assetsDir(), f); const s = statSync(p); const key = `${f}:${s.size}:${s.mtimeMs}`;
    if (!metaCache.has(key)) {
      const kind = kindOfExt(extname(f).toLowerCase());
      metaCache.set(key, { name: f, path: `assets/${f}`, kind, bytes: s.size,
        duration: kind === 'audio' || kind === 'video' ? probeDuration(p) : null,
        size: kind === 'image' || kind === 'video' ? probeSize(p) : null, ...(kind === 'video' ? { sound: hasSound(p) } : {}) });
    }
    return metaCache.get(key);
  });
}
function cleanName(name) {
  const ext = extname(String(name)).toLowerCase();
  const base = basename(String(name), extname(String(name))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'asset';
  if (!kindOfExt(ext)) throw Object.assign(new Error(`file type ${ext || '(none)'} not allowed`), { status: 415 });
  return base + ext;
}
async function upload(req, rawName) {
  mkdirSync(assetsDir(), { recursive: true });
  let name = cleanName(rawName); const ext = extname(name); let n = 2;
  while (existsSync(join(assetsDir(), name))) name = `${basename(cleanName(rawName), ext)}-${n++}${ext}`;
  const dest = join(assetsDir(), name); const tmp = dest + '.part';
  let bytes = 0;
  await new Promise((ok, fail) => {
    const out = createWriteStream(tmp);
    req.on('data', (c) => { bytes += c.length; if (bytes > MAX_UPLOAD) { req.destroy(); out.destroy(); fail(Object.assign(new Error('upload too large (512 MB max)'), { status: 413 })); } });
    req.pipe(out); out.on('finish', ok); out.on('error', fail); req.on('error', fail);
  }).catch((e) => { try { unlinkSync(tmp); } catch {} throw e; });
  if (!bytes) { unlinkSync(tmp); throw Object.assign(new Error('empty upload'), { status: 400 }); }
  renameSync(tmp, dest);
  broadcast({ type: 'assets' });
  return listAssets().find((a) => a.name === name);
}
// Waveform peaks for audio/video: decode to 8 kHz mono and keep max |sample| per bucket. Cached on disk.
function peaks(name) {
  const p = join(assetsDir(), cleanName(name));
  if (basename(p) !== name || !existsSync(p)) throw Object.assign(new Error('no such asset'), { status: 404 });
  const cache = join(assetsDir(), '.peaks', `${name}.json`);
  if (existsSync(cache) && statSync(cache).mtimeMs >= statSync(p).mtimeMs) return JSON.parse(readFileSync(cache, 'utf8'));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', p, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw Object.assign(new Error('could not decode audio'), { status: 422 });
  const pcm = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2));
  const perSec = 50; const bucket = 8000 / perSec; const out = [];
  for (let i = 0; i < pcm.length; i += bucket) {
    let m = 0; for (let j = i; j < Math.min(i + bucket, pcm.length); j++) m = Math.max(m, Math.abs(pcm[j]));
    out.push(+(m / 32768).toFixed(3));
  }
  const result = { name, perSec, peaks: out };
  mkdirSync(dirname(cache), { recursive: true }); writeFileSync(cache, JSON.stringify(result));
  return result;
}

const beatCache = new Map();
function beats(name) {
  const p = join(assetsDir(), cleanName(name)); if (basename(p) !== name || !existsSync(p)) throw Object.assign(new Error('no such asset'), { status: 404 });
  const key = `${name}:${statSync(p).mtimeMs}`; if (!beatCache.has(key)) beatCache.set(key, findBeats(musicPcm(p))); return { name, ...beatCache.get(key) };
}

// ── review mode: agent edits become proposals a person accepts or rejects ──────
const settings = { reviewMode: false };
const proposals = []; let proposalSeq = 0;
async function propose(body) {
  const rel = checkFile(body.file || 'index.html');
  const { comp } = await session(rel);
  const ops = body.ops || (body.op ? [body.op] : []);
  if (!ops.length) return { ok: false, error: 'no ops' };
  for (const op of ops) { const c = comp.can(op); if (!c.ok) return { ok: false, error: c.reason || c.message || 'op rejected', op }; }
  const targets = [...new Set(ops.flatMap((o) => (o.target == null ? [] : [].concat(o.target))))];
  const p = { id: `p${++proposalSeq}`, file: rel, ops, targets, source: body.source || 'agent', at: Date.now() };
  proposals.push(p); broadcast({ type: 'proposal', proposal: p });
  return { ok: true, proposed: p.id, note: 'review mode is on: a person must accept this in the editor' };
}
async function decide(id, accept) {
  const i = proposals.findIndex((p) => p.id === id);
  if (i < 0) return { ok: false, error: 'no such proposal' };
  const [p] = proposals.splice(i, 1);
  broadcast({ type: 'proposal-closed', id, accepted: accept });
  if (!accept) return { ok: true, rejected: id };
  const { comp, rel, ...r } = await runCommand({ file: p.file, ops: p.ops });
  if (r.ok) save(rel, comp, `${p.source} (accepted)`);
  return r;
}

// ── split: one clip becomes two at time t (media keeps its playback offset) ────
async function split({ file = 'index.html', id, at }) {
  const rel = checkFile(file); const { comp } = await session(rel);
  const el = comp.getElement(id);
  if (!el || el.start == null || el.duration == null) return { ok: false, error: 'not a timed clip' };
  at = +Number(at).toFixed(3);
  if (!(at > el.start + 0.04 && at < el.start + el.duration - 0.04)) return { ok: false, error: 'split point must be inside the clip' };
  const { document } = parseHTML(comp.serialize());
  const node = document.querySelector(`[data-hf-id="${id}"]`);
  const parentId = node?.parentElement?.getAttribute('data-hf-id');
  if (!node || !parentId) return { ok: false, error: 'clip has no editable parent' };
  if (node.querySelector('script')) return { ok: false, error: 'cannot split a clip that contains scripts' };
  const copy = node.cloneNode(true);
  for (const n of [copy, ...copy.querySelectorAll('[data-hf-id]')]) n.removeAttribute('data-hf-id');
  const baseId = node.getAttribute('id') || el.tag; let newId = `${baseId}-b`; let k = 2;
  while (document.getElementById(newId)) newId = `${baseId}-b${k++}`;
  copy.setAttribute('id', newId);
  copy.setAttribute('data-start', String(at));
  copy.setAttribute('data-duration', String(+(el.start + el.duration - at).toFixed(3)));
  if (/^(audio|video)$/.test(el.tag)) copy.setAttribute('data-playback-start', String(+((Number(node.getAttribute('data-playback-start')) || 0) + at - el.start).toFixed(3)));
  const index = [...node.parentElement.children].indexOf(node) + 1;
  const r = await runCommand({ file: rel, ops: [
    { type: 'setTiming', target: id, duration: +(at - el.start).toFixed(3), linked: false },
    { type: 'addElement', parent: parentId, index, html: copy.outerHTML } ] });
  if (!r.ok) return r;
  save(rel, r.comp, 'split');
  return { ok: true, id, newId };
}

// ── pre-export checks ───────────────────────────────────────────────────────────
async function checks() {
  const issues = [];
  for (const { file } of listFiles()) {
    const st = await state(file);
    for (const e of st.elements) {
      if (e.src && !/^(https?:|data:)/.test(e.src) && !existsSync(join(projectDir, e.src.split('?')[0]))) issues.push({ level: 'error', file, id: e.id, message: `${e.name || e.tag}: missing ${e.src}` });
      if (e.track != null && e.duration != null && e.duration <= 0) issues.push({ level: 'error', file, id: e.id, message: `${e.name || e.tag}: zero length` });
    }
    if (file === 'index.html') {
      const scenes = st.elements.filter((e) => e.kind === 'scene').sort((a, b) => a.start - b.start);
      for (let i = 1; i < scenes.length; i++) {
        const gap = +(scenes[i].start - (scenes[i - 1].start + scenes[i - 1].duration)).toFixed(3);
        if (gap > 0.01) issues.push({ level: 'warn', file, id: scenes[i].id, message: `${gap}s gap before scene ${scenes[i].name}` });
      }
      const root = st.elements.find((e) => e.id === st.rootId), end = Math.max(0, ...st.elements.filter((e) => e.track != null).map((e) => e.start + (e.duration || 0)));
      if (root?.duration && end && root.duration - end > 0.25) issues.push({ level: 'warn', file, message: `The last ${+(root.duration - end).toFixed(1)}s are empty. Click an empty spot and set the video's length to ${+end.toFixed(2)}.` });
      for (const e of st.elements) if (e.kind === 'video' && e.muted && listAssets().find((a) => a.path === e.src)?.sound) issues.push({ level: 'warn', file, id: e.id, message: `${e.name}: this clip has sound, but it is switched off here` });
      if (!st.elements.some((e) => e.track != null)) issues.push({ level: 'error', file, message: 'the video has no clips' });
    }
  }
  return { ok: !issues.some((i) => i.level === 'error'), issues };
}

// ── comments: the person points at a moment and a spot, the agent answers with before and after ──
const LOG = join(projectDir, 'comments.jsonl');
let shots = Promise.resolve(); let logSeen = '';
/** One still of the video as it is right now. Quietly gives up without Chrome: a comment never waits on a picture. */
async function still(t, out) {
  const executablePath = process.env.PRODUCER_HEADLESS_SHELL_PATH || findChrome(); if (!executablePath) return false;
  const { size } = await state('index.html'); const k = Math.min(1, 960 / Math.max(size.width, size.height));
  const { default: puppeteer } = await import('puppeteer-core');
  const b = await puppeteer.launch({ executablePath, headless: true, args: process.platform === 'linux' ? ['--no-sandbox'] : [] });
  try {
    const page = await b.newPage(); await page.setViewport({ width: Math.round(size.width * k), height: Math.round(size.height * k) });
    await page.goto(`http://127.0.0.1:${server.address().port}/still.html`, { waitUntil: 'load' });
    await page.evaluate((at) => window.showAt(at), t);
    mkdirSync(dirname(join(projectDir, out)), { recursive: true }); await page.screenshot({ path: join(projectDir, out) }); return true;
  } finally { await b.close(); }
}
const later = (t, out) => { shots = shots.then(() => still(t, out)).catch((e) => console.error('no still:', e.message)).then(() => broadcast({ type: 'comments' })); return shots; };
async function comment(b, agent) {
  if (b.do === 'open') {
    if (agent) throw Object.assign(new Error('Comments come from the person. Ask your question in the chat.'), { status: 403 });
    const n = readLog(LOG).filter((e) => e.do === 'open').length + 1; const pic = `comments/c${n}-before.png`; const timed = Number.isFinite(b.t);
    const c = openComment(LOG, { file: checkFile(b.file || 'index.html'), t: b.t, x: b.x, y: b.y, target: b.target, words: b.words, before: timed ? pic : '' }, b.text);
    if (timed) later(b.t, pic); broadcast({ type: 'comments' }); return c;
  }
  const c = comments(readLog(LOG)).find((x) => x.id === b.id); let after;
  if (b.do === 'done' && c?.t !== undefined) { after = `comments/${c.id}-after${c.history.filter((h) => h.do === 'done').length || ''}.png`; }
  const r = move(LOG, b.id, b.do, { by: agent ? 'agent' : 'person', note: b.note, after });
  if (after) await later(c.t, after);
  broadcast({ type: 'comments' }); return r;
}

// ── export ───────────────────────────────────────────────────────────────────
const jobs = [];
async function startExport(opts = {}) {
  if (jobs.some((j) => j.status === 'running')) return { ok: false, error: 'an export is already running' };
  const format = ['mp4', 'webm', 'gif', 'mov'].includes(opts.format) ? opts.format : 'mp4';
  const fps = [24, 25, 30, 60].includes(Number(opts.fps)) ? Number(opts.fps) : 30;
  const quality = ['draft', 'standard', 'high'].includes(opts.quality) ? opts.quality : 'standard';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const name = `${stamp}.${format}`;
  mkdirSync(join(projectDir, 'renders'), { recursive: true });
  const job = { id: stamp, name, url: `/project/renders/${name}`, format, fps, quality, status: 'running', progress: 0, message: 'starting', startedAt: Date.now() };
  jobs.unshift(job); jobs.length = Math.min(jobs.length, 20);
  const emit = () => broadcast({ type: 'export', job: { ...job } });
  emit();
  (async () => {
    try {
      const chrome = process.env.PRODUCER_HEADLESS_SHELL_PATH || findChrome();
      if (chrome && !process.env.PRODUCER_HEADLESS_SHELL_PATH) process.env.PRODUCER_HEADLESS_SHELL_PATH = chrome;
      const { createRenderJob, executeRenderJob } = await import('@hyperframes/producer');
      const rj = createRenderJob({ fps, quality, format, maxRenderMs: Number(process.env.STUDIO_EDITOR_MAX_RENDER_MS) || 15 * 60 * 1000 });
      let lastEmit = 0;
      await executeRenderJob(rj, projectDir, join(projectDir, 'renders', name), (j, m) => {
        job.progress = Math.round(j.progress); job.message = m;
        if (Date.now() - lastEmit > 250) { lastEmit = Date.now(); emit(); }
      });
      Object.assign(job, { status: 'done', progress: 100, message: 'done', seconds: +((Date.now() - job.startedAt) / 1000).toFixed(1), bytes: statSync(join(projectDir, 'renders', name)).size });
    } catch (e) {
      Object.assign(job, { status: 'failed', message: String(e?.message || e).slice(0, 400) });
    }
    emit();
  })();
  return { ok: true, job };
}

// Project-local runtime libraries, so the preview and the renderer resolve the same files.
function ensureLibs() {
  const lib = join(projectDir, 'lib', 'gsap.min.js');
  if (!existsSync(lib)) { mkdirSync(dirname(lib), { recursive: true }); copyFileSync(join(here, 'node_modules/gsap/dist/gsap.min.js'), lib); }
}

// ── http ─────────────────────────────────────────────────────────────────────
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.aac': 'audio/aac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };
const VENDOR = {
  '/vendor/gsap.min.js': join(here, 'node_modules/gsap/dist/gsap.min.js'),
  '/vendor/player.js': join(here, 'node_modules/@hyperframes/player/dist/hyperframes-player.global.js'),
  '/vendor/hyperframe.runtime.iife.js': join(here, 'node_modules/@hyperframes/player/dist/hyperframe.runtime.iife.js'),
};

function sendFile(req, res, path) {
  if (!existsSync(path) || !statSync(path).isFile()) { res.writeHead(404); return res.end('not found'); }
  const size = statSync(path).size; const type = MIME[extname(path).toLowerCase()] || 'application/octet-stream';
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) { // media seeking in the player needs byte ranges
    const start = range[1] ? +range[1] : size - +range[2]; const end = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
    if (start >= size || start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1, 'cache-control': 'no-store' });
    const buf = readFileSync(path); return res.end(buf.subarray(start, end + 1));
  }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'cache-control': 'no-store' });
  res.end(readFileSync(path));
}
function safeJoin(root, rel) {
  const p = resolve(root, '.' + decodeURIComponent(rel));
  return p === root || p.startsWith(root + sep) ? p : null;
}
async function readJson(req) { let raw = ''; for await (const c of req) { raw += c; if (raw.length > 4e6) throw Object.assign(new Error('body too large'), { status: 413 }); } return JSON.parse(raw || '{}'); }

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'origin');
    res.setHeader('access-control-allow-headers', 'content-type');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET,POST' }); return res.end(); }
  }
  // Any web page can send a request to this computer. Only this editor, the listed apps and plain tools (no Origin) may.
  const own = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || '');
  if (!own || (origin && !ORIGINS.has(origin) && origin !== `http://${req.headers.host}`)) { res.writeHead(403); return res.end('not from here'); }
  const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const p = url.pathname; const post = req.method === 'POST';
  try {
    if (p === '/api/files') return json(200, { files: listFiles() });
    if (p === '/api/state') return json(200, await state(url.searchParams.get('file') || 'index.html'));
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ rev, source: 'hello' })}\n\n`);
      clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p === '/api/settings' && post) { const b = await readJson(req); if (typeof b.reviewMode === 'boolean') settings.reviewMode = b.reviewMode; broadcast({ type: 'settings', settings }); return json(200, settings); }
    if (p === '/api/settings') return json(200, settings);
    if (p === '/api/proposals' && post) { const b = await readJson(req); const r = await decide(b.id, b.accept === true); return json(r.ok ? 200 : 400, { ...r, comp: undefined, rel: undefined }); }
    if (p === '/api/proposals') return json(200, { proposals });
    if (p === '/api/split' && post) { const r = await split(await readJson(req)); return json(r.ok ? 200 : 400, r); }
    if (p === '/api/comments' && post) { const b = await readJson(req); return json(200, { ok: true, comment: await comment(b, String(b.source || '').startsWith('agent')) }); }
    if (p === '/api/comments') { await shots; return json(200, { comments: comments(readLog(LOG)).filter((c) => c.status !== 'withdrawn') }); }
    if (p === '/api/beats') return json(200, beats(url.searchParams.get('name') || ''));
    if (p === '/api/check') return json(200, await checks());
    if (p === '/api/cmd' && post) {
      const body = await readJson(req);
      if (settings.reviewMode && !body.action && !body.force && String(body.source || '').startsWith('agent')) { const r = await propose(body); return json(r.ok ? 202 : 400, r); }
      const { comp, rel, ...result } = await runCommand(body);
      if (result.ok) save(rel, comp, body.source || 'api');
      return json(result.ok ? 200 : 400, { ...result, rev });
    }
    if (p === '/api/scenes' && post) { const r = await createScene(await readJson(req)); return json(r.ok ? 200 : 400, { ...r, comp: undefined, rel: undefined }); }
    if (p === '/api/assets' && post) return json(200, { ok: true, asset: await upload(req, url.searchParams.get('name')) });
    if (p === '/api/assets') return json(200, { assets: listAssets() });
    if (p === '/api/peaks') return json(200, peaks(url.searchParams.get('name') || ''));
    if (p === '/api/export' && post) { const r = await startExport(await readJson(req)); return json(r.ok ? 200 : 409, r); }
    if (p === '/api/export') return json(200, { jobs });
    if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (VENDOR[p]) return sendFile(req, res, VENDOR[p]);
    if (p.startsWith('/project/')) {
      const f = safeJoin(projectDir, p.slice('/project'.length));
      return f ? sendFile(req, res, f) : json(403, { error: 'outside project' });
    }
    const f = safeJoin(join(here, 'ui'), p === '/' ? '/index.html' : p);
    return f ? sendFile(req, res, f) : json(403, { error: 'forbidden' });
  } catch (err) { json(err.status || 500, { ok: false, error: String(err?.message || err) }); }
});

if (!existsSync(join(projectDir, 'index.html'))) { console.error(`There is no video project in ${projectDir}: it needs an index.html. Copy projects/sample to start one.`); process.exit(1); }
ensureLibs();
await session('index.html');
// Hand edits (an agent or a person editing a composition file directly) reopen that session and push live.
// Watch the two folders themselves, not the files: we save by renaming over the file, and on Linux a watch that
// follows the file (which a recursive watch does) goes deaf after the first rename.
const pending = new Map();
function onFile(rel) {
  if (!FILE_RE.test(rel)) return;
  clearTimeout(pending.get(rel));
  pending.set(rel, setTimeout(async () => {
    pending.delete(rel);
    try {
      const now = existsSync(join(projectDir, rel)) ? readFileSync(join(projectDir, rel), 'utf8') : null;
      if (now === selfWrites.get(rel)) return;
      selfWrites.set(rel, now); await reload(rel); broadcast({ source: 'file', file: rel });
    } catch (e) { console.error('reload failed', rel, e.message); }
  }, 120));
}
let scenesWatch = null;
function watchScenes() {
  const dir = join(projectDir, 'compositions');
  if (scenesWatch || !existsSync(dir)) return;
  scenesWatch = watch(dir, (_, name) => { if (name) onFile(`compositions/${name}`); });
  const drop = () => { scenesWatch?.close(); scenesWatch = null; };
  scenesWatch.on('error', drop);
}
watch(projectDir, (_, name) => {
  if (name === 'compositions') { if (!existsSync(join(projectDir, 'compositions'))) { scenesWatch?.close(); scenesWatch = null; } else watchScenes(); return; }
  if (name === 'comments.jsonl') { const now = existsSync(LOG) ? readFileSync(LOG, 'utf8') : ''; if (now !== logSeen) { logSeen = now; broadcast({ type: 'comments' }); } return; }
  if (name) onFile(String(name));
});
watchScenes();
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use: the editor may be open already. Close it, or pick another: node server.mjs <project> 4400` : `The editor couldn't start: ${e.message}`); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`studio-editor http://127.0.0.1:${server.address().port}  project ${projectDir}`));
