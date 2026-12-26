// Creative Studio editor UI. Framework-free so a host app can reuse or port it.
// All state comes from the server (/api/state per file); every edit is an EditOp sent through client.js,
// so people, agents (MCP) and hand edits share one undo history and one live view.
// Interaction patterns follow docs/design-research.md (NLE conventions: snapping, J/K/L, S split,
// ripple delete, Ctrl+wheel zoom, review-before-apply for agent edits, background export toast).
import { createEditorClient } from './client.js';

const $ = (id) => document.getElementById(id);
const ed = createEditorClient('', { source: 'ui' });
const player = $('player');
const HDR = 120, FPS = 30, MIN_PPS = 4, MAX_PPS = 1200;

const S = {
  file: 'index.html', st: { elements: [] }, master: { elements: [] }, files: [], assets: [],
  selected: null, pps: 100, fit: true, snap: true, proposals: [], comments: [], pointing: false, draft: null, beatsOn: false, beats: [], review: false, rev: 0,
};
const peaksCache = new Map();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r3 = (v) => +(+v).toFixed(3);
const frame = (v) => r3(Math.round(v * FPS) / FPS);
const fmt = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const clipsOf = (st) => st.elements.filter((e) => e.start != null && e.track != null);
const byId = (id) => S.st.elements.find((e) => e.id === id);
const label = (e) => e.kind === 'scene' ? (e.name || 'scene') : (e.kind === 'audio' || e.kind === 'video' || e.kind === 'image') ? (e.src || '').split('/').pop() : (e.text || e.name || e.tag);

// ── time: the preview always plays the master; a scene tab maps its local time onto the scene's slot ──
function offset() {
  if (S.file === 'index.html') return 0;
  return S.master.elements.find((e) => e.kind === 'scene' && e.src === S.file)?.start ?? 0;
}
let loadingAt = null, moved = null; // while the preview loads it reports 0: use where the playhead was, or where a person moved it since
const playTime = () => (loadingAt == null ? player.currentTime || 0 : moved ?? loadingAt);
const localTime = () => playTime() - offset();
function seekLocal(t) { try { player.seek(Math.max(0, offset() + Math.max(0, Math.min(duration(), t)))); } catch {} drawPlayhead(); }
function duration() {
  const root = S.st.elements.find((e) => e.id === S.st.rootId);
  return Math.max(root?.duration || 0, ...clipsOf(S.st).map((c) => c.start + (c.duration || 0)), 1);
}

// ── activity + toasts ──
function log(text, { cls = '', ids = [] } = {}) {
  const li = document.createElement('li'); li.className = cls;
  li.innerHTML = `<time>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time><span>${text}</span>`;
  if (ids.length) {
    li.onmouseenter = () => highlight(ids, 'hl'); li.onmouseleave = () => highlight([], 'hl');
    li.onclick = () => { if (byId(ids[0])) select(ids[0]); };
    li.style.cursor = 'pointer';
  }
  $('log').prepend(li);
  while ($('log').children.length > 200) $('log').lastChild.remove();
}
function highlight(ids, cls) {
  document.querySelectorAll(`.clip.${cls}`).forEach((n) => n.classList.remove(cls));
  for (const id of ids) document.querySelector(`.clip[data-id="${CSS.escape(id)}"]`)?.classList.add(cls);
}
function toast(key, html, cls = '') {
  let t = document.querySelector(`.toast[data-key="${CSS.escape(key)}"]`);
  if (!t) { t = document.createElement('div'); t.dataset.key = key; $('toasts').prepend(t); }
  t.className = `toast ${cls}`; t.innerHTML = html; return t;
}
function flashToast(text, cls = '') {
  const t = toast(`m${Date.now()}${Math.random()}`, `<div>${esc(text)}</div>`, cls);
  setTimeout(() => t.remove(), 3500);
}
async function commit(ops, what) {
  const r = await ed.apply(ops, undefined, S.file);
  if (!r.ok) { log(`rejected${what ? ` (${esc(what)})` : ''}: ${esc(r.error)}`, { cls: 'err' }); flashToast(r.error, 'err'); await refresh(); }
  return r;
}

// ── tabs (main + scenes) ──
function renderTabs() {
  $('tabs').innerHTML = '';
  for (const f of S.files) {
    const b = document.createElement('button'); b.textContent = f.file === 'index.html' ? 'Main' : f.label;
    b.className = f.file === S.file ? 'on' : ''; b.title = f.file; b.onclick = () => openFile(f.file);
    $('tabs').append(b);
  }
}
async function openFile(file) {
  if (file === S.file) return;
  S.file = file; S.selected = null; S.fit = true;
  await refresh(); renderTabs();
}

// ── timeline ──
function tickStep() {
  for (const s of [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]) if (s * S.pps >= 64) return s;
  return 600;
}
function render(flashIds = new Set()) {
  const dur = duration();
  const sc = $('scroller');
  if (S.fit) S.pps = Math.max(MIN_PPS, Math.min(MAX_PPS, (sc.clientWidth - HDR - 30) / dur));
  $('canvas').style.width = `${Math.max(HDR + dur * S.pps + 240, sc.clientWidth)}px`;

  const ruler = $('ruler'); ruler.innerHTML = '';
  const step = tickStep(), minor = step / 5, end = dur + 240 / S.pps;
  for (let i = 0; i * minor <= end; i++) {
    const s = i * minor, major = i % 5 === 0;
    const tick = document.createElement('i'); tick.className = major ? 'major' : ''; tick.style.left = `${s * S.pps}px`; ruler.append(tick);
    if (major) { const t = document.createElement('span'); t.style.left = `${s * S.pps}px`; t.textContent = step < 1 ? `${+s.toFixed(1)}s` : s >= 60 ? fmt(s).replace(/\.00$/, '') : `${Math.round(s)}s`; ruler.append(t); }
  }

  for (const b of beatTimes()) { const i = document.createElement('i'); i.className = 'beat'; i.style.left = `${b * S.pps}px`; ruler.append(i); }
  for (const [n, c] of shownComments()) { const at = c.t - offset(); if (at < -0.01 || at > dur + 0.01) continue; const m = document.createElement('button'); m.className = 'mark'; m.style.left = `${at * S.pps}px`; m.textContent = n; m.title = c.text; m.setAttribute('aria-label', `Comment ${n}: ${c.text}`); m.onpointerdown = (e) => e.stopPropagation(); m.onclick = () => showComment(c.id); ruler.append(m); }

  const tracks = $('tracks'); tracks.innerHTML = '';
  const byTrack = new Map();
  for (const c of clipsOf(S.st)) { if (!byTrack.has(c.track)) byTrack.set(c.track, []); byTrack.get(c.track).push(c); }
  const propTargets = new Set(S.proposals.filter((p) => p.file === S.file).flatMap((p) => p.targets));
  for (const track of [...byTrack.keys()].sort((a, b) => a - b)) {
    const row = document.createElement('div'); row.className = 'row'; row.dataset.track = track;
    const kinds = [...new Set(byTrack.get(track).map((c) => c.kind))];
    row.innerHTML = `<div class="name" title="Track ${track}">T${track}<span class="kind ${kinds.length === 1 ? kinds[0] : ''}">${kinds.length === 1 ? kinds[0] : 'mixed'}</span></div><div class="lane"></div>`;
    const lane = row.lastChild;
    for (const c of byTrack.get(track)) lane.append(clipEl(c, flashIds.has(c.id), propTargets.has(c.id)));
    tracks.append(row);
  }
  $('undo').disabled = !S.st.canUndo; $('redo').disabled = !S.st.canRedo;
  $('splitBtn').disabled = $('delBtn').disabled = !byId(S.selected);
  drawPlayhead(); renderInspector();
}
function clipEl(c, flash, proposed) {
  const el = document.createElement('div');
  el.className = `clip ${c.kind}${c.id === S.selected ? ' sel' : ''}${flash ? ' flash' : ''}${proposed ? ' prop' : ''}`;
  el.dataset.id = c.id;
  el.style.left = `${c.start * S.pps}px`; el.style.width = `${Math.max(6, (c.duration || 0) * S.pps)}px`;
  el.title = `${label(c)} · ${c.id}\n${fmt(c.start)} → ${fmt(c.start + c.duration)} (${r3(c.duration)}s)`;
  el.innerHTML = `<span class="lbl2">${esc(label(c))}</span>${c.volume != null && c.volume !== 1 ? `<span class="vol">${Math.round(c.volume * 100)}%</span>` : ''}<div class="rz l"></div><div class="rz r"></div>`;
  if (c.kind === 'audio' && c.src?.startsWith('assets/')) drawWave(el, c);
  el.addEventListener('pointerdown', (ev) => drag(ev, c, el, ev.target.classList.contains('l') ? 'l' : ev.target.classList.contains('r') ? 'r' : 'move'));
  el.addEventListener('dblclick', () => { if (c.kind === 'scene' && c.src) openFile(c.src); });
  return el;
}
async function drawWave(el, c) {
  const name = c.src.slice('assets/'.length);
  if (!peaksCache.has(name)) peaksCache.set(name, ed.peaks(name).catch(() => null));
  const data = await peaksCache.get(name);
  if (!data?.peaks || !el.isConnected) return;
  const w = Math.min(4000, Math.max(1, Math.round(c.duration * S.pps))), h = el.clientHeight || 32;
  const cv = document.createElement('canvas'); cv.className = 'wave'; cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); g.fillStyle = '#f2d58a';
  const vol = c.volume ?? 1, pb = c.playbackStart || 0;
  for (let x = 0; x < w; x++) {
    const i = Math.floor((pb + (x / w) * c.duration) * data.perSec);
    const a = Math.min(1, (data.peaks[i] || 0) * vol) * (h / 2 - 2);
    g.fillRect(x, h / 2 - a, 1, Math.max(1, a * 2));
  }
  el.prepend(cv);
}

// Drag body = move (also across tracks); drag an edge = trim. Snaps to clip edges, the playhead and 0.
function drag(ev, c, el, mode) {
  if (ev.button !== 0) return;
  ev.preventDefault(); select(c.id);
  const x0 = ev.clientX, start0 = c.start, end0 = c.start + c.duration;
  const others = clipsOf(S.st).filter((o) => o.id !== c.id).flatMap((o) => [o.start, o.start + o.duration]);
  const cands = [0, localTime(), ...others, ...beatTimes(c.id)];
  let start = start0, end = end0, track = c.track, moved = false;
  const snapTo = (t, alt) => {
    if (!S.snap || alt) return { t, hit: null };
    let best = null; for (const k of cands) if (Math.abs(k - t) * S.pps <= 8 && (best == null || Math.abs(k - t) < Math.abs(best - t))) best = k;
    return best == null ? { t, hit: null } : { t: best, hit: best };
  };
  const move = (e) => {
    const dt = (e.clientX - x0) / S.pps; if (Math.abs(e.clientX - x0) > 2) moved = true;
    if (!moved) return;
    let hit = null;
    if (mode === 'move') {
      let s = Math.max(0, start0 + dt);
      const a = snapTo(s, e.altKey), b = snapTo(s + c.duration, e.altKey);
      if (a.hit != null && (b.hit == null || Math.abs(a.t - s) <= Math.abs(b.t - s - c.duration))) { s = a.t; hit = a.hit; }
      else if (b.hit != null) { s = b.t - c.duration; hit = b.hit; }
      start = frame(Math.max(0, s)); end = r3(start + c.duration);
      const row = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.classList?.contains('row'));
      if (row && Number(row.dataset.track) !== track) { track = Number(row.dataset.track); row.querySelector('.lane').append(el); }
    } else if (mode === 'l') {
      const a = snapTo(Math.max(0, Math.min(end0 - 1 / FPS, start0 + dt)), e.altKey); start = frame(a.t); hit = a.hit;
    } else {
      const a = snapTo(Math.max(start0 + 1 / FPS, end0 + dt), e.altKey); end = frame(a.t); hit = a.hit;
    }
    el.style.left = `${start * S.pps}px`; el.style.width = `${Math.max(6, (end - start) * S.pps)}px`;
    el.classList.add('dragging');
    const g = $('guide'); g.hidden = hit == null; if (hit != null) g.style.left = `${HDR + hit * S.pps}px`;
    $('tc').textContent = `${fmt(start)} → ${fmt(end)}  (${r3(end - start)}s)`;
  };
  const up = async () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    $('guide').hidden = true; el.classList.remove('dragging'); drawPlayhead();
    if (!moved || (start === start0 && r3(end) === r3(end0) && track === c.track)) return render();
    const op = { type: 'setTiming', target: c.id, linked: false };
    if (start !== start0) op.start = start;
    if (r3(end - start) !== r3(c.duration)) op.duration = r3(end - start);
    if (track !== c.track) op.trackIndex = track;
    const ops = [op];
    // Trimming the head of a media clip keeps the same frames in place: shift its playback offset too.
    if (mode === 'l' && (c.kind === 'audio' || c.kind === 'video')) ops.push({ type: 'setAttribute', target: c.id, name: 'data-playback-start', value: String(r3(Math.max(0, (c.playbackStart || 0) + start - start0))) });
    await commit(ops, mode === 'move' ? 'move' : 'trim');
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

function select(id) {
  S.selected = id;
  document.querySelectorAll('.clip.sel').forEach((n) => n.classList.remove('sel'));
  if (id) document.querySelector(`.clip[data-id="${CSS.escape(id)}"]`)?.classList.add('sel');
  $('splitBtn').disabled = $('delBtn').disabled = !byId(id);
  renderInspector();
}

// ── playhead + transport ──
function drawPlayhead() {
  const t = localTime();
  $('playhead').style.left = `${HDR + Math.max(0, t) * S.pps}px`;
  $('tc').textContent = `${fmt(t)} / ${fmt(duration())}`;
  const sc = $('scroller'), x = HDR + t * S.pps;
  if (!player.paused && (x > sc.scrollLeft + sc.clientWidth - 40 || x < sc.scrollLeft + HDR)) sc.scrollLeft = x - HDR - 40;
}
function togglePlay() { player.paused ? player.play() : player.pause(); }
function zoomTo(pps, anchorX) {
  const sc = $('scroller'), rect = sc.getBoundingClientRect();
  const ax = anchorX == null ? sc.clientWidth / 2 : anchorX - rect.left;
  const t = (sc.scrollLeft + ax - HDR) / S.pps;
  S.fit = false; S.pps = Math.max(MIN_PPS, Math.min(MAX_PPS, pps)); render();
  sc.scrollLeft = Math.max(0, t * S.pps + HDR - ax);
}
function fit() { S.fit = true; render(); $('scroller').scrollLeft = 0; }

async function splitSelected() {
  let c = byId(S.selected); const t = frame(localTime());
  if (!c || !(t > c.start && t < c.start + c.duration)) c = clipsOf(S.st).filter((x) => t > x.start && t < x.start + x.duration).sort((a, b) => b.track - a.track)[0];
  if (!c) return flashToast('Move the playhead over a clip to split it.');
  const r = await ed.split(c.id, t, S.file);
  if (!r.ok) { flashToast(r.error, 'err'); log(`split rejected: ${esc(r.error)}`, { cls: 'err' }); }
}
async function deleteSelected(ripple) {
  const c = byId(S.selected); if (!c) return;
  const ops = [{ type: 'removeElement', target: c.id }];
  if (ripple && c.track != null) {
    const later = clipsOf(S.st).filter((o) => o.id !== c.id && o.track === c.track && o.start >= c.start + c.duration - 1e-6);
    for (const o of later) ops.push({ type: 'setTiming', target: o.id, start: r3(o.start - c.duration), linked: false });
  }
  S.selected = null;
  await commit(ops, ripple ? 'ripple delete' : 'delete');
}

// ── inspector ──
function renderInspector() {
  const c = byId(S.selected), box = $('insp');
  $('elJson').textContent = JSON.stringify(c || { file: S.st.file, rev: S.st.rev, rootId: S.st.rootId, elements: S.st.elements.length }, null, 2);
  if (!c) {
    const clips = clipsOf(S.st);
    box.innerHTML = `<div class="elHead"><span class="kind">${S.file === 'index.html' ? 'video' : 'scene'}</span><b>${esc(S.file === 'index.html' ? 'Main' : S.file.replace(/^compositions\/|\.html$/g, ''))}</b></div>
      <div class="grid2"><div><label for="f-len">Length (s)</label><input id="f-len" type="number" step="0.1" min="0.1"></div><div><label>Clips</label><div>${clips.length} on ${new Set(clips.map((x) => x.track)).size} tracks</div></div></div>
      <p class="empty">Select a clip on the timeline to edit it. Drop media from the left onto the timeline to add it.</p>`;
    const root = byId(S.st.rootId), end = Math.max(0, ...clips.map((x) => x.start + (x.duration || 0)));
    $('f-len').value = r3(root?.duration ?? duration()); $('f-len').onchange = (e) => commit({ type: 'setTiming', target: S.st.rootId, duration: r3(Math.max(0.1, end, +e.target.value || 0)) }, 'length');
    return;
  }
  const st = c.styles || {}, media = c.kind === 'audio' || c.kind === 'video';
  box.innerHTML = `<div class="elHead"><span class="kind ${c.kind}">${c.kind}</span><b>${esc(c.name || c.tag)}</b></div><div class="elId">${esc(c.id)}</div>
    ${c.kind === 'text' ? `<label for="f-text">Text</label><textarea id="f-text" rows="2"></textarea>` : ''}
    <div class="grid2"><div><label for="f-start">Start (s)</label><input id="f-start" type="number" step="0.1" min="0"></div>
    <div><label for="f-dur">Duration (s)</label><input id="f-dur" type="number" step="0.1" min="0.04"></div></div>
    <label for="f-track">Track</label><input id="f-track" type="number" step="1" min="0">
    ${c.kind === 'text' || c.kind === 'shape' ? `<label for="f-color">Color</label><div class="colorRow"><input type="color" id="f-colorP" aria-label="Pick color"><input id="f-color" placeholder="e.g. #1A1412"></div>` : ''}
    ${c.kind === 'shape' ? `<label for="f-bg">Background</label><div class="colorRow"><input type="color" id="f-bgP" aria-label="Pick background"><input id="f-bg" placeholder="e.g. #F7F1EC"></div>` : ''}
    ${c.kind === 'text' ? `<label for="f-size">Font size</label><input id="f-size" placeholder="e.g. 96px">` : ''}
    ${c.kind !== 'audio' && c.kind !== 'scene' ? `<label for="f-op">Opacity <span id="f-opV" class="muted"></span></label><input id="f-op" type="range" min="0" max="1" step="0.05">` : ''}
    ${media ? `<label for="f-vol">Volume <span id="f-volV" class="muted"></span></label><input id="f-vol" type="range" min="0" max="1.5" step="0.05">` : ''}
    ${c.src ? `<label>Source</label><div class="small muted" style="word-break:break-all">${esc(c.src)}</div>` : ''}
    ${c.kind === 'scene' ? `<div class="row2"><button id="f-open">Open scene</button></div>` : ''}`;
  const on = (id, ev, fn) => { const n = $(id); if (n) n[ev] = fn; };
  const setv = (id, v) => { const n = $(id); if (n) n.value = v ?? ''; };
  setv('f-text', c.text); setv('f-start', c.start); setv('f-dur', c.duration); setv('f-track', c.track);
  setv('f-color', st.color); setv('f-bg', st.background || st['background-color']); setv('f-size', st['font-size']);
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000');
  setv('f-colorP', hex(st.color)); setv('f-bgP', hex(st.background || st['background-color']));
  const op = st.opacity != null ? Number(st.opacity) : 1; setv('f-op', op); if ($('f-opV')) $('f-opV').textContent = `${Math.round(op * 100)}%`;
  const vol = c.volume ?? 1; setv('f-vol', vol); if ($('f-volV')) $('f-volV').textContent = `${Math.round(vol * 100)}%`;
  const style = (k, v) => commit({ type: 'setStyle', target: c.id, styles: { [k]: v || null } }, k);
  on('f-text', 'onchange', (e) => commit({ type: 'setText', target: c.id, value: e.target.value }, 'text'));
  on('f-text', 'onkeydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); } });
  on('f-start', 'onchange', (e) => commit({ type: 'setTiming', target: c.id, start: r3(Math.max(0, +e.target.value)) }, 'start'));
  on('f-dur', 'onchange', (e) => commit({ type: 'setTiming', target: c.id, duration: r3(Math.max(0.04, +e.target.value)) }, 'duration'));
  on('f-track', 'onchange', (e) => commit({ type: 'setTiming', target: c.id, trackIndex: Math.max(0, Math.round(+e.target.value)) }, 'track'));
  on('f-color', 'onchange', (e) => style('color', e.target.value.trim()));
  on('f-colorP', 'onchange', (e) => style('color', e.target.value));
  on('f-bg', 'onchange', (e) => style('background', e.target.value.trim()));
  on('f-bgP', 'onchange', (e) => style('background', e.target.value));
  on('f-size', 'onchange', (e) => style('font-size', e.target.value.trim()));
  on('f-op', 'oninput', (e) => { $('f-opV').textContent = `${Math.round(e.target.value * 100)}%`; });
  on('f-op', 'onchange', (e) => style('opacity', Number(e.target.value) >= 1 ? null : String(e.target.value)));
  on('f-vol', 'oninput', (e) => { $('f-volV').textContent = `${Math.round(e.target.value * 100)}%`; });
  on('f-vol', 'onchange', (e) => commit({ type: 'setAttribute', target: c.id, name: 'data-volume', value: String(e.target.value) }, 'volume'));
  on('f-open', 'onclick', () => openFile(c.src));
}

// ── media bin ──
function renderAssets() {
  const box = $('assets'); box.innerHTML = '';
  if (!S.assets.length) { box.innerHTML = '<p class="hint" style="grid-column:1/-1">No media yet.</p>'; return; }
  for (const a of S.assets) {
    const d = document.createElement('div'); d.className = 'asset'; d.draggable = a.kind !== 'font'; d.dataset.name = a.name;
    d.title = `${a.name}${a.duration ? ` · ${a.duration}s` : ''}${a.size ? ` · ${a.size.width}×${a.size.height}` : ''}\n${a.kind === 'font' ? 'Font: use it from CSS (@font-face)' : 'Drag onto the timeline, or double-click to add at the playhead'}`;
    const url = ed.assetUrl(a.path);
    const inner = a.kind === 'image' ? `<img src="${esc(url)}" alt="" loading="lazy">` : a.kind === 'video' ? `<video src="${esc(url)}#t=0.5" muted preload="metadata"></video>` : a.kind === 'audio' ? '♪' : 'Aa';
    d.innerHTML = `<div class="thumb">${inner}${a.duration ? `<span class="dur">${fmt(a.duration).replace(/^00:/, '')}</span>` : ''}</div><div class="nm">${esc(a.name)}</div>`;
    d.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-studio-asset', a.name); e.dataTransfer.effectAllowed = 'copy'; document.body.classList.add('dragging'); });
    d.addEventListener('dragend', () => document.body.classList.remove('dragging'));
    d.addEventListener('dblclick', () => place(a, Math.max(0, localTime()), null));
    box.append(d);
  }
}
async function loadAssets() { S.assets = await ed.assets(); renderAssets(); }
async function uploadFiles(files) {
  const out = [];
  for (const f of files) {
    const k = `up${f.name}${f.size}`;
    toast(k, `<div class="t"><b>Uploading</b><span>${esc(f.name)}</span></div><div class="bar2"><i style="width:60%"></i></div>`);
    const r = await ed.upload(f).catch((e) => ({ ok: false, error: e.message }));
    const t = toast(k, r.ok ? `<div>Added <b>${esc(r.asset.name)}</b></div>` : `<div>Upload failed: ${esc(r.error)}</div>`, r.ok ? 'done' : 'err');
    setTimeout(() => t.remove(), 3000);
    if (r.ok) { out.push(r.asset); log(`uploaded ${esc(r.asset.name)}`); } else log(`upload failed: ${esc(r.error)}`, { cls: 'err' });
  }
  return out;
}
// Put an asset on the timeline. DOM order sets stacking (the renderer ignores track numbers),
// so insert it after the clips on lower tracks: higher tracks draw on top, like every NLE.
async function place(a, at, track) {
  if (a.kind === 'font') { navigator.clipboard?.writeText(a.path); return flashToast(`Fonts are used from CSS. Copied ${a.path}`); }
  const clips = clipsOf(S.st);
  if (track == null) track = clips.length ? Math.max(...clips.map((c) => c.track)) + 1 : 0;
  const names = new Set(S.st.elements.map((e) => e.name));
  const base = a.name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9-]+/gi, '-').toLowerCase() || 'media';
  let id = base, n = 2; while (names.has(id)) id = `${base}-${n++}`;
  const dur = r3(a.duration || (a.kind === 'image' ? 3 : 5)), start = frame(at);
  const attrs = `id="${id}" class="clip" src="${esc(a.path)}" data-start="${start}" data-duration="${dur}" data-track-index="${track}"`;
  const fill = 'style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"';
  const html = a.kind === 'image' ? `<img ${attrs} alt="" ${fill}>`
    : a.kind === 'video' ? `<video ${attrs} ${a.sound ? 'data-has-audio="true" data-volume="1"' : 'data-has-audio="false" muted'} playsinline ${fill}></video>`
    : `<audio ${attrs} data-volume="1"></audio>`;
  const kids = S.st.elements.filter((e) => e.parent === S.st.rootId);
  let index = kids.findIndex((e) => e.track != null && e.track > track); if (index < 0) index = kids.length;
  const r = await commit({ type: 'addElement', parent: S.st.rootId, index, html }, `add ${a.name}`);
  if (r.ok) { const st = await ed.state(S.file); const added = st.elements.find((e) => e.name === id); if (added) { S.selected = added.id; render(); } }
}
function dropPoint(e) {
  const lane = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.classList?.contains('lane'));
  const at = Math.max(0, (e.clientX - $('canvas').getBoundingClientRect().left - HDR) / S.pps);
  if (lane) return { at, track: Number(lane.parentElement.dataset.track), row: lane.parentElement };
  if (e.target.closest?.('#newTrack')) return { at, track: null, row: $('newTrack') };
  return null;
}
function wireDrops() {
  let depth = 0;
  addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { depth++; document.body.classList.add('dragging'); } });
  addEventListener('dragleave', (e) => { if (e.dataTransfer.types.includes('Files') && --depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
  addEventListener('dragover', (e) => {
    e.preventDefault();
    document.querySelectorAll('.row.over,.newTrack.over,.drop.over').forEach((n) => n.classList.remove('over'));
    const p = dropPoint(e); if (p) p.row.classList.add('over'); else if (e.target.closest?.('.bin')) $('drop').classList.add('over');
    e.dataTransfer.dropEffect = 'copy';
  });
  addEventListener('drop', async (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dragging');
    document.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
    const p = dropPoint(e);
    const name = e.dataTransfer.getData('application/x-studio-asset');
    if (name) { const a = S.assets.find((x) => x.name === name); if (a && p) await place(a, p.at, p.track); return; }
    if (!e.dataTransfer.files.length) return;
    const added = await uploadFiles([...e.dataTransfer.files]);
    if (p) { let at = p.at; for (const a of added) { await place(a, at, p.track); at += a.duration || 3; } }
  });
  $('fileIn').onchange = async (e) => { await uploadFiles([...e.target.files]); e.target.value = ''; };
}

// ── review mode: agent edits arrive as proposals ──
function summarize(op) {
  const el = S.st.elements.find((e) => e.id === op.target);
  const who = esc(el ? label(el) : op.target ?? op.parent ?? '');
  switch (op.type) {
    case 'setText': return `text of <b>${who}</b> → “${esc(op.value)}”`;
    case 'setStyle': return `style <b>${who}</b>: ${esc(Object.entries(op.styles).map(([k, v]) => `${k} ${v ?? '(clear)'}`).join(', '))}`;
    case 'setTiming': return `timing <b>${who}</b>: ${esc(['start', 'duration', 'trackIndex'].filter((k) => op[k] != null).map((k) => `${k} ${op[k]}`).join(', '))}`;
    case 'removeElement': return `remove <b>${who}</b>`;
    case 'addElement': return `add ${esc((/^<(\w+)/.exec(op.html) || [])[1] || 'element')}`;
    default: return `${esc(op.type)} <b>${who}</b>`;
  }
}
function renderProposals() {
  $('propBox').hidden = !S.review && !S.proposals.length;
  $('propCount').textContent = S.proposals.length;
  const box = $('props'); box.innerHTML = S.proposals.length ? '' : '<p class="empty">Agent edits will wait here for you.</p>';
  for (const p of S.proposals) {
    const d = document.createElement('div'); d.className = 'prop'; d.dataset.id = p.id;
    d.innerHTML = `<div class="who">${esc(p.source)}${p.file !== 'index.html' ? ` · ${esc(p.file)}` : ''}</div><ul>${p.ops.map((o) => `<li>${summarize(o)}</li>`).join('')}</ul>
      <div class="row2"><button class="primary" data-a="1">Accept</button><button data-a="0">Reject</button></div>`;
    d.onmouseenter = () => highlight(p.targets, 'hl'); d.onmouseleave = () => highlight([], 'hl');
    d.querySelectorAll('button').forEach((b) => (b.onclick = async () => {
      b.disabled = true; const r = await ed.decide(p.id, b.dataset.a === '1');
      if (!r.ok) flashToast(r.error, 'err');
    }));
    box.append(d);
  }
  render();
}

// ── comments: pause, click on what you'd change, say it. The agent answers with before and after; only a person accepts. ──
const WAITING = ['open', 'reopened', 'claimed'];
const STATUS = { open: 'waiting', claimed: 'being worked on', reopened: 'waiting again', done: 'changed. Is it right?', accepted: 'accepted' };
const shownComments = () => S.comments.map((c, i) => [i + 1, c]).filter(([, c]) => c.status !== 'accepted' && c.t !== undefined);
const playerFrame = () => player.shadowRoot?.querySelector('iframe') || player.querySelector('iframe') || player.iframeElement || null;
/** Where the video itself sits on the stage, without the bars beside it. */
function frameBox() {
  const st = document.querySelector('.stage').getBoundingClientRect(), r = (playerFrame() || player).getBoundingClientRect(), { width: w, height: h } = S.master.size || { width: 1920, height: 1080 };
  const k = Math.min(r.width / w, r.height / h);
  return { x: r.left - st.left + (r.width - w * k) / 2, y: r.top - st.top + (r.height - h * k) / 2, w: w * k, h: h * k };
}
/** The clip or words under a spot, and which file they live in. */
function under(x, y) {
  try {
    const d = playerFrame().contentDocument, { width: w, height: h } = S.master.size, hits = d.elementsFromPoint(x * w, y * h).filter((e) => e.closest('[data-hf-id]') && !e.matches('[data-composition-id]')), e = hits[0]?.closest('[data-hf-id]'); if (!e) return {};
    const scene = e.closest('[data-composition-src]') || e.parentElement?.closest('[data-composition-file]'), id = e.dataset.hfId, src = scene?.dataset.compositionSrc || scene?.dataset.compositionFile;
    return { target: id, words: (e.innerText || e.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 160), file: src && S.files.some((f) => f.file === src) ? src : 'index.html' };
  } catch { return {}; }
}
function setPointing(on) {
  S.pointing = on; $('commentBtn').classList.toggle('on', on); $('commentBtn').setAttribute('aria-pressed', on);
  if (on) player.pause(); else { S.draft = null; $('note').hidden = true; }
  drawPins();
}
function drawPins() {
  const f = frameBox(), box = $('pins'), t = playTime(); box.replaceChildren();
  $('glass').hidden = !S.pointing; Object.assign($('glass').style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
  const pin = (n, c, cls) => { const b = document.createElement('button'); b.className = `pin ${cls}`; b.textContent = n; b.title = c.text || ''; b.setAttribute('aria-label', c.text ? `Comment ${n}: ${c.text}` : 'New comment'); b.style.left = `${f.x + c.x * f.w}px`; b.style.top = `${f.y + c.y * f.h}px`; if (c.id) b.onclick = () => showComment(c.id); box.append(b); };
  if (player.paused) for (const [n, c] of shownComments()) if (c.x !== undefined && Math.abs(c.t - t) < 0.5) pin(n, c, c.id === S.comment ? 'on' : '');
  if (S.draft) pin('+', S.draft, 'new');
}
function startNote(e) {
  const r = $('glass').getBoundingClientRect(), x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), u = under(x, y), st = document.querySelector('.stage');
  S.draft = { x, y, t: r3(playTime()), ...u };
  $('noteWhere').textContent = `At ${fmt(S.draft.t)}${u.words ? ` on “${u.words.slice(0, 40)}”` : ''}`;
  const n = $('note'); n.hidden = false; const f = frameBox();
  n.style.left = `${Math.max(8, Math.min(st.clientWidth - n.offsetWidth - 8, f.x + x * f.w + 20))}px`; n.style.top = `${Math.max(8, Math.min(st.clientHeight - n.offsetHeight - 8, f.y + y * f.h + 12))}px`;
  $('noteText').focus(); drawPins();
}
async function saveNote() {
  const r = await ed.comment({ do: 'open', ...S.draft, text: $('noteText').value });
  if (!r.ok) return flashToast(r.error, 'err');
  $('noteText').value = ''; setPointing(false);
}
function showComment(id) {
  const c = S.comments.find((x) => x.id === id); if (!c) return; S.comment = id;
  if (c.t !== undefined) { player.pause(); player.seek(c.t); drawPlayhead(); }
  if (c.target && c.file === S.file && byId(c.target)) select(c.target);
  renderComments(); setTimeout(drawPins, 60); document.querySelector('.com.on')?.scrollIntoView({ block: 'nearest' });
}
function renderComments() {
  const waiting = S.comments.filter((c) => c.status !== 'accepted').length; $('comBox').hidden = !S.comments.length; $('comCount').textContent = waiting;
  if (document.activeElement?.matches?.('.com textarea')) return; // don't wipe a reply being written
  const box = $('coms'); box.innerHTML = '';
  S.comments.map((c, i) => [i + 1, c]).sort((a, b) => (a[1].status === 'accepted') - (b[1].status === 'accepted')).forEach(([n, c]) => {
    const d = document.createElement('div'), done = c.history.filter((h) => h.do === 'done').at(-1), last = c.history.at(-1); d.className = `com ${c.status}${c.id === S.comment ? ' on' : ''}`; d.dataset.id = c.id;
    d.innerHTML = `<div class="top"><b>${n}</b><span>${STATUS[c.status]}</span></div><p>${esc(c.text)}</p>${c.t !== undefined ? `<button class="go">${fmt(c.t)}${c.words ? ` · ${esc(c.words.slice(0, 28))}` : ''}</button>` : ''}
      ${last?.note ? `<p class="muted">${last.do === 'done' ? 'What changed: ' : ''}${esc(last.note)}</p>` : ''}
      ${done?.after ? `<div class="ba">${[['Before', c.before], ['After', done.after]].filter((x) => x[1]).map(([w, f]) => `<figure><img src="${esc(ed.assetUrl(f))}?${S.rev}" alt="${w}"><figcaption>${w}</figcaption></figure>`).join('')}</div>` : ''}
      ${c.status === 'done' ? '<div class="row2"><button data-do="accept">Yes, that\'s right</button><button class="ghost" data-again>Not yet</button></div>' : c.status === 'open' ? '<div class="row2"><button class="ghost" data-do="withdraw">Remove</button></div>' : ''}`;
    d.querySelectorAll('img').forEach((i) => (i.onerror = () => i.closest('figure').remove()));
    const act = async (body) => { const r = await ed.comment({ id: c.id, ...body }); if (!r.ok) flashToast(r.error, 'err'); };
    const go = d.querySelector('.go'); if (go) go.onclick = () => showComment(c.id);
    d.querySelectorAll('[data-do]').forEach((b) => (b.onclick = () => act({ do: b.dataset.do })));
    const again = d.querySelector('[data-again]'); if (again) again.onclick = () => { const t = document.createElement('textarea'), s = document.createElement('button'); t.rows = 2; t.placeholder = 'What is still off?'; t.setAttribute('aria-label', 'What is still off?'); s.textContent = 'Send back'; s.onclick = () => { const note = t.value; document.activeElement.blur(); act({ do: 'reopen', note }); }; again.closest('.row2').replaceChildren(t, s); t.focus(); };
    box.append(d);
  });
}
async function loadComments() {
  const was = S.comments.length ? new Map(S.comments.map((c) => [c.id, c.status])) : new Map(); S.comments = await ed.comments();
  for (const c of S.comments) if (c.status === 'done' && was.has(c.id) && was.get(c.id) !== 'done') { const k = `com${c.id}${c.history.length}`, t = toast(k, `<div>Comment ${S.comments.indexOf(c) + 1} is changed. Is it right?</div>`, 'done'); setTimeout(() => t.remove(), 5000); }
  renderComments(); render(); drawPins();
}

// ── beats: marks from the music on the timeline, to snap to ──
const beatTimes = (not) => (S.beatsOn ? S.beats.filter((b) => b.clip !== not).map((b) => b.at) : []);
async function loadBeats() {
  S.beats = []; let found = false, music = false; if (!S.beatsOn) return render();
  for (const c of clipsOf(S.st).filter((x) => x.kind === 'audio' && x.src?.startsWith('assets/'))) {
    const b = await ed.beats(c.src.slice(7)).catch(() => null); music = true; if (!b?.steady) continue; found = true;
    for (const t of b.beats) { const at = r3(c.start + t - (c.playbackStart || 0)); if (at >= c.start - 1e-3 && at <= c.start + c.duration) S.beats.push({ clip: c.id, at }); }
  }
  if (!found) flashToast(music ? 'That sound has no steady beat, so there is nothing to snap to.' : 'Add music to the timeline first.');
  render();
}
function toggleBeats() { S.beatsOn = !S.beatsOn; $('beatBtn').classList.toggle('on', S.beatsOn); $('beatBtn').setAttribute('aria-pressed', S.beatsOn); loadBeats(); }

// ── export ──
function exportToast(job) {
  const k = `ex${job.id}`;
  if (job.status === 'running') return toast(k, `<div class="t"><b>Exporting ${esc(job.format.toUpperCase())}</b><span>${job.progress}%</span></div><div class="bar2"><i style="width:${job.progress}%"></i></div><div class="muted small" style="margin-top:5px">${esc(job.message || '')}</div>`);
  if (job.status === 'done') {
    const t = toast(k, `<div class="t"><b>Export ready</b><span>${job.seconds}s</span></div><div><a href="${esc(job.url)}" download>Download ${esc(job.name)}</a> · ${(job.bytes / 1e6).toFixed(1)} MB</div><div class="row2 end"><button class="ghost" data-x>Dismiss</button></div>`, 'done');
    t.querySelector('[data-x]').onclick = () => t.remove(); return t;
  }
  const t = toast(k, `<div class="t"><b>Export failed</b></div><div class="small">${esc(job.message)}</div><div class="row2 end"><button class="ghost" data-x>Dismiss</button><button data-retry>Retry</button></div>`, 'err');
  t.querySelector('[data-x]').onclick = () => t.remove();
  t.querySelector('[data-retry]').onclick = () => { t.remove(); startExport({ format: job.format, fps: job.fps, quality: job.quality }); };
  return t;
}
async function startExport(opts) {
  const r = await ed.exportVideo(opts);
  if (!r.ok) { flashToast(r.error, 'err'); return; }
  log(`export started (${esc(opts.format)}, ${opts.fps} fps, ${esc(opts.quality)})`);
}
async function openExport() {
  $('exportDlg').showModal();
  $('checks').innerHTML = '<li class="muted">Checking…</li>'; $('exGo').textContent = 'Start export';
  const [chk, jobs] = await Promise.all([ed.check(), ed.exports()]);
  $('checks').innerHTML = chk.issues.length ? chk.issues.map((i) => `<li class="${i.level}"><span>${i.level === 'error' ? '✕' : '!'}</span><span>${esc(i.message)}${i.file !== 'index.html' ? ` <span class="muted">(${esc(i.file)})</span>` : ''}</span></li>`).join('')
    : '<li class="ok"><span>✓</span><span>No problems found.</span></li>';
  if (!chk.ok) $('exGo').textContent = 'Export anyway';
  $('renders').innerHTML = jobs.filter((j) => j.status === 'done').slice(0, 6).map((j) => `<li><a href="${esc(j.url)}" download>${esc(j.name)}</a><span class="muted">${j.fps} fps · ${esc(j.quality)} · ${(j.bytes / 1e6).toFixed(1)} MB</span></li>`).join('') || '<li class="muted">None yet.</li>';
}

// ── data flow ──
async function refresh(flashSource) {
  const before = new Map(S.st.elements.map((e) => [e.id, JSON.stringify(e)]));
  const sameFile = S.st.file === S.file;
  const [st, master] = await Promise.all([ed.state(S.file), S.file === 'index.html' ? null : ed.state('index.html')]);
  S.st = st; S.master = master || st;
  if (S.selected && !byId(S.selected)) S.selected = null;
  const changed = sameFile && flashSource ? new Set(S.st.elements.filter((e) => e.id !== S.st.rootId && before.get(e.id) !== JSON.stringify(e)).map((e) => e.id)) : new Set();
  render(changed);
  return changed;
}
let reloadTimer;
const seekNow = player.seek.bind(player); player.seek = (t) => { moved = t; return seekNow(t); };
function reloadPreview() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    const t = playTime(); loadingAt = t; moved = null;
    player.setAttribute('src', ed.compositionUrl(`${S.rev}.${Date.now()}`)); // a restarted server counts from 0 again
    const onReady = () => { player.removeEventListener('ready', onReady); const at = playTime(); loadingAt = null; try { seekNow(at); } catch {} drawPlayhead(); drawPins(); if (document.activeElement === player) player.blur(); };
    player.addEventListener('ready', onReady);
  }, 120);
}
function setStatus(cls, text) { $('status').className = `status ${cls}`; $('status').lastChild.textContent = text; }
// Every (re)connection starts with a hello. Changes made before it were never sent to this page, so it reads everything again.
let greeted = false;
async function catchUp() {
  const back = greeted, was = JSON.stringify(S.st.elements); greeted = true;
  const [files, settings, proposals] = await Promise.all([ed.files(), ed.settings(), ed.proposals()]);
  S.files = files; S.review = settings.reviewMode; S.proposals = proposals; $('review').checked = S.review;
  if (!files.some((f) => f.file === S.file)) S.file = 'index.html';
  renderTabs(); await refresh(); renderProposals(); await Promise.all([loadAssets(), loadComments()]);
  for (const j of await ed.exports()) if (j.status === 'running') exportToast(j);
  if (S.beatsOn) loadBeats();
  if (back || was !== JSON.stringify(S.st.elements)) reloadPreview();
}
async function onEvent(msg) {
  if (msg.type === 'export') return exportToast(msg.job);
  if (msg.type === 'assets') return loadAssets();
  if (msg.type === 'comments') return loadComments();
  if (msg.type === 'settings') { S.review = msg.settings.reviewMode; $('review').checked = S.review; log(`review mode ${S.review ? 'on' : 'off'}`); return renderProposals(); }
  if (msg.type === 'proposal') { if (S.proposals.some((p) => p.id === msg.proposal.id)) return; S.proposals.push(msg.proposal); log(`<span class="src">${esc(msg.proposal.source)}</span> proposed ${msg.proposal.ops.length} edit(s)`, { cls: 'agent', ids: msg.proposal.targets }); flashToast(`${msg.proposal.source} proposed an edit`); return renderProposals(); }
  if (msg.type === 'proposal-closed') { S.proposals = S.proposals.filter((p) => p.id !== msg.id); if (!msg.accepted) log(`proposal ${esc(msg.id)} rejected`); return renderProposals(); }
  S.rev = msg.rev;
  if (msg.source === 'hello') await catchUp();
  setStatus('live', `live · rev ${msg.rev}`);
  if (msg.source === 'hello') return;
  const file = msg.file || 'index.html', src = String(msg.source);
  if (!S.files.some((f) => f.file === file) || src.startsWith('scene')) { S.files = await ed.files(); renderTabs(); }
  const changed = file === S.file ? await refresh(src) : (await refresh(), new Set());
  const ids = [...changed];
  const names = ids.map((id) => { const e = byId(id); return e ? label(e) : id; });
  log(`<span class="src">${esc(src)}</span>${file !== 'index.html' ? ` · ${esc(file.replace(/^compositions\//, ''))}` : ''}${ids.length ? ` → ${esc(names.slice(0, 4).join(', '))}${ids.length > 4 ? ` +${ids.length - 4}` : ''}` : ''}`,
    { cls: src.startsWith('agent') ? 'agent' : src === 'file' ? 'file' : '', ids });
  if (S.beatsOn) loadBeats();
  reloadPreview();
}

// ── wiring ──
function wire() {
  $('undo').onclick = () => ed.undo(S.file);
  $('redo').onclick = () => ed.redo(S.file);
  $('splitBtn').onclick = splitSelected;
  $('delBtn').onclick = (e) => deleteSelected(e.shiftKey);
  $('snapBtn').onclick = () => { S.snap = !S.snap; $('snapBtn').classList.toggle('on', S.snap); $('snapBtn').setAttribute('aria-pressed', S.snap); };
  $('commentBtn').onclick = () => setPointing(!S.pointing); $('beatBtn').onclick = toggleBeats;
  $('glass').onclick = startNote; $('noteNo').onclick = () => setPointing(false); $('note').onsubmit = (e) => { e.preventDefault(); saveNote(); };
  $('noteText').onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setPointing(false); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNote(); };
  for (const ev of ['timeupdate', 'pause', 'play', 'ready']) player.addEventListener(ev, drawPins);
  new ResizeObserver(drawPins).observe(player);
  $('zoomIn').onclick = () => zoomTo(S.pps * 1.5); $('zoomOut').onclick = () => zoomTo(S.pps / 1.5); $('zoomFit').onclick = fit;
  $('keysBtn').onclick = () => $('keysDlg').showModal();
  $('review').onchange = (e) => ed.setReviewMode(e.target.checked);
  $('exportBtn').onclick = openExport;
  $('exGo').onclick = () => startExport({ format: $('exFormat').value, fps: Number($('exFps').value), quality: $('exQuality').value });
  $('newScene').onclick = async () => {
    const name = prompt('Scene name', `Scene ${S.files.length}`); if (!name) return;
    const r = await ed.newScene(name, 4);
    if (!r.ok) return flashToast(r.error, 'err');
    S.files = await ed.files(); await openFile(r.file);
  };
  document.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => {
    document.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b));
    $('insp').hidden = b.dataset.tab !== 'props'; $('jsonPane').hidden = b.dataset.tab !== 'json';
  }));
  $('run').onclick = async () => {
    let body; try { const v = JSON.parse($('cmd').value); body = Array.isArray(v) ? { ops: v } : v.type ? { op: v } : v; }
    catch (e) { $('cmdOut').textContent = `bad JSON: ${e.message}`; return; }
    const r = await ed.send({ file: S.file, ...body }); $('cmdOut').textContent = r.ok ? `applied ${r.applied ?? ''} · rev ${r.rev}` : r.error;
  };
  // Ruler: click or drag to scrub. Empty lane: deselect and seek.
  $('ruler').addEventListener('pointerdown', (e) => {
    const go = (ev) => seekLocal((ev.clientX - $('ruler').getBoundingClientRect().left) / S.pps);
    go(e); const up = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); };
    addEventListener('pointermove', go); addEventListener('pointerup', up);
  });
  $('tracks').addEventListener('pointerdown', (e) => { if (!e.target.closest('.clip') && !e.target.closest('.name')) { select(null); seekLocal((e.clientX - $('canvas').getBoundingClientRect().left - HDR) / S.pps); } });
  $('scroller').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(S.pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX); } }, { passive: false });
  player.addEventListener('timeupdate', drawPlayhead);
  addEventListener('resize', () => { if (S.fit) render(); });
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,textarea,select,dialog')) return;
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? ed.redo(S.file) : ed.undo(S.file); }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); return ed.redo(S.file); }
    if (mod) return;
    const step = e.shiftKey ? 1 : 1 / FPS;
    const act = {
      ' ': togglePlay, k: () => player.pause(), K: () => player.pause(),
      l: () => { if (player.paused) { player.playbackRate = 1; player.play(); } else player.playbackRate = Math.min(4, (player.playbackRate || 1) * 2); },
      j: () => { player.pause(); seekLocal(localTime() - 1); },
      ArrowLeft: () => { player.pause(); seekLocal(localTime() - step); }, ArrowRight: () => { player.pause(); seekLocal(localTime() + step); },
      Home: () => seekLocal(0), End: () => seekLocal(duration()),
      s: splitSelected, S: splitSelected, n: () => $('snapBtn').click(), N: () => $('snapBtn').click(),
      Delete: () => deleteSelected(e.shiftKey), Backspace: () => deleteSelected(e.shiftKey),
      '+': () => zoomTo(S.pps * 1.5), '=': () => zoomTo(S.pps * 1.5), '-': () => zoomTo(S.pps / 1.5),
      Z: () => e.shiftKey && fit(), c: () => setPointing(!S.pointing), C: () => setPointing(!S.pointing), b: toggleBeats, B: toggleBeats,
      Escape: () => (S.pointing ? setPointing(false) : select(null)), '?': () => $('keysDlg').showModal(),
    }[k];
    if (act) { e.preventDefault(); act(); }
  });
  wireDrops();
}

async function init() {
  wire();
  const [files, settings, proposals] = await Promise.all([ed.files(), ed.settings(), ed.proposals()]);
  S.files = files; S.review = settings.reviewMode; S.proposals = proposals; $('review').checked = S.review;
  renderTabs(); await refresh(); renderProposals(); loadAssets(); loadComments();
  for (const j of await ed.exports()) if (j.status === 'running') exportToast(j);
  let turn = Promise.resolve(); // one at a time, so an event can't be overwritten by an older answer still on its way
  ed.subscribe((m) => { turn = turn.then(() => onEvent(m)).catch((e) => console.warn(e)); }, (up) => { if (!up) setStatus('down', 'reconnecting…'); });
}
init();
