// End-to-end smoke in real Chrome against its own server on a temp copy of the sample project.
// Covers: live agent edit, drag with snapping, inspector, undo, review mode proposals, upload + place
// media with waveform, split, ripple delete, zoom, scenes, export dialog checks. Screenshots go to qa/*.png.
//   node qa/smoke.mjs            (set CHROME_PATH if Chrome is elsewhere)
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { findChrome } from '../../skills/creative-studio/scripts/lib/browser.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const proj = mkdtempSync(join(tmpdir(), 'studio-smoke-'));
cpSync(join(root, 'projects/sample'), proj, { recursive: true, filter: (s) => !/[\\/](renders|lib|assets)([\\/]|$)/.test(s.slice(join(root, 'projects/sample').length)) });
const start = (port) => spawn(process.execPath, [join(root, 'server.mjs'), proj, port], { stdio: ['ignore', 'pipe', 'inherit'] });
const listening = (srv) => new Promise((ok, fail) => { srv.stdout.on('data', (d) => { const m = /http:\/\/[\d.:]+/.exec(String(d)); if (m) ok(m[0]); }); srv.on('exit', () => fail(new Error('server exited'))); });
let srv = start('0'); const base = await listening(srv);
const chrome = findChrome();
const browser = await chromium.launch({ executablePath: chrome });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const api = async (p, body) => (await fetch(base + p, body ? { method: 'POST', body: JSON.stringify(body) } : undefined)).json();
const el = async (name, file) => (await api(`/api/state${file ? `?file=${file}` : ''}`)).elements.find((e) => e.name === name);
const step = (s) => console.log('✓', s);

try {
  await page.goto(base); await page.waitForSelector('.clip', { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('live'));
  await page.waitForTimeout(1500);
  step(`loaded: ${await page.locator('.clip').count()} clips, ${await page.textContent('#status')}`);

  // 1. Agent edit lands live with a flash + activity entry.
  const title = await el('title');
  let t0 = Date.now();
  await api('/api/cmd', { source: 'agent: punchier title', ops: [{ type: 'setText', target: title.id, value: 'Live from an agent' }] });
  await page.waitForFunction(() => [...document.querySelectorAll('.clip')].some((c) => c.textContent.includes('Live from an agent')), null, { timeout: 5000 });
  step(`agent edit on timeline in ${Date.now() - t0} ms`);
  assert.match(await page.textContent('#log'), /agent: punchier title/);

  // 2. Drag the card clip left; it should snap to the title clip's end/start or a frame-rounded value.
  const card = page.locator('.clip', { hasText: 'Watch the demo' });
  const box = await card.boundingBox();
  const pps = await page.evaluate(() => document.querySelector('.clip').parentElement.clientWidth);
  await page.mouse.move(box.x + 30, box.y + 10); await page.mouse.down();
  await page.mouse.move(box.x + 30 + 60, box.y + 10, { steps: 6 });
  await page.mouse.up(); await page.waitForTimeout(500);
  const cardAfter = await el('card');
  assert.notEqual(cardAfter.start, 2); step(`drag: card start 2 → ${cardAfter.start}`);

  // 3. Inspector edit, then Ctrl+Z twice undoes both.
  await page.fill('#f-text', 'Watch it now'); await page.press('#f-text', 'Enter'); await page.waitForTimeout(500);
  assert.equal((await el('card')).text, 'Watch it now'); step('inspector text');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+z'); await page.waitForTimeout(400); await page.keyboard.press('Control+z'); await page.waitForTimeout(500);
  const undone = await el('card'); assert.equal(undone.text, 'Watch the demo'); assert.equal(undone.start, 2); step('Ctrl+Z ×2 reverted text and move');

  // 4. Review mode: an agent edit becomes a proposal card; accept applies it.
  await page.check('#review'); await page.waitForTimeout(300);
  const eyebrow = await el('eyebrow');
  const pr = await (await fetch(base + '/api/cmd', { method: 'POST', body: JSON.stringify({ source: 'agent', ops: [{ type: 'setText', target: eyebrow.id, value: 'PROPOSED EYEBROW' }] }) })).json();
  assert.ok(pr.proposed);
  await page.waitForSelector('.prop[data-id]'); await page.waitForSelector('.clip.prop');
  assert.notEqual((await el('eyebrow')).text, 'PROPOSED EYEBROW');
  await page.screenshot({ path: join(here, 'review.png') });
  await page.click('.prop[data-id] button.primary'); await page.waitForTimeout(600);
  assert.equal((await el('eyebrow')).text, 'PROPOSED EYEBROW'); step('review mode: proposal shown, accepted, applied');
  await page.uncheck('#review');

  // 5. Upload audio via the bin, double-click to place it at the playhead on a new track, waveform draws.
  await page.setInputFiles('#fileIn', join(here, 'tone.mp3'));
  await page.waitForSelector('.asset[data-name="tone.mp3"]', { timeout: 10000 });
  await page.evaluate(() => document.getElementById('player').seek(0)); await page.waitForTimeout(200);
  await page.dblclick('.asset[data-name="tone.mp3"]');
  await page.waitForSelector('.clip.audio canvas.wave', { timeout: 8000 });
  const tone = await el('tone'); assert.equal(tone.kind, 'audio'); step(`upload + place: audio clip on T${tone.track}, ${tone.duration}s, waveform drawn`);

  // 6. Split the audio at 1s with S, then ripple-delete the first half.
  //    The preview is still loading after an edit (slow computer): the playhead stays where the person put it.
  await page.route('**/project/index.html*', async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue().catch(() => {}); });
  await page.click('.clip.audio'); await page.evaluate(() => document.getElementById('player').seek(1));
  for (const v of ['one', 'two']) { await api('/api/cmd', { source: 'agent', ops: [{ type: 'setText', target: title.id, value: v }] }); await page.waitForTimeout(400); }
  await page.evaluate(() => { document.getElementById('player')._currentTime = 0; }); // what a loading preview reports just before it is ready
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('s'); await page.waitForTimeout(600);
  await page.unroute('**/project/index.html*');
  const halves = (await api('/api/state')).elements.filter((e) => e.kind === 'audio');
  assert.equal(halves.length, 2); step(`split: ${halves.map((h) => `${h.start}+${h.duration}${h.playbackStart ? ` (from ${h.playbackStart})` : ''}`).join(' | ')}`);
  await page.click(`.clip[data-id="${halves.find((h) => h.start === tone.start).id}"]`); await page.keyboard.press('Shift+Delete'); await page.waitForTimeout(600);
  const left = (await api('/api/state')).elements.filter((e) => e.kind === 'audio');
  assert.equal(left.length, 1); assert.equal(left[0].start, tone.start); step(`ripple delete: remaining half moved to ${left[0].start}`);

  // 7. Zoom in, then fit.
  const w0 = await page.evaluate(() => document.getElementById('canvas').clientWidth);
  await page.click('#zoomIn'); await page.click('#zoomIn');
  const w1 = await page.evaluate(() => document.getElementById('canvas').clientWidth);
  assert.ok(w1 > w0); await page.keyboard.press('Shift+Z'); step(`zoom: canvas ${w0} → ${w1}px, then fit`);

  // 8. New scene via the API shows a tab; opening it shows its clip; back to Main.
  await api('/api/scenes', { name: 'Closing card', duration: 3 });
  await page.waitForSelector('.tabs button:has-text("closing-card")');
  await page.click('.tabs button:has-text("closing-card")');
  await page.waitForFunction(() => document.querySelector('.tabs button.on')?.textContent === 'closing-card' && !document.querySelector('.clip.scene'));
  step(`scene tab opened: ${await page.locator('.clip').count()} clip(s)`);
  await page.click('.tabs button:has-text("Main")'); await page.waitForSelector('.clip.scene');

  // 8b. Point at the title, ask for a change; the agent answers; before and after show; the person accepts.
  await page.evaluate(() => document.getElementById('player').seek(3)); await page.waitForTimeout(400); await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('c'); const glass = await page.locator('#glass').boundingBox();
  assert.ok(Math.abs(glass.width / glass.height - 16 / 9) < 0.02, `the pointing area is not the video: ${glass.width}x${glass.height}`);
  await page.mouse.click(glass.x + glass.width * (300 / 1920), glass.y + glass.height * (420 / 1080)); await page.fill('#noteText', 'Shorter title please'); await page.screenshot({ path: join(here, 'comment.png') }); await page.click('#note .primary'); await page.waitForSelector('.com.open');
  const list = (await api('/api/comments')).comments; const titleNow = await el('title'); assert.equal(list[0].target, titleNow.id, `pointed at ${JSON.stringify(list[0])}`); assert.equal(list[0].file, 'index.html'); assert.ok(existsSync(join(proj, list[0].before)), 'no before picture'); step(`comment on "${list[0].words}" at ${list[0].t}s, before picture taken`);
  await api('/api/cmd', { source: 'agent: shorter', ops: [{ type: 'setText', target: titleNow.id, value: 'Edit it.' }] }); await api('/api/comments', { source: 'agent', do: 'done', id: 'c1', note: 'Cut it to two words' });
  await page.waitForSelector('.com.done .ba img >> nth=1'); const h = (await api('/api/comments')).comments[0].history.at(-1); assert.ok(!readFileSync(join(proj, list[0].before)).equals(readFileSync(join(proj, h.after))), 'before and after are the same picture');
  await page.waitForTimeout(500); await page.screenshot({ path: join(here, 'answered.png') }); await page.click('.com [data-do=accept]'); await page.waitForSelector('.com.accepted'); step('agent answered, before and after differ, accepted');

  // 8c. Beats from a music file show on the ruler.
  const wav = join(proj, 'click.wav'); spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*70*t)*exp(-25*mod(t,0.5))':d=8:s=44100", wav]);
  await page.setInputFiles('#fileIn', wav); await page.waitForSelector('.asset[data-name="click.wav"]'); await page.evaluate(() => document.getElementById('player').seek(0)); await page.dblclick('.asset[data-name="click.wav"]'); await page.waitForTimeout(900);
  await page.click('#beatBtn'); await page.waitForSelector('.ruler .beat'); const nb = await page.locator('.ruler .beat').count(); assert.ok(nb >= 14 && nb <= 17, `${nb} beats`); step(`beats: ${nb} marks`); await page.click('#beatBtn');

  // 9. Export dialog runs pre-export checks (the new scene leaves no gap, so no errors expected).
  await page.click('#exportBtn'); await page.waitForSelector('#checks li:not(.muted)');
  step(`export dialog checks: ${(await page.textContent('#checks')).trim()}`);
  await page.screenshot({ path: join(here, 'export.png') });
  await page.click('#exportDlg button[value=cancel]');

  await page.click('.clip.text'); await page.waitForTimeout(300);
  await page.screenshot({ path: join(here, 'ui.png') });
  const real = errors.filter((e) => !/favicon/.test(e));
  assert.deepEqual(real, [], `console errors: ${real.join(' | ')}`);
  step('no console errors');

  // 10. The connection drops (sleep, restart). What changed meanwhile is on screen once it is back. Last, because a dropped connection logs errors.
  const gone = new Promise((r) => srv.once('exit', r)); srv.kill(); await gone;
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('reconnecting'));
  const page0 = join(proj, 'index.html'), was = readFileSync(page0, 'utf8'); assert.ok(was.includes('PROPOSED EYEBROW'));
  writeFileSync(page0, was.replace('PROPOSED EYEBROW', 'CHANGED WHILE AWAY'));
  srv = start(new URL(base).port); await listening(srv);
  await api('/api/settings', { reviewMode: true });
  await api('/api/cmd', { source: 'agent', ops: [{ type: 'setText', target: (await el('eyebrow')).id, value: 'SUGGESTED WHILE AWAY' }] });
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('live'), null, { timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.clip')].some((c) => c.textContent.includes('CHANGED WHILE AWAY')), null, { timeout: 4000 }).catch(() => { throw new Error('back online, but the edit made meanwhile is not on the timeline'); });
  assert.equal(await page.locator('#props .prop[data-id]').count(), 1, 'the suggestion made meanwhile is waiting'); assert.equal(await page.isChecked('#review'), true);
  await page.waitForFunction(() => document.getElementById('player').shadowRoot?.querySelector('iframe')?.contentDocument?.body?.textContent.includes('CHANGED WHILE AWAY'), null, { timeout: 8000 }).catch(() => { throw new Error('back online, but the preview still shows the old version'); });
  step('connection lost and back: edit, suggestion, review switch and preview caught up');
  console.log('SMOKE PASS');
} catch (e) {
  await page.screenshot({ path: join(here, 'fail.png') }).catch(() => {});
  console.error('SMOKE FAIL:', e.message); process.exitCode = 1;
} finally {
  await browser.close(); srv.kill(); rmSync(proj, { recursive: true, force: true });
}
