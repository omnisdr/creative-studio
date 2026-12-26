#!/usr/bin/env node
// craft-lint: finds the faults people notice on a page, and says how to fix each one. Free.
//
//   node craft-lint.mjs <file-or-folder | http://…> [--render] [--brand BRAND.md] [--query "theme=dark"] [--out <qa folder>] [--json]
//
// Without --render it reads the code only. --render opens the page in a browser at computer and phone size and also checks
// contrast by pixel, covered or cut-off words, things that never appear, a page that jumps on hover, small tap targets, and,
// with a brand file, colours, fonts and corners that aren't the brand's. BRAND.md is found by itself in the folders above.
//
// To allow something on purpose, put it in .craft-lint-ignore.json beside the page. Every entry says why and who agreed:
//   { "waivers": [{ "rule": "slop-em-dash-ui", "files": ["quotes.html"], "value": "a customer's words", "reason": "Quoted as said", "by": "Dana" }] }
// The older ignoreRules / ignoreFiles / ignoreValues lists still work, and are reported because they give no reason.
//
// Exit codes: 0 clean (or warnings only), 1 could not run, 2 something to fix.

import fs from "node:fs";
import path from "node:path";
import { openBrowser } from "./lib/browser.mjs";
import { pathToFileURL } from "node:url";
import { brandRules, lintBrand, lintPage } from "./lib/page-lint.mjs";
import { checkPixelContrast } from "./lib/pixel-qa.mjs";
import { isMain } from "./lib/args.mjs";

const STATIC_RULES = [
  { id: "slop-eyebrow", sev: "error", msg: "Eyebrow/kicker class or micro-label before heading", fix: "Delete the small label. If it carries meaning, put it in the heading.", re: /class\s*=\s*["'][^"']*\b(?:eyebrow|kicker|section-tag)\b[^"']*["']/i },
  { id: "slop-transition-all", sev: "error", msg: "transition: all animates layout accidentally; list explicit properties", fix: "Name what changes: transition: transform .2s, opacity .2s.", re: /transition(?:-property)?\s*:\s*[^;]*\ball\b/i },
  { id: "slop-nested-card", sev: "error", msg: "Nested card inside card", fix: "Drop the inner card's border and background; use space or one line to separate.", re: /class\s*=\s*["'][^"']*\bcard\b[^"']*["'][^>]*>[\s\S]{0,400}class\s*=\s*["'][^"']*\bcard\b/i },
  { id: "slop-em-dash-ui", sev: "warn", msg: "Em-dash in rendered UI heading/button/label copy", fix: "Use a full stop, a comma or a colon.", re: /<(?:h[1-6]|button|label)\b[^>]*>[^<]*(?:—|&mdash;)[^<]*<\/(?:h[1-6]|button|label)>/i },
  { id: "bug-oklch-neutral-mix", sev: "error", msg: "Chromium 565837690: color-mix(in oklch, ...) with neutral causes pink tint; use in oklab", fix: "Change in oklch to in oklab.", re: /color-mix\(\s*in\s+oklch\b[^)]*(?:white|black|transparent|#(?:fff|000)\b|gray|grey)/i },
  { id: "bug-scrollbar-transition", sev: "error", msg: "WebKit 311752: never transition or animate scrollbar-color", fix: "Take scrollbar-color out of the transition.", re: /transition(?:-property)?\s*:[^;]*\bscrollbar-color\b/i },
  { id: "bug-reduced-motion-001ms", sev: "error", msg: "Global 0.01ms reduced-motion reset causes jarring pops and breaks animationend", fix: "Inside prefers-reduced-motion: reduce, turn movement into a short fade, rule by rule.", re: /prefers-reduced-motion\s*:\s*reduce[\s\S]{0,220}0\.01ms/i },
  { id: "bug-root-overflow-hidden", sev: "error", msg: "overflow-x: hidden on html/body breaks position: sticky; use overflow-x: clip", fix: "Use overflow-x: clip.", re: /(?:html|body)[^{]{0,20}\{[^}]*overflow(?:-x)?\s*:\s*hidden\b/i },
  { id: "bug-text-wrap-star", sev: "error", msg: "text-wrap: balance/pretty on * hurts layout performance", fix: "Put balance on h1, h2, h3 and pretty on p.", re: /\*\s*\{[^}]*text-wrap\s*:\s*(?:balance|pretty)/i },
  { id: "bug-shorthand-resets-timeline", sev: "error", msg: "animation shorthand after animation-timeline resets the timeline", fix: "Write animation first, then animation-timeline.", re: /animation-timeline\s*:[^;]+;[\s\S]{0,120}\banimation\s*:/i },
  { id: "bug-shorthand-resets-discrete", sev: "error", msg: "transition shorthand after transition-behavior: allow-discrete resets it", fix: "Write transition first, then transition-behavior.", re: /transition-behavior\s*:\s*allow-discrete\s*;[\s\S]{0,120}\btransition\s*:/i },
  { id: "perf-lcp-lazy", sev: "error", msg: "Hero/LCP image must not use loading=\"lazy\"", fix: "Remove loading=\"lazy\" and add fetchpriority=\"high\".", re: /<img\b[^>]*(?:hero|lcp|fetchpriority\s*=\s*["']high["'])[^>]*loading\s*=\s*["']lazy["']|<img\b[^>]*loading\s*=\s*["']lazy["'][^>]*(?:hero|lcp|fetchpriority\s*=\s*["']high["'])/i },
  { id: "perf-img-no-dims", sev: "warn", msg: "<img> missing explicit width/height attributes (CLS risk)", fix: "Add width and height with the picture's real size.", re: /<img\b(?![^>]*\bwidth\s*=)(?![^>]*\bheight\s*=)[^>]*>/i },
  { id: "perf-100vh-no-dvh", sev: "warn", msg: "100vh used without 100dvh mobile viewport override", fix: "Add a second line under it: height: 100dvh.", re: /100vh\b/i, dropWhen: (txt) => /100dvh\b/i.test(txt) },
];

function globToRe(glob) {
  return new RegExp("^" + glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*").replace(/\?/g, ".") + "$", "i");
}

/** Every allowed exception, old lists and new. Each knows whether it was ever needed. */
export function loadWaivers(target) {
  const isUrl = /^https?:/i.test(target), dirs = [...(isUrl ? [] : [fs.statSync(target).isDirectory() ? target : path.dirname(target)]), process.cwd()];
  const file = dirs.map((d) => path.join(d, ".craft-lint-ignore.json")).find((f) => fs.existsSync(f)); if (!file) return { list: [], notes: [] };
  let j; try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return { list: [], notes: [note("waiver-unreadable", "error", `.craft-lint-ignore.json can't be read (${e.message.slice(0, 80)}), so nothing is allowed`, "Fix the JSON.")] }; }
  const list = [
    ...(j.waivers || []).map((w) => ({ ...w })), ...(j.ignoreRules || []).map((rule) => ({ rule, old: true })), ...(j.ignoreFiles || []).map((f) => ({ rule: "*", files: [f], old: true })),
    ...(j.ignoreValues || []).filter((v) => v && !(String(v.value).trim() === "*" && !v.files?.length)).map((v) => ({ ...v, old: true })),
  ], real = (v) => String(v || "").trim().length > 1;
  const notes = [], good = list.filter((w) => {
    if (w.old) { notes.push(note("waiver-no-reason", "warn", `${w.rule === "*" ? w.files.join(", ") : w.rule} is allowed without saying why`, 'Move it to "waivers" with a reason and a name.')); return true; }
    if (!w.rule || !real(w.reason) || !real(w.by)) { notes.push(note("waiver-no-reason", "error", `The exception for ${w.rule || "(no rule)"} doesn't count: it needs a rule, a reason and who agreed`, 'Add "reason" and "by".')); return false; }
    if (w.rule === "*" && !w.files?.length) { notes.push(note("waiver-too-wide", "error", "An exception for every rule has to name its files", 'Add "files".')); return false; }
    return true;
  });
  return { list: good, notes };
}
const note = (rule, severity, message, fix) => ({ rule, severity, file: ".craft-lint-ignore.json", message, fix });
export function allow(waivers, f) {
  const w = waivers.list.find((w) => {
    if (w.rule !== "*" && String(w.rule).trim().toLowerCase() !== f.rule) return false;
    if (w.files?.length && !w.files.some((g) => globToRe(String(g)).test(f.file) || globToRe(String(g)).test(path.posix.basename(f.file)))) return false;
    const v = String(w.value ?? "*").trim(); return v === "*" || `${f.match || ""} ${f.message}`.toLowerCase().includes(v.toLowerCase());
  });
  if (w) w.used = true; return !!w;
}
/** The nearest BRAND.md above a page, stopping at the project's own edge. */
export function findBrand(from) {
  for (let d = path.resolve(from), n = 0; n < 6; n++) { const f = path.join(d, "BRAND.md"); if (fs.existsSync(f)) return f; if (fs.existsSync(path.join(d, ".git")) || path.dirname(d) === d) return null; d = path.dirname(d); }
  return null;
}

export function lintStatic(targetPath, given) {
  const abs = path.resolve(targetPath);
  const waivers = given || loadWaivers(abs);

  const files = [];
  const collect = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name.startsWith(".")) continue;
        collect(path.join(p, e.name));
      }
    } else if (/\.(html?|css|jsx|tsx|vue|svelte)$/i.test(p)) files.push(p);
  };
  collect(abs);

  const findings = [];
  for (const f of files) {
    const rel = path.relative(fs.statSync(abs).isDirectory() ? abs : path.dirname(abs), f).replace(/\\/g, "/");
    const txt = fs.readFileSync(f, "utf8");
    for (const rule of STATIC_RULES) {
      if (rule.dropWhen && rule.dropWhen(txt)) continue;
      const m = rule.re.exec(txt);
      if (!m) continue;
      const snippet = m[0].replace(/\s+/g, " ").trim().slice(0, 100);
      const found = { rule: rule.id, severity: rule.sev, file: rel, message: rule.msg, fix: rule.fix, match: snippet };
      if (!allow(waivers, found)) findings.push(found);
    }
  }
  return { filesScanned: files.length, findings };
}

export async function lintRender(htmlFile, { outDir = null, maxLumaStd = 0.20, brand = null } = {}) {
  const browser = await openBrowser();
  const findings = [];
  // Local files may carry a query for variants (page.html?theme=dark&brand=acme).
  const [filePart, query = ""] = htmlFile.split(/\?(.*)/s);
  const url = /^https?:\/\//i.test(htmlFile) ? htmlFile : pathToFileURL(path.resolve(filePart)).href + (query ? `?${query}` : "");
  try {
    for (const vp of [{ name: "desktop", width: 1440, height: 900, auditPx: true }, { name: "mobile", width: 390, height: 844, auditPx: false }]) {
      const phone = vp.name === "mobile", page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, hasTouch: phone, isMobile: phone });
      await page.goto(url, { waitUntil: "load" });
      // Settle before measuring: web fonts, then finite entrance animations (capped at 3s).
      await page.evaluate(() => Promise.race([
        document.fonts.ready.then(() => Promise.all(document.getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && a.timeline === document.timeline)
          .map((a) => a.finished.catch(() => {})))),
        new Promise((r) => setTimeout(r, 3000)),
      ]));
      const dom = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
        const far = overflow && [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).at(-1), wide = far ? `${far.tagName.toLowerCase()}${far.id ? "#" + far.id : far.classList[0] ? "." + far.classList[0] : ""}` : "";
        const brokenImgs = [...document.querySelectorAll("img")].filter((im) => im.offsetWidth > 0 && im.naturalWidth === 0).length;
        const c = document.createElement("canvas"); c.width = 1; c.height = 1;
        const ctx = c.getContext("2d");
        const toRgb = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
        const boxes = [];
        // Measure the glyphs, not the widget: the sample box is the union of the element's own text runs (text
        // nodes drawn in the element's colour), so icons, badges and differently-coloured sub-labels inside a
        // link or button never count as its background.
        const glyphRect = (el, color) => {
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, text = "";
          for (let n = w.nextNode(); n; n = w.nextNode()) {
            if (!n.data.trim() || getComputedStyle(n.parentElement).color !== color) continue;
            const rg = document.createRange(); rg.selectNodeContents(n);
            for (const q of rg.getClientRects()) { if (q.width < 1) continue; x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); }
            text += n.data;
          }
          if (!(x1 > x0)) return null;
          // Up to 8x6px of ground around the ink for the sampler, clipped to the element's own box.
          const b = el.getBoundingClientRect();
          const L = Math.max(b.left, x0 - 8), T = Math.max(b.top, y0 - 6), R = Math.min(b.right, x1 + 8), B = Math.min(b.bottom, y1 + 6);
          return { x: Math.min(L, x0), y: Math.min(T, y0), width: Math.max(R, x1) - Math.min(L, x0), height: Math.max(B, y1) - Math.min(T, y0), text };
        };
        for (const el of document.querySelectorAll("h1,h2,h3,p,a,button")) {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight || !el.textContent.trim()) continue;
          const cs = getComputedStyle(el);
          if (parseFloat(cs.opacity) < 0.05 || cs.visibility === "hidden") continue;
          if (el.checkVisibility && !el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) continue; // e.g. inside a closed <details>
          const g = glyphRect(el, cs.color);
          if (!g || g.width < 4 || g.height < 4) continue;
          if (g.y < 0 || g.x < 0 || g.y + g.height > window.innerHeight || g.x + g.width > window.innerWidth) continue; // cut by the viewport edge
          const [R, G, B, A] = toRgb(cs.color);
          boxes.push({ label: `${el.tagName.toLowerCase()} "${g.text.trim().replace(/\s+/g, " ").slice(0, 28)}"`, x: g.x, y: g.y, width: g.width, height: g.height, fg: [R, G, B], fgAlpha: A, fontSize: parseFloat(cs.fontSize), fontWeight: parseInt(cs.fontWeight, 10) || 400 });
        }
        return { overflow, wide, brokenImgs, boxes: boxes.slice(0, 60) };
      });
      if (dom.overflow) findings.push({ rule: "dom-horizontal-overflow", severity: "error", file: vp.name, message: `The page scrolls sideways at ${vp.width}x${vp.height}${dom.wide ? `: ${dom.wide} sticks out` : ""}`, fix: "Let that part shrink or wrap (min-width: 0, max-width: 100%), and give wide tables their own overflow-x: auto." });
      if (dom.brokenImgs > 0) findings.push({ rule: "dom-broken-img", severity: "error", file: vp.name, message: `${dom.brokenImgs} picture(s) didn't load`, fix: "Check the file name and folder." });
      const png = await page.screenshot({ type: "png" });
      if (outDir) { fs.mkdirSync(path.resolve(outDir), { recursive: true }); fs.writeFileSync(path.join(path.resolve(outDir), `${vp.name}.png`), png); }
      if (vp.auditPx && dom.boxes.length) {
        const px = checkPixelContrast(png, dom.boxes, { maxLumaStd });
        for (const res of px.results) {
          if (!res.ok) findings.push({ rule: "pixel-wcag-contrast", severity: "error", file: vp.name, message: `${res.label}: ${res.failures.join("; ")}`, fix: "Darken or lighten the words, or put a solid or shaded ground behind them." });
        }
      }
      findings.push(...(await lintPage(page, { file: vp.name, phone })));
      if (outDir) await page.screenshot({ path: path.join(path.resolve(outDir), `${vp.name}-full.png`), fullPage: true });
      if (brand && !phone) findings.push(...(await lintBrand(page, brand, vp.name)));
      await page.close();
    }
  } finally { await browser.close(); }
  return findings;
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.includes("-h") || argv.includes("--help")) {
    console.log("Usage: craft-lint.mjs <file-or-dir|http(s)-url> [--render] [--brand BRAND.md] [--query 'theme=dark'] [--out <qa-dir>] [--max-luma-std 0.20] [--json]\n" +
      "  A URL is only drawn, so serve built sites (Next.js out/) and give the address; lint the source folder for the code checks.");
    process.exit(0);
  }
  const target = argv[0];
  const render = argv.includes("--render");
  const jsonOut = argv.includes("--json");
  const outIdx = argv.indexOf("--out");
  const outDir = outIdx >= 0 ? argv[outIdx + 1] : null;
  const stdIdx = argv.indexOf("--max-luma-std");
  const maxLumaStd = stdIdx >= 0 ? Number(argv[stdIdx + 1]) : 0.20;

  const isUrl = /^https?:\/\//i.test(target);
  const waivers = loadWaivers(isUrl ? target : path.resolve(target)), bi = argv.indexOf("--brand"), brandFile = bi >= 0 ? argv[bi + 1] : findBrand(isUrl ? process.cwd() : fs.statSync(path.resolve(target)).isDirectory() ? target : path.dirname(target));
  if (bi >= 0 && !fs.existsSync(brandFile || "")) throw new Error(`There is no brand file at ${brandFile}.`);
  const st = isUrl ? { findings: [], filesScanned: 0 } : lintStatic(target, waivers);
  const findings = [...st.findings], drawn = render || isUrl;
  if (drawn) {
    const entry = isUrl ? target : fs.statSync(path.resolve(target)).isDirectory() ? path.join(path.resolve(target), "index.html") : target;
    const qIdx = argv.indexOf("--query");
    const query = qIdx >= 0 ? argv[qIdx + 1].replace(/^\?/, "") : "";
    findings.push(...(await lintRender(query ? `${entry}?${query}` : entry, { outDir, maxLumaStd, brand: brandFile ? brandRules(fs.readFileSync(brandFile, "utf8")) : null })).filter((f) => !allow(waivers, f)));
  }
  const RENDERED = /^(dom-|pixel-|text-|never-|hover-|tap-|placeholder-|brand-)/;
  findings.push(...waivers.notes, ...waivers.list.filter((w) => !w.used && !w.old && (drawn || !RENDERED.test(w.rule)) && !(isUrl && !RENDERED.test(w.rule))).map((w) => note("waiver-unused", "warn", `The exception for ${w.rule} (${w.by}: ${w.reason}) isn't needed any more`, "Delete it.")));
  const errors = findings.filter((f) => f.severity === "error");
  if (jsonOut) console.log(JSON.stringify({ ok: errors.length === 0, filesScanned: st.filesScanned, errors: errors.length, warnings: findings.length - errors.length, findings }, null, 2));
  else {
    for (const f of findings) console.log(`${f.severity === "error" ? "✗" : "⚠"} [${f.rule}] ${f.file} — ${f.message}${f.fix ? `\n    Fix: ${f.fix}` : ""}`);
    console.log(`\n${st.filesScanned} file(s) scanned · ${errors.length} error(s) · ${findings.length - errors.length} warning(s)${drawn ? "" : " · code only; add --render to check the page as people see it"}${drawn && !brandFile ? " · no BRAND.md found, so brand looks weren't checked" : ""}`);
  }
  process.exit(errors.length ? 2 : 0);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
