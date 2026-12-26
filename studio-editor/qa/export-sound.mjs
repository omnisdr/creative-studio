// A clip with sound, placed by hand in the editor, must still be heard in the exported film.
//   node qa/export-sound.mjs      (needs Chrome and ffmpeg; takes about a minute)
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { findChrome } from '../../skills/creative-studio/scripts/lib/browser.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), proj = mkdtempSync(join(tmpdir(), 'studio-sound-'));
writeFileSync(join(proj, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}#root{position:relative;width:640px;height:360px;background:#123;overflow:hidden}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="3" data-width="640" data-height="360"><div id="bg" class="clip" data-start="0" data-duration="3" data-track-index="0" style="position:absolute;inset:0;background:#123"></div></div>
<script src="lib/gsap.min.js"></script><script>window.__timelines = window.__timelines || {}; window.__timelines.main = gsap.timeline({ paused: true });</script></body></html>`);
const clip = join(mkdtempSync(join(tmpdir(), 'studio-clip-')), 'talk.mp4');
assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', clip]).status, 0, 'ffmpeg made the test clip');
const srv = spawn(process.execPath, [join(root, 'server.mjs'), proj, '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
const base = await new Promise((ok, no) => { srv.stdout.on('data', (d) => { const m = /http:\/\/[\d.:]+/.exec(String(d)); if (m) ok(m[0]); }); srv.on('exit', () => no(new Error('server exited'))); });
const browser = await chromium.launch({ executablePath: findChrome() });
try {
  const page = await browser.newPage(); await page.goto(base); await page.waitForSelector('.clip');
  await page.setInputFiles('#fileIn', clip);
  await page.waitForSelector('.asset[data-name="talk.mp4"]'); await page.waitForTimeout(800); await page.dblclick('.asset[data-name="talk.mp4"]');
  const st = async () => (await (await fetch(`${base}/api/state`)).json()).elements;
  let el; for (let i = 0; i < 50 && !(el = (await st()).find((e) => e.kind === 'video')); i++) await page.waitForTimeout(100);
  assert.ok(el, 'the clip is on the timeline'); assert.ok(!el.muted, 'it is placed with its sound on'); console.log('✓ placed with sound');
  const r = await (await fetch(`${base}/api/export`, { method: 'POST', body: JSON.stringify({ format: 'mp4', quality: 'draft' }) })).json(); assert.ok(r.ok, r.error);
  let job; for (let i = 0; i < 240; i++) { job = (await (await fetch(`${base}/api/export`)).json()).jobs[0]; if (job.status !== 'running') break; await new Promise((k) => setTimeout(k, 500)); }
  assert.equal(job.status, 'done', job.error || job.message);
  const v = spawnSync('ffmpeg', ['-hide_banner', '-i', join(proj, 'renders', job.name), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr, mean = Number(/mean_volume: (-?[\d.]+) dB/.exec(v)?.[1]);
  assert.ok(mean > -40, `the export is silent (${Number.isFinite(mean) ? `${mean} dB` : 'no sound track'})`); console.log(`✓ heard in the export: ${mean} dB on average\nEXPORT SOUND PASS`);
} finally { await browser.close(); srv.kill(); rmSync(proj, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
