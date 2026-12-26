#!/usr/bin/env node
// creative-studio full-run smoke test — COSTS MONEY (≈ $0.25 at 1K). Run only after validate-skill.mjs passes.
// Drives the real nano-banana MCP server over stdio, exactly as an agent following the workflows would:
//   02 product hero from a reference photo → 03 decompose → layers-to-hero (gate + build) → 05 ad-compose.
//
//   node tests/e2e-live.mjs --photo <product photo.png> --out <dir> [--budget 0.35] [--playwright-dir <dir with playwright-core>]
//
// Stops before any call that could push spend past --budget. Writes <out>/e2e-report.json.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MCP = process.env.NANO_BANANA_MCP || path.resolve(SKILL, "../../nano-banana-mcp");
const sdk = (p) => import(pathToFileURL(path.join(MCP, "node_modules/@modelcontextprotocol/sdk/dist/esm", p)).href);
const { Client } = await sdk("client/index.js");
const { StdioClientTransport } = await sdk("client/stdio.js");

const argv = process.argv.slice(2);
const arg = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const PHOTO = path.resolve(arg("--photo", ""));
const OUT = path.resolve(arg("--out", "e2e-out"));
const BUDGET = Number(arg("--budget", "0.35"));
const PW = arg("--playwright-dir", process.cwd());
if (!fs.existsSync(PHOTO)) { console.error("--photo <product photo> is required"); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

// NB3 list prices per 1M tokens; never count below the per-image list price.
const RATE = { input: 1.5, textOut: 7.5, imageOut: 30 };
function realCost(u, floor) {
  if (!u) return floor;
  const by = u.output_tokens_by_modality || u.total_output_tokens_by_modality || [];
  let img = 0, txt = 0;
  for (const m of by) (/image/i.test(m.modality) ? (img += m.tokens ?? m.token_count ?? 0) : (txt += m.tokens ?? m.token_count ?? 0));
  if (!by.length) img = u.total_output_tokens ?? u.output_tokens ?? 0;
  const t = ((u.total_input_tokens ?? u.input_tokens ?? 0) * RATE.input + (txt + (u.total_thought_tokens ?? u.thought_tokens ?? 0)) * RATE.textOut + img * RATE.imageOut) / 1e6;
  return Math.max(t, floor || 0);
}

// The person who runs this test and names its --budget is approving that much for this one job.
const S = await import(pathToFileURL(path.join(SKILL, "scripts/lib/spend.mjs")).href);
S.setBudget({ job: "e2e-live", usd: BUDGET, via: "terminal", words: `e2e-live --budget ${BUDGET}` });

const client = new Client({ name: "creative-studio-e2e", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(SKILL, "mcp/server.mjs")], env: { ...process.env } }));

let spent = 0;
const report = { steps: [], budget: BUDGET };
async function paid(name, maxUsd, tool, args) {
  if (spent + maxUsd > BUDGET) throw new Error(`${name}: would exceed budget ($${spent.toFixed(3)} + ≤$${maxUsd} > $${BUDGET})`);
  console.log(`→ ${name}: ${tool} (≤ $${maxUsd})`);
  const t0 = Date.now();
  const r = await client.callTool({ name: tool, arguments: { ...args, job: "e2e-live" } }, undefined, { timeout: 600000 });
  const text = r.content?.find((c) => c.type === "text")?.text || "";
  if (r.isError) { if (!/Nothing was (?:sent or )?billed/.test(text)) spent += maxUsd; throw new Error(`${name} failed: ${text.slice(0, 400)}`); }
  const payload = JSON.parse(text);
  const usd = +realCost(payload.tokenUsage, payload.costUsd).toFixed(4);
  spent += usd;
  report.steps.push({ name, tool, usd, secs: (Date.now() - t0) / 1000, warnings: payload.warnings });
  console.log(`  ok $${usd} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return payload;
}
function free(name, cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  report.steps.push({ name, usd: 0, exit: r.status });
  console.log(`→ ${name}: exit ${r.status}`);
  if (r.status !== 0) throw new Error(`${name}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  return r.stdout;
}

// 01 brand kit (as the workflow writes it)
const brand = path.join(OUT, "BRAND.md");
fs.writeFileSync(brand, `# Brand — Glasswork\n## Palette\n- bg #0E1116 · deep blue-black\n- ink #F4EFE6 · warm white\n- accent #F2B33D · banana gold\n## Type\n- display: Fraunces 600\n- text: Inter\n`);
// Style preamble + Product fidelity + Scene composition — the templates in prompts/nb3-prompts.md, filled in.
const preamble = "Shot on a 85mm lens at f/5.6, eye-level camera. Soft window key from camera-left, gentle fill, subtle rim light. Seamless paper sweep in #0E1116 with soft graded falloff. Palette: #0E1116, #F4EFE6, #F2B33D. Mood: calm, premium, tactile. Natural material detail, true-to-life colour, no artificial gloss, no text, no watermark.";
const heroPrompt = `${preamble}\n\nThe product from the reference photos: a hand-blown clear glass banana sculpture, about 20 cm long. Reproduce it exactly — same silhouette, proportions, stem and base collar. Do not add, remove or restyle any feature. Product in the right third, front three-quarter view, occupying ~60% of the frame height; calm empty negative space on the left half for a headline. Grounded contact shadow on the sweep.`;

try {
  const hero = await paid("02 product hero (fidelity + copy space)", 0.08, "nano_banana_generate", {
    prompt: heroPrompt, intent: "product-hero", referenceImages: [PHOTO],
    aspectRatio: "16:9", imageSize: "1K", outputPath: path.join(OUT, "shots", "hero.png"),
  });
  const layersDir = path.join(OUT, "layers", "raw");
  const dec = await paid("03 decompose", 0.27, "nano_banana_decompose", {
    inputImagePath: hero.savedPath, layers: ["the glass banana", "its contact shadow"], imageSize: "1K", outputDir: layersDir,
  });
  report.layers = dec.layers.map((l) => ({ file: path.basename(l.savedPath), kind: l.kind, maxAlpha: l.alpha?.maxAlpha }));

  const L2H = path.join(SKILL, "scripts", "layers-to-hero.mjs");
  report.gate = JSON.parse(free("03 gate (--check-only)", process.execPath, [L2H, "--in", layersDir, "--out", path.join(OUT, "tmp"), "--check-only"]));
  free("03 build hero", process.execPath, [L2H, "--in", layersDir, "--out", path.join(OUT, "hero"), "--headline", "Glass you can almost taste", "--sub", "Hand-blown, one at a time."]);
  free("05 ad-compose (4 sizes)", process.execPath, [path.join(SKILL, "scripts", "ad-compose.mjs"), "--image", hero.savedPath, "--brand", brand,
    "--headline", "Glass you can almost taste", "--sub", "Hand-blown, one at a time.", "--cta", "Shop the drop", "--focus", "70% 50%", "--out", path.join(OUT, "ads")], { cwd: PW });
  report.ads = JSON.parse(fs.readFileSync(path.join(OUT, "ads", "ads-report.json"), "utf8"));
  report.ok = true;
} catch (e) {
  report.ok = false; report.error = e.message; console.error(e.message); process.exitCode = 1;
} finally {
  report.spentUsd = +spent.toFixed(4);
  fs.writeFileSync(path.join(OUT, "e2e-report.json"), JSON.stringify(report, null, 2));
  console.log(`spent $${report.spentUsd} of $${BUDGET} · report ${path.join(OUT, "e2e-report.json")}`);
  await client.close();
}
