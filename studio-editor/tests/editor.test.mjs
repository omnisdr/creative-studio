// $0 verification for the studio editor: router, persistence, live events, safety, MCP bridge.
// Run: node --test tests/   (from studio-editor/)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let proj, srv, base;
const file = () => join(proj, 'index.html');
const post = (body) => fetch(base + '/api/cmd', { method: 'POST', body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const state = () => fetch(base + '/api/state').then((r) => r.json());
const byName = async (n) => (await state()).elements.find((e) => e.name === n);

// Collect SSE events so tests can await a specific source. Resolves once the server is listening for us: an edit sent earlier would be missed.
async function events() {
  const seen = []; const waiters = [];
  const ctl = new AbortController();
  (async () => {
    const res = await fetch(base + '/api/events', { signal: ctl.signal });
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk);
        let i; while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = JSON.parse(buf.slice(0, i).replace(/^data: /, '')); buf = buf.slice(i + 2);
          seen.push(ev); waiters.filter((w) => w.match(ev)).forEach((w) => w.resolve(ev));
        }
      }
    } catch {}
  })();
  const self = {
    next: (match, ms = 3000) => new Promise((resolve, reject) => {
      const hit = seen.find(match); if (hit) return resolve(hit);
      const timer = setTimeout(() => reject(new Error('no matching event')), ms);
      waiters.push({ match, resolve: (ev) => { clearTimeout(timer); resolve(ev); } });
    }),
    close: () => ctl.abort(),
  };
  await self.next((e) => e.source === 'hello');
  return self;
}

before(async () => {
  proj = mkdtempSync(join(tmpdir(), 'studio-editor-'));
  cpSync(join(root, 'projects/sample'), proj, { recursive: true });
  srv = spawn(process.execPath, [join(root, 'server.mjs'), proj, '0'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, STUDIO_EDITOR_ORIGINS: 'http://localhost:5173' } });
  base = await new Promise((resolve, reject) => {
    srv.stdout.on('data', (d) => { const m = String(d).match(/http:\/\/127\.0\.0\.1:\d+/); if (m) resolve(m[0]); });
    setTimeout(() => reject(new Error('server did not start')), 8000);
  });
});
after(() => { srv?.kill(); rmSync(proj, { recursive: true, force: true }); });

test('state lists the timed clips with track and timing', async () => {
  const s = await state();
  const clips = s.elements.filter((e) => e.start != null && e.track != null);
  assert.equal(clips.length, 4);
  const card = clips.find((c) => c.name === 'card');
  assert.deepEqual([card.start, card.duration, card.track], [2, 4, 3]);
});

test('a batch is one step: file rewritten, ids stable, scripts kept, event pushed', async () => {
  const ev = await events();
  const title = await byName('title'); const card = await byName('card');
  const r = await post({ source: 't1', ops: [
    { type: 'setText', target: title.id, value: 'Every DM, answered.' },
    { type: 'setTiming', target: card.id, start: 1.5 } ] });
  assert.equal(r.ok, true); assert.equal(r.applied, 2);
  await ev.next((e) => e.source === 't1'); ev.close();
  const html = readFileSync(file(), 'utf8');
  assert.match(html, /Every DM, answered\./);
  assert.match(html, new RegExp(`data-hf-id="${card.id}"[^>]*data-start="1.5"`));
  assert.match(html, /gsap\.timeline\(\{paused:true\}\)/, 'animation script must survive serialize');
  assert.equal((await byName('title')).id, title.id, 'ids stay stable across saves');
  assert.equal((await post({ action: 'undo' })).ok, true);
  assert.equal((await byName('title')).text, 'Every frame, editable.');
  assert.equal((await byName('card')).start, 2, 'undo reverts the whole batch');
  assert.equal((await post({ action: 'redo' })).ok, true);
  assert.equal((await byName('card')).start, 1.5);
  await post({ action: 'undo' });
});

test('bad ops are rejected before anything changes', async () => {
  const before = readFileSync(file(), 'utf8');
  const title = await byName('title');
  const r = await post({ ops: [{ type: 'setText', target: title.id, value: 'half' }, { type: 'setText', target: 'hf-nope', value: 'x' }] });
  assert.equal(r.status, 400); assert.equal(r.ok, false); assert.match(r.error, /not found/i);
  assert.equal(readFileSync(file(), 'utf8'), before, 'no partial write');
  const s = await post({ op: { type: 'addElement', parent: null, index: 0, html: '<div><script>alert(1)</script></div>' } });
  assert.equal(s.ok, false, 'script injection refused');
  assert.equal((await post({})).status, 400);
});

test('hand edits to index.html reload the session and push a file event', async () => {
  const ev = await events();
  writeFileSync(file(), readFileSync(file(), 'utf8').replace('Watch the demo', 'Book a visit'));
  await ev.next((e) => e.source === 'file'); ev.close();
  assert.equal((await byName('card')).text, 'Book a visit');
  // Our own save renames over the file; hand edits after that (the usual order) must still arrive, more than once.
  const card = (await byName('card')).id;
  assert.equal((await post({ op: { type: 'setText', target: card, value: 'From the editor' } })).ok, true);
  await new Promise((r) => setTimeout(r, 300));
  for (const words of ['Second hand edit', 'Third hand edit']) {
    const ev2 = await events();
    const html = readFileSync(file(), 'utf8');
    writeFileSync(file(), html.replace(/From the editor|Second hand edit/, words));
    await ev2.next((e) => e.source === 'file'); ev2.close();
    assert.equal((await byName('card')).text, words);
  }
});

test('static routes cannot escape the project or ui folders', async () => {
  for (const p of ['/project/%2e%2e/%2e%2e/server.mjs', '/%2e%2e/server.mjs', '/project/..%5c..%5cserver.mjs']) {
    const r = await fetch(base + p); const body = await r.text();
    assert.ok(r.status === 403 || r.status === 404, `${p} -> ${r.status}`);
    assert.doesNotMatch(body, /createServer/);
  }
  for (const p of ['/', '/editor.js', '/vendor/player.js', '/vendor/hyperframe.runtime.iife.js', '/vendor/gsap.min.js', '/project/index.html']) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
});

test('MCP bridge: agents list state and apply edits that land live', async () => {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'mcp.mjs')], env: { ...process.env, STUDIO_EDITOR_URL: base } }));
  const { tools } = await client.listTools();
  try {
  assert.deepEqual(tools.map((t) => t.name).sort(), ['editor_apply', 'editor_assets', 'editor_beats', 'editor_check', 'editor_comment_reply', 'editor_comments', 'editor_export', 'editor_export_status', 'editor_files', 'editor_new_scene', 'editor_redo', 'editor_split', 'editor_state', 'editor_undo']);
  const s = JSON.parse((await client.callTool({ name: 'editor_state', arguments: {} })).content[0].text);
  const eyebrow = s.elements.find((e) => e.name === 'eyebrow');
  const ev = await events();
  const r = await client.callTool({ name: 'editor_apply', arguments: { note: 'retitle', ops: [{ type: 'setStyle', target: eyebrow.id, styles: { color: '#6A5989' } }] } });
  assert.equal(r.isError, false);
  await ev.next((e) => e.source === 'agent: retitle'); ev.close();
  assert.equal((await byName('eyebrow')).styles.color, '#6A5989');
  const bad = await client.callTool({ name: 'editor_apply', arguments: { ops: [{ type: 'setText', target: 'hf-nope', value: 'x' }] } });
  assert.equal(bad.isError, true);
  } finally { await client.close(); }
});

test('CORS: only allowlisted origins (host app) may drive the editor', async () => {
  const ok = await fetch(base + '/api/state', { headers: { origin: 'http://localhost:5173' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const pre = await fetch(base + '/api/cmd', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173' } });
  assert.equal(pre.status, 204);
  const no = await fetch(base + '/api/state', { headers: { origin: 'https://evil.example' } });
  assert.equal(no.headers.get('access-control-allow-origin'), null);
  // A web page can send a plain POST without asking first, so refusing to answer isn't enough: nothing may change.
  const before = readFileSync(file(), 'utf8'); const card = (await byName('card')).id;
  const evil = await fetch(base + '/api/cmd', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'text/plain' }, body: JSON.stringify({ op: { type: 'removeElement', target: card } }) });
  assert.equal(evil.status, 403); assert.equal(readFileSync(file(), 'utf8'), before);
});

test('comments: the person asks, the agent answers with a note, only the person accepts', async () => {
  const say = (b) => fetch(base + '/api/comments', { method: 'POST', body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const card = await byName('card'); const ev = await events();
  assert.equal((await say({ do: 'open', source: 'agent', text: 'x' })).status, 403);
  const c = (await say({ do: 'open', source: 'ui', text: 'Bigger button', t: 3, x: 0.2, y: 0.7, target: card.id, words: 'Watch' })).comment; assert.equal(c.id, 'c1'); await ev.next((e) => e.type === 'comments'); ev.close();
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'mcp.mjs')], env: { ...process.env, STUDIO_EDITOR_URL: base } }));
  try {
    const list = async () => JSON.parse((await client.callTool({ name: 'editor_comments', arguments: {} })).content[0].text);
    assert.equal((await list())[0].target, card.id); await client.callTool({ name: 'editor_comment_reply', arguments: { id: 'c1', do: 'take' } });
    const no = await client.callTool({ name: 'editor_comment_reply', arguments: { id: 'c1', do: 'done' } }); assert.equal(no.isError, true); assert.match(no.content[0].text, /Say what changed/);
    assert.equal((await client.callTool({ name: 'editor_comment_reply', arguments: { id: 'c1', do: 'done', note: 'Button is 30% bigger' } })).isError, false); assert.deepEqual(await list(), []);
    assert.match((await say({ do: 'accept', source: 'agent', id: 'c1' })).error, /Only the person/); assert.equal((await say({ do: 'accept', source: 'ui', id: 'c1' })).comment.status, 'accepted');
  } finally { await client.close(); }
});

test('beats: found in music, not claimed for noise', async () => {
  const make = (name, expr) => { const out = join(proj, name); const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc='${expr}':d=12:s=44100`, out]); assert.equal(r.status, 0, String(r.stderr)); return readFileSync(out); };
  for (const [n, e] of [['click.wav', '0.8*sin(2*PI*70*t)*exp(-25*mod(t,0.5))'], ['wash.wav', '0.3*(random(0)*2-1)']]) await fetch(`${base}/api/assets?name=${n}`, { method: 'POST', body: make(n, e) });
  const b = await fetch(base + '/api/beats?name=click.wav').then((r) => r.json()); assert.equal(b.steady, true); assert.ok(Math.abs(b.bpm - 120) < 0.5, `bpm ${b.bpm}`); assert.ok(b.beats.every((t) => Math.abs(t - Math.round(t * 2) / 2) < 0.03), JSON.stringify(b.beats.slice(0, 5)));
  assert.equal((await fetch(base + '/api/beats?name=wash.wav').then((r) => r.json())).steady, false); assert.equal((await fetch(base + '/api/beats?name=../index.html')).status >= 400, true);
});

test('client.js works outside our UI (host-app embed path)', async () => {
  const { createEditorClient } = await import('../ui/client.js');
  const ed = createEditorClient(base, { source: 'host-app' });
  const s = await ed.state(); const card = s.elements.find((e) => e.name === 'card');
  const r = await ed.apply({ type: 'setStyle', target: card.id, styles: { background: '#C9A24A' } }, 'gold cta');
  assert.equal(r.ok, true);
  assert.equal((await byName('card')).styles.background, '#C9A24A');
  assert.equal((await ed.undo()).ok, true);
  assert.match(ed.compositionUrl(3), /\/project\/index\.html\?v=3$/);
});

// ── suite features: scenes, media bin, audio, export ─────────────────────────
test('new scene: file from template, clip on the master, editable on its own', async () => {
  const r = await fetch(base + '/api/scenes', { method: 'POST', body: JSON.stringify({ name: 'Intro Card!', duration: 2.5 }) }).then((x) => x.json());
  assert.equal(r.ok, true); assert.equal(r.file, 'compositions/intro-card.html');
  const files = (await fetch(base + '/api/files').then((x) => x.json())).files.map((f) => f.file);
  assert.deepEqual(files, ['index.html', 'compositions/intro-card.html']);
  const clip = (await state()).elements.find((e) => e.kind === 'scene');
  assert.equal(clip.src, 'compositions/intro-card.html'); assert.equal(clip.duration, 2.5);
  const scene = await fetch(base + '/api/state?file=compositions/intro-card.html').then((x) => x.json());
  const title = scene.elements.find((e) => e.tag === 'h2');
  assert.equal((await post({ file: 'compositions/intro-card.html', op: { type: 'setText', target: title.id, value: 'Hello' } })).ok, true);
  const html = readFileSync(join(proj, 'compositions/intro-card.html'), 'utf8');
  assert.match(html, /^<template/); assert.match(html, />Hello</); assert.match(html, /__timelines\['intro-card'\]/);
  // A scene edited by hand reaches the page too (the folder didn't exist when the server started).
  const evs = await events();
  writeFileSync(join(proj, 'compositions/intro-card.html'), html.replace('>Hello<', '>By hand<'));
  await evs.next((e) => e.source === 'file' && e.file === 'compositions/intro-card.html'); evs.close();
  const again = await fetch(base + '/api/scenes', { method: 'POST', body: JSON.stringify({ name: 'intro card' }) }).then((x) => x.json());
  assert.equal(again.file, 'compositions/intro-card-2.html', 'names never collide');
  assert.equal((await fetch(base + '/api/state?file=../server.mjs')).status, 400);
  assert.equal((await fetch(base + '/api/state?file=compositions/nope.html')).status, 404);
});

test('moving a clip past the end grows the video in the same undo step', async () => {
  const s = await state(); const root = s.elements.find((e) => e.id === s.rootId); const card = await byName('card');
  assert.equal((await post({ op: { type: 'setTiming', target: card.id, start: root.duration + 2 } })).ok, true);
  const grown = (await state()).elements.find((e) => e.id === s.rootId).duration;
  assert.equal(grown, root.duration + 2 + card.duration);
  await post({ action: 'undo' });
  assert.equal((await state()).elements.find((e) => e.id === s.rootId).duration, root.duration, 'one undo reverts both');
  assert.equal((await byName('card')).start, card.start);
});

test('media bin: upload with safe names, type allowlist, probe, waveform peaks, add audio clip', async () => {
  const wav = Buffer.alloc(44 + 16000); // 1 s of 8 kHz 16-bit mono: a valid WAV header + a ramp
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 16000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(16000, 40);
  for (let i = 0; i < 8000; i++) wav.writeInt16LE(Math.round(Math.sin(i / 5) * 12000 * (i / 8000)), 44 + i * 2);
  const up = await fetch(base + '/api/assets?name=' + encodeURIComponent('../My Bed.WAV'), { method: 'POST', body: wav }).then((x) => x.json());
  assert.equal(up.ok, true); assert.equal(up.asset.name, 'my-bed.wav'); assert.equal(up.asset.kind, 'audio'); assert.equal(up.asset.duration, 1);
  const bad = await fetch(base + '/api/assets?name=x.html', { method: 'POST', body: '<script>' });
  assert.equal(bad.status, 415);
  const pk = await fetch(base + '/api/peaks?name=my-bed.wav').then((x) => x.json());
  assert.equal(pk.peaks.length, 50); assert.ok(pk.peaks.at(-1) > pk.peaks[0], 'ramp gets louder');
  assert.equal((await fetch(base + '/api/peaks?name=..%2Fserver.mjs')).status, 415);
  const s = await state();
  const r = await post({ op: { type: 'addElement', parent: s.rootId, index: 999, html: '<audio id="bed" class="clip" src="assets/my-bed.wav" data-start="0" data-duration="1" data-track-index="9" data-volume="0.5"></audio>' } });
  assert.equal(r.ok, true);
  const bed = await byName('bed'); assert.equal(bed.kind, 'audio'); assert.equal(bed.volume, 0.5); assert.equal(bed.src, 'assets/my-bed.wav');
  const ranged = await fetch(base + '/project/assets/my-bed.wav', { headers: { range: 'bytes=0-3' } });
  assert.equal(ranged.status, 206); assert.equal(await ranged.text(), 'RIFF');
  await post({ action: 'undo' });
});

test('export: one job at a time, bad options fall back to safe defaults', { skip: !process.env.STUDIO_EDITOR_RENDER && 'set STUDIO_EDITOR_RENDER=1 to run a real render (~20 s, needs Chrome + ffmpeg)' }, async () => {
  const ev = await events();
  const r = await fetch(base + '/api/export', { method: 'POST', body: JSON.stringify({ format: 'exe', fps: 999, quality: 'draft' }) }).then((x) => x.json());
  assert.equal(r.ok, true); assert.equal(r.job.format, 'mp4'); assert.equal(r.job.fps, 30);
  assert.equal((await fetch(base + '/api/export', { method: 'POST', body: '{}' })).status, 409);
  const done = await ev.next((e) => e.type === 'export' && e.job.status !== 'running', 180000); ev.close();
  assert.equal(done.job.status, 'done', done.job.message);
  const head = await fetch(base + done.job.url, { headers: { range: 'bytes=4-7' } });
  assert.equal(await head.text(), 'ftyp', 'a real MP4');
});

test('review mode: agent edits wait as proposals; people still edit directly', async () => {
  const set = (v) => fetch(base + '/api/settings', { method: 'POST', body: JSON.stringify({ reviewMode: v }) });
  await set(true);
  try {
    const title = await byName('title'); const before = title.text;
    const p = await post({ source: 'agent: punchier', op: { type: 'setText', target: title.id, value: 'Proposed' } });
    assert.equal(p.status, 202); assert.ok(p.proposed);
    assert.equal((await byName('title')).text, before, 'nothing applied yet');
    const bad = await post({ source: 'agent', op: { type: 'setText', target: 'hf-nope', value: 'x' } });
    assert.equal(bad.status, 400, 'invalid proposals are refused up front');
    const list = (await fetch(base + '/api/proposals').then((x) => x.json())).proposals;
    assert.deepEqual(list.map((x) => x.targets), [[title.id]]);
    const ev = await events();
    const ok = await fetch(base + '/api/proposals', { method: 'POST', body: JSON.stringify({ id: p.proposed, accept: true }) }).then((x) => x.json());
    assert.equal(ok.ok, true);
    await ev.next((e) => e.source === 'agent: punchier (accepted)'); ev.close();
    assert.equal((await byName('title')).text, 'Proposed');
    const p2 = await post({ source: 'agent', op: { type: 'setText', target: title.id, value: 'Nope' } });
    await fetch(base + '/api/proposals', { method: 'POST', body: JSON.stringify({ id: p2.proposed, accept: false }) });
    assert.equal((await byName('title')).text, 'Proposed', 'rejected edits never land');
    assert.equal((await post({ source: 'ui', op: { type: 'setText', target: title.id, value: before } })).ok, true, 'people are not gated');
  } finally { await set(false); }
});

test('split: one clip becomes two at the playhead, one undo step', async () => {
  const card = await byName('card'); const at = card.start + 1;
  const r = await fetch(base + '/api/split', { method: 'POST', body: JSON.stringify({ id: card.id, at }) }).then((x) => x.json());
  assert.equal(r.ok, true, r.error);
  const a = await byName('card'); const b = await byName(r.newId);
  assert.equal(a.duration, 1); assert.equal(b.start, at); assert.equal(b.duration, card.duration - 1);
  assert.equal(b.text, card.text); assert.equal(b.track, card.track);
  const outside = await fetch(base + '/api/split', { method: 'POST', body: JSON.stringify({ id: card.id, at: 0.1 }) });
  assert.equal(outside.status, 400);
  await post({ action: 'undo' });
  assert.equal((await byName('card')).duration, card.duration); assert.equal(await byName(r.newId), undefined);
});

test('pre-export checks catch missing media and scene gaps', async () => {
  const s = await state();
  await post({ op: { type: 'addElement', parent: s.rootId, index: 999, html: '<img id="ghost" class="clip" src="assets/missing.png" data-start="0" data-duration="1" data-track-index="8">' } });
  const c = await fetch(base + '/api/check').then((x) => x.json());
  assert.equal(c.ok, false);
  assert.ok(c.issues.some((i) => /missing assets\/missing\.png/.test(i.message)));
  await post({ action: 'undo' });
});

test('sound, length, scene shape: what a person would notice in the finished file', async (t) => {
  const s = await state(); const root = s.elements.find((e) => e.id === s.rootId);
  assert.equal((await post({ op: { type: 'setTiming', target: s.rootId, duration: root.duration + 3 } })).ok, true);
  const tail = await fetch(base + '/api/check').then((x) => x.json()); assert.ok(tail.issues.some((i) => /The last 3s are empty/.test(i.message)), JSON.stringify(tail.issues));
  await post({ action: 'undo' });
  const html = readFileSync(file(), 'utf8'); writeFileSync(file(), html.replace(/data-width="\d+"/, 'data-width="1080"').replace(/data-height="\d+"/, 'data-height="1920"')); await new Promise((r) => setTimeout(r, 400));
  const made = await fetch(base + '/api/scenes', { method: 'POST', body: JSON.stringify({ name: 'Tall one' }) }).then((x) => x.json()); assert.equal(made.ok, true, made.error);
  const scene = await fetch(base + '/api/state?file=' + made.file).then((x) => x.json()); assert.deepEqual(scene.size, { width: 1080, height: 1920 });
  await post({ action: 'undo' }); rmSync(join(proj, made.file)); writeFileSync(file(), html); await new Promise((r) => setTimeout(r, 400));
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return t.skip('ffmpeg isn\'t installed');
  for (const [n, a] of [['talk', ['-f', 'lavfi', '-i', 'sine=440:d=1']], ['quiet', []]]) { const out = join(proj, `${n}.mp4`); spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:d=1', ...a, '-pix_fmt', 'yuv420p', out]); await fetch(`${base}/api/assets?name=${n}.mp4`, { method: 'POST', body: readFileSync(out) }); }
  const { assets } = await fetch(base + '/api/assets').then((x) => x.json()); assert.equal(assets.find((a) => a.name === 'talk.mp4').sound, true); assert.equal(assets.find((a) => a.name === 'quiet.mp4').sound, false);
  await post({ op: { type: 'addElement', parent: s.rootId, index: 999, html: '<video id="talk" class="clip" src="assets/talk.mp4" data-start="0" data-duration="1" data-track-index="8" muted></video>' } });
  assert.ok((await fetch(base + '/api/check').then((x) => x.json())).issues.some((i) => /has sound, but it is switched off/.test(i.message))); await post({ action: 'undo' });
});
test('a folder that is no project says so in one line', () => { const r = spawnSync(process.execPath, [join(root, 'server.mjs'), tmpdir(), '0'], { encoding: 'utf8' }); assert.equal(r.status, 1); assert.match(r.stderr, /There is no video project/); assert.doesNotMatch(r.stderr, /at .*\.mjs/); });
