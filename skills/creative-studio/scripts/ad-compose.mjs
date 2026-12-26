#!/usr/bin/env node
// ad-compose: one visual (NB3 product shot / scene, ideally generated with noText) → finished static ads
// at every placement size, with the copy set as real type (exact spelling, brand fonts) instead of baked
// into the generation. Free: no API calls. Renders with installed Chrome via playwright-core.
//
//   node ad-compose.mjs --image hero.png --headline "Cold brew, no compromise" --cta "Shop now" --out ads/
//
// Options
//   --image <png|jpg|webp>   the visual (required). A cut-out (transparent background) gets its own space beside the words in
//                            every shape, on the --bg colour. A photo: see --style.
//   --style auto|panel|open|fade   photos only. panel = the words on a solid brand-colour panel beside or above the photo.
//                            open = straight on the photo, only where it is calm and readable. fade = a brand-colour fade over
//                            the photo. auto = open when the photo has room for it, else panel. Default auto
//   --shadow soft|none       under a cut-out; default soft
//   --headline "text"        required, ≤ ~8 words reads best
//   --sub "text"             optional supporting line
//   --cta "text"             optional button label
//   --badge "text"           optional small label (e.g. "New", "Limited run") — never invented claims
//   --logo <png|svg>         optional logo. It gets its own line above the words, so it never lands on the product
//   --brand BRAND.md         read bg/ink/accent hex + display/text fonts from a 01-brand-kit file
//   --bg #hex --ink #hex --accent #hex --accent-ink #hex   override colours
//   --display "Family" --text "Family"                     override fonts (Google Fonts names)
//   --display-weight 700     headline weight; default is the one in BRAND.md, else 800. A weight the font doesn't have is never faked
//   --sizes 1080x1080,1080x1350,1080x1920,1200x628        default = these four (feed, portrait, story, link)
//   --layout auto|top|bottom|left|right                   copy placement. auto = where the words cover the least of the picture
//   --focus "50% 50%"        which part of a photo to keep when it is cropped. Default: wherever the detail is
//   --name ad                filename stem → <out>/<name>-<W>x<H>.png
//   --out <dir>              output folder (required)
//
// Checks (written to <out>/ads-report.json; exit 2 if any fail):
//   - headline contrast vs the real pixels behind it (copy hidden, scrim kept): ≥ 4.5:1 at the worst patch
//   - CTA ink vs accent: ≥ 4.5:1
//   - the logo can be seen against what is behind it
//   - copy fits: no overflow, headline ≤ 4 lines, copy inside the platform safe zone
//
// Exit codes: 0 ok · 1 usage/IO/browser error · 2 a check failed (files are still written so you can look).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng, sniffMime } from "./lib/png.mjs";
import { openBrowser } from "./lib/browser.mjs";
import { jobDir, noteAiFile, readAiUse } from "./lib/ai-use.mjs";
import { PART_AI, readTag, withTag } from "./lib/image-tags.mjs";
import { guide, isMain } from "./lib/args.mjs";

// ---------- args ----------
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i > -1 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const die = (msg, code = 1) => { console.error(msg); process.exit(code); };

// ---------- colour + contrast ----------
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---------- BRAND.md ----------
export function parseBrand(md) {
  const out = {};
  const hex = (role) => {
    const m = new RegExp(`^\\s*-\\s*${role}\\s*:?\\s*(#[0-9a-f]{6})`, "im").exec(md);
    return m ? m[1] : undefined;
  };
  out.bg = hex("bg"); out.ink = hex("ink"); out.accent = hex("accent");
  const font = (role) => {
    const m = new RegExp(`^\\s*-\\s*${role}\\s*:\\s*([A-Za-z][A-Za-z0-9 ]*?)(?=\\s+\\d|\\s*\\(|\\s*$)`, "im").exec(md);
    return m ? m[1].trim() : undefined;
  };
  out.display = font("display"); out.text = font("text");
  const heavy = /^\s*-\s*display\s*:\s*[A-Za-z][A-Za-z0-9 ]*?\s+([1-9]00)\b/im.exec(md); if (heavy) out.displayWeight = +heavy[1];
  return out;
}

// ---------- layout ----------
// Safe zones: fraction of height (top, bottom) / width (side) kept free of copy, per placement shape.
// 9:16 stories/reels: the union of Meta (top 14 %, bottom 20–35 %, sides 6 %) and TikTok (top 240 px, bottom up to
// 660 px, sides 120 px, ~180 px right action rail, on 1080×1920), so one file is safe on both. `right` overrides `side`.
export function safeZone(w, h) {
  const r = w / h;
  if (r < 0.7) return { top: 0.14, bottom: 0.34, side: 0.11, right: 0.17 };
  if (r > 1.6) return { top: 0.08, bottom: 0.08, side: 0.05 };
  return { top: 0.06, bottom: 0.07, side: 0.06 };
}
export function autoLayout(w, h) {
  const r = w / h;
  if (r > 1.6) return "left";   // wide link ads: copy column on the left
  if (r < 0.7) return "top";    // stories: the app's buttons cover the foot, so words go up top and the picture fills the rest
  return "bottom";
}

// Placement order tried by --layout auto: the ratio default first, then the rest (wide ads prefer the sides).
export function layoutCandidates(w, h) {
  const first = autoLayout(w, h);
  const rest = w / h > 1.6 ? ["left", "right", "bottom", "top"] : w / h < 0.7 ? ["top", "bottom"] : ["bottom", "top", "left", "right"];
  return [first, ...rest.filter((l) => l !== first)];
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

export function adHtml({ w, h, imgData, logoData, headline, sub, cta, badge, colors, fonts, layout, focus, cutout = false, shadow = true, style = "fade", weight = 800 }) {
  const z = safeZone(w, h);
  const fams = [...new Set([fonts.display, fonts.text].filter(Boolean))];
  const gf = fams.length
    ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fams
        .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:wght@400;600;700;800`)
        .join("&")}&display=block">`
    : "";
  const tall = w / h < 0.7, base = Math.min(w, h) * (tall ? 1.14 : 1), panel = !cutout && style === "panel";
  // Scrim direction follows the copy side so the image stays clean where the copy is not.
  const dir = { top: "to bottom", bottom: "to top", left: "to right", right: "to left" }[layout];
  const side = layout === "left" || layout === "right";
  return `<!doctype html><html><head><meta charset="utf-8">${gf}<style>
  :root{--bg:${colors.bg};--ink:${colors.ink};--accent:${colors.accent};--accent-ink:${colors.accentInk};}
  *{box-sizing:border-box;margin:0}
  html,body{width:${w}px;height:${h}px;overflow:hidden;background:var(--bg)}
  .ad__img,.ad__logo{image-rendering:auto}*{font-synthesis:none}
  .ad{position:relative;width:${w}px;height:${h}px;overflow:hidden}
  .ad__img{position:absolute;${cutout ? "visibility:hidden" : `inset:0;width:100%;height:100%;object-fit:cover;object-position:${focus}`}}
  .ad__shadow{position:absolute;border-radius:50%;background:color-mix(in srgb,var(--bg) 25%,${luminance(hexToRgb(colors.ink) || [0, 0, 0]) < 0.2 ? "var(--ink)" : "black"});opacity:.32}
  .ad__scrim{position:absolute;inset:0;background:linear-gradient(${dir},
     color-mix(in srgb,var(--bg) 88%,transparent) 0%,
     color-mix(in srgb,var(--bg) 70%,transparent) ${side ? 38 : 30}%,
     transparent ${side ? 62 : 58}%)}
  .ad__logo{align-self:flex-start;height:${Math.round(base * 0.065)}px;max-width:70%;object-fit:contain;object-position:left;margin-bottom:${Math.round(base * 0.02)}px}
  .ad__copy{position:absolute;display:flex;flex-direction:column;gap:${Math.round(base * 0.022)}px;
     color:var(--ink);font-family:${fonts.text ? `"${fonts.text}",` : ""}system-ui,sans-serif;
     ${side
       ? `top:${Math.round(h * z.top)}px;bottom:${Math.round(h * z.bottom)}px;${layout}:${Math.round(w * (layout === "right" ? (z.right ?? z.side) : z.side))}px;width:${Math.round(w * (panel ? 0.38 : 0.44))}px;justify-content:center;`
       : `left:${Math.round(w * z.side)}px;right:${Math.round(w * (z.right ?? z.side))}px;${layout}:${Math.round(h * z[layout])}px;`}}
  .ad__badge{align-self:flex-start;font-size:${Math.round(base * 0.026)}px;font-weight:700;letter-spacing:.08em;
     text-transform:uppercase;padding:.45em .8em;border-radius:999px;background:var(--accent);color:var(--accent-ink)}
  .ad__h{font-family:${fonts.display ? `"${fonts.display}",` : ""}system-ui,sans-serif;font-weight:${weight};
     line-height:${weight >= 700 ? 1.02 : 1.06};letter-spacing:${weight >= 700 ? "-.02em" : "-.01em"};font-size:${Math.round(base * (side ? 0.1 : 0.092))}px;
     text-wrap:balance;max-width:${side ? "100%" : "16ch"}}
  .ad__sub{font-size:${Math.round(base * 0.036)}px;line-height:1.3;opacity:.92;max-width:34ch;text-wrap:balance}
  .ad__cta{align-self:flex-start;margin-top:${Math.round(base * 0.01)}px;font-weight:700;
     font-size:${Math.round(base * 0.034)}px;padding:.7em 1.3em;border-radius:${Math.round(base * 0.014)}px;
     background:var(--accent);color:var(--accent-ink)}
  .hide-copy .ad__copy .ad__logo,.hide-copy .ad__copy .ad__h,.hide-copy .ad__copy .ad__sub{visibility:hidden}
  </style></head><body><div class="ad">
  ${cutout && shadow ? `<div class="ad__shadow"></div>` : ""}<img class="ad__img" src="${imgData}" alt="">
  ${cutout || style !== "fade" ? "" : `<div class="ad__scrim"></div>`}
  <div class="ad__copy">
    ${logoData ? `<img class="ad__logo" src="${logoData}" alt="">` : ""}
    ${badge ? `<span class="ad__badge">${esc(badge)}</span>` : ""}
    <h1 class="ad__h">${esc(headline)}</h1>
    ${sub ? `<p class="ad__sub">${esc(sub)}</p>` : ""}
    ${cta ? `<span class="ad__cta">${esc(cta)}</span>` : ""}
  </div></div></body></html>`;
}

// Worst-case contrast of `ink` over the pixels inside `box` of a decoded screenshot.
// Light ink → grade against the brightest pixels; dark ink → the darkest. Uses the 99.5th
// percentile so one stray highlight pixel does not fail a whole ad.
export function worstContrast(png, box, inkRgb, dpr = 1) {
  const x0 = Math.max(0, Math.floor(box.x * dpr)), y0 = Math.max(0, Math.floor(box.y * dpr));
  const x1 = Math.min(png.width, Math.ceil((box.x + box.width) * dpr));
  const y1 = Math.min(png.height, Math.ceil((box.y + box.height) * dpr));
  const ch = png.channels;
  const lums = [];
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * png.width + x) * ch;
    lums.push(luminance([png.data[i], png.data[i + 1], png.data[i + 2]]));
  }
  if (!lums.length) return null;
  lums.sort((a, b) => a - b);
  const inkL = luminance(inkRgb);
  const n = lums.length;
  const pick = inkL > 0.18 ? lums[Math.min(n - 1, Math.floor(n * 0.995))] : lums[Math.floor(n * 0.005)];
  const [hi, lo] = [inkL, pick].sort((a, b) => b - a);
  return +((hi + 0.05) / (lo + 0.05)).toFixed(2);
}

/** Can the logo be seen? Compares the finished ad with the same ad without it: how strongly most of the logo's own pixels stand out. */
export function logoContrast(png, bare, box) {
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(png.width, Math.ceil(box.x + box.width)), y1 = Math.min(png.height, Math.ceil(box.y + box.height)), all = []; let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    n++; const i = (y * png.width + x) * png.channels, j = (y * bare.width + x) * bare.channels, a = [0, 1, 2].map((k) => png.data[i + k]), b = [0, 1, 2].map((k) => bare.data[j + k]);
    if (Math.max(...a.map((v, k) => Math.abs(v - b[k]))) > 6) all.push(Math.max(contrast(a, b), 1 + Math.hypot(...a.map((v, k) => v - b[k])) / 90));   // a red logo on green is easy to see even when both are equally bright
  }
  if (!n || all.length < n * 0.01) return 1;
  all.sort((a, b) => a - b); return +all[Math.floor(all.length * 0.7)].toFixed(2);
}

/** A photo next to a solid panel of the brand's colour: where each of them goes. */
export function placePanel({ w, h, copy, layout }) {
  const pad = Math.round(Math.min(w, h) * 0.06), at = { top: copy.y + copy.height + pad, bottom: copy.y - pad, left: copy.x + copy.width + pad, right: copy.x - pad }[layout];
  const photo = { top: { x: 0, y: at, width: w, height: h - at }, bottom: { x: 0, y: 0, width: w, height: at }, left: { x: at, y: 0, width: w - at, height: h }, right: { x: 0, y: 0, width: at, height: h } }[layout];
  return photo.width > 20 && photo.height > 20 ? photo : null;
}

/** Where a cut-out goes: the biggest it can be in the space the words leave. All in pixels; `bbox` is its visible part. */
export function placeCutout({ w, h, copy, layout, natural, bbox }) {
  const z = safeZone(w, h), edge = Math.round(Math.min(w, h) * 0.06), gap = Math.round(Math.min(w, h) * 0.05), tall = w / h < 0.7;
  const top = tall ? h * z.top : edge, bottom = h - (tall ? h * z.bottom * 0.6 : edge);   // in a story the app's buttons may cover the foot of the picture a little, never the words
  const space = { top: [edge, copy.y + copy.height + gap, w - edge, bottom], bottom: [edge, top, w - edge, copy.y - gap], left: [copy.x + copy.width + gap, top, w - edge, bottom], right: [edge, top, copy.x - gap, bottom] }[layout];
  const sw = space[2] - space[0], sh = space[3] - space[1]; if (sw < 20 || sh < 20) return null;
  const k = Math.min(sw / bbox.width, sh / bbox.height), vw = bbox.width * k, vh = bbox.height * k, x = space[0] + (sw - vw) / 2, y = space[1] + (sh - vh) / 2;
  return { left: x - bbox.x * k, top: y - bbox.y * k, width: natural.w * k, height: natural.h * k, visible: { x, y, width: vw, height: vh }, share: +(vw * vh / (w * h)).toFixed(3) };
}

/** Is the background see-through, and where is the thing itself? Runs in the page, so any picture format works. */
const lookAtImage = async (page, src) => page.evaluate(async (u) => {
  const im = new Image(); im.src = u; await im.decode(); const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  const g = c.getContext("2d"); g.drawImage(im, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1, clear = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const a = d[(y * c.width + x) * 4 + 3]; if (a < 16) clear++; else if (a > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  // Where the detail is, ignoring the outer few per cent of it: that is what a crop should keep.
  const l = (x, y) => { const i = (y * c.width + x) * 4; return 0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2]; }, cx = new Float64Array(c.width), cy = new Float64Array(c.height); let sum = 0;
  for (let y = 1; y < c.height; y++) for (let x = 1; x < c.width; x++) { const e = Math.abs(l(x, y) - l(x - 1, y)) + Math.abs(l(x, y) - l(x, y - 1)); if (e > 14) { cx[x] += e; cy[y] += e; sum += e; } }
  const mid = (a) => { let n = 0, lo = 0, hi = a.length; for (let i = 0; i < a.length; i++) { n += a[i]; if (n < sum * 0.04) lo = i; if (n <= sum * 0.96) hi = i; } return sum ? [lo / a.length, hi / a.length] : [0, 1]; }, sx = mid(cx), sy = mid(cy);
  const share = clear / (c.width * c.height); return { subject: { x: sx, y: sy }, centre: { x: (sx[0] + sx[1]) / 2, y: (sy[0] + sy[1]) / 2 }, natural: { w: im.naturalWidth, h: im.naturalHeight }, cutout: share > 0.05 && x1 > x0 && y1 > y0, bbox: { x: x0 / k, y: y0 / k, width: (x1 - x0 + 1) / k, height: (y1 - y0 + 1) / k } };
}, src);

function dataUri(file) {
  const buf = fs.readFileSync(file);
  const mime = file.toLowerCase().endsWith(".svg") ? "image/svg+xml" : sniffMime(buf) || "image/png";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

async function main() {
  if (process.argv.some((x) => x === "--help" || x === "-h")) return void console.log(guide(fileURLToPath(import.meta.url)));
  const image = arg("--image"), out = arg("--out"), headline = arg("--headline");
  if (!image || !out || !headline) die("usage: ad-compose.mjs --image <file> --headline \"text\" --out <dir> [options]  (see header)");
  if (!fs.existsSync(image)) die(`image not found: ${image}`);

  const brand = arg("--brand") && fs.existsSync(arg("--brand")) ? parseBrand(fs.readFileSync(arg("--brand"), "utf8")) : {};
  const colors = {
    bg: arg("--bg", brand.bg || "#0B0B0C"),
    ink: arg("--ink", brand.ink || "#F7F5F0"),
    accent: arg("--accent", brand.accent || "#F5C518"),
  };
  for (const [k, v] of Object.entries(colors)) if (!hexToRgb(v)) die(`--${k} is not a 6-digit hex: ${v}`);
  // Accent ink: explicit, else whichever of bg/ink reads better on the accent.
  colors.accentInk = arg("--accent-ink") ||
    (contrast(hexToRgb(colors.bg), hexToRgb(colors.accent)) >= contrast(hexToRgb(colors.ink), hexToRgb(colors.accent)) ? colors.bg : colors.ink);
  const fonts = { display: arg("--display", brand.display), text: arg("--text", brand.text) };

  const sizes = arg("--sizes", "1080x1080,1080x1350,1080x1920,1200x628").split(",").map((s) => {
    const m = /^(\d+)x(\d+)$/.exec(s.trim());
    if (!m) die(`bad size: ${s}`);
    return { w: +m[1], h: +m[2] };
  });


  fs.mkdirSync(out, { recursive: true });
  const imgData = dataUri(image);
  // A screenshot loses the picture's hidden AI tag, so it is put back, and the ad is listed with the picture it came from.
  const from = aiSource(image);
  const logoData = arg("--logo") ? dataUri(arg("--logo")) : null;
  const name = arg("--name", "ad"), weight = Number(arg("--display-weight", brand.displayWeight || 800)), styleArg = arg("--style", "auto");
  if (!["auto", "panel", "open", "fade"].includes(styleArg)) die(`bad --style: ${styleArg}`);
  if (!(weight >= 100 && weight <= 900)) die(`--display-weight must be 100 to 900: ${arg("--display-weight")}`);
  const ctaRatio = arg("--cta") ? +contrast(hexToRgb(colors.accentInk), hexToRgb(colors.accent)).toFixed(2) : null;

  const browser = await openBrowser().catch((e) => die(e.message));
  const report = { image: path.resolve(image), colors, fonts, ads: [] };
  let failed = false;
  try {
    const layoutArg = arg("--layout", "auto");
    // Flip only when the user did not pin colours and the swap keeps body-text contrast.
    const flipColors = !arg("--ink") && !arg("--bg") && contrast(hexToRgb(colors.bg), hexToRgb(colors.ink)) >= 4.5
      ? { ...colors, bg: colors.ink, ink: colors.bg, scheme: "flipped" } : null;
    if (!["auto", "top", "bottom", "left", "right"].includes(layoutArg)) die(`bad --layout: ${layoutArg}`);
    const shadow = arg("--shadow", "soft") !== "none", probe = await browser.newPage(), seen = await lookAtImage(probe, imgData); await probe.close(); report.cutout = seen.cutout;
    const renderOne = async (w, h, layout, colors, style) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      await page.setContent(adHtml({
        w, h, imgData, logoData, headline, sub: arg("--sub"), cta: arg("--cta"), badge: arg("--badge"),
        colors, fonts, layout, focus: focusFor(arg("--focus"), seen, w, h), cutout: seen.cutout, shadow, style, weight,
      }), { waitUntil: "load", timeout: 30000 }).catch(() => {});
      const fontsOk = await page.evaluate(() => Promise.race([
        document.fonts.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 6000)),
      ]));
      const m = await page.evaluate(() => {
        const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
        const h1 = document.querySelector(".ad__h"), sub = document.querySelector(".ad__sub"), copy = document.querySelector(".ad__copy");
        const lh = parseFloat(getComputedStyle(h1).lineHeight);
        const boxes = [r(h1), r(sub)].filter(Boolean);
        const union = boxes.reduce((a, b) => ({
          x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
          width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x),
          height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y),
        }));
        const im = document.querySelector(".ad__img");
        return { logo: r(document.querySelector(".ad__logo")), natural: im ? { w: im.naturalWidth, h: im.naturalHeight } : null, text: union, copy: r(copy), lines: Math.round(h1.getBoundingClientRect().height / lh),
          inner: [...copy.children].map(r).reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x), height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y) })),
          overflow: copy.scrollHeight > copy.clientHeight + 1 || copy.scrollWidth > copy.clientWidth + 1 };
      });
      const spot = seen.cutout ? placeCutout({ w, h, copy: m.inner, layout, natural: seen.natural, bbox: seen.bbox }) : null;
      if (spot) await page.evaluate((s) => {
        const im = document.querySelector(".ad__img"), sh = document.querySelector(".ad__shadow"), v = s.visible; Object.assign(im.style, { left: `${s.left}px`, top: `${s.top}px`, width: `${s.width}px`, height: `${s.height}px`, visibility: "visible" });
        if (sh) Object.assign(sh.style, { left: `${v.x + v.width * 0.1}px`, width: `${v.width * 0.8}px`, height: `${v.width * 0.07}px`, top: `${v.y + v.height - v.width * 0.045}px`, filter: `blur(${Math.round(v.width * 0.025)}px)` });
      }, spot);
      const photo = !seen.cutout && style === "panel" ? placePanel({ w, h, copy: { x: layout === "left" || layout === "right" ? m.copy.x : m.inner.x, y: m.inner.y, width: layout === "left" || layout === "right" ? m.copy.width : m.inner.width, height: m.inner.height }, layout }) : null;
      if (photo) await page.evaluate((s) => Object.assign(document.querySelector(".ad__img").style, { inset: "auto", left: `${s.x}px`, top: `${s.y}px`, width: `${s.width}px`, height: `${s.height}px`, objectPosition: s.focus }), { ...photo, focus: focusFor(arg("--focus"), seen, photo.width, photo.height) });
      // How much of the picture's detail the words sit on: 1 = as busy as the picture on average, 0 = empty space.
      const covers = seen.cutout || photo ? 0 : await page.evaluate((b) => {
        const im = document.querySelector(".ad__img"), W = innerWidth, H = innerHeight, q = 160 / Math.max(W, H), c = document.createElement("canvas"); c.width = Math.round(W * q); c.height = Math.round(H * q); const g = c.getContext("2d");
        const k = Math.max(W / im.naturalWidth, H / im.naturalHeight), [fx, fy] = getComputedStyle(im).objectPosition.split(" ").map((v) => parseFloat(v) / 100); g.drawImage(im, (W - im.naturalWidth * k) * fx * q, (H - im.naturalHeight * k) * fy * q, im.naturalWidth * k * q, im.naturalHeight * k * q);
        const d = g.getImageData(0, 0, c.width, c.height).data, l = (x, y) => { const i = (y * c.width + x) * 4; return 0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2]; }; let all = 0, n = 0, inn = 0, m = 0;
        for (let y = 0; y < c.height - 1; y++) for (let x = 0; x < c.width - 1; x++) { const e = Math.min(60, Math.abs(l(x, y) - l(x + 1, y)) + Math.abs(l(x, y) - l(x, y + 1))); all += e; n++; if (x >= b.x * q && x <= (b.x + b.width) * q && y >= b.y * q && y <= (b.y + b.height) * q) { inn += e; m++; } }
        return all / n < 0.4 || !m ? 0 : +((inn / m) / (all / n)).toFixed(2);
      }, m.inner);
      const png = await page.screenshot();
      await page.evaluate(() => document.body.classList.add("hide-copy"));
      const bare = decodePng(await page.screenshot());
      await page.close();

      const z = safeZone(w, h);
      const c = m.copy;
      const inSafe = c.y >= h * z.top - 1 && c.y + c.height <= h * (1 - z.bottom) + 1 &&
        c.x >= w * z.side - 1 && c.x + c.width <= w * (1 - (z.right ?? z.side)) + 1;
      const textContrast = worstContrast(bare, m.text, hexToRgb(colors.ink));
      const logo = m.logo ? logoContrast(decodePng(png), bare, m.logo) : null;
      const checks = {
        ...(m.logo ? { logoContrast: logo, logoOk: logo >= 1.6 } : {}),
        textContrast, textContrastOk: textContrast !== null && textContrast >= 4.5,
        ctaContrast: ctaRatio, ctaContrastOk: ctaRatio === null || ctaRatio >= 4.5,
        headlineLines: m.lines, linesOk: m.lines <= 4,
        overflow: m.overflow, inSafeZone: inSafe, fontsLoaded: fontsOk,
        // Share of the source image's width (or height) that survives object-fit:cover. Warn-only: the script
        // cannot see where the product is, but < 50 % is the "ratio trap" (16:9 hero → 9:16 shows ~32 %).
        subjectShare: seen.cutout ? null : subjectShare(seen, photo?.width || w, photo?.height || h, focusFor(arg("--focus"), seen, photo?.width || w, photo?.height || h)), visibleShare: seen.cutout ? null : photo ? cropShare(m.natural, photo.width, photo.height) : cropShare(m.natural, w, h), wordsCover: covers, ...(seen.cutout ? { pictureShare: spot?.share ?? 0 } : {}),
      };
      const ok = checks.textContrastOk && checks.ctaContrastOk && checks.linesOk && !checks.overflow && checks.inSafeZone && checks.logoOk !== false && (seen.cutout ? !!spot : style !== "panel" || !!photo);
      return { layout, style: seen.cutout ? "cut-out" : style, png, ok, checks, scheme: colors.scheme || "brand" };
    };

    for (const { w, h } of sizes) {
      // auto: draw every placement on the real pixels, then take the one that passes and covers the least of the picture
      // (a cut-out: the one that shows it biggest). The usual place for the shape wins a near tie. An explicit --layout is used as given.
      // If none passes in the brand's colours, swap ink and background: a light photo wants dark words on a light fade
      // (measured on light square ads: cream on dark 3.47:1 fails, dark on light 5.02:1 passes).
      const layouts = layoutArg === "auto" ? layoutCandidates(w, h) : [layoutArg];
      // A photo: the words go straight on it only where it is calm and they read without help. Otherwise they get their own panel.
      const styles = seen.cutout ? [null] : styleArg === "auto" ? ["open", "panel"] : [styleArg], calm = (o) => styleArg !== "auto" || o.style !== "open" || (o.ok && o.checks.wordsCover <= 0.35);
      const tried = [], better = (a, b) => (a.ok !== b.ok ? a.ok : !a.ok ? (a.checks.textContrast ?? 0) > (b.checks.textContrast ?? 0) : seen.cutout ? a.checks.pictureShare > b.checks.pictureShare * 1.15 : a.style === "panel" ? a.checks.subjectShare > b.checks.subjectShare * 1.1 : a.checks.wordsCover < b.checks.wordsCover - 0.15);
      let pick = null, spare = null; // spare: words on the photo would read, but part of the subject is cropped
      for (const style of styles) { if (pick?.ok) break; for (const c of flipColors ? [colors, flipColors] : [colors]) {
        for (const layout of layouts) { const one = await renderOne(w, h, layout, c, style); if (!calm(one)) continue; tried.push({ layout, ...(style ? { style } : {}), scheme: one.scheme, textContrast: one.checks.textContrast, wordsCover: one.checks.wordsCover, ok: one.ok }); if (!pick || better(one, pick)) pick = one; }
        if (pick?.ok) break;
      }
      if (style === "open" && styleArg === "auto" && pick?.ok && pick.checks.subjectShare < 0.93) { spare = pick; pick = null; } }
      if (spare && !(pick?.ok && pick.checks.subjectShare > spare.checks.subjectShare + 0.03)) pick = spare;
      const file = path.join(out, `${name}-${w}x${h}.png`);
      fs.writeFileSync(file, from ? withTag(pick.png, PART_AI) : pick.png);
      if (from) noteAiFile(file, { kind: "image", tool: "ad-compose", model: from.model, role: "finished ad", person: from.person ?? null, realistic: from.realistic ?? null });
      if (!pick.ok) failed = true;
      const { checks, ok, layout, scheme } = pick;
      report.ads.push({ file: path.resolve(file), size: `${w}x${h}`, layout, style: pick.style, scheme, ok, words: { headline, sub: arg("--sub"), badge: arg("--badge"), cta: arg("--cta") }, ...checks, ...(tried.length > 1 ? { tried } : {}) });
      console.log(`${ok ? "✓" : "✗"} ${path.basename(file)}  ${pick.style} ${layout}${scheme === "flipped" ? " (flipped scheme)" : ""}  contrast ${checks.textContrast}:1  lines ${checks.headlineLines}` +
        `${tried.length > 1 ? `  (auto tried ${tried.map((t) => `${t.layout}${t.scheme === "flipped" ? "/flip" : ""} ${t.textContrast}`).join(", ")})` : ""}` +
        `${checks.wordsCover > 1.1 ? "  ⚠ the words sit on a busy part of the picture: use --style panel, or a cut-out (transparent background)" : ""}` +
        `${checks.subjectShare !== null && checks.subjectShare < 0.8 ? `  ⚠ CROP cuts off about ${Math.round((1 - checks.subjectShare) * 100)}% of what is in the picture: use a photo with more room round it, or a cut-out (transparent background)` : ""}` +
        `${checks.logoOk === false ? "  THE LOGO CAN'T BE SEEN: use its light or dark version" : ""}${checks.overflow ? "  OVERFLOW" : ""}${checks.inSafeZone ? "" : "  OUTSIDE SAFE ZONE"}${checks.fontsLoaded ? "" : "  (web fonts not loaded — fallback used)"}`);
    }
  } finally {
    await browser.close();
  }
  // Platform truncation (warn-only): Meta and Google Demand Gen headlines ≤ 40 chars, PMax short headline ≤ 30.
  if (headline.length > 40) console.log(`⚠ headline is ${headline.length} chars — Meta/Demand Gen truncate past 40 when reused as the ad's text headline`);
  report.headlineChars = headline.length;
  if (ctaRatio !== null && ctaRatio < 4.5) console.log(`✗ CTA ${colors.accentInk} on ${colors.accent} is ${ctaRatio}:1 — pick a darker/lighter --accent-ink`);
  // One report for the folder: each run replaces its own files and keeps the others, so every headline stays checked.
  let before = []; try { before = JSON.parse(fs.readFileSync(path.join(out, "ads-report.json"), "utf8")).ads || []; } catch { /* first run */ }
  const mine = new Set(report.ads.map((x) => x.file)); report.ads.unshift(...before.filter((x) => !mine.has(x.file) && fs.existsSync(x.file)));
  fs.writeFileSync(path.join(out, "ads-report.json"), JSON.stringify(report, null, 2));
  console.log(`report: ${path.join(out, "ads-report.json")}`);
  process.exit(failed ? 2 : 0);
}

/** object-position that puts the middle of the detail in the middle of the frame, as far as the picture reaches. */
export function focusFor(given, { natural, centre }, w, h) {
  if (given && given !== "auto") return given; if (!centre) return "50% 50%";
  const k = Math.max(w / natural.w, h / natural.h), at = (c, size, view) => (size - view < 1 ? 50 : Math.round(Math.min(100, Math.max(0, ((c * size - view / 2) / (size - view)) * 100))));
  return `${at(centre.x, natural.w * k, w)}% ${at(centre.y, natural.h * k, h)}%`;
}

/** How much of the subject a crop keeps: 1 = all of it. */
export function subjectShare({ natural, subject }, w, h, focus) {
  if (!subject) return 1; const k = Math.max(w / natural.w, h / natural.h), [fx, fy] = String(focus).split(/\s+/).map((v) => parseFloat(v) / 100);
  const part = ([a, b], size, view, f) => { const from = (size - view) * (Number.isFinite(f) ? f : 0.5), lo = Math.max(a * size, from), hi = Math.min(b * size, from + view); return b > a ? Math.max(0, hi - lo) / ((b - a) * size) : 1; };
  return +(part(subject.x, natural.w * k, w, fx) * part(subject.y, natural.h * k, h, fy)).toFixed(2);
}

// Was this picture made with AI? Its own tag says so, or the job's record does.
function aiSource(image) {
  const dir = jobDir(image), rel = dir && path.relative(dir, path.resolve(image)).split(path.sep).join("/"), rec = dir && readAiUse(dir).items.find((i) => i.file === rel);
  if (rec) return rec;
  const b = fs.readFileSync(image), t = readTag(b); return t.ai || (t.credentials && b.includes("rainedAlgorithmicMedia")) ? {} : null;
}

// Fraction of the source kept by object-fit:cover in a w×h frame (1 = nothing cropped).
export function cropShare(natural, w, h) {
  if (!natural || !natural.w || !natural.h) return null;
  const src = natural.w / natural.h, dst = w / h;
  return +Math.min(src / dst, dst / src).toFixed(3);
}

if (isMain(import.meta.url)) {
  main().catch((e) => die(`ad-compose failed: ${e.message}`));
}
