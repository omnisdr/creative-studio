// Offline test suite — zero API spend. Covers image math, path handling, and every
// validation that must reject bad input BEFORE a paid call is made.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { sniffMime, imageDimensions, decodePng, encodePng, pngAlphaStats, makeRectMask } from "./lib/image.js";
import { resolveOutputPath, mapRatio, estimateCostUsd } from "./lib/config.js";
import { applyIntentToPrompt, INTENTS } from "./lib/intents.js";
import { loadImageBlocks, extractSvg, extractAllImages, buildRequest, realCostUsd } from "./lib/gemini.js";
import { mockGoogle } from "../skills/creative-studio/tests/lib/mock-google.mjs";
import * as S from "../skills/creative-studio/scripts/lib/spend.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nb-offline-"));
process.env.CREATIVE_STUDIO_DATA = path.join(tmp, "home");   // never touch this machine's real spending record
for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "NANO_BANANA_JOB_CAP_USD", "CREATIVE_STUDIO_KEYS"]) delete process.env[k];
let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

// --- image library -----------------------------------------------------------
await test("PNG encode/decode round-trips RGBA pixels", () => {
  const px = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 128, 9, 9, 9, 10]);
  const img = decodePng(encodePng(2, 2, 4, px));
  assert.equal(img.width, 2); assert.equal(img.channels, 4);
  assert.deepEqual([...img.data], [...px]);
});

await test("alpha stats: fully opaque RGBA is flagged as not transparent", () => {
  const s = pngAlphaStats(encodePng(4, 4, 4, new Uint8Array(64).fill(255)));
  assert.equal(s.minAlpha, 255); assert.equal(s.transparentPct, 0);
});

await test("alpha stats: half-transparent RGBA measured correctly", () => {
  const px = new Uint8Array(4 * 4 * 4).fill(200);
  for (let i = 3; i < 32; i += 4) px[i] = 0; // first 8 of 16 pixels empty
  const s = pngAlphaStats(encodePng(4, 4, 4, px));
  assert.equal(s.minAlpha, 0); assert.equal(s.transparentPct, 50);
});

await test("alpha stats: RGB PNG reports no alpha channel", () => {
  assert.equal(pngAlphaStats(encodePng(2, 2, 3, new Uint8Array(12))).hasAlphaChannel, false);
});

await test("decodes the real NB3 output PNG (filters 1–4 in the wild)", () => {
  const img = decodePng(fs.readFileSync(path.join(__dirname, "..", "assets", "nano-banana-3-test.png")));
  assert.equal(img.width, 1024); assert.equal(img.channels, 3);
  // Top-left corner of that render is near-black studio backdrop.
  assert.ok(img.data[0] < 60 && img.data[1] < 60 && img.data[2] < 60, `corner=${img.data.slice(0, 3)}`);
});

await test("JPEG dimensions parsed from the real (mislabelled) architecture render", () => {
  const buf = fs.readFileSync(path.join(__dirname, "..", "assets", "nano-banana-mcp-architecture.png"));
  assert.equal(sniffMime(buf), "image/jpeg");
  const d = imageDimensions(buf);
  assert.ok(d.width > d.height, `expected landscape 16:9, got ${d.width}x${d.height}`);
});

await test("mask: fractional regions map to exact pixels, white=edit", () => {
  const m = decodePng(makeRectMask(100, 50, [{ x: 0.5, y: 0, width: 0.5, height: 1 }]));
  assert.equal(m.channels, 1);
  assert.equal(m.data[0], 0);       // left half kept
  assert.equal(m.data[99], 255);    // right half editable
  assert.equal(m.data[49 * 100 + 50], 255);
});

await test("SVG sniffing and extraction from text or image blocks", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g id="title"><text>Hi</text></g></svg>';
  assert.equal(sniffMime(Buffer.from(`<?xml version="1.0"?>\n${svg}`)), "image/svg+xml");
  const asText = { steps: [{ type: "model_output", content: [{ type: "text", text: "Here:\n" + svg }] }] };
  const asImage = { steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/svg+xml", data: Buffer.from(svg).toString("base64") }] }] };
  assert.equal(extractSvg(asText), svg);
  assert.equal(extractSvg(asImage), svg);
});

await test("extractAllImages returns every layer in order", () => {
  const png = encodePng(1, 1, 4, new Uint8Array(4)).toString("base64");
  const r = { steps: [{ type: "model_output", content: [{ type: "image", data: png }, { type: "text", text: "x" }, { type: "image", data: png }] }] };
  assert.equal(extractAllImages(r).length, 2);
});

// --- request building --------------------------------------------------------
await test("mask roles become image_metadata annotations; plain refs stay unannotated", () => {
  const p = path.join(tmp, "b.png");
  fs.writeFileSync(p, encodePng(2, 2, 3, new Uint8Array(12)));
  const { interactionBlocks } = loadImageBlocks([{ path: p, role: "base_image" }, { path: p, role: "mask" }, p]);
  assert.deepEqual(interactionBlocks[0].annotations, [{ type: "image_metadata", reference_type: "base_image" }]);
  assert.equal(interactionBlocks[1].annotations[0].reference_type, "mask");
  assert.equal(interactionBlocks[2].annotations, undefined);
  assert.equal(interactionBlocks[0].mime_type, "image/png"); // sniffed, not guessed from extension
});

await test("transparent-cutout prompt never mentions a background", () => {
  const { finalPrompt } = applyIntentToPrompt({ prompt: "a glass banana", intent: "transparent-cutout" });
  assert.ok(!/background|checker/i.test(finalPrompt), finalPrompt);
});

await test("output path: extension corrected to match returned bytes", () => {
  const w = [];
  assert.ok(resolveOutputPath(path.join(tmp, "a.png"), "x", "image/jpeg", w).endsWith("a.jpg"));
  assert.equal(w.length, 1);
  assert.ok(resolveOutputPath(path.join(tmp, "a.jpeg"), "x", "image/jpeg").endsWith("a.jpeg"));
});

await test("ratio snapping and NB3 pricing", () => {
  assert.equal(mapRatio("1024:1024"), "1:1");
  assert.equal(mapRatio("1920:1080"), "16:9");
  assert.equal(estimateCostUsd("gemini-nano-banana-3", "2K"), 0.0504);
  assert.equal(estimateCostUsd("gemini-nano-banana-3", "8K", 2), 0.6804);
});

await test("every intent has a prefix and valid default size", () => {
  for (const i of Object.values(INTENTS)) {
    assert.ok(i.prefix?.length > 20, i.name);
    assert.ok(["512", "1K", "2K", "4K", "8K"].includes(i.defaultSize), i.name);
  }
});

await test("MCP contract: decompose keeps Layer 0 opaque (no transparentBackground) & thinking high", () => {
  const src = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
  const m = /"nano_banana_decompose"[\s\S]{0,1800}?runImageInteraction\(\{([\s\S]*?)\}\)/.exec(src);
  assert.ok(m, "nano_banana_decompose call not found");
  assert.ok(!/transparentBackground/.test(m[1]), "decompose must not set transparentBackground (breaks opaque Layer 0)");
  assert.match(m[1], /thinkingLevel:\s*"high"/, "decompose must default to thinkingLevel: high");
});

await test("MCP contract: upscale sends empty prompt and no aspectRatio", () => {
  const src = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
  const m = /"nano_banana_upscale"[\s\S]{0,1200}?runImageInteraction\(\{([\s\S]*?)\}\)/.exec(src);
  assert.ok(m, "nano_banana_upscale call not found");
  assert.match(m[1], /prompt:\s*""/, "upscale must send empty prompt");
  assert.match(m[1], /task:\s*"upscale"/);
  assert.ok(!/aspectRatio/.test(m[1]), "upscale must not send aspectRatio");
});

// SERVER=packed runs the same checks against the single-file build the plugin ships.
const SERVER = process.env.SERVER === "packed" ? path.join(__dirname, "../skills/creative-studio/mcp/server.mjs") : path.join(__dirname, "index.js");
// --- MCP server: validation must fail before any API call ---------------------
const client = new Client({ name: "offline-test", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env: { ...process.env } }));
const call = (name, args) => client.callTool({ name, arguments: args });
const errText = (r) => (r.isError ? r.content?.[0]?.text || "" : "");

const PLATE = path.join(path.dirname(SERVER), "plate.mjs");
const base = path.join(__dirname, "..", "assets", "nano-banana-3-test.png");

await test("server lists every tool, each with a title and money hints", async () => {
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const n of ["nano_banana_upscale", "nano_banana_svg", "nano_banana_decompose", "nano_banana_make_mask"]) assert.ok(names.includes(n), n);
  assert.equal(names.length, 18);
  for (const t of (await client.listTools()).tools) { assert.ok(t.title, t.name); assert.equal(typeof t.annotations.readOnlyHint, "boolean", t.name); assert.ok(t.description.length < 700, t.name); }
});

await test("make_mask writes a mask matching the base size", async () => {
  const out = path.join(tmp, "m.png");
  const r = JSON.parse((await call("nano_banana_make_mask", { baseImagePath: base, regions: [{ x: 0.1, y: 0.1, width: 0.25, height: 0.25 }], outputPath: out })).content[0].text);
  assert.equal(r.width, 1024);
  const d = imageDimensions(fs.readFileSync(out));
  assert.deepEqual([d.width, d.height], [1024, 1024]);
});

await test("edit rejects mask without base image (no API call)", async () => {
  const r = await call("nano_banana_edit", { prompt: "x", maskImagePath: base });
  assert.match(errText(r), /requires inputImagePath/);
});

await test("edit rejects mask with wrong pixel size (no API call)", async () => {
  const small = path.join(tmp, "small-mask.png");
  fs.writeFileSync(small, makeRectMask(512, 512, [{ x: 0, y: 0, width: 10, height: 10 }]));
  const r = await call("nano_banana_edit", { prompt: "x", inputImagePath: base, maskImagePath: small });
  assert.match(errText(r), /must match exactly/);
});

await test("edit rejects a JPEG mask (must be lossless PNG)", async () => {
  const jpg = path.join(__dirname, "..", "assets", "nano-banana-mcp-architecture.png");
  const r = await call("nano_banana_edit", { prompt: "x", inputImagePath: base, maskImagePath: jpg });
  assert.match(errText(r), /lossless PNG/);
});

await test("thinkingLevel rejects 'low' (not an NB3 level)", async () => {
  const r = await call("nano_banana_generate", { prompt: "x", thinkingLevel: "low" });
  assert.ok(r.isError, "expected schema rejection");
});

await test("jobs come from creative/<job>/ paths", async () => {
  const { jobOf } = await import("./lib/config.js");
  assert.equal(jobOf({ outputPath: "/x/creative/Linden-Lane/hero.png" }), "linden-lane");
  assert.equal(jobOf({ referenceImages: ["C:\\w\\creative\\abc\\a.png"] }), "abc");
  assert.equal(jobOf({ prompt: "no path" }), "_unfiled");
});

await test("requests: nothing is kept at Google unless a follow-up edit needs it; upscale sends no words", () => {
  const r = buildRequest({ modelId: "m", prompt: "p", imageSize: "2K", aspectRatio: "1:1" });
  assert.deepEqual(r, { model: "m", input: "p", store: false, response_format: { type: "image", aspect_ratio: "1:1", image_size: "2K" } });
  const u = buildRequest({ modelId: "m", prompt: "p", blocks: [{ type: "image" }], task: "upscale", imageSize: "4K", aspectRatio: "1:1" });
  assert.deepEqual(u.input, [{ type: "image" }]); assert.equal(u.response_format.aspect_ratio, undefined);
});

await test("the recorded cost adds what Google reports for reading and thinking", () => {
  const c = realCostUsd("gemini-nano-banana-3", "2K", 1, { total_input_tokens: 1000, total_output_tokens: 1700, total_thought_tokens: 200, output_tokens_by_modality: [{ modality: "image", tokens: 1680 }] });
  assert.equal(+c.toFixed(6), +(0.0504 + (1000 * 1.5 + 220 * 7.5) / 1e6).toFixed(6));
});

// --- money: a stand-in for Google, and an app that answers the approval form ---
async function studio({ env = {}, answer, on } = {}) {
  const g = await mockGoogle(on), asked = [];
  const c = new Client({ name: "money-test", version: "1.0.0" }, answer ? { capabilities: { elicitation: {} } } : {});
  if (answer) c.setRequestHandler(ElicitRequestSchema, async (r) => { asked.push(r.params); const a = answer(r.params, asked.length); return a ? { action: "accept", content: { choice: a } } : { action: "decline" }; });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env: { ...process.env, GEMINI_API_KEY: "test-key", CREATIVE_STUDIO_GOOGLE_BASE: g.base, ...env } }));
  return { g, asked, c, call: (name, args) => c.callTool({ name, arguments: args }), end: async () => { await c.close(); await g.close(); } };
}
const out = (job, f = "x.png") => path.join(tmp, "creative", job, f);

await test("a limit in the environment, or in the team keys file, stops a call before anything is sent", async () => {
  const s = await studio({ env: { NANO_BANANA_JOB_CAP_USD: "0.01" } });
  assert.match(errText(await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-cap") })), /Spend cap reached for job "zz-cap"/); assert.equal(s.g.seen.length, 0); await s.end();
  const keys = path.join(tmp, "team-keys.env"); fs.writeFileSync(keys, "GEMINI_API_KEY=offline-test\nNANO_BANANA_JOB_CAP_USD=0.01\n");
  const k = await studio({ env: { CREATIVE_STUDIO_KEYS: keys, GEMINI_API_KEY: "" } });
  assert.match(errText(await k.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-keys") })), /Spend cap reached for job "zz-keys"/); await k.end();
});

await test("an app with no approval form: refused, with the price and how to ask", async () => {
  const s = await studio(), r = errText(await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-noform") }));
  assert.match(r, /\$0\.06, at most \$0\.08/); assert.match(r, /ask in the chat/); assert.equal(s.g.seen.length, 0); await s.end();
});

await test("approval form: no means nothing is sent; yes makes the image and records the cost", async () => {
  const s = await studio({ answer: (_, n) => (n === 1 ? "no" : "once") });
  assert.match(errText(await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-form") })), /didn't approve/); assert.equal(s.g.seen.length, 0);
  const r = await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-form") }); assert.ok(!r.isError, errText(r));
  assert.ok(fs.existsSync(out("zz-form"))); assert.equal(s.asked.length, 2); assert.match(s.asked[1].message, /about \$0\.06, at most \$0\.08/);
  assert.equal(S.receipt("zz-form").calls.length, 1); assert.equal(S.receipt("zz-form").approvals[0].via, "form"); await s.end();
});

await test("one yes to a job budget covers calls sent side by side: the user is asked once", async () => {
  const s = await studio({ answer: () => "job" });
  const r = await Promise.all([1, 2, 3, 4].map((n) => s.call("nano_banana_generate", { prompt: `p${n}`, outputPath: out("zz-many", `${n}.png`) })));
  assert.ok(r.every((x) => !x.isError), r.map(errText).join()); assert.equal(s.asked.length, 1); await s.end();
});

await test("fourteen images to enlarge are priced as fourteen", async () => {
  const f = out("zz-14", "in.png"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, encodePng(4, 4, 3, new Uint8Array(48)));
  S.setBudget({ job: "zz-14", usd: 0.5, via: "test" }); const s = await studio();
  assert.match(errText(await s.call("nano_banana_upscale", { inputImagePaths: Array(14).fill(f), targetSize: "2K" })), /about \$0\.7\d/); assert.equal(s.g.seen.length, 0); await s.end();
});

await test("an icon set that isn't covered stops before its first icon", async () => {
  S.setBudget({ job: "zz-icons", usd: 0.06, via: "test" }); const s = await studio();
  assert.ok((await s.call("nano_banana_icon_set", { prompts: ["a", "b", "c"], outputDir: path.dirname(out("zz-icons")) })).isError); assert.equal(s.g.seen.length, 0); await s.end();
});

await test("estimate, approve, make a voice-over and music, then read the receipt", async () => {
  const s = await studio({ answer: () => "yes" });
  const e = JSON.parse((await s.call("studio_estimate", { job: "zz-flow", items: [{ kind: "voice", script: "Hello there" }, { kind: "music" }] })).content[0].text);
  assert.equal(e.alreadyCovered, false); assert.match(e.showTheUser, /At most/);
  assert.ok(!(await s.call("studio_approve_spend", { estimateId: e.estimateId })).isError);
  assert.ok(!(await s.call("studio_voice", { script: "Hello there", outputPath: out("zz-flow", "vo.wav") })).isError);
  assert.ok(!(await s.call("studio_music", { description: "Instrumental only, no vocals", outputPath: out("zz-flow", "bed.mp3") })).isError);
  assert.equal(s.asked.length, 1); assert.match((await s.call("studio_spending", { job: "zz-flow" })).content[0].text, /music track/); await s.end();
});

await test("Google's error gives the money back and is not hidden by a second paid try", async () => {
  S.setBudget({ job: "zz-err", usd: 1, via: "test" }); const s = await studio({ on: () => ({ status: 400, json: { error: { message: "unsafe" } } }) });
  assert.match(errText(await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-err") })), /unsafe/);
  assert.equal(s.g.seen.length, 1); assert.equal(S.receipt("zz-err").spentMicro, 0); await s.end();
});

await test("reference pictures: phone formats go through with the right type, and a file that isn't one is refused for free", async () => {
  S.setBudget({ job: "zz-ref", usd: 5, via: "test" }); const s = await studio(), f = (n, b) => { const p = path.join(tmp, n); fs.writeFileSync(p, b); return p; };
  const pad = Buffer.alloc(16), gif = f("a.jpg", Buffer.concat([Buffer.from("GIF89a"), pad])), heic = f("b.jpg", Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), pad]));
  await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-ref"), referenceImages: [gif, heic] });
  assert.equal(s.g.seen.length, 1); const sent = JSON.stringify(s.g.seen[0].body); assert.match(sent, /image\/gif/); assert.match(sent, /image\/heic/);
  for (const bad of [f("logo.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>"), f("notes.png", "these are only words")]) assert.match(errText(await s.call("nano_banana_generate", { prompt: "x", outputPath: out("zz-ref"), referenceImages: [bad] })), /isn't a picture/);
  assert.equal(s.g.seen.length, 1); await s.end();
});

await test("plate.mjs: capUsd is a ceiling, never an approval", async () => {
  const g = await mockGoogle(), jf = path.join(tmp, "job.json"), run = async (o) => { fs.writeFileSync(jf, JSON.stringify({ prompt: "x", out: out("zz-plate"), job: "zz-plate", ...o })); const { spawn } = await import("node:child_process"); return new Promise((r) => { let b = ""; const c = spawn(process.execPath, [PLATE, jf], { env: { ...process.env, GEMINI_API_KEY: "k", CREATIVE_STUDIO_GOOGLE_BASE: g.base } }); c.stdout.on("data", (d) => (b += d)); c.on("close", () => r(JSON.parse(b))); }); };
  assert.match((await run({ capUsd: 5 })).error, /Nobody has approved/); S.setBudget({ job: "zz-plate", usd: 5, via: "test" });
  assert.match((await run({ capUsd: 0.01 })).error, /Spend cap reached/); assert.equal((await run({ capUsd: 1 })).ok, true); assert.equal(g.seen.length, 1); await g.close();
});

await client.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
