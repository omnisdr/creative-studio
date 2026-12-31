// The workbench page: WebGL2, no libraries. Z is up and one unit is one millimetre, like the slicer.
"use strict";
const $ = (id) => document.getElementById(id), view = $("view"), gl = view.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
const COLOURS = [[0.36, 0.56, 0.7], [0.88, 0.6, 0.24], [0.42, 0.64, 0.46], [0.7, 0.46, 0.64], [0.6, 0.6, 0.6]];
const cam = { turn: -0.65, tilt: 0.5, zoom: 1, at: [0, 0, 0] }; let state = null, rev = -1, parts = [], box = { lo: [0, 0, 0], hi: [1, 1, 1] }, mode = "turn", points = [], hintFor = "", waiting = null;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mm = (v) => `${(Math.round(v * 10) / 10).toFixed(1)} mm`;
function el(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }

function program(vs, fs) {
  const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, `#version 300 es\nprecision highp float;\n${s}`); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
  gl.linkProgram(p); return { p, u: (n) => gl.getUniformLocation(p, n) };
}
let solid, line;
function setup() {
  const vs = "in vec3 a; uniform mat4 m; uniform vec3 move; uniform float bias; out vec3 w; void main() { w = a; gl_Position = m * vec4(a + move, 1.); gl_Position.z -= bias; }", cut = "uniform vec2 cut; void main() { if (cut.x >= 0. && (cut.x < .5 ? cut.y - w.x : cut.x < 1.5 ? cut.y - w.y : w.z - cut.y) > 0.) discard;";
  solid = program(vs, `in vec3 w; uniform vec3 eye, colour; uniform float steep, floorZ; out vec4 o; ${cut} vec3 n = normalize(cross(dFdx(w), dFdy(w))); if (dot(n, eye) < 0.) n = -n;
    if (!gl_FrontFacing) { o = vec4(mix(colour, vec3(1., .78, .5), .55) * .82, 1.); return; }
    float l = .42 + .42 * abs(dot(n, eye)) + .2 * max(n.z, 0.); vec3 c = colour; if (-n.z > steep && w.z > floorZ + .3) c = vec3(.86, .28, .2); o = vec4(c * l, 1.); }`);
  line = program(vs, `in vec3 w; uniform vec3 colour; out vec4 o; ${cut} o = vec4(colour, 1.); }`);
}
function buffer(data) { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); return { v, b, n: data.length / 3 }; }
/** Lines where two faces meet at an angle, which is how CAD drawings show a shape. */
function creases(t) {
  const n = t.length / 9, ids = new Map(), at = [], edges = new Map(), out = [], N = new Float32Array(n * 3); if (n > 400000) return new Float32Array();
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => [t[i * 9 + k * 3], t[i * 9 + k * 3 + 1], t[i * 9 + k * 3 + 2]]), c = cross(sub(p[1], p[0]), sub(p[2], p[0])), l = Math.hypot(...c) || 1; N.set(c.map((v) => v / l), i * 3);
    const w = p.map((q) => { const k = q.map((v) => Math.round(v * 2000)).join(); let id = ids.get(k); if (id === undefined) { ids.set(k, id = at.length); at.push(q); } return id; });
    for (let k = 0; k < 3; k++) { const a = Math.min(w[k], w[(k + 1) % 3]), b = Math.max(w[k], w[(k + 1) % 3]); if (a === b) continue; const key = a * 16777216 + b, e = edges.get(key); if (e) e.push(i); else edges.set(key, [i]); }
  }
  for (const [key, f] of edges) if (f.length !== 2 || dot(N.subarray(f[0] * 3, f[0] * 3 + 3), N.subarray(f[1] * 3, f[1] * 3 + 3)) < 0.9) out.push(...at[Math.floor(key / 16777216)], ...at[key % 16777216]);
  return new Float32Array(out);
}
const eyeDir = () => [Math.sin(cam.turn) * Math.cos(cam.tilt), -Math.cos(cam.turn) * Math.cos(cam.tilt), Math.sin(cam.tilt)], rightDir = () => [Math.cos(cam.turn), Math.sin(cam.turn), 0], upDir = () => [-Math.sin(cam.turn) * Math.sin(cam.tilt), Math.cos(cam.turn) * Math.sin(cam.tilt), Math.cos(cam.tilt)];
const reach = () => Math.hypot(...sub(box.hi, box.lo)) / 2 || 1, half = () => { const w = view.clientWidth, h = view.clientHeight, s = reach() * 1.12 / cam.zoom, k = Math.min(w, h); return [s * w / k, s * h / k]; };
const shift = (i) => { const k = +$("apart").value * reach() * 1.2, mid = box.lo.map((v, c) => (v + box.hi[c]) / 2), p = parts[i], c = p.lo.map((v, a) => (v + p.hi[a]) / 2), d = sub(c, mid), l = Math.hypot(...d) || 1; return d.map((v) => v / l * k); };
const cutNow = () => { const a = $("axis").value; return a === "" ? [-1, 0] : [+a, box.lo[+a] + (box.hi[+a] - box.lo[+a]) * +$("cut").value]; };
const onScreen = (p) => { const [hx, hy] = half(), d = sub(p, cam.at); return [(dot(d, rightDir()) / hx + 1) / 2 * view.clientWidth, (1 - dot(d, upDir()) / hy) / 2 * view.clientHeight]; };

function draw() {
  if (!gl) return; const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(view.clientWidth * dpr), H = Math.round(view.clientHeight * dpr); if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
  const css = getComputedStyle(document.body), bg = css.backgroundColor.match(/[\d.]+/g).map((v) => v / 255), dark = bg[0] < 0.4, r = rightDir(), u = upDir(), e = eyeDir(), [hx, hy] = half(), D = reach() * 6 + 600, a = cam.at;
  const m = new Float32Array([r[0] / hx, u[0] / hy, -e[0] / D, 0, r[1] / hx, u[1] / hy, -e[1] / D, 0, r[2] / hx, u[2] / hy, -e[2] / D, 0, -dot(a, r) / hx, -dot(a, u) / hy, dot(a, e) / D, 1]);
  gl.viewport(0, 0, W, H); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  const use = (q, move, colour, bias) => { gl.useProgram(q.p); gl.uniformMatrix4fv(q.u("m"), false, m); gl.uniform3fv(q.u("move"), move); gl.uniform3fv(q.u("colour"), colour); gl.uniform1f(q.u("bias"), bias); gl.uniform2fv(q.u("cut"), q === line && colour === grid ? [-1, 0] : cutNow()); };
  const grid = dark ? [0.25, 0.3, 0.34] : [0.8, 0.83, 0.85];
  if (plate) { use(line, [0, 0, 0], grid, -0.00002); gl.bindVertexArray(plate.v); gl.drawArrays(gl.LINES, 0, plate.n); }
  parts.forEach((p, i) => {
    if (p.hidden) return; const s = shift(i); use(solid, s, p.colour, 0); gl.uniform3fv(solid.u("eye"), e); gl.uniform1f(solid.u("floorZ"), box.lo[2]); gl.uniform1f(solid.u("steep"), $("steep").checked ? Math.sin((state.overhang + 0.5) * Math.PI / 180) : 2); gl.bindVertexArray(p.faces.v); gl.drawArrays(gl.TRIANGLES, 0, p.faces.n);
    use(line, s, dark ? [0.04, 0.06, 0.08] : [0.12, 0.17, 0.22], 0.0004); gl.bindVertexArray(p.lines.v); gl.drawArrays(gl.LINES, 0, p.lines.n);
  });
  marks();
}
let plate = null, asked = false; const paint = () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; draw(); }); } };
function marks() {
  const m = $("marks"); m.replaceChildren(); const put = (p, text, cls) => { const [x, y] = onScreen(p), s = el("span", text, cls); s.style.left = `${x}px`; s.style.top = `${y}px`; m.append(s); };
  for (const p of points) put(p.at, "", "dot"); if (points.length === 2) put(points[0].at.map((v, i) => (v + points[1].at[i]) / 2), mm(Math.hypot(...sub(points[0].at, points[1].at))));
  (state?.notes || []).forEach((n) => put(n.at, n.id.slice(1)));
}
/** What is under the mouse, skipping hidden parts and whatever the cut took away. */
function pick(x, y) {
  const [hx, hy] = half(), r = rightDir(), u = upDir(), e = eyeDir(), px = (x / view.clientWidth * 2 - 1) * hx, py = (1 - y / view.clientHeight * 2) * hy, far = reach() * 4 + 400, d = e.map((v) => -v), [ca, cv] = cutNow(); let best = null;
  parts.forEach((p, i) => {
    if (p.hidden) return; const s = shift(i), o = cam.at.map((v, c) => v + r[c] * px + u[c] * py + e[c] * far - s[c]), t = p.tris;
    for (let k = 0; k < t.length; k += 9) {
      const e1 = [t[k + 3] - t[k], t[k + 4] - t[k + 1], t[k + 5] - t[k + 2]], e2 = [t[k + 6] - t[k], t[k + 7] - t[k + 1], t[k + 8] - t[k + 2]], q = cross(d, e2), det = dot(e1, q); if (Math.abs(det) < 1e-12) continue;
      const w = [o[0] - t[k], o[1] - t[k + 1], o[2] - t[k + 2]], a = dot(w, q) / det; if (a < 0 || a > 1) continue; const z = cross(w, e1), b = dot(d, z) / det; if (b < 0 || a + b > 1) continue; const l = dot(e2, z) / det; if (l <= 0 || (best && l >= best.l)) continue;
      const own = o.map((v, c) => v + d[c] * l); if (ca >= 0 && (ca === 2 ? own[2] > cv : own[ca] < cv)) continue; best = { l, own, at: own.map((v, c) => v + s[c]), part: p.name, k, t };
    }
  });
  if (!best) return null;
  // Snap to a corner when one is close, because people measure from corners.
  const S = onScreen(best.at), off = sub(best.at, best.own); for (let c = 0; c < 9; c += 3) { const v = [best.t[best.k + c], best.t[best.k + c + 1], best.t[best.k + c + 2]].map((q, i) => q + off[i]), P = onScreen(v); if (Math.hypot(P[0] - S[0], P[1] - S[1]) < 12) { best.at = v; best.own = sub(v, off); break; } }
  return best;
}
const say = (t) => { $("hint").textContent = t; }, HINTS = { turn: "Drag to turn, scroll to zoom, right-drag to move", measure: "Click two points to measure between them", note: "Click the spot you want changed" };
function setMode(m) { mode = m; points = []; for (const b of $("modes").children) b.setAttribute("aria-pressed", b.dataset.mode === m); view.classList.toggle("pick", m !== "turn"); say(HINTS[m]); paint(); }
$("modes").onclick = (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); };
function side(s) { [cam.turn, cam.tilt] = { fit: [-0.65, 0.5], front: [0, 0], right: [Math.PI / 2, 0], top: [0, Math.PI / 2], under: [-0.65, -0.6] }[s]; cam.zoom = 1; cam.at = box.lo.map((v, i) => (v + box.hi[i]) / 2); paint(); }
$("sides").onclick = (e) => { if (e.target.dataset.side) side(e.target.dataset.side); };

const fingers = new Map(); let moved = 0, spread = 0;
view.onpointerdown = (e) => { view.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.offsetX, e.offsetY]); moved = 0; spread = 0; };
const pan = (dx, dy) => { const [hx, hy] = half(), r = rightDir(), u = upDir(); cam.at = cam.at.map((v, i) => v - r[i] * dx * 2 * hx / view.clientWidth + u[i] * dy * 2 * hy / view.clientHeight); };
view.onpointermove = (e) => {
  const was = fingers.get(e.pointerId); if (!was) return; const dx = e.offsetX - was[0], dy = e.offsetY - was[1]; fingers.set(e.pointerId, [e.offsetX, e.offsetY]); moved += Math.abs(dx) + Math.abs(dy);
  if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) cam.zoom = Math.max(0.2, Math.min(40, cam.zoom * d / spread)); spread = d; pan(dx / 2, dy / 2); }
  else if (e.buttons & 6 || e.shiftKey) pan(dx, dy); else if (mode === "turn" || moved > 5) { cam.turn -= dx * 0.008; cam.tilt = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, cam.tilt + dy * 0.008)); }
  paint();
};
view.onpointercancel = (e) => fingers.delete(e.pointerId);
view.onpointerup = (e) => {
  fingers.delete(e.pointerId); if (moved > 5 || mode === "turn" || e.button) return; const h = pick(e.offsetX, e.offsetY); if (!h) return say("Click on the part itself");
  if (mode === "measure") { points = points.length === 2 ? [h] : [...points, h]; if (points.length === 2) { const d = sub(points[1].at, points[0].at).map(Math.abs); say(`${mm(Math.hypot(...d))} apart · X ${mm(d[0])} · Y ${mm(d[1])} · Z ${mm(d[2])}`); } else say("Now the second point"); paint(); }
  else { points = [h]; paint(); $("noteText").value = ""; $("noteDlg").returnValue = ""; $("noteDlg").showModal(); }
};
view.oncontextmenu = (e) => e.preventDefault();
view.addEventListener("wheel", (e) => { e.preventDefault(); cam.zoom = Math.max(0.2, Math.min(40, cam.zoom * Math.exp(-e.deltaY * 0.0012))); paint(); }, { passive: false });
view.onkeydown = (e) => { const k = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key]; if (k) { cam.turn += k[0]; cam.tilt = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, cam.tilt + k[1])); } else if (e.key === "+" || e.key === "=") cam.zoom *= 1.15; else if (e.key === "-") cam.zoom /= 1.15; else return; e.preventDefault(); paint(); };
const post = async (url, body) => { const r = await fetch(url, { method: "POST", body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
$("noteDlg").onclose = async () => { const h = points[0], text = $("noteText").value.trim(); if ($("noteDlg").returnValue === "ok" && text && h) try { await post("/api/note", { part: h.part, at: h.own, text }); await poll(); } catch (e) { say(e.message); } points = []; paint(); };
function cutLabel() { const [a, v] = cutNow(); $("cutRow").hidden = a < 0; $("cutAt").textContent = a < 0 ? "" : mm(v - box.lo[a]); }
for (const id of ["axis", "cut", "steep", "apart"]) $(id).addEventListener("input", () => { cutLabel(); paint(); });
$("right").onclick = async () => { try { await post("/api/finish", {}); $("right").disabled = true; $("right").textContent = "Saved"; say("Saved. You can close this page."); clearInterval(timer); } catch (e) { say(e.message); } };
$("sizes").onsubmit = (e) => { e.preventDefault(); sendSizes(); };
async function sendSizes() { clearTimeout(waiting); const s = {}; for (const i of $("sizes").elements) if (i.name) { const v = i.type === "checkbox" ? String(i.checked) : i.value; if (v !== i.dataset.was) s[i.name] = v; } if (!Object.keys(s).length) return; try { await post("/api/sizes", { sizes: s }); say("Building"); hintFor = "build"; } catch (e) { say(e.message); } }

function panel() {
  const s = state; $("title").textContent = s.title; document.title = s.title; const d = sub(box.hi, box.lo); $("summary").textContent = parts.length ? `${d.map((v) => Math.round(v * 10) / 10).join(" × ")} mm, for the ${s.printer}` : "Building the part";
  $("error").hidden = !s.error; $("error").textContent = s.error || "";
  const sizes = Object.entries(s.settings), form = $("sizes"); $("sizesBox").hidden = !sizes.length;
  if (!form.contains(document.activeElement)) form.replaceChildren(...sizes.map(([k, v]) => {
    const l = el("label"), t = el("span", (v.note || k).replace(/^./, (c) => c.toUpperCase())), i = el("input"); i.name = k; if (v.note) t.append(el("small", k));
    if (typeof v.default === "boolean") { i.type = "checkbox"; i.checked = v.value; } else if (typeof v.default === "number") { i.type = "number"; i.step = "any"; i.value = v.value; } else { i.value = v.value; l.className = "wide"; }
    i.dataset.was = String(v.value); i.onchange = () => sendSizes(); i.oninput = () => { clearTimeout(waiting); waiting = setTimeout(sendSizes, 900); }; l.append(t, i); return l;
  })); else for (const i of form.elements) if (s.settings[i.name]) i.dataset.was = String(s.settings[i.name].value);
  const many = s.parts.length > 1, say2 = (p, t) => (many ? `${p.name}: ${t}` : t), fix = [...(s.together || []), ...s.parts.flatMap((p) => p.fix.map((t) => say2(p, t)))], know = s.parts.flatMap((p) => p.know.map((t) => say2(p, t)));
  $("check").replaceChildren(...fix.map((t) => el("li", t, "fix")), ...(!fix.length && s.parts.length ? [el("li", "Ready to slice", "good")] : []), ...know.map((t) => el("li", t)));
  $("partsBox").hidden = !many; $("parts").replaceChildren(...parts.map((p) => { const l = el("label", "", "tick"), i = el("input"); i.type = "checkbox"; i.checked = !p.hidden; i.onchange = () => { p.hidden = !i.checked; paint(); }; l.append(i, `${p.name}, ${p.size.map((v) => Math.round(v * 10) / 10).join(" × ")} mm`); const li = el("li"); li.append(l); return li; }));
  $("notesBox").hidden = !s.notes.length; $("notes").replaceChildren(...s.notes.map((n) => { const li = el("li"); li.append(el("b", `${n.id.slice(1)} `), n.text); return li; }));
}
let polling = false;
async function poll() {
  if (polling) return; polling = true;
  try {
    const s = await (await fetch("/api/state")).json(), fresh = s.rev !== rev, notes = JSON.stringify(s.notes) !== JSON.stringify(state?.notes); state = s;
    if (fresh && s.rev && !s.busy && gl) {
      const first = !parts.length, hidden = new Set(parts.filter((p) => p.hidden).map((p) => p.name)), next = [];
      for (let i = 0; i < s.parts.length; i++) { const t = new Float32Array(await (await fetch(`/api/mesh/${i}?${s.rev}`)).arrayBuffer()); next.push({ ...s.parts[i], tris: t, faces: buffer(t), lines: buffer(creases(t)), colour: COLOURS[i % COLOURS.length], hidden: hidden.has(s.parts[i].name) }); }
      for (const p of parts) for (const b of [p.faces, p.lines]) { gl.deleteBuffer(b.b); gl.deleteVertexArray(b.v); }
      parts = next; if (parts.length) { box = { lo: [0, 1, 2].map((c) => Math.min(...parts.map((p) => p.lo[c]))), hi: [0, 1, 2].map((c) => Math.max(...parts.map((p) => p.hi[c]))) }; points = []; }
      const [X, Y] = s.volume, mx = (box.lo[0] + box.hi[0]) / 2, my = (box.lo[1] + box.hi[1]) / 2, z = box.lo[2], g = []; for (let i = 0; i <= X; i += X === 256 ? 16 : 10) g.push(mx - X / 2 + i, my - Y / 2, z, mx - X / 2 + i, my + Y / 2, z); for (let i = 0; i <= Y; i += Y === 256 ? 16 : 10) g.push(mx - X / 2, my - Y / 2 + i, z, mx + X / 2, my - Y / 2 + i, z);
      if (plate) { gl.deleteBuffer(plate.b); gl.deleteVertexArray(plate.v); } plate = buffer(new Float32Array(g));
      if (first && parts.length) side("fit"); rev = s.rev; cutLabel(); panel(); paint(); if (hintFor === "build") { hintFor = ""; say(s.error ? "That didn't build" : "Updated"); }
    } else if (fresh && s.busy) { say("Building"); hintFor = "build"; if (!parts.length) panel(); } else if (notes) { panel(); paint(); }
    document.body.dataset.ready = parts.length && !s.busy ? "yes" : "";
  } catch { say("The workbench has stopped. Ask the assistant to open it again."); }
  polling = false;
}
if (gl) { setup(); setMode("turn"); } else say("This browser can't show 3D. Turn on hardware acceleration, or use another browser.");
addEventListener("resize", paint); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint); const timer = setInterval(poll, 800); poll();
