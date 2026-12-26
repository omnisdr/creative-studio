#!/usr/bin/env node
// Step any HTML compositor exposing window.initComp(timeline) + window.renderAt(t) via playwright-core.
// Optionally builds a midpoint contact sheet (--midpoints --contact-sheet contact.jpg) or encodes MP4
// (--encode out.mp4 --audio mix.wav) using aac_mf on Windows to prevent native AAC clipping overshoot.
//
//   node remake-render.mjs --comp build/comp.html --timeline build/timeline.json --out build/frames [options]

import "./lib/help.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { openBrowser } from "./lib/browser.mjs";
import { ffmpegBin as ffmpegPath, needFfmpeg } from "./lib/media.mjs";
import { isMain } from "./lib/args.mjs";

const MIME = {
  ".html": "text/html",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".css": "text/css",
  ".js": "application/javascript",
};

export function audioCodecArgs(platform = process.platform) {
  // Windows native ffmpeg aac overshot -2.6 dBFS mixes to +3.9 dBFS; aac_mf held -1.9 dBFS (2026-12-09).
  return platform === "win32" ? ["-c:a", "aac_mf", "-b:a", "192k"] : ["-c:a", "aac", "-b:a", "192k"];
}

export function computeFrameTimes(timeline, opts = {}) {
  if (opts.only && opts.only.length) return opts.only;
  if (opts.midpoints) {
    return (timeline.shots || []).map((s) => +(((s.a + s.b) / 2)).toFixed(3));
  }
  const fps = timeline.fps || 30;
  const count = Math.round((timeline.end || 0) * fps);
  return Array.from({ length: count }, (_, k) => k / fps);
}

async function main(argv) {
  const get = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  const has = (n) => argv.includes(`--${n}`);

  const compFile = get("comp");
  const timelineFile = get("timeline");
  const outDir = get("out");
  if (!compFile || !timelineFile || !outDir) {
    console.error("Usage: node remake-render.mjs --comp comp.html --timeline timeline.json --out build/frames [--root <dir>] [--width 1080] [--height 1920] [--quality 92] [--only t1,t2 | --midpoints] [--contact-sheet contact.jpg] [--encode out.mp4 --audio mix.wav]");
    process.exit(1);
  }

  const absComp = path.resolve(compFile);
  const absTimeline = path.resolve(timelineFile);
  const absOut = path.resolve(outDir);
  const root = path.resolve(get("root", path.dirname(path.dirname(absComp))));
  const width = +get("width", "1080");
  const height = +get("height", "1920");
  const quality = +get("quality", "92");
  const only = get("only") ? get("only").split(",").map(Number) : null;
  const midpoints = has("midpoints");
  const contactSheet = get("contact-sheet");
  const encodeOut = get("encode");
  const audioIn = get("audio");
  if (contactSheet || encodeOut) needFfmpeg();

  const timeline = JSON.parse(fs.readFileSync(absTimeline, "utf8"));
  const times = computeFrameTimes(timeline, { only, midpoints });
  const fps = timeline.fps || 30;

  const srv = http.createServer((req, res) => {
    const f = path.resolve(root, "." + decodeURIComponent((req.url || "/").split("?")[0]));
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { "content-type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });

  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const rel = path.relative(root, absComp).split(path.sep).join("/");

  const browser = await openBrowser({ from: [root] }).catch((e) => { srv.close(); throw e; });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const missing = [];
  const pageErrors = [];
  page.on("response", (r) => { if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`); });
  page.on("pageerror", (e) => pageErrors.push(e.message));

  await page.goto(`http://127.0.0.1:${port}/${rel}`, { waitUntil: "networkidle" });
  const initInfo = await page.evaluate((d) => (window.initComp ? window.initComp(d) : { ok: true }), timeline);

  fs.mkdirSync(absOut, { recursive: true });
  const savedFiles = [];
  const t0 = Date.now();
  for (let k = 0; k < times.length; k++) {
    await page.evaluate((t) => window.renderAt(t), times[k]);
    const name = (only || midpoints)
      ? `s${String(k).padStart(3, "0")}-t${times[k].toFixed(2)}.jpg`
      : `${String(k).padStart(5, "0")}.jpg`;
    const dst = path.join(absOut, name);
    await page.screenshot({ path: dst, type: "jpeg", quality });
    savedFiles.push(dst);
  }

  await browser.close();
  srv.close();

  const ff = ffmpegPath();
  if (contactSheet && savedFiles.length) {
    const cols = Math.min(8, Math.ceil(Math.sqrt(savedFiles.length * 1.6)));
    const rows = Math.ceil(savedFiles.length / cols);
    const args = ["-y", "-loglevel", "error"];
    for (const f of savedFiles) args.push("-i", f);
    const scales = savedFiles.map((_, i) => `[${i}:v]scale=240:-1[s${i}]`).join(";");
    const inputs = savedFiles.map((_, i) => `[s${i}]`).join("");
    args.push("-filter_complex", `${scales};${inputs}xstack=inputs=${savedFiles.length}:grid=${cols}x${rows}:fill=black[o]`, "-map", "[o]", "-frames:v", "1", path.resolve(contactSheet));
    const r = spawnSync(ff, args, { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`contact sheet failed: ${r.stderr}`);
  }

  if (encodeOut && !only && !midpoints) {
    const absMp4 = path.resolve(encodeOut);
    fs.mkdirSync(path.dirname(absMp4), { recursive: true });
    const args = ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", path.join(absOut, "%05d.jpg")];
    if (audioIn) args.push("-i", path.resolve(audioIn));
    args.push("-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart");
    if (audioIn) args.push(...audioCodecArgs(), "-shortest");
    args.push(absMp4);
    const r = spawnSync(ff, args, { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`ffmpeg encode failed: ${r.stderr}`);
  }

  console.log(JSON.stringify({
    ok: true,
    frames: savedFiles.length,
    tookSecs: +((Date.now() - t0) / 1000).toFixed(1),
    outDir: absOut,
    contactSheet: contactSheet ? path.resolve(contactSheet) : undefined,
    encoded: encodeOut ? path.resolve(encodeOut) : undefined,
    initInfo,
    missing: missing.length ? missing : undefined,
    pageErrors: pageErrors.length ? pageErrors : undefined,
  }));
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error("✖", e.message); process.exit(1); });
}
