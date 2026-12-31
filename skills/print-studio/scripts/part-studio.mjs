#!/usr/bin/env node
// The workbench: a 3D page the user opens to turn a part around, cut it open, measure it, change its sizes and point at what to
// change. It follows the file, so they watch the part change while you work on it. Runs on this computer only, free.
//
//   node part-studio.mjs bracket.py                 sizes become boxes to type in; saving the file rebuilds the part
//   node part-studio.mjs downloaded.stl             look, cut and measure (also .3mf, .scad, .blend)
//       --printer a1 --material PETG --load         the same choices as part-check.mjs
//       --no-open   --port 4900   --wait 240        minutes before it stops by itself
//   node part-studio.mjs notes bracket.py           what they pointed at and is still open
//   node part-studio.mjs done bracket.py n1         that one is dealt with
//
// It waits until they press "This is right" (exit 0) or time runs out (exit 3), so run it in the background and keep working.
// Pressing the button means the shape is right. It is never permission to print.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { isMain, PRINT, readArgs, run } from "./lib/core.mjs";
import { joined, measure, readParts } from "./lib/mesh.mjs";
import { profile } from "./lib/profile.mjs";
import { judge } from "./part-check.mjs";
import { sizesFile } from "./part-make.mjs";

const UI = path.join(PRINT, "templates/workbench"), SHAPES = [".stl", ".3mf"], TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
export const notesFile = (f) => path.resolve(f).replace(/\.\w+$/, ".notes.json");
export const readNotes = (f) => { try { return JSON.parse(fs.readFileSync(notesFile(f), "utf8")); } catch { return []; } };
const save = (f, o) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(o, null, 2)); fs.renameSync(`${f}.tmp`, f); };
export function finishNote(file, id) { const n = readNotes(file), x = n.find((k) => k.id === id); if (!x) throw new Error(`There is no note ${id}.`); x.done = true; save(notesFile(file), n); return x; }

/** Builds in a separate process, so the page keeps answering meanwhile. */
function build(file, opts, sizes) {
  return new Promise((ok, no) => {
    const a = [path.join(PRINT, "scripts/part-make.mjs"), file, "--json", ...["printer", "material", "out"].flatMap((k) => (opts[k] ? [`--${k}`, opts[k]] : [])), ...Object.entries(sizes).flatMap(([k, v]) => ["--set", `${k}=${v}`])];
    const c = spawn(process.execPath, a, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }); let out = "", err = "";
    c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d)); c.on("error", no);
    c.on("close", (code) => { if (code) return no(new Error(err.replace(/^✖ /, "").trim() || "The part didn't build.")); try { ok(JSON.parse(out)); } catch { no(new Error("The part didn't build.")); } });
  });
}

export async function serve(file, opts = {}) {
  file = path.resolve(file); if (!fs.existsSync(file)) throw new Error(`There is no ${file}.`);
  const p = profile(opts.printer, opts.material), shape = SHAPES.includes(path.extname(file).toLowerCase()), st = { rev: 0, busy: false, error: null, parts: [], settings: {}, sizes: {} };
  let finish, again = false, stamp = 0, port; const answered = new Promise((ok) => (finish = ok));
  const refresh = async () => {
    if (st.busy) { again = true; return; }
    st.busy = true;
    try {
      stamp = fs.statSync(file).mtimeMs; const tried = { ...st.sizes };
      const made = shape ? { parts: [], settings: {} } : await build(file, opts, tried);
      const parts = shape ? readParts(file) : made.parts.flatMap((m) => readParts(m.stl).map((x) => ({ ...x, name: m.name })));
      const checks = parts.map((x) => { const m = measure(x.tris, { overhang: p.limits.overhang, samples: 1500 }); return { m, ...judge(m, p, opts) }; });
      // Parts are checked one by one, but a logo resting on its base only makes sense together.
      const all = parts.length > 1 ? judge(measure(joined(parts), { overhang: p.limits.overhang, samples: 1 }), p, opts) : null;
      st.parts = parts.map((x, i) => ({ name: x.name, tris: Float32Array.from(x.tris), size: checks[i].m.size, lo: checks[i].m.lo, hi: checks[i].m.hi, volume: checks[i].m.volume, ready: checks[i].ready, fix: checks[i].fix, know: checks[i].know }));
      st.settings = made.settings; st.files = shape ? [file] : [...made.parts.map((m) => m.stl), made.together].filter(Boolean); st.error = null; st.together = all?.fix.filter((f) => /Too big/.test(f)) || [];
      if (!shape && Object.keys(tried).length) save(sizesFile(file), Object.fromEntries(Object.entries(made.settings).filter(([, v]) => v.value !== v.default).map(([k, v]) => [k, v.value])));
    } catch (e) { st.error = e.message; }
    st.busy = false; st.rev++;
    if (again) { again = false; await refresh(); }
  };
  const server = http.createServer(async (req, res) => {
    const json = (c, o) => { res.writeHead(c, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    try {
      if (req.headers.host !== `127.0.0.1:${port}`) return json(403, { error: "This page only answers on this computer." });
      const u = new URL(req.url, "http://x"), mesh = /^\/api\/mesh\/(\d+)$/.exec(u.pathname);
      if (req.method === "GET") {
        if (u.pathname === "/api/state") return json(200, { ...st, parts: st.parts.map(({ tris, ...x }) => ({ ...x, triangles: tris.length / 9 })), notes: readNotes(file).filter((n) => !n.done), title: path.basename(file), printer: p.name, volume: p.volume, overhang: p.limits.overhang, folder: path.dirname(st.files?.[0] || file) });
        if (mesh) { const t = st.parts[+mesh[1]]?.tris; if (!t) return json(404, {}); res.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store" }); return res.end(Buffer.from(t.buffer, t.byteOffset, t.byteLength)); }
        const name = { "/": "index.html", "/workbench.js": "workbench.js", "/workbench.css": "workbench.css" }[u.pathname]; if (!name) return json(404, {});
        res.writeHead(200, { "content-type": TYPES[path.extname(name)], "cache-control": "no-store", "content-security-policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'" }); return res.end(fs.readFileSync(path.join(UI, name)));
      }
      if (req.headers.origin !== `http://127.0.0.1:${port}`) return json(403, { error: "This page only answers itself." });
      let raw = ""; for await (const c of req) { raw += c; if (raw.length > 1e5) return json(413, { error: "That is too long." }); }
      const b = JSON.parse(raw || "{}");
      if (u.pathname === "/api/sizes") {
        for (const [k, v] of Object.entries(b.sizes || {})) { const s = st.settings[k]; if (!s) return json(400, { error: `There is no size called ${k}.` }); if (typeof s.default === "number" && !Number.isFinite(+v)) return json(400, { error: `${k} has to be a number.` }); st.sizes[k] = String(v).slice(0, 500); }
        refresh(); return json(200, { ok: true });
      }
      if (u.pathname === "/api/note") {
        const text = String(b.text || "").trim().slice(0, 2000), at = (b.at || []).map(Number); if (!text || at.length !== 3 || !at.every(Number.isFinite)) return json(400, { error: "Click the part, then say what to change." });
        const n = readNotes(file); n.push({ id: `n${n.length + 1}`, part: String(b.part || ""), at: at.map((v) => Math.round(v * 100) / 100), text, on: new Date().toISOString() }); save(notesFile(file), n); console.log(`Note ${n.at(-1).id} on ${b.part} at ${n.at(-1).at.join(", ")}: ${text}`); return json(200, { ok: true });
      }
      if (u.pathname === "/api/finish") { if (st.busy || st.error) return json(400, { error: "Wait until the part is built." }); json(200, { ok: true }); return finish({ file, files: st.files, sizes: Object.fromEntries(Object.entries(st.settings).map(([k, v]) => [k, v.value])), notes: readNotes(file).filter((n) => !n.done) }); }
      json(404, {});
    } catch (e) { json(400, { error: e.message }); }
  });
  port = await new Promise((ok, no) => server.once("error", no).listen(+opts.port || 0, "127.0.0.1", () => ok(server.address().port)));
  const watch = setInterval(() => { try { if (!st.busy && fs.statSync(file).mtimeMs !== stamp) refresh(); } catch { /* being saved */ } }, 700);
  const ready = refresh();
  return { url: `http://127.0.0.1:${port}/`, answered, ready, state: st, close: () => { clearInterval(watch); server.close(); server.closeAllConnections?.(); } };
}

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["no-open", "load", "supported"] }), [one, two, three] = a._;
  if (one === "notes") { const n = readNotes(two).filter((x) => !x.done); return void console.log(n.length ? n.map((x) => `${x.id} · ${x.part} at x ${x.at[0]}, y ${x.at[1]}, z ${x.at[2]} mm: ${x.text}`).join("\n") : "Nothing is waiting."); }
  if (one === "done") { console.log(`✔ ${finishNote(two, three).text}`); return; }
  if (!one) throw new Error("Name the part: node part-studio.mjs bracket.py");
  const s = await serve(one, a); console.log(`Open this page: ${s.url}`);
  if (!a["no-open"]) { const [c, w] = process.platform === "darwin" ? ["open", [s.url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", s.url]] : ["xdg-open", [s.url]]; spawn(c, w, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); }
  let timer; const r = await Promise.race([s.answered, new Promise((ok) => (timer = setTimeout(() => ok(null), Math.min(600, +a.wait || 240) * 60e3)))]); clearTimeout(timer); await new Promise((ok) => setTimeout(ok, 150)); s.close();
  if (!r) { console.log("Nobody pressed the button. That isn't a yes: ask in the chat."); process.exitCode = 3; return; }
  console.log(JSON.stringify(r, null, 2)); console.log("The shape is right. This is not permission to print.");
});
