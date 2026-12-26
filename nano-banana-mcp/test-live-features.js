// Live feature verification for NB3-specific capabilities. COSTS MONEY.
// Budget-guarded: real cost is computed from each response's token usage and the
// suite stops before any test that could push spend past BUDGET_USD.
//   node test-live-features.js [mask|cutout|svg|upscale|decompose|depth ...]
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { decodePng, imageDimensions, makeRectMask } from "./lib/image.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, "..", "assets", "live-test");
const BUDGET_USD = Number(process.env.NB_TEST_BUDGET_USD || 0.6);
fs.mkdirSync(OUT, { recursive: true });

// Google list prices for gemini-nano-banana-3 per 1M tokens (model page, 2026-12-09).
const RATE = { input: 1.5, textOut: 7.5, imageOut: 30 };
function realCost(usage, fallback) {
  if (!usage) return { usd: fallback, basis: "estimate" };
  const input = usage.total_input_tokens ?? usage.input_tokens ?? 0;
  const thought = usage.total_thought_tokens ?? usage.thought_tokens ?? 0;
  const byMod = usage.output_tokens_by_modality || usage.total_output_tokens_by_modality || [];
  let img = 0, txt = 0;
  for (const m of byMod) {
    if (/image/i.test(m.modality)) img += m.tokens ?? m.token_count ?? 0;
    else txt += m.tokens ?? m.token_count ?? 0;
  }
  if (!byMod.length) img = usage.total_output_tokens ?? usage.output_tokens ?? 0;
  const tokenUsd = (input * RATE.input + (txt + thought) * RATE.textOut + img * RATE.imageOut) / 1e6;
  // Never under-count: if field names drift and tokens read as 0, the list price still applies.
  const usd = Math.max(tokenUsd, fallback || 0);
  return { usd: Number(usd.toFixed(4)), basis: tokenUsd >= (fallback || 0) ? "tokens" : "list-price floor", input, thought, imageTokens: img, textTokens: txt };
}

import * as S from "../skills/creative-studio/scripts/lib/spend.mjs";
S.setBudget({ job: "live-test", usd: BUDGET_USD, via: "terminal", words: `test-live-features, NB_TEST_BUDGET_USD=${BUDGET_USD}` });
const client = new Client({ name: "live-features", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, "index.js")], env: { ...process.env } }));

let spent = 0;
const results = [];
async function run(name, maxCostUsd, fn) {
  if (spent + maxCostUsd > BUDGET_USD) {
    results.push({ name, status: "SKIPPED (budget)", spent });
    console.log(`  --  ${name}: skipped, would exceed $${BUDGET_USD} (spent $${spent.toFixed(4)})`);
    return;
  }
  const t0 = Date.now();
  try {
    const { payload, assertions } = await fn();
    const cost = realCost(payload.tokenUsage, payload.costUsd ?? maxCostUsd);
    spent += cost.usd;
    results.push({ name, status: "PASS", secs: (Date.now() - t0) / 1000, cost, assertions });
    console.log(`  ok  ${name}  $${cost.usd} (${cost.basis})  ${JSON.stringify(assertions)}`);
  } catch (e) {
    if (!/Nothing was (?:sent or )?billed/.test(e.message)) spent += maxCostUsd; // assume the worst unless it says nothing was billed
    results.push({ name, status: "FAIL", error: e.message });
    console.log(`  FAIL ${name}: ${e.message}`);
    process.exitCode = 1;
  }
}

async function tool(name, args) {
  const r = await client.callTool({ name, arguments: { ...args, job: "live-test" } });
  if (r.isError) throw new Error(r.content?.[0]?.text || "tool error");
  return JSON.parse(r.content[0].text);
}

const base = path.join(__dirname, "..", "assets", "nano-banana-3-test.png");
const want = new Set(process.argv.slice(2));
const on = (k) => want.size === 0 || want.has(k);
let cutoutPath;

// 1. Hard mask edit: drift outside the mask must be tiny, change inside must be large.
if (on("mask")) await run("mask edit respects base_image/mask roles", 0.08, async () => {
  const MASK = { x: 80, y: 80, width: 300, height: 300 };
  const maskPath = path.join(OUT, "mask-topleft.png");
  fs.writeFileSync(maskPath, makeRectMask(1024, 1024, [MASK]));
  const payload = await tool("nano_banana_edit", {
    prompt: "Add a small glowing amber crescent moon floating in the dark studio backdrop.",
    preserve: "everything outside the masked region",
    inputImagePath: base,
    maskImagePath: maskPath,
    imageSize: "1K",
    outputPath: path.join(OUT, "mask-edit.png"),
  });
  const a = decodePng(fs.readFileSync(base));
  const b = decodePng(fs.readFileSync(payload.savedPath));
  assert.ok(b, `output not a decodable PNG: ${payload.mimeType}`);
  assert.equal(b.width, a.width, "output width differs from base");
  let inSum = 0, inN = 0, outSum = 0, outN = 0;
  const band = 24; // edge pixels may shift for blending
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const inside = x >= MASK.x && x < MASK.x + MASK.width && y >= MASK.y && y < MASK.y + MASK.height;
    const nearEdge = x >= MASK.x - band && x < MASK.x + MASK.width + band && y >= MASK.y - band && y < MASK.y + MASK.height + band && !inside;
    if (nearEdge) continue;
    let d = 0;
    for (let c = 0; c < 3; c++) d += Math.abs(a.data[(y * a.width + x) * a.channels + c] - b.data[(y * b.width + x) * b.channels + c]);
    if (inside) { inSum += d / 3; inN++; } else { outSum += d / 3; outN++; }
  }
  const inside = inSum / inN, outside = outSum / outN;
  assert.ok(outside < 6, `outside-mask drift ${outside.toFixed(2)} too high`);
  assert.ok(inside > outside * 3, `inside change ${inside.toFixed(2)} not clearly above outside ${outside.toFixed(2)}`);
  return { payload, assertions: { insideMeanDiff: +inside.toFixed(2), outsideMeanDiff: +outside.toFixed(2) } };
});

// 2. Transparent cutout: real alpha, not an opaque RGBA.
if (on("cutout")) await run("transparent cutout has real alpha", 0.06, async () => {
  const payload = await tool("nano_banana_generate", {
    prompt: "A glossy red paper origami crane with crisp folds.",
    intent: "transparent-cutout",
    imageSize: "1K",
    thinkingLevel: "minimal",
    outputPath: path.join(OUT, "cutout-crane.png"),
  });
  cutoutPath = payload.savedPath;
  assert.equal(payload.mimeType, "image/png");
  assert.ok(payload.alpha?.hasAlphaChannel, "no alpha channel");
  assert.ok(payload.alpha.minAlpha < 16, `minAlpha ${payload.alpha.minAlpha}`);
  assert.ok(payload.alpha.transparentPct > 15 && payload.alpha.transparentPct < 97, `transparentPct ${payload.alpha.transparentPct}`);
  return { payload, assertions: payload.alpha };
});

// 3. Layered SVG with live, exact text.
if (on("svg")) await run("svg_layering returns editable SVG with exact labels", 0.08, async () => {
  const payload = await tool("nano_banana_svg", {
    prompt: 'A minimal 3-box left-to-right flow diagram on a light background. Boxes labelled exactly "CLIENT", "MCP SERVER", and "GEMINI API", joined by arrows. Bold sans-serif labels, no other text.',
    aspectRatio: "16:9",
    imageSize: "1K",
    outputPath: path.join(OUT, "flow.svg"),
  });
  assert.ok(payload.svgPath, `no SVG returned; warnings=${JSON.stringify(payload.warnings)}`);
  const svg = fs.readFileSync(payload.svgPath, "utf8");
  const missing = ["CLIENT", "MCP SERVER", "GEMINI API"].filter((l) => !svg.includes(l));
  assert.equal(missing.length, 0, `labels not live text: ${missing}`);
  return { payload, assertions: { svgBytes: payload.svgBytes, textElements: payload.textElements, groups: payload.groupIds?.length, preview: Boolean(payload.previewPath) } };
});

// 4. Upscale: content-preserving, ~2x pixels.
if (on("upscale")) await run("upscale 1K -> 2K", 0.07, async () => {
  const src = cutoutPath || base;
  const before = imageDimensions(fs.readFileSync(src));
  const payload = await tool("nano_banana_upscale", { inputImagePaths: [src], targetSize: "2K", outputDir: OUT });
  const after = payload.outputs[0].dimensions;
  assert.ok(after.width >= before.width * 1.8, `${before.width} -> ${after.width}`);
  return { payload, assertions: { before: `${before.width}x${before.height}`, after: `${after.width}x${after.height}` } };
});

// 5. Dense perception (prompt-steered depth map).
if (on("depth")) await run("dense-perception depth map, pixel-aligned", 0.09, async () => {
  const payload = await tool("nano_banana_edit", {
    prompt: "Output a metric depth map of this image.",
    intent: "dense-perception",
    inputImagePath: base,
    imageSize: "2K",
    outputPath: path.join(OUT, "depth.png"),
  });
  const d = imageDimensions(fs.readFileSync(payload.savedPath));
  assert.ok(Math.abs(d.width / d.height - 1) < 0.02, `aspect drifted: ${d.width}x${d.height}`);
  return { payload, assertions: { dims: `${d.width}x${d.height}`, mime: payload.mimeType } };
});

// 6. Layer decomposition (multi-image return).
if (on("decompose")) await run("decompose into named layers", 0.16, async () => {
  const payload = await tool("nano_banana_decompose", {
    inputImagePath: base,
    layers: ["the glass banana with its label"],
    imageSize: "1K",
    outputDir: path.join(OUT, "layers"),
  });
  assert.ok(payload.layers.length >= 2, `only ${payload.layers.length} layer(s)`);
  // A real object layer: transparent surroundings AND solid content (not just a faint pass).
  const fg = payload.layers.find((l) => l.kind === "object" && l.alpha.minAlpha < 16 && l.alpha.opaquePct > 2);
  assert.ok(fg, `no solid object layer: ${JSON.stringify(payload.layers.map((l) => [l.kind, l.alpha]))}`);
  return { payload, assertions: { layers: payload.layers.map((l) => l.kind), objectOpaquePct: fg.alpha.opaquePct } };
});

await client.close();
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ budgetUsd: BUDGET_USD, spentUsd: Number(spent.toFixed(4)), results }, null, 2));
console.log(`\nspent $${spent.toFixed(4)} of $${BUDGET_USD}`);
