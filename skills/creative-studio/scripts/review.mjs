#!/usr/bin/env node
// A page the user opens to choose between sketches, or to point at a picture, film or web page and say what to change.
// Runs on this computer only, costs nothing, and needs nothing installed.
//
//   node review.mjs pick  <options.json | a.html b.png c.mp4> --ask "Which opening?" [--out creative/<job>/choice.json]
//   node review.mjs point <files…> [--log creative/<job>/comments.jsonl]
//   node review.mjs list  [--log …] [--all]                         what is still waiting, one line each
//   node review.mjs take|done <c1> [--note "what changed"] [--before a.png --after b.png] [--log …]
//
// pick and point wait until the user presses the button, print the answer, then stop: 0 = answered, 3 = nobody answered.
// options.json: { "ask", "options": [{ "file", "title", "why", "size": "1080x1920" }] }. In a web page, mark words the user may
// change with data-edit="headline". Nothing here can accept a change or pick for the user.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { comments, move, open, readLog, say, waiting } from "./lib/comments.mjs";

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "../templates/review");
const KINDS = { page: [".html", ".htm"], picture: [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif"], film: [".mp4", ".webm", ".mov", ".m4v"] };
const TYPES = { html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", gif: "image/gif", mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf" };
const kindOf = (f) => Object.keys(KINDS).find((k) => KINDS[k].includes(path.extname(f).toLowerCase()));
const nice = (f) => { const b = path.basename(f, path.extname(f)); return (b === "index" ? path.basename(path.dirname(path.resolve(f))) : b).replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()); };

export function options(args, ask) {
  let o = { ask, options: args.map((file) => ({ file })) };
  if (args.length === 1 && args[0].endsWith(".json")) {
    const dir = path.dirname(path.resolve(args[0])), j = JSON.parse(fs.readFileSync(args[0], "utf8"));
    o = { ask: ask || j.ask, options: (j.options || []).map((x) => ({ ...x, file: path.resolve(dir, x.file || "") })) };
  }
  return { ask: o.ask, items: items(o.options) };
}
function items(list) {
  return list.map((x, i) => {
    const file = path.resolve(x.file), kind = kindOf(file), size = /^(\d{2,5})x(\d{2,5})$/.exec(x.size || "");
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`There is no file at ${x.file}.`);
    if (!kind) throw new Error(`${path.basename(file)} isn't a picture, film or web page.`);
    return { n: i, file, kind, title: x.title || nice(file), why: x.why || "", ...(size ? { w: +size[1], h: +size[2] } : {}) };
  });
}

function send(req, res, file, inside) {
  const type = TYPES[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream", size = fs.statSync(file).size, head = { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (inside && type.startsWith("text/html")) {
    const html = fs.readFileSync(file, "utf8"), tag = `<script src="/__inside.js"></script>`;
    res.writeHead(200, head); return res.end(/<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${tag}</body>`) : html + tag);
  }
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (r && (r[1] || r[2])) { // films can't be scrubbed without this
    const from = r[1] ? +r[1] : Math.max(0, size - +r[2]), to = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
    if (from >= size || from > to) { res.writeHead(416, { "content-range": `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...head, "accept-ranges": "bytes", "content-range": `bytes ${from}-${to}/${size}`, "content-length": to - from + 1 }); return fs.createReadStream(file, { start: from, end: to }).pipe(res);
  }
  res.writeHead(200, { ...head, "accept-ranges": "bytes", "content-length": size }); fs.createReadStream(file).pipe(res);
}
const inDir = (dir, rel) => { const p = path.resolve(dir, "." + path.posix.normalize("/" + rel)); return p.startsWith(dir + path.sep) && !p.slice(dir.length).split(path.sep).some((s) => s.startsWith(".")) && fs.existsSync(p) && fs.statSync(p).isFile() && fs.realpathSync(p).startsWith(fs.realpathSync(dir) + path.sep) ? p : null; };   // a shortcut inside the folder can't lead out of it
const listen = (srv, port = 0) => new Promise((ok, no) => srv.once("error", no).listen(port, "127.0.0.1", () => ok(srv.address().port)));

/** Two addresses on purpose: the user's pages run on the second one, so a script inside a sketch can't press the buttons
 *  on the first. Every call has to come from this page itself. */
export async function serve({ mode, ask, items, log, port = 0 }) {
  let finish; const answered = new Promise((ok) => (finish = ok));
  const ours = (req, p) => req.headers.host === `127.0.0.1:${p}`;
  let main, side;
  const content = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, "http://x"), p = decodeURIComponent(u.pathname), m = /^\/(\d+)\/(.*)$/.exec(p);
      if (!ours(req, side)) { res.writeHead(403); return res.end(); }
      if (p === "/__inside.js") return send(req, res, path.join(UI, "inside.js"));
      let it = m && items[+m[1]], rel = m?.[2];
      if (!it) { it = items[+(/^http:\/\/127\.0\.0\.1:\d+\/(\d+)\//.exec(req.headers.referer || "") || [])[1]]; rel = p.slice(1); } // a site that asks for "/img/a.png" from its own root
      const f = it && inDir(path.dirname(it.file), rel); if (f) return send(req, res, f, true);
      res.writeHead(404); res.end("not found");
    } catch { res.writeHead(400); res.end(); }
  });
  side = await listen(content);
  const server = http.createServer(async (req, res) => {
    const json = (c, o) => { res.writeHead(c, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    try {
      const p = new URL(req.url, "http://x").pathname;
      if (!ours(req, main)) return json(403, { error: "This page only answers on this computer." });
      if (req.method === "GET") {
        if (p === "/api/state") return json(200, { mode, ask, side: `http://127.0.0.1:${side}`, items: items.map(({ file, ...i }) => ({ ...i, name: path.basename(file), src: `http://127.0.0.1:${side}/${i.n}/${encodeURIComponent(path.basename(file))}` })), comments: log ? shown(log) : [] });
        const shot = /^\/shot\/(c\d+)\/(before|after)$/.exec(p); if (shot) { const c = comments(readLog(log)).find((x) => x.id === shot[1]), f = c && (c.history.findLast((h) => h[shot[2]])?.[shot[2]] || c[shot[2]]), full = f && path.resolve(path.dirname(log), f); return full && kindOf(full) === "picture" && fs.existsSync(full) ? send(req, res, full) : json(404, {}); }
        const f = inDir(UI, p === "/" ? "index.html" : p); return f ? send(req, res, f) : json(404, {});
      }
      if (req.headers.origin !== `http://127.0.0.1:${main}`) return json(403, { error: "This page only answers itself." });
      let raw = ""; for await (const c of req) { raw += c; if (raw.length > 2e5) return json(413, { error: "That is too long." }); }
      const b = JSON.parse(raw || "{}");
      if (mode === "point" && p === "/api/comment") { const it = items[b.n]; if (!it) return json(400, { error: "Which picture is this about?" }); open(log, { ...b, item: path.basename(it.file) === "index.html" ? it.title : path.basename(it.file), file: path.relative(process.cwd(), it.file).split(path.sep).join("/") }, b.text); return json(200, { comments: shown(log) }); }
      if (mode === "point" && p === "/api/move" && ["accept", "reopen", "withdraw"].includes(b.do)) { move(log, b.id, b.do, { by: "person", note: b.note }); return json(200, { comments: shown(log) }); }
      if (mode === "point" && p === "/api/finish") { json(200, { ok: true }); return finish({ waiting: waiting(log) }); }
      if (mode === "pick" && p === "/api/finish") {
        const it = items[b.n]; if (!it && b.n !== null) return json(400, { error: "Choose one first." });
        json(200, { ok: true });
        return finish({ at: new Date().toISOString(), ask, chosen: it ? { title: it.title, file: it.file } : null, why: String(b.why || "").trim().slice(0, 2000), words: (it && b.words || []).slice(0, 60).map((w) => ({ what: String(w.what).slice(0, 200), was: String(w.was).slice(0, 1000), now: String(w.now).slice(0, 1000) })), others: items.filter((x) => x !== it).map((x) => x.title) });
      }
      json(404, { error: "not found" });
    } catch (e) { json(400, { error: e.message }); }
  });
  main = await listen(server, port);
  return { url: `http://127.0.0.1:${main}/`, answered, close: () => { for (const s of [server, content]) { s.close(); s.closeAllConnections?.(); } } };
}
const shown = (log) => comments(readLog(log)).filter((c) => c.status !== "withdrawn").map((c) => { const last = c.history.at(-1), pics = ["before", "after"].filter((k) => c[k] || c.history.some((h) => h[k])); return { ...c, note: last?.note || "", pics, line: undefined }; });
function show(url) {
  const [cmd, a] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try { spawn(cmd, a, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* the address is printed anyway */ }
}
async function wait(s, minutes) {
  let timer; const late = new Promise((ok) => (timer = setTimeout(() => ok(null), minutes * 60e3)));
  const r = await Promise.race([s.answered, late]); clearTimeout(timer); await new Promise((ok) => setTimeout(ok, 150)); s.close(); return r;
}

async function main(argv) {
  const a = readArgs(argv, { flags: ["no-open", "all", "json"] }), [cmd, ...rest] = a._, log = path.resolve(a.log && a.log !== true ? a.log : "comments.jsonl"), minutes = Math.min(600, Math.max(0.01, +a.wait || 120));
  if (cmd === "list") {
    const l = a.all ? comments(readLog(log)) : waiting(log);
    console.log(a.json ? JSON.stringify(l, null, 1) : l.length ? l.map(say).join("\n") : "Nothing is waiting."); return;
  }
  if (cmd === "take" || cmd === "done") { const c = move(log, rest[0], cmd, { by: "agent", note: a.note, before: a.before, after: a.after }); console.log(say(c)); return; }
  if (cmd !== "pick" && cmd !== "point") throw new Error("Use: pick, point, list, take or done.");
  if (!rest.length) throw new Error("Name the files to show.");
  let s;
  if (cmd === "pick") {
    const o = options(rest, a.ask); if (o.items.length < 2 || o.items.length > 4) throw new Error("Show two to four options.");
    s = await serve({ mode: "pick", ask: o.ask || "Which one do you like?", items: o.items, port: +a.port || 0 });
  } else s = await serve({ mode: "point", ask: a.ask || "Point at anything you'd change", items: items(rest.map((file) => ({ file }))), log, port: +a.port || 0 });
  console.log(`Open this page: ${s.url}`); if (!a["no-open"]) show(s.url);
  const r = await wait(s, minutes);
  if (!r) { console.log(`Nobody answered within ${minutes} minutes. Ask in the chat instead.`); process.exitCode = 3; return; }
  if (cmd === "point") { console.log(r.waiting.length ? `${r.waiting.length} to do:\n${r.waiting.map(say).join("\n")}` : "Nothing to change."); return; }
  const out = path.resolve(a.out && a.out !== true ? a.out : "choice.json"); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(r, null, 2) + "\n");
  console.log(r.chosen ? `Chosen: ${r.chosen.title}${r.why ? `. Why: ${r.why}` : ""}${r.words.map((w) => `\nNew words for ${w.what}: "${w.now}" (was "${w.was}")`).join("")}` : `None of these.${r.why ? ` ${r.why}` : ""}`);
  console.log(`Saved to ${out}`);
}
if (isMain(import.meta.url)) run(main);
