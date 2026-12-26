#!/usr/bin/env node
// layers-to-hero: turn pixel-aligned transparent PNG layers (from nano_banana_decompose,
// nano_banana_edit cutouts, or hand-made plates) into a scroll-craft parallax hero.
//
//   node layers-to-hero.mjs --in <dir|a.png,b.png> --out <dir> [options]
//
// Options
//   --order a.png,b.png     explicit back-to-front order (basenames). Default: auto.
//   --headline "text"       hero <h1>. Default: "Your promise, in under nine words."
//   --sub "text"            one supporting line under the headline.
//   --text-after N          plane index the headline sits ABOVE (0 = just over the back
//                           plane, so subjects occlude it). Default 0. Use -1 for "above all".
//   --rates r0,r1,...       data-sc-parallax rate per plane, back to front. Default: spread
//                           from -1.2 (back) to 0.3 (front).
//   --fill N,M              make planes N,M solid below their silhouette (terrain/ridges only).
//   --anchor auto           headline side: auto | left | right | center. auto measures the
//                           subjects' alpha centroid and puts the copy on the emptier side,
//                           so the subject only clips the headline's inner edge.
//   --span 2.4              pinned scroll span in viewport-heights.
//   --check-only            analyse and report; write nothing. Exit 2 on blocking problems.
//   --allow-mismatch        accept planes of different pixel sizes (not recommended).
//
// Exit codes: 0 ok, 1 usage/IO error, 2 blocking layer problems.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, copyFileSync, existsSync } from "node:fs";
import { join, basename, dirname, resolve, extname } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng, pngAlphaStats, imageDimensions } from "./lib/png.mjs";
import { isMain } from "./lib/args.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = resolve(HERE, "../vendor/scroll-craft/engine");

function parseArgs(argv) {
  const a = { textAfter: 0, span: 2.4, anchor: "auto", headline: "Your promise, in under nine words.", sub: "" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => argv[++i];
    if (k === "--in") a.in = v();
    else if (k === "--out") a.out = v();
    else if (k === "--order") a.order = v().split(",").map((s) => s.trim());
    else if (k === "--headline") a.headline = v();
    else if (k === "--sub") a.sub = v();
    else if (k === "--text-after") a.textAfter = Number(v());
    else if (k === "--rates") a.rates = v().split(",").map(Number);
    else if (k === "--fill") a.fill = v().split(",").map(Number);
    else if (k === "--span") a.span = Number(v());
    else if (k === "--anchor") a.anchor = v();
    else if (k === "--check-only") a.checkOnly = true;
    else if (k === "--allow-mismatch") a.allowMismatch = true;
    else if (k === "--z-title") a.zTitle = true;
    else if (k === "--hide-chrome-top") a.hideChromeTop = true;
    else if (k === "--css-scroll") a.cssScroll = true;
    else if (k === "-h" || k === "--help") a.help = true;
    else throw new Error(`unknown argument: ${k}`);
  }
  return a;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Classify a layer from its real alpha, never from its filename or position. */
export function classify(stats) {
  if (!stats || !stats.hasAlphaChannel) return "background";
  if (stats.maxAlpha < 16) return "empty";
  if (stats.opaquePct >= 97) return "background";
  if (stats.maxAlpha < 240) return "atmosphere"; // shadow / glow / mist pass
  return "subject";
}

/** Alpha-weighted horizontal centroid and x-extent (0..1) of the solid content. */
export function alphaExtent(buf) {
  const img = decodePng(buf);
  if (!img || img.channels !== 4) return null;
  const { width: w, height: h, data } = img;
  let sum = 0, wsum = 0, minX = w, maxX = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const al = data[(y * w + x) * 4 + 3];
    if (al < 128) continue;
    sum += al; wsum += al * x;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
  }
  if (!sum) return null;
  const r = (v) => Number((v / (w - 1)).toFixed(3));
  return { cx: r(wsum / sum), minX: r(minX), maxX: r(maxX) };
}

/** Put the copy on the side with more free space; "center" only when the subject is narrow and off-centre is impossible. */
export function chooseAnchor(planes, requested = "auto") {
  if (requested !== "auto") return requested;
  const subj = planes.filter((p) => p.kind === "subject" && p.extent);
  if (!subj.length) return "center";
  const minX = Math.min(...subj.map((p) => p.extent.minX)), maxX = Math.max(...subj.map((p) => p.extent.maxX));
  const freeLeft = minX, freeRight = 1 - maxX;
  const cx = subj.reduce((a, p) => a + p.extent.cx, 0) / subj.length;
  if (Math.max(freeLeft, freeRight) < 0.12) return cx >= 0.5 ? "left" : "right"; // wide subject: lean away from its mass
  return freeLeft >= freeRight ? "left" : "right";
}

/** Horizontal crop focus (0..100 %) for narrow screens: the subjects' alpha-weighted centroid, clamped so the
 *  crop never runs past the canvas edge. Applied to every plane alike, so planes stay in register. */
export function focusX(planes) {
  const subj = planes.filter((p) => p.kind === "subject" && p.extent);
  if (!subj.length) return 50;
  const cx = subj.reduce((a, p) => a + p.extent.cx, 0) / subj.length;
  return Math.round(Math.min(1, Math.max(0, cx)) * 100);
}

/** Portrait-phone plan. Cover-cropping a landscape plane to 375×812 keeps only ~a quarter of its width, so a
 *  wide subject loses both ends. When the subjects' union span is wider than what a reference phone shows,
 *  switch to "fit": every plane is scaled by the same factor (so they stay in register) until the subject
 *  spans `fill` of the screen width, centred on it, with the plate's edges faded into the canvas. */
export function mobileFit(planes, { vw = 375, vh = 812, bleed = 0, fill = 0.92 } = {}) {
  const subj = planes.filter((p) => p.kind === "subject" && p.extent);
  const d = planes.find((p) => p.dims)?.dims;
  if (!subj.length || !d) return { fit: false, span: 0, cx: 0.5, visible: 1 };
  const minX = Math.min(...subj.map((p) => p.extent.minX)), maxX = Math.max(...subj.map((p) => p.extent.maxX));
  const span = Number((maxX - minX).toFixed(3));
  const cx = Number(((minX + maxX) / 2).toFixed(3));
  const coverW = Math.max(vw, (vh + 2 * bleed) * (d.width / d.height));
  const visible = Number((vw / coverW).toFixed(3));
  return { fit: span > visible * fill, span: Math.max(span, 0.05), cx, visible };
}

export function analyse(files) {
  return files.map((f) => {
    const buf = readFileSync(f);
    const dims = imageDimensions(buf);
    const stats = pngAlphaStats(buf);
    const kind = classify(stats);
    return { file: f, name: basename(f), dims, stats, kind, extent: kind === "subject" ? alphaExtent(buf) : null };
  });
}

/** Back-to-front: backgrounds, then subjects by coverage (bigger = further back), atmosphere last. */
export function autoOrder(layers) {
  const rank = { background: 0, subject: 1, atmosphere: 2 };
  return layers
    .filter((l) => l.kind !== "empty")
    .sort((x, y) => rank[x.kind] - rank[y.kind] || (y.stats?.opaquePct ?? 100) - (x.stats?.opaquePct ?? 100));
}

export function defaultRates(n) {
  if (n === 1) return [-0.6];
  return Array.from({ length: n }, (_, i) => Number((-1.2 + (1.5 * i) / (n - 1)).toFixed(2)));
}

export function problems(planes, { allowMismatch } = {}) {
  const out = [];
  const sizes = new Set(planes.map((p) => (p.dims ? `${p.dims.width}x${p.dims.height}` : "?")));
  if (sizes.size > 1 && !allowMismatch)
    out.push({ level: "block", msg: `planes are not pixel-aligned (sizes: ${[...sizes].join(", ")}). Re-export at one size or pass --allow-mismatch.` });
  planes.forEach((p, i) => {
    if (i > 0 && p.kind === "background")
      out.push({ level: "block", msg: `${p.name} is fully opaque but is not the back plane, so it hides everything behind it. Fake transparency (checkerboard/white) or wrong order.` });
    if (p.dims == null) out.push({ level: "block", msg: `${p.name} is not a readable PNG.` });
    if (p.stats && p.stats.hasAlphaChannel && p.stats.note) out.push({ level: "warn", msg: `${p.name}: ${p.stats.note}` });
  });
  if (planes.length > 5) out.push({ level: "warn", msg: `${planes.length} planes. Three to four read as depth; five or more reads as a diorama.` });
  if (!planes.some((p) => p.kind === "subject")) out.push({ level: "warn", msg: "no solid subject plane found; depth will be weak." });
  return out;
}

/** Make a plane solid below its silhouette: each column copies its lowest opaque pixel down. */
export function fillBelow(buf, threshold = 128) {
  const img = decodePng(buf);
  if (!img || img.channels !== 4) throw new Error("fill needs an 8-bit RGBA PNG");
  const { width: w, height: h, data } = img;
  for (let x = 0; x < w; x++) {
    let src = -1;
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      if (src < 0) { if (data[i + 3] >= threshold) src = i; continue; }
      if (data[i + 3] >= threshold) { src = i; continue; }
      data[i] = data[src]; data[i + 1] = data[src + 1]; data[i + 2] = data[src + 2]; data[i + 3] = 255;
    }
  }
  return encodePng(w, h, 4, data);
}

export function maxTravel(rates) { return Math.ceil(Math.max(...rates.map(Math.abs)) * 50) + 12; } // engine: rate*(p-0.5)*100 px

function heroMarkup(planes, rates, { headline, sub, textAfter, span, anchor, focus = 50, fit = null, zTitle = false, hideChromeTop = false, cssScroll = false }) {
  const bleed = maxTravel(rates);
  const d = planes[0].dims;
  const fitVars = fit?.fit ? `;--lh-subj-w:${fit.span};--lh-subj-cx:${fit.cx};--lh-ar:${(d.width / d.height).toFixed(4)}` : "";
  const mods = [fit?.fit && "lh--fit", zTitle && "lh--z-title", hideChromeTop && "lh--hide-chrome-top", cssScroll && "lh--css-scroll"].filter(Boolean).join(" ");
  const effectiveAfter = zTitle && textAfter < 0 ? 0 : textAfter;
  const lines = [];
  lines.push(`<section class="lh${mods ? " " + mods : ""}" data-sc-act="pin" data-sc-span="${span}"${cssScroll ? ' data-sc-css-scroll="true"' : ""}>`);
  lines.push(`  <div data-sc-stage class="lh__stage" style="--lh-bleed:${bleed}px;--lh-focus-x:${focus}%${fitVars}">`);
  const copy = [
    `    <div class="lh__scrim lh__scrim--${anchor}" aria-hidden="true"></div>`,
    `    <div class="lh__copy lh__copy--${anchor}" data-sc-cue="0 0.82 0">`,
    `      <h1 class="sc-display sc-display--xl" data-sc-kinetic="lines">${esc(headline)}</h1>`,
    sub ? `      <p class="sc-body">${esc(sub)}</p>` : null,
    `    </div>`,
  ].filter(Boolean);
  planes.forEach((p, i) => {
    const rateVar = cssScroll ? ` style="--lh-rate:${rates[i]}"` : "";
    lines.push(`    <img class="lh__plane lh__plane--${p.kind}" src="assets/${p.outName}" alt="" data-sc-parallax="${rates[i]}"${rateVar} width="${p.dims.width}" height="${p.dims.height}" ${i === 0 ? 'fetchpriority="high"' : ""}>`);
    if (i === effectiveAfter) lines.push(...copy);
  });
  if (effectiveAfter < 0 || effectiveAfter >= planes.length) lines.push(...copy);
  lines.push(`    <div class="lh__floor" aria-hidden="true"></div>`);
  lines.push(`  </div>`);
  lines.push(`</section>`);
  return lines.join("\n");
}

const HERO_CSS = `
  /* layers-to-hero. Planes share one box so they stay pixel-aligned at p = 0.5. */
  /* Never set position on the stage: the engine makes [data-sc-stage] sticky, and sticky is
     already a containing block for the absolute planes. */
  .lh__stage { overflow: hidden; background: var(--sc-canvas); }
  .lh__stage > * { position: absolute; }
  .lh__plane { left: 0; width: 100%; max-width: none; top: calc(-1 * var(--lh-bleed));
    height: calc(100% + 2 * var(--lh-bleed)); object-fit: cover; object-position: var(--lh-focus-x, 50%) 100%;
    will-change: transform; pointer-events: none; transition: opacity .4s; }
  .lh__copy { left: 0; right: 0; top: 14vh; padding: 0 6vw; }
  .lh__copy .sc-display { max-width: 12ch; margin: 0; }
  .lh__copy .sc-body { max-width: 34ch; }
  .lh__copy--left   { right: auto; max-width: 52vw; text-align: left; }
  .lh__copy--right  { left: auto;  max-width: 52vw; text-align: right; }
  .lh__copy--right .sc-display, .lh__copy--right .sc-body { margin-left: auto; }
  .lh__copy--center { text-align: center; }
  .lh__copy--center .sc-display, .lh__copy--center .sc-body { margin-left: auto; margin-right: auto; }
  /* Local scrim: a sibling, not a pseudo-element of the copy, so contrast checks that hide the
     copy still see it. Sits just under the type, never full-frame. */
  .lh__scrim { pointer-events: none; top: 2vh; height: 56vh; width: 64vw;
    --lh-scrim: color-mix(in srgb, var(--sc-canvas) 84%, transparent);
    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 72%, transparent);
            mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 72%, transparent); }
  .lh__scrim--left   { left: 0;  background: linear-gradient(to right, var(--lh-scrim) 62%, transparent); }
  .lh__scrim--right  { right: 0; background: linear-gradient(to left,  var(--lh-scrim) 62%, transparent); }
  .lh__scrim--center { left: 18vw; background: radial-gradient(60% 70% at 50% 50%, var(--lh-scrim) 55%, transparent); }
  .lh__floor { left: 0; right: 0; bottom: 0; height: 22vh; z-index: 50; pointer-events: none;
    background: linear-gradient(to bottom, transparent, var(--sc-canvas)); }
  /* Mobile: type rides above every plane so the subject never hides the promise. */
  @media (max-width: 860px) {
    .lh__copy { z-index: 40; top: 10vh; max-width: none; }
    .lh__scrim { z-index: 39; top: 0; height: 42vh; left: 0; right: 0; width: auto;
      background: linear-gradient(to bottom, color-mix(in srgb, var(--sc-canvas) 82%, transparent) 55%, transparent); }
    .lh__copy .sc-display, .lh__copy .sc-body { text-shadow: 0 2px 18px color-mix(in srgb, var(--sc-canvas) 85%, transparent); }
  }
  /* Wide subject on a portrait phone (lh--fit, set at build time): scale all planes alike so the whole
     subject fits, centre on it, and fade the plate's edges into the canvas. */
  @media (max-width: 860px) and (orientation: portrait) {
    .lh--fit .lh__plane {
      --lh-w: min(calc(100vw * 0.92 / var(--lh-subj-w)), calc((100vh + 2 * var(--lh-bleed)) * var(--lh-ar)));
      width: var(--lh-w); height: calc(var(--lh-w) / var(--lh-ar)); object-fit: fill;
      left: clamp(calc(100vw - var(--lh-w)), calc(50vw - var(--lh-subj-cx) * var(--lh-w)), 0px);
      top: auto; bottom: 12vh;
      -webkit-mask-image: linear-gradient(to bottom, transparent, #000 22%, #000 80%, transparent);
              mask-image: linear-gradient(to bottom, transparent, #000 22%, #000 80%, transparent); }
  }
  /* Z-sandwiched monumental cover title (between plane 0 and foreground plane 1+). */
  .lh--z-title .lh__copy { top: 22vh; }
  .lh--z-title .lh__copy .sc-display { font-size: clamp(4.4rem, min(1.5rem + 7vw, 18dvh), 11rem); line-height: 0.92; letter-spacing: -0.04em; }
  .lh--hide-chrome-top .lh__scrim { top: 6vh; }
  @supports ((animation-timeline: view()) and (animation-range: entry)) {
    @media (prefers-reduced-motion: no-preference) {
      .lh--css-scroll { view-timeline: --lh-view; }
      @keyframes lh-css-drift {
        from { transform: translateY(calc(var(--lh-rate, 0) * -40px)); }
        to   { transform: translateY(calc(var(--lh-rate, 0) *  40px)); }
      }
      .lh--css-scroll .lh__plane { animation: lh-css-drift linear both; animation-timeline: --lh-view; animation-range: entry 0% exit 100%; }
    }
  }
`;

function page(hero, title) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='%230b0b0d'/></svg>">
<link rel="stylesheet" href="scrollcraft.css">
<style>
  :root {
    --sc-canvas: #0b0b0d; --sc-surface: #141418; --sc-ink: #f3efe8; --sc-ink-soft: #9b978f;
    --sc-accent: #e8c66a; --sc-accent-ink: #0b0b0d;
    --sc-font-display: "Archivo", system-ui, sans-serif; --sc-font-text: "Geist", system-ui, sans-serif;
  }
${HERO_CSS}
  .after { min-height: 100vh; display: grid; place-items: center; padding: 10vh 6vw; }
</style>
</head>
<body>
<main>
${hero}
<section class="sc-section after" data-sc-act="flow"><p class="sc-body">Next section. Replace with the page's second beat.</p></section>
</main>
<script src="scrollcraft.js"></script>
<script>ScrollCraft.mount(document.body);</script>
</body>
</html>
`;
}

function collect(input) {
  if (input.includes(",")) return input.split(",").map((s) => resolve(s.trim()));
  const p = resolve(input);
  if (statSync(p).isDirectory())
    return readdirSync(p).filter((f) => extname(f).toLowerCase() === ".png").sort().map((f) => join(p, f));
  return [p];
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
  if (args.help || !args.in || (!args.out && !args.checkOnly)) {
    console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 20).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    process.exit(args.help ? 0 : 1);
  }
  const layers = analyse(collect(args.in));
  let planes;
  if (args.order) {
    planes = args.order.map((n) => {
      const l = layers.find((x) => x.name === n);
      if (!l) { console.error(`--order names a file that is not in --in: ${n}`); process.exit(1); }
      return l;
    });
  } else planes = autoOrder(layers);
  const dropped = layers.filter((l) => !planes.includes(l)).map((l) => ({ name: l.name, kind: l.kind }));
  const rates = args.rates ?? defaultRates(planes.length);
  if (rates.length !== planes.length) { console.error(`--rates has ${rates.length} values for ${planes.length} planes`); process.exit(1); }
  const issues = problems(planes, args);
  const report = {
    planes: planes.map((p, i) => ({ index: i, name: p.name, kind: p.kind, dims: p.dims, rate: rates[i],
      extent: p.extent ?? undefined, opaquePct: p.stats?.opaquePct ?? 100, transparentPct: p.stats?.transparentPct ?? 0, maxAlpha: p.stats?.maxAlpha ?? 255 })),
    dropped, textAfter: args.textAfter, issues,
  };
  const blocking = issues.some((x) => x.level === "block");
  if (args.checkOnly || blocking) {
    console.log(JSON.stringify(report, null, 2));
    process.exit(blocking ? 2 : 0);
  }
  if (!existsSync(join(ENGINE, "scrollcraft.js"))) { console.error(`engine not found at ${ENGINE}`); process.exit(1); }
  const out = resolve(args.out);
  mkdirSync(join(out, "assets"), { recursive: true });
  planes.forEach((p, i) => {
    let buf = readFileSync(p.file);
    if (args.fill?.includes(i)) buf = fillBelow(buf);
    // Content-hashed names: a phone holding old bytes under the same name never sees new art.
    const hash = createHash("sha1").update(buf).digest("hex").slice(0, 8);
    p.outName = `plane-${i}-${p.kind}-${hash}.png`;
    writeFileSync(join(out, "assets", p.outName), buf);
    report.planes[i].file = `assets/${p.outName}`;
  });
  args.anchor = chooseAnchor(planes, args.anchor);
  report.anchor = args.anchor;
  args.focus = focusX(planes);   // portrait screens crop sideways: keep the subject in frame
  report.focusX = args.focus;
  args.fit = mobileFit(planes, { bleed: maxTravel(rates) });   // wide subject → scale-to-fit on phones
  report.mobile = { mode: args.fit.fit ? "fit-subject" : "cover", ...args.fit };
  report.options = { zTitle: !!args.zTitle, hideChromeTop: !!args.hideChromeTop, cssScroll: !!args.cssScroll };
  const hero = heroMarkup(planes, rates, args);
  copyFileSync(join(ENGINE, "scrollcraft.js"), join(out, "scrollcraft.js"));
  copyFileSync(join(ENGINE, "scrollcraft.css"), join(out, "scrollcraft.css"));
  writeFileSync(join(out, "hero-snippet.html"), `<style>${HERO_CSS}</style>\n${hero}\n`);
  writeFileSync(join(out, "index.html"), page(hero, args.headline));
  writeFileSync(join(out, "layers-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, out, planes: report.planes.length, dropped: dropped.length, warnings: issues.length }, null, 2));
}

if (isMain(import.meta.url)) main();
