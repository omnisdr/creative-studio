#!/usr/bin/env node
// Screenshots of a built demo (phone 390 px and desktop 1440 px) plus a working check: the page loads with no script
// errors, nothing overflows sideways, every Book button opens the booking dialog, and the Omni-App switch still works.
// The design agent (lib/hub-design.mjs) looks at the shots before and after a visual change; the check gates the change.
// Free: local Chrome/Edge + playwright-core, like omni-demo-reel.mjs.
//
// Usage: node scripts/omni-demo-shots.mjs --site <demo>/site --out <dir> [--max-height 6000]
// Prints JSON: { ok, problems[], shots: { mobile, desktop }, overflow: { mobile, desktop } }. Exit 0 ok, 3 problems, 2 can't run.
import "./lib/help.mjs";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const out = (o, code) => { console.log(JSON.stringify(o)); process.exit(code); };
const SITE = arg("--site"), OUT = arg("--out"), MAXH = Number(arg("--max-height", "6000"));
if (!SITE || !OUT) out({ ok: false, problems: ["usage: --site <demo>/site --out <dir>"] }, 2);
const PUB = resolve(SITE, "public");
if (!existsSync(join(PUB, "index.html"))) out({ ok: false, problems: [`${PUB} has no index.html`] }, 2);

const HERE = dirname(fileURLToPath(import.meta.url));
const pw = (() => {
  for (const base of [process.cwd(), process.env.PLAYWRIGHT_DIR, resolve(HERE, "..")].filter(Boolean)) {
    try { return createRequire(join(base, "package.json"))("playwright-core"); } catch {}
  }
  return null;
})();
const chrome = [process.env.SCROLLCRAFT_CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean).find((p) => existsSync(p));
if (!pw || !chrome) out({ ok: false, cantRun: true, problems: [!pw ? "playwright-core isn't installed" : "no Chrome or Edge on this machine"] }, 2);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".txt": "text/plain" };
const server = createServer((req, res) => {
  const p = normalize(join(PUB, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  const f = p.startsWith(PUB) && existsSync(p) && statSync(p).isDirectory() ? join(p, "index.html") : p;
  if (!f.startsWith(PUB) || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(f).toLowerCase()] || "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
mkdirSync(OUT, { recursive: true });

const problems = [], shots = {}, overflow = {};
const browser = await pw.chromium.launch({ executablePath: chrome, headless: true });
try {
  for (const [name, vp] of [["mobile", { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }], ["desktop", { width: 1440, height: 900, deviceScaleFactor: 1 }]]) {
    const { width, height, ...rest } = vp;
    const ctx = await browser.newContext({ viewport: { width, height }, ...rest, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e.message || e).slice(0, 160)));
    // Outside requests (maps, fonts) are blocked so the check is quick and offline; the page must cope without them.
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await page.goto(url, { waitUntil: "load", timeout: 30000 });
    await page.waitForTimeout(400);
    const ov = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    overflow[name] = ov;
    if (ov > 2) problems.push(`${name}: the page is ${ov}px wider than the screen (sideways scroll)`);
    // Scroll the whole page first, the way a visitor would: scroll reveals and lazy pictures only appear in view, and a
    // full-page shot taken from the top would show those sections empty.
    await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelectorAll("img[loading=lazy]").forEach((i) => { i.loading = "eager"; });
      for (let y = 0; y < document.documentElement.scrollHeight; y += Math.round(innerHeight * 0.7)) { scrollTo(0, y); await wait(120); }
      scrollTo(0, document.documentElement.scrollHeight); await wait(250);
      await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000); }))));
      scrollTo(0, 0); await wait(300);
    });
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    shots[name] = join(OUT, `${name}.png`);
    await page.screenshot({ path: shots[name], fullPage: h <= MAXH, clip: h > MAXH ? { x: 0, y: 0, width, height: MAXH } : undefined });
    // Every visible Book button opens the booking dialog.
    const books = await page.$$("[data-book]");
    if (!books.length) problems.push("there's no Book button on the page");
    let tried = 0;
    for (const b of books) {
      if (!(await b.isVisible())) continue;
      tried++;
      await b.click({ timeout: 3000 }).catch(() => {});
      const open = await page.evaluate(() => !!document.querySelector("#bookDlg")?.open);
      if (!open) { problems.push(`${name}: a Book button ("${((await b.innerText().catch(() => "")) || "").trim().slice(0, 30)}") doesn't open booking`); break; }
      await page.evaluate(() => document.querySelector("#bookDlg")?.close());
    }
    if (books.length && !tried) problems.push(`${name}: no Book button is visible`);
    if (name === "desktop") {
      const sw = await page.$("#swOmni");
      if (sw) { await sw.click().catch(() => {}); if (await page.evaluate(() => document.querySelector("#omni")?.hidden !== false)) problems.push("the Omni-App switch doesn't open the app view"); }
    }
    for (const e of errs) problems.push(`${name}: script error: ${e}`);
    await ctx.close();
  }
} catch (e) {
  problems.push(`the check couldn't finish: ${String(e.message || e).slice(0, 200)}`);
} finally {
  await browser.close();
  server.close();
}
out({ ok: !problems.length, problems: [...new Set(problems)], shots, overflow }, problems.length ? 3 : 0);
