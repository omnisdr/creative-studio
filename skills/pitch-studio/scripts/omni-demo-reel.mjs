#!/usr/bin/env node
// Records a phone-size walkthrough of a scaffolded omni demo: hero → menu → a real booking through the dialog →
// the switch to Omni-App where the booking lands. Free: local Chrome + system ffmpeg, no API calls.
//
//   node scripts/omni-demo-reel.mjs --site creative/<slug>/site --out creative/<slug>/video/reel.mp4
//        [--music bed.mp3] [--endcard end.png] [--size 1080x1920] [--keep-frames]
//
// How: Chrome's DevTools screencast (Page.startScreencast) streams JPEG frames with timestamps; ffmpeg's concat
// demuxer turns them into a constant-30fps H.264 MP4 with each frame held for its real duration. This avoids
// Playwright's recordVideo, which needs Playwright's own ffmpeg build. Needs playwright-core (npm i playwright-core)
// and an installed Chrome or Edge, like ad-compose.mjs and craft-lint.mjs.
import "./lib/help.mjs";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes(n);
const die = (m, code = 1) => { console.error(m); process.exit(code); };
const site = arg("--site"), out = arg("--out");
if (!site || !out) die("usage: omni-demo-reel.mjs --site <site dir> --out <reel.mp4> [--music <mp3>] [--endcard <png>] [--size 1080x1920] [--keep-frames]", 2);
const PUB = resolve(site, "public");
if (!existsSync(join(PUB, "index.html"))) die(`${PUB} has no index.html; scaffold the demo first`, 2);
const [W, H] = arg("--size", "1080x1920").split("x").map(Number);
if (spawnSync("ffmpeg", ["-version"]).status !== 0) die("ffmpeg not found on PATH (macOS: brew install ffmpeg)");

const pw = (() => {
  for (const base of [process.cwd(), process.env.PLAYWRIGHT_DIR, resolve(dirname(fileURLToPath(import.meta.url)), "..")].filter(Boolean)) {
    try { return createRequire(join(base, "package.json"))("playwright-core"); } catch {}
  }
  return null;
})();
if (!pw) die("playwright-core not found. In the project folder run: npm i playwright-core");
const chrome = [process.env.SCROLLCRAFT_CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean).find((p) => existsSync(p));
if (!chrome) die("No installed Chrome/Edge found. Set SCROLLCRAFT_CHROME to its path.");

// ---- static server for site/public (the Worker's /api routes 404, so the page uses its free browser fallbacks)
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".txt": "text/plain" };
const server = createServer((req, res) => {
  const p = normalize(join(PUB, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  const f = p.startsWith(PUB) && existsSync(p) && statSync(p).isDirectory() ? join(p, "index.html") : p;
  if (!f.startsWith(PUB) || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(f).toLowerCase()] || "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

const frames = mkdtempSync(join(tmpdir(), "omni-reel-"));
const shots = [];
const browser = await pw.chromium.launch({ executablePath: chrome, headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle" });
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", async (f) => {
    const file = join(frames, `f${String(shots.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(f.data, "base64"));
    shots.push({ file, t: f.metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: 780, maxHeight: 1688, everyNthFrame: 1 });
  const wait = (ms) => page.waitForTimeout(ms);
  const scrollTo = (sel) => page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ behavior: "smooth", block: "start" }), sel);
  const tap = async (sel) => { const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await el.click(); };

  await wait(2200);                                         // hero holds
  await scrollTo("#menu"); await wait(1800);                // the real menu
  await scrollTo("body"); await wait(900);
  await tap("[data-book]"); await wait(700);                // booking dialog, step 1
  await tap("#bookDlg [data-cat]"); await wait(500);
  await tap("#bookDlg [data-svc]"); await wait(600);
  await tap("#bookNext"); await wait(700);                  // step 2: first open day, first time
  // The first open day that still has times (late at night, today's slots are all past).
  let bookedDay = null;
  const days = page.locator("#bookDlg [data-d]:not([disabled])");
  for (let i = 0, n = Math.min(await days.count(), 10); i < n && !bookedDay; i++) {
    await days.nth(i).scrollIntoViewIfNeeded(); await days.nth(i).click(); await wait(i ? 350 : 700);
    if (await page.locator("#bookDlg .times [data-t]").count()) bookedDay = await days.nth(i).getAttribute("data-d");
  }
  if (!bookedDay) throw new Error("no open day with free times in the next 10 days; check hours and closedDays in business.json");
  await tap("#bookDlg .times [data-t]"); await wait(600);
  await tap("#bookNext"); await wait(600);                  // step 3: details, typed like a person
  await page.locator("#fn").pressSequentially("Taylor Reed", { delay: 70 });
  await page.locator("#ph").pressSequentially("5550100199", { delay: 55 });
  await wait(400);
  await tap("#bookNext"); await wait(1100);                 // step 4: review
  await tap("#bookNext"); await wait(2200);                 // done: drawn check + toast
  await tap("#bookNext"); await wait(500);                  // close
  await tap("#swOmni"); await wait(1600);                   // owner's side: today's numbers
  await tap('#oNav [data-tab="cal"]'); await wait(700);    // then the calendar, stepped to the booked day
  const ahead = await page.evaluate((d) => { const n = new Date(); n.setHours(12, 0, 0, 0); return Math.round((new Date(d + "T12:00:00") - n) / 864e5); }, bookedDay);
  for (let i = 0; i < ahead; i++) { await tap('#oMain [data-day="1"]'); await wait(450); }
  await page.evaluate(() => (document.querySelector("#oMain .blk.fresh") || document.querySelector("#oMain .blk"))?.scrollIntoView({ behavior: "smooth", block: "center" }));
  await wait(2600);
  await cdp.send("Page.stopScreencast");
  await wait(200);
} finally { await browser.close(); server.close(); }
if (shots.length < 10) die(`only ${shots.length} frames captured; the walkthrough did not run (check the demo in a browser)`);

// ---- encode: hold each frame for its real duration, then fit the 9:16 canvas
const lines = ["ffconcat version 1.0"];
shots.forEach((s, i) => { lines.push(`file '${s.file.replace(/\\/g, "/")}'`); lines.push(`duration ${((shots[i + 1]?.t ?? s.t + 0.5) - s.t).toFixed(4)}`); });
lines.push(`file '${shots[shots.length - 1].file.replace(/\\/g, "/")}'`);
const list = join(frames, "list.txt"); writeFileSync(list, lines.join("\n"));
mkdirSync(dirname(resolve(out)), { recursive: true });
const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p`;
const body = join(frames, "body.mp4");
run(["-f", "concat", "-safe", "0", "-i", list, "-vf", fit, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-movflags", "+faststart", body]);
let video = body;
const endcard = arg("--endcard");
if (endcard) {
  const withEnd = join(frames, "with-end.mp4");
  run(["-i", body, "-loop", "1", "-t", "2.5", "-i", endcard, "-filter_complex", `[1:v]${fit}[e];[0:v][e]xfade=transition=fade:duration=0.5:offset=${(duration(body) - 0.5).toFixed(2)}[v]`, "-map", "[v]", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", withEnd]);
  video = withEnd;
}
const music = arg("--music"), len = duration(video);
if (music) run(["-i", video, "-i", music, "-filter_complex", `[1:a]atrim=0:${len.toFixed(2)},afade=t=in:d=0.4,afade=t=out:st=${Math.max(0, len - 1.2).toFixed(2)}:d=1.2,loudnorm=I=-14:TP=-1.5[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", resolve(out)]);
else run(["-i", video, "-c", "copy", "-movflags", "+faststart", resolve(out)]);
if (!flag("--keep-frames")) rmSync(frames, { recursive: true, force: true });
console.log(`reel written: ${resolve(out)} · ${duration(resolve(out)).toFixed(1)} s · ${W}x${H} · ${shots.length} frames${music ? " · music" : ""}${endcard ? " · end card" : ""}`);

function run(a) { const r = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...a], { encoding: "utf8" }); if (r.status !== 0) die("ffmpeg failed: " + r.stderr); }
function duration(f) { const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }); return Number(r.stdout.trim()) || 0; }
