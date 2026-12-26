#!/usr/bin/env node
// One Nano Banana image from a job file, for pipelines that run outside an MCP client (the demo hub's imagery step).
//   node plate.mjs <job.json>      → prints one JSON line {ok, out, usd, mime, text} or {ok:false, error}
//   node plate.mjs --check         → {ok, key} (is an API key visible to this process; nothing is sent or billed)
// job.json: { prompt, refs: [paths], aspectRatio: "16:9", imageSize: "2K", out: "<file>", job: "<name>", capUsd: 1,
//             model?: "<tier or id>" (default Nano Banana 3), thinkingLevel?: "high" }
// Needs an approval in the spending record that covers it (a budget for `job`, or NANO_BANANA_JOB_CAP_USD). `capUsd` is a
// ceiling, never an approval. A refused call sends nothing and costs nothing. Credentials come from the environment (launch it through your credential broker).
import fs from "node:fs";
import path from "node:path";
import { runImageInteraction, extractLastImage } from "./lib/gemini.js";
import { resolveModel, mapRatio, normalizeSize, resolveApiKey, MAX_REFERENCE_IMAGES } from "./lib/config.js";

const say = (o) => { process.stdout.write(JSON.stringify(o) + "\n"); };
const arg = process.argv[2];
if (!arg) { say({ ok: false, error: "usage: node plate.mjs <job.json> | --check" }); process.exit(2); }
if (arg === "--check") { say({ ok: true, key: Boolean(resolveApiKey()) }); process.exit(0); }

try {
  const job = JSON.parse(fs.readFileSync(arg, "utf8"));
  if (!job.prompt || !job.out) throw new Error("job needs prompt and out");
  const modelId = resolveModel(job.model);
  const size = normalizeSize(job.imageSize || "2K");
  const ratio = mapRatio(job.aspectRatio || "16:9");
  // A job name of our own: the limit is per demo, not per folder.
  const name = String(job.job || "_unfiled").replace(/[^a-z0-9-]/gi, "-").toLowerCase();
  const refs = (job.refs || []).filter((f) => fs.existsSync(f)).slice(0, MAX_REFERENCE_IMAGES);
  const warnings = [];
  const { raw, usd } = await runImageInteraction({ job: name, tool: "plate", jobMaxUsd: job.capUsd, modelId, prompt: job.prompt, imagePaths: refs, aspectRatio: ratio, imageSize: size, thinkingLevel: job.thinkingLevel, warnings });
  const img = extractLastImage(raw);
  if (!img) throw new Error("the model answered without an image" + (warnings.length ? ` (${warnings.join("; ")})` : ""));
  fs.mkdirSync(path.dirname(path.resolve(job.out)), { recursive: true });
  fs.writeFileSync(job.out, img.buffer);
  say({ ok: true, out: job.out, usd, mime: img.mimeType, text: (img.text || "").slice(0, 400), warnings });
} catch (e) {
  say({ ok: false, error: String(e?.message || e).slice(0, 500) });
  process.exit(1);
}
