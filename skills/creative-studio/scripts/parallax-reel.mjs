#!/usr/bin/env node
// parallax-reel: Pure-Node RGBA layer verifier, border cropper, and 60fps true-3D seamless-loop
// 2.5D parallax MP4 renderer (zero Python / OpenCV / numpy / sharp dependencies).
//
// Modes:
//   node parallax-reel.mjs --crop-border --in <img.png> --out <clean.png>
//   node parallax-reel.mjs --verify-only --layers-dir <dir> --out <qa-dir> [--clean-rgba]
//   node parallax-reel.mjs --config <scene_config.json>
//
// Exit codes: 0 ok, 1 usage/IO error, 2 blocking layer QA failure.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { openBrowser } from "./lib/browser.mjs";
import { cleanRgba, inspectAlpha, detectSolidBorder, compositeLayers } from "./lib/pixel-qa.mjs";
import { ffmpegBin as ffmpegPath, needFfmpeg } from "./lib/media.mjs";
import { isMain } from "./lib/args.mjs";

function parseArgs(argv) {
  const a = { cropBorder: false, verifyOnly: false, cleanRgba: false, in: "", out: "", layersDir: "", config: "" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => argv[++i];
    if (k === "--crop-border") a.cropBorder = true;
    else if (k === "--verify-only") a.verifyOnly = true;
    else if (k === "--clean-rgba") a.cleanRgba = true;
    else if (k === "--in") a.in = v();
    else if (k === "--out") a.out = v();
    else if (k === "--layers-dir") a.layersDir = v();
    else if (k === "--config") a.config = v();
    else if (k === "-h" || k === "--help") a.help = true;
    else throw new Error(`unknown argument: ${k}`);
  }
  return a;
}

function naturalKey(name) {
  const m = /(\d+)/.exec(path.basename(name, path.extname(name)));
  return [m ? Number(m[1]) : 999, name.toLowerCase()];
}

export function sortLayers(files) {
  return files.slice().sort((a, b) => {
    const ka = naturalKey(a), kb = naturalKey(b);
    return ka[0] !== kb[0] ? ka[0] - kb[0] : ka[1].localeCompare(kb[1]);
  });
}

export function verifyLayersDir(layersDir, outDir, { clean = false } = {}) {
  const dir = path.resolve(layersDir);
  const files = sortLayers(fs.readdirSync(dir).filter((f) => /\.png$/i.test(f)));
  if (files.length < 2) throw new Error(`Need at least 2 PNG layers in ${dir}, found ${files.length}`);
  fs.mkdirSync(path.resolve(outDir), { recursive: true });
  const report = [];
  const bufs = [];
  for (let i = 0; i < files.length; i++) {
    const fp = path.join(dir, files[i]);
    let buf = fs.readFileSync(fp);
    let cleanedSpecks = 0;
    if (clean && i > 0) {
      const c = cleanRgba(buf);
      buf = c.buffer;
      cleanedSpecks = c.removedSpecks;
      fs.writeFileSync(fp, buf);
    }
    const info = inspectAlpha(buf);
    const warn = i > 0 && (!info.hasAlpha || info.transparentPct < 1.0)
      ? "Non-transparent foreground/midground layer; re-extract with true RGBA transparency."
      : null;
    report.push({ file: files[i], ...info, cleanedSpecks, warning: warn });
    bufs.push(buf);
  }
  const comp = compositeLayers(bufs);
  const recompPath = path.join(path.resolve(outDir), "recomposited.png");
  const sheetPath = path.join(path.resolve(outDir), "qa_layers_composite.png");
  fs.writeFileSync(recompPath, comp.recomposited);
  fs.writeFileSync(sheetPath, comp.sheet);
  const ok = report.every((r) => !r.warning);
  return { ok, layers: report, recomposited: recompPath, qaSheet: sheetPath };
}

function buildRendererHtml(cfg, layerDataUrls) {
  const safeCfg = JSON.stringify(cfg);
  const safeUrls = JSON.stringify(layerDataUrls);
  return `<!doctype html><html><body style="margin:0;overflow:hidden;background:#000">
<canvas id="c" width="${cfg.width}" height="${cfg.height}"></canvas>
<script>
const CFG = ${safeCfg};
const URLS = ${safeUrls};
const W = CFG.width, H = CFG.height, F = CFG.focal_length || 1400, BASE_ZOOM = CFG.base_zoom || 1.13;
const cam = Object.assign({ amp_x: 44, amp_y: 14, dolly_z: 68, yaw_deg: -1.55, pitch_deg: 0.55 }, CFG.camera || {});
const fx = Object.assign({ type: "none", count: 32, seed: 42 }, CFG.fx || {});
const c = document.getElementById("c"), ctx = c.getContext("2d", { willReadFrequently: true });
let imgs = [], particles = [];
function mulberry32(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function initParticles(){
  const rng = mulberry32(fx.seed || 42);
  particles = [];
  if (fx.type === "none") return;
  for (let i = 0; i < (fx.count || 30); i++) {
    const depth = 0.45 + rng() * 1.15;
    particles.push({ x0: rng()*W, y0: rng()*H, depth, speedY: fx.type === "stars" ? 0 : (fx.type === "rain" ? (3+Math.floor(rng()*4))*H*0.45 : (1+Math.floor(rng()*2))*H*0.11), len: (22+rng()*34)*depth, sway: 12+rng()*20, phase: rng()*Math.PI*2, r: 1.8+rng()*3, bright: 0.45+rng()*0.5, twFreq: 1+Math.floor(rng()*3), alt: rng()>0.5 });
  }
}
window.ready = Promise.all(URLS.map(u => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; }))).then(arr => { imgs = arr; initParticles(); return true; });
window.renderFrame = function(idx, nFrames) {
  const t = idx / nFrames, th = 2 * Math.PI * t;
  const cx = W * 0.5, cy = H * 0.5;
  const camX = cam.amp_x * Math.sin(th), camY = cam.amp_y * Math.sin(2 * th), camZ = cam.dolly_z * (1 - Math.cos(th));
  const yaw = (cam.yaw_deg * Math.sin(th)) * Math.PI / 180, pitch = (cam.pitch_deg * Math.sin(2 * th)) * Math.PI / 180;
  ctx.globalAlpha = 1; ctx.filter = "none"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < imgs.length; i++) {
    const meta = CFG.layers[i], z = Number(meta.z || 1000), m = meta.motion || {};
    const ph = Number(m.phase || 0);
    const bx = Number(m.bob_x || 0) * Math.cos(Number(m.bob_x_freq || 1) * th + ph);
    const by = Number(m.bob_y || 0) * Math.sin(Number(m.bob_y_freq || 2) * th + ph);
    const rot = (Number(m.rot_deg || 0) * Math.sin(Number(m.rot_freq || 1) * th + ph)) * Math.PI / 180;
    const ap = Number(m.alpha_pulse || 0);
    const alpha = (1 - ap) + ap * (0.5 + 0.5 * Math.sin(Number(m.pulse_freq || 3) * th));
    const zc = Math.max(z - camZ, 50);
    const scale = BASE_ZOOM * (z / zc);
    const shiftX = (-camX + Math.sin(yaw) * z) * (F * BASE_ZOOM / zc) / (z / F) + bx;
    const shiftY = (-camY - Math.sin(pitch) * z) * (F * BASE_ZOOM / zc) / (z / F) + by;
    const rp = m.rot_pivot || [0.5, 0.5];
    const px = W * rp[0], py = H * rp[1];
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    if (meta.blur_sigma > 0) ctx.filter = "blur(" + meta.blur_sigma + "px)";
    ctx.translate(cx + shiftX, cy + shiftY);
    ctx.scale(scale, scale);
    ctx.translate(px - cx, py - cy);
    ctx.rotate(rot);
    ctx.drawImage(imgs[i], -px, -py, W, H);
    ctx.restore();
  }
  if (fx.type !== "none" && particles.length) {
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (const p of particles) {
      if (fx.type === "rain") {
        const sy = ((p.y0 + p.speedY * t - camY * p.depth) % H + H) % H;
        const sx = ((p.x0 + sy * -0.14 - camX * p.depth) % W + W) % W;
        ctx.strokeStyle = "rgba(184,214,245," + (p.bright * 0.6) + ")";
        ctx.lineWidth = p.depth < 1.15 ? 1 : 2;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - p.len * 0.14, sy + p.len); ctx.stroke();
      } else {
        const sx = ((p.x0 + p.sway * Math.sin(th + p.phase) - camX * p.depth) % W + W) % W;
        const sy = ((p.y0 - p.speedY * t - camY * p.depth) % H + H) % H;
        const tw = 0.4 + 0.6 * Math.sin(p.twFreq * th + p.phase);
        const v = p.bright * tw * 0.72;
        ctx.fillStyle = fx.type === "embers" ? "rgba(255,188,86,"+v+")" : (p.alt ? "rgba(115,217,255,"+v+")" : "rgba(255,235,132,"+v+")");
        ctx.beginPath(); ctx.arc(sx, sy, p.r, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  const vig = Number(CFG.vignette ?? 0.16);
  if (vig > 0) {
    const g = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0," + vig + ")");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // As text: handing millions of numbers over one by one took 16 s a frame.
  const d = ctx.getImageData(0, 0, W, H).data; let s = ""; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode.apply(null, d.subarray(i, i + 32768));
  return btoa(s);
};
</script></body></html>`;
}

export async function renderFromConfig(configPath) {
  const cfgFile = path.resolve(configPath);
  const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
  const taskDir = path.dirname(cfgFile);
  const layersDir = path.join(taskDir, "layers");
  const outDir = path.join(taskDir, "output");
  const qaDir = path.join(taskDir, "qa");
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(qaDir, { recursive: true });

  const W = Number(cfg.width || 1080), H = Number(cfg.height || 1920);
  const FPS = Number(cfg.fps || 30), DUR = Number(cfg.duration || 6.0);
  const N = Math.max(1, Math.round(FPS * DUR));
  const outMp4 = path.join(outDir, cfg.output_name || "parallax_25d.mp4");

  const urls = cfg.layers.map((item) => {
    const p = path.isAbsolute(item.file) ? item.file : path.join(layersDir, item.file);
    return `data:image/png;base64,${fs.readFileSync(p).toString("base64")}`;
  });

  needFfmpeg();
  const browser = await openBrowser();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.setContent(buildRendererHtml({ ...cfg, width: W, height: H }, urls), { waitUntil: "load" });
  await page.evaluate(() => window.ready);

  const ff = ffmpegPath();
  const proc = spawn(ff, [
    "-y", "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgba",
    "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-",
    "-c:v", "libx264", "-preset", String(cfg.preset || "medium"), "-crf", String(cfg.crf || 18),
    "-pix_fmt", "yuv420p", "-movflags", "+faststart", outMp4,
  ], { stdio: ["pipe", "ignore", "pipe"] });
  let err = "";
  proc.stderr.on("data", (d) => { err += d.toString(); });

  const qaStops = new Set([0, Math.floor(N * 0.25), Math.floor(N * 0.5), Math.floor(N * 0.75)]);
  const qaPngs = [];
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const rawArr = await page.evaluate(([idx, total]) => window.renderFrame(idx, total), [i, N]);
    const buf = Buffer.from(rawArr, "base64"); if (i && i % (FPS * 2) === 0) console.error(`  ${Math.round((i / N) * 100)}%`);
    if (!proc.stdin.write(buf)) await new Promise((r) => proc.stdin.once("drain", r));
    if (qaStops.has(i)) qaPngs.push(await page.screenshot({ type: "png" }));
  }
  proc.stdin.end();
  const code = await new Promise((r) => proc.on("close", r));
  await browser.close();
  if (code !== 0) throw new Error(`ffmpeg failed (${code}): ${err.slice(-400)}`);

  const qaSheet = path.join(qaDir, "qa_video_keyframes.png");
  if (qaPngs.length) fs.writeFileSync(qaSheet, compositeLayers(qaPngs).sheet);
  const elapsedSec = +((Date.now() - t0) / 1000).toFixed(2);
  return { ok: true, outputMp4: outMp4, frames: N, fps: FPS, elapsedSec, qaKeyframes: qaSheet };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Usage:\n  parallax-reel.mjs --crop-border --in <img.png> --out <clean.png>\n  parallax-reel.mjs --verify-only --layers-dir <dir> --out <qa-dir> [--clean-rgba]\n  parallax-reel.mjs --config <scene_config.json>");
    return;
  }
  if (args.cropBorder) {
    const res = detectSolidBorder(fs.readFileSync(path.resolve(args.in)));
    if (args.out) fs.writeFileSync(path.resolve(args.out), res.buffer);
    console.log(JSON.stringify({ cropped: res.cropped, width: res.width, height: res.height, aspectRatio: res.aspectRatio, out: args.out || null }, null, 2));
    return;
  }
  if (args.verifyOnly) {
    const res = verifyLayersDir(args.layersDir, args.out, { clean: args.cleanRgba });
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 2);
  }
  if (args.config) {
    const res = await renderFromConfig(args.config);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  throw new Error("Specify --crop-border, --verify-only, or --config");
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
