#!/usr/bin/env node
// creative-studio validation — zero API spend. Run after editing anything in this skill.
//
//   node tests/validate-skill.mjs            structure, links, intake rules, MCP names, script unit tests,
//                                            herk cut pipeline on a synthetic transcript, bridge CLI; then the
//                                            other test files next to it and the add-ons' own tests
//   node tests/validate-skill.mjs --render   also renders with Chrome (ad-compose) and ffmpeg (cut video) — still $0
//   node tests/validate-skill.mjs --only     this file alone
//
// Exit 0 when everything passes.

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkDocs, harness } from "./lib/harness.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RENDER = process.argv.includes("--render");
const HX = harness(SKILL);
const { TMP, t, imp, read, node } = HX;
const { OWN_DOCS } = await checkDocs(HX, { extraDocs: ["prompts/nb3-prompts.md"], workflows: ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09"] });

console.log("\n# MCP references match the real server");

const mcpIndex = [path.join(SKILL, "../../nano-banana-mcp/index.js"), path.join(SKILL, "../../../nano-banana-mcp/index.js"), process.env.NANO_BANANA_MCP && path.join(process.env.NANO_BANANA_MCP, "index.js")]
  .find((p) => p && fs.existsSync(p));
await t("nano-banana server found", () => assert.ok(mcpIndex, "set NANO_BANANA_MCP to run these checks"));
if (mcpIndex) {
  const src = ["index.js", "lib/studio-tools.js"].map((f) => fs.readFileSync(path.join(path.dirname(mcpIndex), f), "utf8")).join("\n");
  const tools = new Set([...src.matchAll(/^\s*tool\(\s*"([a-z_]+)"/gm)].map((m) => m[1]));
  await t("every nano_banana_* and studio_* tool named in docs exists", () => {
    const bad = [];
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/\b(?:nano_banana|studio)_[a-z_]+/g)) if (!tools.has(m[0])) bad.push(`${d}: ${m[0]}`);
    assert.deepEqual([...new Set(bad)], []);
  });
  await t("every `param: value` given to a tool is a real schema field", () => {
    const fields = new Set([...src.matchAll(/\b([a-zA-Z]+): z\b/g)].map((m) => m[1]));
    const notParams = new Set(["preserve"]); // checked below explicitly
    const bad = [];
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/`([a-z][a-zA-Z]+): [^`]+`/g)) {
      const k = m[1];
      if (["header", "name", "description", "prompt", "fix", "intent", "level", "bg", "ink", "accent", "display", "text", "path"].includes(k) && !fields.has(k)) continue;
      if (fields.has(k) || notParams.has(k)) continue;
      // result fields (e.g. `hasAlphaChannel: true`) are fine when a real source emits them
      const emitters = [src, ...["lib/image.js"].map((f) => path.join(path.dirname(mcpIndex), f)), ...fs.readdirSync(path.join(SKILL, "scripts"), { recursive: true }).map(String).filter((f) => f.endsWith(".mjs")).map((f) => path.join(SKILL, "scripts", f))]
        .map((x) => (x.length < 400 && fs.existsSync(x) ? fs.readFileSync(x, "utf8") : x));
      if (!emitters.some((e) => new RegExp(`\\b${k}\\b`).test(e))) bad.push(`${d}: ${k}`);
    }
    assert.ok(fields.has("preserve") && fields.has("noText") && fields.has("referenceImages"), "expected core fields missing");
    assert.deepEqual([...new Set(bad)], []);
  });
  await t("intents named in docs exist", async () => {
    const { INTENTS } = await import(pathToFileURL(path.join(path.dirname(mcpIndex), "lib", "intents.js")).href);
    const bad = [];
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/intent: "([a-z-]+)"/g)) if (!INTENTS[m[1]]) bad.push(`${d}: ${m[1]}`);
    assert.deepEqual([...new Set(bad)], []);
  });
  await t("prices people read (README, workflow 02) match the price table", async () => {
    const { price } = await imp("scripts/lib/spend.mjs"), nb3 = Object.fromEntries(["1K", "2K", "4K", "8K"].map((tier) => [tier, price({ kind: "image", model: "gemini-nano-banana-3", tier }).totalMicro / 1e6])), cents = (n) => Math.round(n * 100);
    for (const size of ["4K", "8K"]) assert.ok(read("workflows/02-product-shots.md").includes(`about ${cents(nb3[size])} cents`), `workflow 02 should say "about ${cents(nb3[size])} cents"`);
    const readme = path.join(SKILL, "../../README.md");
    if (fs.existsSync(readme)) for (const size of ["1K", "2K", "4K"]) assert.ok(fs.readFileSync(readme, "utf8").includes(`$${nb3[size].toFixed(2)}`), `README should give the ${size} price as $${nb3[size].toFixed(2)}`);
  });
}

console.log("\n# scripts — unit tests");

const png = await imp("scripts/lib/png.mjs");
function rgbaPng(w, h, fn) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 4);
  return png.encodePng(w, h, 4, data);
}
const W = 64, H = 40;
const fx = path.join(TMP, "planes");
fs.mkdirSync(fx);
fs.writeFileSync(path.join(fx, "a-bg.png"), rgbaPng(W, H, () => [40, 60, 90, 255]));
fs.writeFileSync(path.join(fx, "b-subject.png"), rgbaPng(W, H, (x, y) => (x > 38 && x < 58 && y > 8 ? [200, 40, 40, 255] : [0, 0, 0, 0])));
fs.writeFileSync(path.join(fx, "c-mist.png"), rgbaPng(W, H, (x, y) => (y > 28 ? [255, 255, 255, 90] : [0, 0, 0, 0])));
fs.writeFileSync(path.join(fx, "d-empty.png"), rgbaPng(W, H, () => [0, 0, 0, 3]));

const L = await imp("scripts/layers-to-hero.mjs");
await t("classify by alpha: background / subject / atmosphere / empty", () => {
  const kinds = L.analyse(fs.readdirSync(fx).sort().map((f) => path.join(fx, f))).map((p) => p.kind);
  assert.deepEqual(kinds, ["background", "subject", "atmosphere", "empty"]);
});
await t("autoOrder drops empty, puts background first and atmosphere last", () => {
  const order = L.autoOrder(L.analyse(fs.readdirSync(fx).map((f) => path.join(fx, f)))).map((p) => p.kind);
  assert.deepEqual(order, ["background", "subject", "atmosphere"]);
});
await t("chooseAnchor puts copy on the free side (subject right → copy left)", () => {
  const planes = L.analyse([path.join(fx, "b-subject.png")]);
  assert.equal(L.chooseAnchor(planes), "left");
  assert.equal(L.chooseAnchor(planes, "center"), "center");
});
await t("focusX centres the mobile crop on the subject (right subject → > 50, none → 50)", () => {
  const f = L.focusX(L.analyse([path.join(fx, "a-bg.png"), path.join(fx, "b-subject.png")]));
  assert.ok(f > 50 && f <= 100, `focusX ${f}`);
  assert.equal(L.focusX(L.analyse([path.join(fx, "a-bg.png")])), 50);
});
await t("mobileFit: wide subject on a 16:9 plane → fit-subject; narrow subject or no subject → cover", () => {
  const plane = (minX, maxX) => ({ kind: "subject", dims: { width: 1600, height: 900 }, extent: { minX, maxX, cx: (minX + maxX) / 2 } });
  const wide = L.mobileFit([plane(0.45, 0.85)], { bleed: 72 });
  assert.equal(wide.fit, true); assert.equal(wide.span, 0.4); assert.ok(wide.visible > 0.2 && wide.visible < 0.25);
  assert.equal(L.mobileFit([plane(0.6, 0.7)], { bleed: 72 }).fit, false);
  assert.equal(L.mobileFit([{ kind: "background", dims: { width: 1600, height: 900 } }]).fit, false);
  assert.equal(L.mobileFit([{ ...plane(0.2, 0.8), dims: { width: 900, height: 1600 } }]).fit, false); // portrait plane shows ~70% of its width
});
await t("defaultRates spread -1.2 → 0.3", () => assert.deepEqual(L.defaultRates(4), [-1.2, -0.7, -0.2, 0.3]));
await t("problems blocks an opaque non-back plane and a size mismatch", () => {
  const two = L.analyse([path.join(fx, "b-subject.png"), path.join(fx, "a-bg.png")]);
  assert.ok(L.problems(two).some((p) => p.level === "block" && /fully opaque/.test(p.msg)));
  fs.writeFileSync(path.join(TMP, "small.png"), rgbaPng(32, 20, (x) => (x > 20 ? [200, 40, 40, 255] : [0, 0, 0, 0])));
  const mm = L.analyse([path.join(fx, "a-bg.png"), path.join(TMP, "small.png")]);
  assert.ok(L.problems(mm).some((p) => /pixel-aligned/.test(p.msg)));
  assert.ok(!L.problems(mm, { allowMismatch: true }).some((p) => /pixel-aligned/.test(p.msg)));
});
await t("fillBelow makes a ridge solid below its silhouette", () => {
  const ridge = rgbaPng(8, 8, (x, y) => (y === 2 ? [10, 20, 30, 255] : [0, 0, 0, 0]));
  const out = png.decodePng(L.fillBelow(ridge));
  assert.equal(out.data[(7 * 8 + 3) * 4 + 3], 255);
  assert.equal(out.data[(1 * 8 + 3) * 4 + 3], 0);
});
await t("CLI --check-only: exit 0 on good planes, exit 2 on blocking problems", () => {
  const ok = node([path.join(SKILL, "scripts/layers-to-hero.mjs"), "--in", fx, "--out", path.join(TMP, "x"), "--check-only"]);
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);
  assert.ok(!fs.existsSync(path.join(TMP, "x")), "--check-only must not write");
  const bad = node([path.join(SKILL, "scripts/layers-to-hero.mjs"), "--in", `${path.join(fx, "a-bg.png")},${path.join(TMP, "small.png")}`, "--out", path.join(TMP, "y"), "--check-only"]);
  assert.equal(bad.status, 2, bad.stdout);
});
await t("CLI build writes hero (hashed planes, engine, snippet, report) with sticky-safe markup", () => {
  const out = path.join(TMP, "hero");
  const r = node([path.join(SKILL, "scripts/layers-to-hero.mjs"), "--in", fx, "--out", out, "--headline", "Test <headline>"]);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  for (const f of ["index.html", "hero-snippet.html", "scrollcraft.js", "scrollcraft.css", "layers-report.json"]) assert.ok(fs.existsSync(path.join(out, f)), f);
  const planes = fs.readdirSync(path.join(out, "assets"));
  assert.equal(planes.length, 3);
  assert.ok(planes.every((p) => /^plane-\d-(background|subject|atmosphere)-[0-9a-f]{8}\.png$/.test(p)), planes.join());
  const html = fs.readFileSync(path.join(out, "hero-snippet.html"), "utf8");
  assert.match(html, /data-sc-act="pin"/);
  assert.match(html, /data-sc-parallax="-1\.2"/);
  assert.match(html, /Test &lt;headline&gt;/, "headline must be escaped");
  const css = fs.readFileSync(path.join(out, "index.html"), "utf8");
  assert.doesNotMatch(css, /\.lh__stage\s*\{[^}]*position\s*:/, "stage must not set position (engine makes it sticky)");
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, "layers-report.json"), "utf8")).anchor, "left");
});

const A = await imp("scripts/ad-compose.mjs");
await t("ad-compose contrast math (WCAG): black/white = 21, same = 1", () => {
  assert.equal(+A.contrast([0, 0, 0], [255, 255, 255]).toFixed(1), 21);
  assert.equal(A.contrast([90, 90, 90], [90, 90, 90]), 1);
});
await t("ad-compose parses the 01-brand-kit BRAND.md template", () => {
  const b = A.parseBrand("## Palette\n- bg #0A0806  · background\n- ink #F5EBDD · text\n- accent #FF5A3D · warmth\n## Type\n- display: Instrument Serif 400 (Google Fonts)\n- text: Inter\n");
  assert.deepEqual(b, { bg: "#0A0806", ink: "#F5EBDD", accent: "#FF5A3D", display: "Instrument Serif", text: "Inter", displayWeight: 400 });
});
await t("ad-compose safe zones and auto layout per ratio", () => {
  assert.deepEqual(A.safeZone(1080, 1920), { top: 0.14, bottom: 0.34, side: 0.11, right: 0.17 });
  assert.equal(A.autoLayout(1200, 628), "left");
  assert.equal(A.autoLayout(1080, 1350), "bottom");
  assert.equal(A.autoLayout(1080, 1920), "top"); assert.equal(A.focusFor(undefined, { natural: { w: 2000, h: 1000 }, centre: { x: 0.75, y: 0.5 } }, 500, 500), "100% 50%"); assert.equal(A.focusFor("10% 20%", {}, 1, 1), "10% 20%");
  assert.deepEqual(A.layoutCandidates(1080, 1080), ["bottom", "top", "left", "right"]);
  assert.deepEqual(A.layoutCandidates(1200, 628), ["left", "right", "bottom", "top"]);
});
await t("ad-compose worstContrast grades light ink against the brightest patch", () => {
  const img = png.decodePng(rgbaPng(40, 40, (x) => (x < 20 ? [0, 0, 0, 255] : [255, 255, 255, 255])));
  assert.ok(A.worstContrast(img, { x: 0, y: 0, width: 18, height: 40 }, [255, 255, 255]) > 20);
  assert.ok(A.worstContrast(img, { x: 0, y: 0, width: 40, height: 40 }, [255, 255, 255]) < 1.1);
});
await t("ad-compose cropShare flags the 16:9 → 9:16 ratio trap", () => {
  assert.equal(A.cropShare({ w: 1920, h: 1080 }, 1080, 1920), 0.316);
  assert.equal(A.cropShare({ w: 1080, h: 1350 }, 1080, 1920), 0.703);
  assert.equal(A.cropShare({ w: 1000, h: 1000 }, 1080, 1080), 1);
  assert.equal(A.cropShare(null, 1080, 1080), null);
});
const LY = await imp("scripts/lyria-music.mjs");
await t("lyria-music extracts audio from an Interactions response", () => {
  const r = { steps: [{ type: "user_input" }, { type: "model_output", content: [{ type: "text", text: "<instrumental>" }, { type: "audio", data: "QUJD", mime_type: "audio/mpeg" }] }] };
  assert.deepEqual(LY.extractAudio(r), { data: "QUJD", mime: "audio/mpeg", text: "<instrumental>" });
  assert.equal(LY.extractAudio({ steps: [] }), null);
  assert.equal(LY.extractAudio({ output_audio: { data: "QQ==" } }).mime, "audio/mpeg");
  assert.equal(LY.PRICES["lyria-3-clip-preview"], 0.04);
});
const TTS = await imp("scripts/tts-gemini.mjs");
await t("tts-gemini unwraps RIFF/WAVE and drops trailing provenance chunks", () => {
  const pcm = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]);
  const c2pa = Buffer.concat([Buffer.from("C2PA"), Buffer.from([8, 0, 0, 0]), Buffer.alloc(8, 0xaa)]);
  const wrapped = Buffer.concat([TTS.pcmToWav(pcm, 24000), c2pa]);
  const inner = TTS.unwrapWav(wrapped);
  assert.equal(inner.rate, 24000);
  assert.deepEqual(inner.pcm, pcm);
  assert.equal(TTS.unwrapWav(Buffer.from("raw-pcm")), null);
});
const RV = await imp("scripts/remake-vo.mjs");
await t("remake-vo compresses long pauses with equal-power crossfades and punctuation breaths", () => {
  const sr = 1000; // 1 kHz synthetic signal: 0.2s tone + 0.8s silence + 0.2s tone
  const x = new Float32Array(1200);
  for (let i = 0; i < 200; i++) x[i] = 12000 * Math.sin(i * 0.4);
  for (let i = 1000; i < 1200; i++) x[i] = 12000 * Math.sin(i * 0.4);
  const spans = RV.findVoiceSpans(x, sr, { maxPause: 0.20, frameSec: 0.01, head: 0.02, tail: 0.05, xfade: 0.01 });
  assert.equal(spans.length, 2, "0.8s pause should split into 2 spans");
  const joined = RV.joinSpansCrossfade(x, spans, sr, { xfade: 0.01, fadeIn: 0.005, fadeOut: 0.02 });
  assert.ok(joined.length < x.length - 400, "compressed audio should be significantly shorter");
  assert.equal(RV.gapAfterText("Done."), 0.38);
  assert.equal(RV.gapAfterText("Wait,"), 0.20);
  assert.equal(RV.gapAfterText("Next"), 0.06);
  const plan = RV.planSmoothPlacements([{ id: "A", text: "Hi." }, { id: "B", text: "Bye." }], [1.1, 1.1], { tempo: 1.0, tail: 0.1, start: 0.1, hold: 1.5 });
  assert.equal(plan.lines[0].at, 0.1);
  assert.equal(plan.lines[1].at, 1.48); // 0.1 + 1.0 speech + 0.38 gap
  assert.equal(plan.end, 3.98);         // 1.48 + 1.0 speech + 1.5 hold
});
const RT = await imp("scripts/remake-timeline.mjs");
await t("remake-timeline re-anchors cuts to words, enforces minShot, and merges flash captions", () => {
  const oldW = [{ w: "One", s: 0.0, e: 0.3, seg: "A" }, { w: "two", s: 1.0, e: 1.3, seg: "A" }];
  const newW = [{ w: "One", s: 0.1, e: 0.4, seg: "A" }, { w: "two", s: 1.4, e: 1.7, seg: "A" }];
  const remapped = RT.remapCutsToWords([0, 1.05], oldW, newW);
  assert.deepEqual(remapped, [0, 1.45]);
  const enf = RT.enforceMinShot([0, 0.4, 3.0], [{ v: "short" }, { v: "long" }], 1.0);
  assert.deepEqual(enf.cuts, [0, 1.0, 3.0]);
  assert.equal(enf.shots.length, 2);
  const caps = RT.buildCaptions([
    { w: "Fast.", s: 0.0, e: 0.3, seg: "A" },
    { w: "Next", s: 0.35, e: 0.8, seg: "A" },
    { w: "line.", s: 0.82, e: 1.2, seg: "A" },
  ], 2.0, { minCap: 0.7, maxMergedChars: 32 });
  assert.equal(caps.length, 1, "sub-0.7s caption should merge with same-segment neighbour");
  assert.deepEqual(RT.snapToFrames([0.33333, 1.01666], 30), [10 / 30, 30 / 30]);
});
const RR = await imp("scripts/remake-render.mjs");
await t("remake-render computes shot midpoints and picks aac_mf on Windows", () => {
  const mids = RR.computeFrameTimes({ shots: [{ a: 0, b: 2 }, { a: 2, b: 5 }], fps: 30, end: 5 }, { midpoints: true });
  assert.deepEqual(mids, [1, 3.5]);
  assert.equal(RR.computeFrameTimes({ fps: 30, end: 2 }).length, 60);
  assert.equal(RR.audioCodecArgs("win32")[1], "aac_mf");
  assert.equal(RR.audioCodecArgs("linux")[1], "aac");
});
await t("ad-compose places a cut-out clear of the words, as big as it fits, in every shape", () => {
  for (const [w, h] of [[1080, 1080], [1080, 1350], [1080, 1920], [1200, 628]]) for (const layout of ["top", "bottom", "left", "right"]) {
    const z = A.safeZone(w, h), side = layout === "left" || layout === "right", cw = side ? w * 0.44 : w * 0.6, ch = h * 0.24;
    const copy = { x: layout === "right" ? w - w * (z.right ?? z.side) - cw : w * z.side, y: side ? (h - ch) / 2 : layout === "top" ? h * z.top : h * (1 - z.bottom) - ch, width: cw, height: ch };
    const s = A.placeCutout({ w, h, copy, layout, natural: { w: 1000, h: 800 }, bbox: { x: 100, y: 100, width: 800, height: 500 } }), v = s.visible;
    assert.ok(v.x + v.width <= copy.x || v.x >= copy.x + copy.width || v.y + v.height <= copy.y || v.y >= copy.y + copy.height, `${w}x${h} ${layout} overlaps`);
    assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.width <= w && v.y + v.height <= h); assert.ok(Math.abs(v.width / v.height - 1.6) < 0.01, "not stretched");
  }
});
await t("every script runs when its folder is a link with a space in the name (npx skills add makes links)", () => {
  const link = path.join(TMP, "linked skill"), files = fs.readdirSync(path.join(SKILL, "scripts")).filter((f) => f.endsWith(".mjs") && /isMain\(import\.meta\.url\)/.test(fs.readFileSync(path.join(SKILL, "scripts", f), "utf8")));
  fs.symlinkSync(SKILL, link, process.platform === "win32" ? "junction" : "dir"); assert.ok(files.length > 15);
  for (const f of files) { const r = node([path.join(link, "scripts", f), "--help"]); assert.ok((r.stdout + r.stderr).trim(), `${f} did nothing`); assert.doesNotMatch(r.stderr, /^✖/, `${f} --help is an error`); }
  for (const f of fs.readdirSync(path.join(SKILL, "scripts"))) if (f.endsWith(".mjs")) assert.doesNotMatch(fs.readFileSync(path.join(SKILL, "scripts", f), "utf8"), /process\.argv\[1\]/, `${f}: use isMain()`);
});
await t("every script answers --help with its guide, not an error", () => {
  const root = path.join(SKILL, "../.."), all = [path.join(SKILL, "scripts"), path.join(root, "scripts")].filter((d) => fs.existsSync(d))
    .flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith(".mjs")).map((f) => path.join(d, f))).filter((f) => !/await moved\(/.test(fs.readFileSync(f, "utf8")));
  assert.ok(all.length > 25);
  for (const f of all) { const r = node([f, "--help"]); assert.equal(r.status, 0, `${f}: ${r.stderr}`); assert.ok(r.stdout.trim().length > 40, `${f} says nothing`); assert.equal(r.stderr, "", f); }
});
await t("a missing ffmpeg is named, never blamed on the person's file", () => {
  const dir = path.join(TMP, "no-ffmpeg"), empty = path.join(dir, "bin"); fs.mkdirSync(empty, { recursive: true });
  const env = { PATH: empty, HOMEBREW_PREFIX: dir, HOME: dir, USERPROFILE: dir, SystemRoot: process.env.SystemRoot || "", CREATIVE_STUDIO_DATA: dir, GEMINI_API_KEY: "not-a-key" };
  for (const f of ["film.mp4", "e.json", "s.json"]) fs.writeFileSync(path.join(dir, f), f === "s.json" ? '{"segments":[{"id":"A","at":0,"text":"Hi."}]}' : "[]");
  for (const a of [["film-check.mjs", "film.mp4"], ["beats.mjs", "film.mp4"], ["sfx.mjs", "add", "film.mp4", "--events", "e.json"], ["film-fix.mjs", "loud", "film.mp4"], ["transcribe.mjs", "film.mp4", "--dry-run"], ["remake-vo.mjs", "--script", "s.json", "--seg-dir", ".", "--out", "o.wav"]]) {
    const r = node([path.join(SKILL, "scripts", a[0]), ...a.slice(1)], { cwd: dir, env }), said = r.stdout + r.stderr;
    assert.notEqual(r.status, 0, a[0]); assert.match(said, /ffmpeg, the free tool[^\n]*isn't installed/, `${a[0]}: ${said}`); assert.doesNotMatch(said, /\n    at |isn't a (video file|film)/, a[0]);
  }
});
await t("ad-compose escapes copy in HTML", () => {
  const html = A.adHtml({ w: 100, h: 100, imgData: "", headline: "<b>x</b>", colors: { bg: "#000000", ink: "#ffffff", accent: "#ff0000", accentInk: "#000000" }, fonts: {}, layout: "bottom", focus: "50% 50%" });
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
});

const T = await imp("scripts/transcribe.mjs");
await t("transcribe normalises groq/openai and elevenlabs shapes to the herk shape", () => {
  const g = T.normalise("groq", { text: "hi there", duration: 2.5, words: [{ word: " hi", start: 0.1, end: 0.3 }, { word: "there", start: 0.4, end: 0.8 }] });
  assert.deepEqual(g, { text: "hi there", audio_duration_secs: 2.5, words: [{ text: "hi", start: 0.1, end: 0.3, type: "word" }, { text: "there", start: 0.4, end: 0.8, type: "word" }] });
  const e = T.normalise("elevenlabs", { text: "hi", audio_duration_secs: 1, words: [{ text: "hi", start: 0, end: 0.2, type: "word" }, { text: " ", start: 0.2, end: 0.3, type: "spacing" }] });
  assert.equal(e.words.length, 1);
});
await t("transcribe picks the first configured provider and errors clearly when none", () => {
  assert.equal(T.pickProvider(undefined, { OPENAI_API_KEY: "x" }), "openai");
  assert.equal(T.pickProvider(undefined, { GROQ_API_KEY: "x", OPENAI_API_KEY: "y" }), "groq");
  assert.throws(() => T.pickProvider(undefined, {}), /No transcription key/);
  assert.throws(() => T.pickProvider("groq", {}), /GROQ_API_KEY/);
});

await t("transcribe parses silencedetect output and clamps words stretched over a pause", () => {
  const sil = T.parseSilences(["[silencedetect] silence_start: 9.95", "[silencedetect] silence_end: 12.31 | silence_duration: 2.36", "silence_start: 15.4"].join("\n"), 17);
  assert.deepEqual(sil, [{ start: 9.95, end: 12.31 }, { start: 15.4, end: 17 }]);
  const r = T.refineWithSilences([
    { text: "build.", start: 9.28, end: 9.9 }, { text: "And", start: 10.14, end: 12.48 }, { text: "fast.", start: 14.5, end: 16.2 },
  ], sil);
  assert.equal(r.words[0].end, 9.9, "a word outside any pause is untouched");
  assert.equal(r.words[1].start, 12.31, "front-swallowed pause moves the start");
  assert.equal(r.words[2].end, 15.4, "back-swallowed pause moves the end");
  assert.equal(r.clamped, 2);
});
const P = await imp("scripts/find-phrase-repeats.mjs");
await t("find-phrase-repeats flags a 2-word restart, ignores single-word emphasis and distant repeats", () => {
  const mk = (s, t0 = 0) => s.split(" ").map((w, i) => ({ text: w, start: t0 + i * 0.3, end: t0 + i * 0.3 + 0.25, type: "word" }));
  const hit = P.findPhraseRepeats(mk("It took, it took three weeks"));
  assert.equal(hit.length, 1);
  assert.equal(hit[0].removes, "It took,");
  assert.deepEqual(hit[0].cut, { start: 0, end: 0.6 });
  assert.equal(P.findPhraseRepeats(mk("never never hands off")).length, 0, "1-word repeats are upstream's job");
  const far = [...mk("we can"), ...mk("we can see", 5)];
  assert.equal(P.findPhraseRepeats(far).length, 0, "a repeat after a long gap is not a restart");
});
const D = await imp("scripts/doctor.mjs");
await t("doctor: every REQUIRED_FILES entry exists", () => {
  const rows = D.run(path.join(SKILL, "..", "..", ".."));
  const files = rows.find((r) => r.name === "Creative Studio's own files");
  assert.ok(files.ok, files.detail);
});
await t("doctor: every script the docs name, and everything those scripts load, is in REQUIRED_FILES", () => {
  const listed = new Set(D.REQUIRED_FILES), bad = new Set(), docs = ["SKILL.md", ...["workflows", "references"].flatMap((d) => fs.readdirSync(path.join(SKILL, d)).filter((f) => /(?<!\.local)\.md$/.test(f)).map((f) => `${d}/${f}`))];
  for (const d of docs) for (const m of read(d).matchAll(/(?<![\w/-])((?:scripts|references|workflows)\/[\w./-]+\.(?:mjs|md))/g)) if (fs.existsSync(path.join(SKILL, m[1])) && !/\/omni-|pitch-hub/.test(m[1]) && !listed.has(m[1])) bad.add(`${m[1]} (named in ${d})`);
  for (const f of [...listed].filter((f) => /^scripts\/.*\.mjs$/.test(f))) for (const m of read(f).matchAll(/from "(\.\.?\/[^"]+\.mjs)"/g)) { const g = path.posix.join(path.posix.dirname(f), m[1]); if (!listed.has(g)) bad.add(`${g} (loaded by ${f})`); }
  assert.deepEqual([...bad], []);
});
await t("doctor: says what works in plain words, never prints a key, and warns about a key git would upload", () => {
  const dir = path.join(TMP, "doc"); fs.mkdirSync(dir); spawnSync("git", ["init", "-q"], { cwd: dir }); fs.writeFileSync(path.join(dir, ".env"), "GEMINI_API_KEY=AIza-not-a-real-key-123\n");
  const env = { ...process.env, CREATIVE_STUDIO_DATA: path.join(TMP, "doc-home"), CREATIVE_STUDIO_KEYS: path.join(TMP, "none") }; for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "CLAUDE_PROJECT_DIR"]) delete env[k];
  const go = () => node([path.join(SKILL, "scripts/doctor.mjs")], { cwd: dir, env }); let r = go(); assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, /could be uploaded/); assert.ok(!r.stdout.includes("AIza")); assert.match(r.stdout, /Ready now/);
  fs.writeFileSync(path.join(dir, ".gitignore"), ".env\n"); r = go(); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Make new pictures/); fs.rmSync(path.join(dir, ".env")); r = go(); assert.equal(r.status, 0); assert.match(r.stdout, /Mode: without a key/);
});


console.log("\n# herk cut pipeline on a synthetic transcript ($0)");
// "So today I want to show you the the new layout. [2.4 s pause] It took took... It took three weeks."
const words = [];
let tcur = 1.5;
const say = (w, gap = 0.08) => { words.push({ text: w, start: +tcur.toFixed(2), end: +(tcur + 0.28).toFixed(2), type: "word" }); tcur += 0.28 + gap; };
for (const w of ["So", "today", "I", "want", "to", "show", "you", "the", "the", "new"]) say(w);
say("layout.", 2.4);
for (const w of ["It", "took", "took"]) say(w);
say("It", 0.1); say("took"); say("three"); say("weeks.", 1.2);
const tr = { text: words.map((w) => w.text).join(" "), audio_duration_secs: +(tcur + 1).toFixed(2), words };
const VD = path.join(TMP, "video");
fs.mkdirSync(VD);
fs.writeFileSync(path.join(VD, "raw.json"), JSON.stringify(tr));
const K = path.join(SKILL, "vendor", "herk-edit-kit");

await t("cut-silences plans: trims head, tail and the 2.4 s pause; keeps every word", () => {
  const r = node([path.join(K, "cut-silences/scripts/cut-silences.mjs"), path.join(VD, "raw.json"), "--out-dir", VD]);
  assert.equal(r.status, 0, r.stderr);
  const edl = JSON.parse(fs.readFileSync(path.join(VD, "raw.silence-edl.json"), "utf8"));
  const t2 = JSON.parse(fs.readFileSync(path.join(VD, "raw.silence-transcript.json"), "utf8"));
  assert.equal(t2.words.length, words.length, "no word may be cut by the silence stage");
  const removed = edl.summary?.removed ?? edl.removed;
  assert.ok(removed > 2.5 && removed < tr.audio_duration_secs, `removed ${removed}s`);
});
await t("find-cut-candidates flags the stutters for review (raw.cut-candidates.md)", () => {
  const r = node([path.join(K, "cut-mistakes/scripts/find-cut-candidates.mjs"), path.join(VD, "raw.silence-transcript.json"), "--out-dir", VD]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(VD, "raw.cut-candidates.md")), "workflow 06 names this file");
  const c = JSON.parse(fs.readFileSync(path.join(VD, "raw.cut-candidates.json"), "utf8"));
  const list = Array.isArray(c) ? c : c.candidates;
  assert.ok(list.length >= 1, "expected at least one candidate");
  assert.ok(list.some((x) => /the|took/i.test(String(x.removes))), JSON.stringify(list).slice(0, 300));
});
await t("find-phrase-repeats merges 'It took took It took' restart into the same candidates file", () => {
  const r = node([path.join(SKILL, "scripts/find-phrase-repeats.mjs"), path.join(VD, "raw.silence-transcript.json"), "--out-dir", VD]);
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(fs.readFileSync(path.join(VD, "raw.cut-candidates.json"), "utf8"));
  const list = Array.isArray(c) ? c : c.candidates;
  assert.ok(list.every((x, i) => i === 0 || list[i - 1].cut.start <= x.cut.start), "sorted by time");
});
await t("apply-cuts dry run re-times the transcript after an approved cut", () => {
  const c = JSON.parse(fs.readFileSync(path.join(VD, "raw.cut-candidates.json"), "utf8"));
  const first = (Array.isArray(c) ? c : c.candidates)[0];
  fs.writeFileSync(path.join(VD, "approved-cuts.json"), JSON.stringify({ cuts: [{ start: first.cut.start, end: first.cut.end, reason: "test" }] }));
  const r = node([path.join(K, "cut-mistakes/scripts/apply-cuts.mjs"), path.join(VD, "raw.silence-transcript.json"), "--cuts", path.join(VD, "approved-cuts.json"), "--out-dir", VD]);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const mt = JSON.parse(fs.readFileSync(path.join(VD, "raw.mistakes-transcript.json"), "utf8"));
  assert.ok(mt.words.length < words.length, "a word should be gone");
});

await t("job.md ledger template and Round-3 stop rule present", () => {
  const jt = read("references/job-template.md");
  assert.match(jt, /Revision Ledger/);
  assert.match(jt, /Round-3 Stop/i);
  assert.match(read("SKILL.md"), /job\.md/);
});

await t("07-promo-video documents v3 smoothness defaults", () => {
  const p7 = read("workflows/07-promo-video.md");
  for (const pat of [/word-anchored/i, /≥\s*1\.0\s*s/, /0\.2\s*s.*dissolve/i, /0\.95/, /C2PA/, /aac_mf/, /−14\s*LUFS|-14\s*LUFS/, /badge\/logo/i]) {
    assert.match(p7, pat, `07-promo-video.md missing v3 smoothness default: ${pat}`);
  }
});

await t("OSS leak scan: zero private/client strings in skill docs and scripts", () => {
  const RE_LEAK = /\b(omnisdr|salon-remake|cdsec)\b/i;
  const hits = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === "vendor" || /\.local(\.|$)/.test(ent.name)) continue;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.(md|mjs|js|json|txt)$/i.test(ent.name)) {
        const rel = path.relative(SKILL, p).replace(/\\/g, "/");
        if (rel === "tests/validate-skill.mjs") continue;
        const txt = fs.readFileSync(p, "utf8");
        if (RE_LEAK.test(txt)) hits.push(rel);
      }
    }
  };
  walk(SKILL);
  assert.deepEqual(hits, [], `private leak(s) found: ${hits.join(", ")}`);
});

await t("doctor --preflight exits 0 with zero-write JSON", () => {
  const r = node([path.join(SKILL, "scripts/doctor.mjs"), "--preflight"]);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.match(j.mode, /preflight/i);
  assert.ok(Array.isArray(j.reads) && j.reads.length >= 2);
});

await t("lib/pixel-qa: cleanRgba removes stray halo specks & bleeds RGB", async () => {
  const { cleanRgba } = await imp("scripts/lib/pixel-qa.mjs");
  const { decodePng } = await imp("scripts/lib/png.mjs");
  // 40x40 transparent PNG with 1 isolated opaque speck at (20,20)
  const src = rgbaPng(40, 40, (x, y) => (x === 20 && y === 20 ? [255, 255, 255, 255] : [255, 255, 255, 0]));
  const res = cleanRgba(src);
  assert.equal(res.removedSpecks, 1);
  const out = decodePng(res.buffer);
  assert.equal(out.data[(20 * 40 + 20) * 4 + 3], 0); // speck zeroed
  assert.equal(out.data[0], 8); // bleedRgb written under alpha=0
});

await t("lib/pixel-qa: inspectAlpha detects floating island vs edge-anchored layer", async () => {
  const { inspectAlpha } = await imp("scripts/lib/pixel-qa.mjs");
  const island = rgbaPng(40, 40, (x, y) => (x >= 15 && x < 25 && y >= 15 && y < 25 ? [120, 80, 40, 255] : [0, 0, 0, 0]));
  assert.equal(inspectAlpha(island).floatingIsland, true);
  const anchored = rgbaPng(40, 40, (x, y) => (y >= 25 ? [120, 80, 40, 255] : [0, 0, 0, 0]));
  assert.equal(inspectAlpha(anchored).floatingIsland, false);
  assert.ok(inspectAlpha(anchored).anchored.includes("bottom"));
});

await t("lib/pixel-qa: detectSolidBorder crops thick frame and ignores borderless art", async () => {
  const { detectSolidBorder } = await imp("scripts/lib/pixel-qa.mjs");
  const framed = rgbaPng(100, 100, (x, y) => (x >= 10 && x < 90 && y >= 10 && y < 90 ? [200, 50, 30, 255] : [250, 250, 250, 255]));
  const r1 = detectSolidBorder(framed);
  assert.equal(r1.cropped, true);
  assert.ok(r1.width >= 74 && r1.width <= 80, `cropped width=${r1.width}`);
  const full = rgbaPng(100, 100, (x, y) => [(x * 2) & 255, (y * 2) & 255, 90, 255]);
  assert.equal(detectSolidBorder(full).cropped, false);
});

await t("lib/pixel-qa: compositeLayers & checkPixelContrast 5-gate WCAG + busy-bg", async () => {
  const { compositeLayers, checkPixelContrast } = await imp("scripts/lib/pixel-qa.mjs");
  const bg = rgbaPng(60, 40, () => [15, 18, 24, 255]);
  const fg = rgbaPng(60, 40, (x, y) => (x >= 40 ? [240, 200, 100, 255] : [0, 0, 0, 0]));
  const comp = compositeLayers([bg, fg]);
  assert.ok(comp.recomposited.length > 50 && comp.sheet.length > 50);
  // High-contrast light text on dark calm bg passes
  const good = checkPixelContrast(bg, [{ label: "h1", x: 2, y: 2, width: 30, height: 20, fg: [245, 245, 245], fontSize: 16 }]);
  assert.equal(good.ok, true);
  // Low-contrast dark text on dark bg fails
  const bad = checkPixelContrast(bg, [{ label: "h1", x: 2, y: 2, width: 30, height: 20, fg: [30, 34, 40], fontSize: 16 }]);
  assert.equal(bad.ok, false);
  // High-variance checkerboard triggers busy-bg lumaStd > 0.20
  const busy = rgbaPng(60, 40, (x, y) => (((x + y) & 1) ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const busyRes = checkPixelContrast(busy, [{ label: "p", x: 2, y: 2, width: 30, height: 20, fg: [120, 200, 255], fontSize: 16 }]);
  assert.equal(busyRes.ok, false);
  assert.ok(busyRes.results[0].failures.some((f) => /busy bg/i.test(f)));
});

await t("layers-to-hero supports --z-title, --hide-chrome-top, --css-scroll without breaking sticky stage", () => {
  const inDir = path.join(TMP, "lth-v2-in");
  const outDir = path.join(TMP, "lth-v2-out");
  fs.mkdirSync(inDir, { recursive: true });
  fs.writeFileSync(path.join(inDir, "0-bg.png"), rgbaPng(80, 60, () => [20, 24, 30, 255]));
  fs.writeFileSync(path.join(inDir, "1-sub.png"), rgbaPng(80, 60, (x, y) => (x > 25 && x < 55 && y > 10 ? [200, 120, 60, 255] : [0, 0, 0, 0])));
  const r = node([path.join(SKILL, "scripts/layers-to-hero.mjs"), "--in", inDir, "--out", outDir, "--headline", "Z Test", "--z-title", "--hide-chrome-top", "--css-scroll"]);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const html = fs.readFileSync(path.join(outDir, "hero-snippet.html"), "utf8");
  assert.match(html, /lh--z-title/);
  assert.match(html, /lh--hide-chrome-top/);
  assert.match(html, /lh--css-scroll/);
  assert.match(html, /animation-timeline:\s*--lh-view/);
  assert.doesNotMatch(html, /\.lh__stage\s*\{[^}]*position\s*:/);
});

await t("parallax-reel --crop-border and --verify-only catch opaque foregrounds & pass RGBA layers", () => {
  const dir = path.join(TMP, "reel-qa");
  const badDir = path.join(dir, "bad"), goodDir = path.join(dir, "good");
  fs.mkdirSync(badDir, { recursive: true }); fs.mkdirSync(goodDir, { recursive: true });
  const bg = rgbaPng(60, 60, () => [20, 24, 32, 255]);
  const fgBad = rgbaPng(60, 60, () => [180, 90, 40, 255]);
  const fgGood = rgbaPng(60, 60, (x, y) => (x > 20 && x < 40 && y > 20 ? [220, 140, 60, 255] : [0, 0, 0, 0]));
  fs.writeFileSync(path.join(badDir, "L1.png"), bg); fs.writeFileSync(path.join(badDir, "L2.png"), fgBad);
  fs.writeFileSync(path.join(goodDir, "L1.png"), bg); fs.writeFileSync(path.join(goodDir, "L2.png"), fgGood);
  const rBad = node([path.join(SKILL, "scripts/parallax-reel.mjs"), "--verify-only", "--layers-dir", badDir, "--out", path.join(dir, "qa-bad")]);
  assert.equal(rBad.status, 2, "opaque foreground must exit 2");
  const rGood = node([path.join(SKILL, "scripts/parallax-reel.mjs"), "--verify-only", "--layers-dir", goodDir, "--out", path.join(dir, "qa-good"), "--clean-rgba"]);
  assert.equal(rGood.status, 0, rGood.stderr || rGood.stdout);
  assert.ok(fs.existsSync(path.join(dir, "qa-good/qa_layers_composite.png")));
  assert.ok(fs.existsSync(path.join(dir, "qa-good/recomposited.png")));
});

await t("craft-lint static rules catch slop & engine bugs, honor waivers, and pass clean HTML", () => {
  const ld = path.join(TMP, "lint-test");
  fs.mkdirSync(ld, { recursive: true });
  const bad = path.join(ld, "bad.html");
  fs.writeFileSync(bad, `<!doctype html><html><head><style>
    html { overflow-x: hidden; }
    * { text-wrap: balance; }
    .btn { transition: all 0.2s; color: color-mix(in oklch, #123456 80%, white); }
    .sc { transition: scrollbar-color 0.2s; }
    @media (prefers-reduced-motion: reduce) { * { animation-duration: 0.01ms !important; } }
    .anim { animation-timeline: view(); animation: fade 1s; }
  </style></head><body><span class="eyebrow">NEWS</span><h1>Hi — there</h1><div class="card"><div class="card">x</div></div><img class="hero" loading="lazy" src="a.png"></body></html>`);
  const rBad = node([path.join(SKILL, "scripts/craft-lint.mjs"), bad, "--json"]);
  assert.equal(rBad.status, 2, "bad HTML must exit 2");
  const jb = JSON.parse(rBad.stdout);
  const rules = new Set(jb.findings.map((f) => f.rule));
  for (const expect of ["slop-eyebrow", "slop-transition-all", "slop-nested-card", "bug-oklch-neutral-mix", "bug-scrollbar-transition", "bug-reduced-motion-001ms", "bug-root-overflow-hidden", "bug-text-wrap-star", "bug-shorthand-resets-timeline", "perf-lcp-lazy"]) {
    assert.ok(rules.has(expect), `craft-lint missed ${expect}`);
  }
  const clean = path.join(ld, "clean.html");
  fs.writeFileSync(clean, `<!doctype html><html lang="en"><head><style>
    html, body { overflow-x: clip; background: #101418; color: #f4f6f8; margin: 0; }
    h1 { text-wrap: balance; font-size: clamp(2rem, 1rem + 3vw, 4rem); }
    .btn { transition: opacity 0.2s; background: color-mix(in oklab, #2563eb 80%, white); color: #0a0c0b; }
  </style></head><body><main><h1>Clean page</h1><p>Readable prose with zero slop.</p><img src="a.png" width="400" height="300" alt="demo"></main></body></html>`);
  const rGood = node([path.join(SKILL, "scripts/craft-lint.mjs"), clean, "--json"]);
  assert.equal(rGood.status, 0, rGood.stdout || rGood.stderr);
  // Scoped waiver test
  const wdir = path.join(ld, "waived");
  fs.mkdirSync(wdir, { recursive: true });
  fs.writeFileSync(path.join(wdir, "a.html"), `<style>.x { transition: all 0.2s; }</style>`);
  fs.writeFileSync(path.join(wdir, ".craft-lint-ignore.json"), JSON.stringify({ ignoreRules: ["slop-transition-all"] }));
  const rW = node([path.join(SKILL, "scripts/craft-lint.mjs"), path.join(wdir, "a.html"), "--json"]);
  assert.equal(rW.status, 0, "waived rule should exit 0");
});

// premium-app kit: token contract, contrast in both themes (base + every brand overlay present), gallery lint
const KIT = "templates/premium-app";
const cssBlock = (css, sel) => {
  const out = {};
  const re = new RegExp(`(^|\\n)${sel.replace(/[[\]"=]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "g");
  for (const m of css.matchAll(re)) for (const d of m[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  return out;
};
const lum = (hex) => {
  const h = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const KIT_PAIRS = [
  ...["text", "text-muted", "text-faint"].flatMap((f) => ["bg", "bg-2", "surface", "surface-sunken"].map((g) => [f, g, 4.5])),
  ["text-on-accent", "accent", 4.5], ["text-on-accent", "accent-hover", 4.5],
  ["accent-ink", "bg", 4.5], ["accent-ink", "surface", 4.5],
  ["warning", "surface", 4.5], ["danger", "surface", 4.5], ["info", "surface", 4.5],
  ["border-control", "bg", 3], ["border-control", "surface", 3], ["focus-ring", "surface", 3],
];
const kitThemes = (css) => { const light = cssBlock(css, ":root"); return { light, dark: { ...light, ...cssBlock(css, ':root[data-theme="dark"]') } }; };
const kitContrastFails = (themes, label) => {
  const fails = [];
  for (const [name, v] of Object.entries(themes)) for (const [f, g, min] of KIT_PAIRS) {
    const [a, b] = [v[f], v[g]];
    if (!/^#[0-9a-f]{6}$/i.test(a || "") || !/^#[0-9a-f]{6}$/i.test(b || "")) continue;
    const r = ratio(a, b);
    if (r < min) fails.push(`${label}/${name}: --${f} on --${g} = ${r.toFixed(2)} < ${min}`);
  }
  return fails;
};

await t("premium-app kit: files exist and the gallery loads tokens, motion and brand overlays", () => {
  for (const f of ["tokens.css", "motion.css", "app.css", "app.js", "boot.js", "icons.js", "components.html", "inbox.html", "calendar.html", "profile.html", "pipeline.html", "settings.html", "motion-steps.json", "motion-steps.pipeline.json", "motion-steps.settings.json"]) assert.ok(fs.existsSync(path.join(SKILL, KIT, f)), `${KIT}/${f} missing`);
  const html = read(`${KIT}/components.html`);
  for (const pat of [/tokens\.css/, /motion\.css/, /brands\//, /<dialog[^>]*closedby/, /popover/, /prefers-reduced-motion|reduced/i]) assert.match(html + read(`${KIT}/motion.css`), pat);
});

await t("premium-app kit: every text/ground pair ≥ 4.5:1 and controls ≥ 3:1, both themes, base + brands", () => {
  const base = kitThemes(read(`${KIT}/tokens.css`));
  for (const [n, v] of Object.entries(base)) for (const k of ["text", "bg", "surface", "accent", "accent-ink", "text-on-accent", "border-control"]) assert.match(v[k] || "", /^#[0-9a-f]{6}$/i, `base ${n} --${k} must be a 6-digit hex`);
  const fails = kitContrastFails(base, "base");
  const bdir = path.join(SKILL, KIT, "brands");
  const brands = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter((f) => f.endsWith(".css")) : [];
  for (const b of brands) {
    const o = kitThemes(fs.readFileSync(path.join(bdir, b), "utf8"));
    fails.push(...kitContrastFails({ light: { ...base.light, ...o.light }, dark: { ...base.dark, ...o.dark } }, b));
  }
  assert.deepEqual(fails, [], fails.join("\n"));
});

await t("premium-app kit: Tailwind @theme bridge has no self-referencing variables", () => {
  const css = read(`${KIT}/tokens.css`);
  const theme = css.slice(css.indexOf("@theme"));
  const cyc = [...theme.matchAll(/--([\w-]+)\s*:\s*var\(--([\w-]+)\)/g)].filter((m) => m[1] === m[2]).map((m) => m[1]);
  assert.deepEqual(cyc, [], `cyclic @theme vars: ${cyc.join(", ")}`);
});

const KIT_PAGES = ["components.html", "inbox.html", "calendar.html", "profile.html", "pipeline.html", "settings.html"];
await t("premium-app kit: craft-lint exits 0 on every page", () => {
  for (const p of KIT_PAGES) {
    const r = node([path.join(SKILL, "scripts/craft-lint.mjs"), path.join(SKILL, KIT, p), "--json"]);
    assert.equal(r.status, 0, `${p}: ${r.stdout || r.stderr}`);
  }
});

await t("premium-app kit: pages share one shell and load boot → icons → app in order", () => {
  for (const p of KIT_PAGES) {
    const h = read(`${KIT}/${p}`);
    const iBoot = h.indexOf("boot.js"), iHead = h.indexOf("</head>"), iIcons = h.indexOf("icons.js"), iApp = h.indexOf("app.js");
    assert.ok(iBoot > 0 && iBoot < iHead, `${p}: boot.js must load in <head>`);
    assert.ok(iIcons > iHead && iApp > iIcons, `${p}: icons.js then app.js in body`);
    for (const m of ["@shell:side", "@shell:top", "@page", "@shell:overlays"]) assert.ok(h.includes(m), `${p}: missing ${m} marker`);
    assert.equal((h.match(/aria-current="page"/g) || []).length, 1, `${p}: exactly one current nav link`);
  }
});

await t("premium-app kit: motion contract — exits faster than entrances, no transition:all, reduced motion drops spatial moves", () => {
  const m = read(`${KIT}/motion.css`), a = read(`${KIT}/app.css`);
  const ms = (n) => +(m.match(new RegExp(`--${n}:\\s*(\\d+)ms`)) || [])[1];
  assert.ok(ms("dur-exit") < ms("dur-pop"), "--dur-exit must be shorter than --dur-pop");
  assert.doesNotMatch(m + a, /transition:\s*all\b/, "transition: all found");
  assert.match(m, /prefers-reduced-motion[\s\S]*transition-property:\s*opacity/, "reduced motion must fall back to opacity-only");
  assert.match(a, /:root\[data-boot\][^{]*\{[^}]*transition:\s*none/, "boot/theme-swap freeze missing");
  assert.match(a, /\.chart\[data-static\]/, "charts must skip entrance animation on redraw");
  const js = read(`${KIT}/app.js`);
  assert.match(js, /startViewTransition/, "theme swap should crossfade via View Transitions");
  assert.match(js, /ResizeObserver/, "charts must redraw from a debounced ResizeObserver");
});

await t("motion-probe: trace fit names the easing, budgets catch slow exits / chart thrash / reduced-motion movers", async () => {
  const { analyseTrace, checkBudgets } = await imp("scripts/motion-probe.mjs");
  const eo = (x) => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 30; i++) { t = (lo + hi) / 2; const bx = 3 * (1 - t) ** 2 * t * 0.16 + 3 * (1 - t) * t * t * 0.3 + t ** 3; bx < x ? (lo = t) : (hi = t); } return 3 * (1 - t) ** 2 * t + 3 * (1 - t) * t * t + t ** 3; };
  const frames = Array.from({ length: 25 }, (_, i) => ({ t: i * 16, x: 1440 - 380 * eo(Math.min(1, i / 22)), y: 0, w: 380, h: 900, o: 1, tf: "", bg: "x" }));
  const tr = analyseTrace(frames);
  assert.ok(tr.x && /expo-out/.test(tr.x.fit.ease) && Math.abs(tr.x.durMs - 352) < 20, JSON.stringify(tr.x));
  const ok = { steps: { a: { pair: "d", phase: "enter", settleMs: 360, svgMut: 0 }, b: { pair: "d", phase: "exit", settleMs: 230, svgMut: 0 } }, reduced: { spatial: 0 } };
  assert.deepEqual(checkBudgets(ok), []);
  const bad = { steps: { a: { pair: "d", phase: "enter", settleMs: 300, svgMut: 0 }, b: { pair: "d", phase: "exit", settleMs: 500, svgMut: 0 }, c: { settleMs: 2400, svgMut: 800 } }, reduced: { spatial: 2 } };
  const f = checkBudgets(bad).join("\n");
  assert.doesNotMatch(f, /settles/, "settle time is reported, not a budget");
  for (const re of [/exit .* must be faster/, /800 SVG mutations/, /reduced motion: 2 spatial/]) assert.match(f, re);
});

await t("lib/pixel-qa: ink mask catches thin glyphs close to the ink colour (AA text at 1x)", async () => {
  const { checkPixelContrast } = await imp("scripts/lib/pixel-qa.mjs");
  // Near-white ground with 1px anti-aliased strokes (blended, never pure ink): dark text must PASS —
  // the strokes are ink, not ground, so they must not drag the measured ground darker.
  const aa = rgbaPng(40, 24, (x, y) => (x % 4 === 1 && y > 6 && y < 18 ? [120, 122, 128, 255] : [250, 250, 248, 255]));
  const ok = checkPixelContrast(aa, [{ label: "small", x: 0, y: 0, width: 40, height: 24, fg: [20, 22, 28], fontSize: 12 }]);
  assert.equal(ok.ok, true, JSON.stringify(ok.results));
  // Same strokes, but the claimed ink is pale grey on near-white: must still FAIL (mask cannot hide real low contrast)
  const low = checkPixelContrast(aa, [{ label: "small", x: 0, y: 0, width: 40, height: 24, fg: [205, 205, 205], fontSize: 12 }]);
  assert.equal(low.ok, false);
});
await t("lib/pixel-qa: soft letter edges aren't ground, but a light patch behind the words still is", async () => {
  const { checkPixelContrast } = await imp("scripts/lib/pixel-qa.mjs");
  // White letters 2px wide, each with a half-blended pixel on both sides, as a fuzzy font draws them on a dark page.
  const at = (dark) => (x, y) => { const k = y > 5 && y < 18 ? [0, 0, 0.45, 1, 1, 0.45, 0][x % 7] : 0, g = dark(x); return [0, 1, 2].map((c) => Math.round(g[c] + (255 - g[c]) * k)).concat(255); };
  const box = [{ label: "fuzzy", x: 0, y: 0, width: 140, height: 24, fg: [255, 255, 255], fontSize: 14 }], page = [16, 20, 24];
  const ok = checkPixelContrast(rgbaPng(140, 24, at(() => page)), box); assert.equal(ok.ok, true, JSON.stringify(ok.results)); assert.ok(ok.results[0].p15 > 15);
  assert.equal(checkPixelContrast(rgbaPng(140, 24, at((x) => (x > 105 ? [205, 205, 205] : page))), box).ok, false, "a light patch under a quarter of the words must fail");
});

if (RENDER) {
  console.log("\n# renders (Chrome / ffmpeg, still $0)");
  await t("ad-compose renders 4 sizes and passes its own checks", () => {
    const img = path.join(TMP, "visual.png");
    fs.writeFileSync(img, rgbaPng(400, 500, (x, y) => [20 + (x % 40), 24, 30 + (y % 30), 255]));
    const r = node([path.join(SKILL, "scripts/ad-compose.mjs"), "--image", img, "--headline", "Render test", "--cta", "Go", "--out", path.join(TMP, "ads")], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(fs.readdirSync(path.join(TMP, "ads")).filter((f) => f.endsWith(".png")).length, 4);
  });
  await t("ad-compose keeps a cut-out off the words and shows all of it, on the real pixels", async () => {
    const img = path.join(TMP, "cut.png"), out = path.join(TMP, "ads-cut"); fs.writeFileSync(img, rgbaPng(400, 400, (x, y) => (x > 100 && x < 300 && y > 60 && y < 340 ? [0, 200, 60, 255] : [0, 0, 0, 0])));
    const r = node([path.join(SKILL, "scripts/ad-compose.mjs"), "--image", img, "--headline", "Render test", "--sub", "One line under it", "--cta", "Go", "--bg", "#FFFFFF", "--ink", "#111111", "--accent", "#1133AA", "--accent-ink", "#FFFFFF", "--shadow", "none", "--out", out]); assert.equal(r.status, 0, r.stderr || r.stdout);
    for (const f of fs.readdirSync(out).filter((n) => n.endsWith(".png"))) { const p = png.decodePng(fs.readFileSync(path.join(out, f))); let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0, green = 0; for (let y = 0; y < p.height; y += 2) for (let x = 0; x < p.width; x += 2) { const i = (y * p.width + x) * p.channels; if (p.data[i + 1] > 180 && p.data[i] < 60 && p.data[i + 2] < 120) { green++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
      assert.ok(green / (((x1 - x0) / 2 + 1) * ((y1 - y0) / 2 + 1)) > 0.99, `${f}: something covers the picture`); assert.ok(Math.abs((x1 - x0) / (y1 - y0) - 199 / 279) < 0.03, `${f}: stretched or cropped`); assert.ok(x0 > 10 && y0 > 10 && x1 < p.width - 10 && y1 < p.height - 10); }
  });
  await t("ad-compose puts a busy photo beside the words, keeps the logo clear of it, and says so when the logo can't be seen", () => {
    const img = path.join(TMP, "busy.png"), logo = path.join(TMP, "logo.png"), pale = path.join(TMP, "pale.png"), out = path.join(TMP, "ads-photo"), file = path.join(out, "ads-report.json");
    fs.writeFileSync(img, rgbaPng(400, 400, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [0, 200, 60, 255] : [0, 60, 20, 255])); for (const [f, c] of [[logo, [120, 0, 120, 255]], [pale, [250, 250, 250, 255]]]) fs.writeFileSync(f, rgbaPng(200, 60, () => c));
    const go = (...a) => node([path.join(SKILL, "scripts/ad-compose.mjs"), "--image", img, "--headline", "Render test", "--cta", "Go", "--bg", "#FFFFFF", "--ink", "#111111", "--accent", "#1133AA", "--accent-ink", "#FFFFFF", "--out", out, ...a]);
    const r = go("--logo", logo, "--name", "one"); assert.equal(r.status, 0, r.stderr || r.stdout); let rep = JSON.parse(fs.readFileSync(file, "utf8")); assert.equal(rep.ads.length, 4); assert.ok(rep.ads.every((a) => a.style === "panel" && a.logoOk && a.words.headline === "Render test"));
    for (const a of rep.ads) { const p = png.decodePng(fs.readFileSync(path.join(out, path.basename(a.file)))); let photo = [1e9, 1e9, 0, 0], mark = [1e9, 1e9, 0, 0]; const grow = (b, x, y) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
      for (let y = 0; y < p.height; y += 3) for (let x = 0; x < p.width; x += 3) { const i = (y * p.width + x) * p.channels, [R, G, B] = [p.data[i], p.data[i + 1], p.data[i + 2]]; if (R < 20 && G > 180 && B < 90) grow(photo, x, y); if (R > 100 && R < 140 && G < 20 && B > 100) grow(mark, x, y); }
      assert.ok(mark[2] > mark[0], `${a.size}: no logo`); assert.ok(mark[2] < photo[0] || mark[0] > photo[2] || mark[3] < photo[1] || mark[1] > photo[3], `${a.size}: the logo is on the picture`); }
    assert.equal(go("--name", "two", "--sizes", "600x600").status, 0); rep = JSON.parse(fs.readFileSync(file, "utf8")); assert.equal(rep.ads.length, 5, "a second headline keeps the first in the report");
    const bad = go("--logo", pale, "--name", "three", "--sizes", "600x600"); assert.equal(bad.status, 2); assert.match(bad.stdout, /LOGO CAN'T BE SEEN/);
  });
  await t("parallax-reel renders a verified 2.5D MP4 + 4-keyframe QA sheet", () => {
    const rdir = path.join(TMP, "reel-render");
    fs.mkdirSync(path.join(rdir, "layers"), { recursive: true });
    fs.writeFileSync(path.join(rdir, "layers/L1.png"), rgbaPng(320, 180, (x, y) => [15 + (x % 30), 20, 35 + (y % 20), 255]));
    fs.writeFileSync(path.join(rdir, "layers/L2.png"), rgbaPng(320, 180, (x, y) => (x > 110 && x < 210 && y > 40 ? [230, 170, 70, 255] : [0, 0, 0, 0])));
    const cfg = { width: 320, height: 180, fps: 12, duration: 0.5, fx: { type: "embers", count: 8 }, layers: [{ file: "L1.png", z: 2200 }, { file: "L2.png", z: 900, motion: { bob_y: 4 } }] };
    const cfgPath = path.join(rdir, "scene_config.json");
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    const r = node([path.join(SKILL, "scripts/parallax-reel.mjs"), "--config", cfgPath], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = JSON.parse(r.stdout);
    assert.equal(out.ok, true);
    assert.ok(fs.existsSync(out.outputMp4) && fs.statSync(out.outputMp4).size > 1000);
    assert.ok(fs.existsSync(out.qaKeyframes));
  });
  await t("premium-app kit: motion-probe --check passes every motion budget (overlays, sidebar, charts, reduced motion)", () => {
    const r = node([path.join(SKILL, "scripts/motion-probe.mjs"), path.join(SKILL, KIT, "components.html"), "--steps", path.join(SKILL, KIT, "motion-steps.json"), "--check", "--json"], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
    assert.equal(r.status, 0, r.stdout || r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.reduced.anims, 0, "reduced motion should run no animations on load");
    for (const s of ["drawer-open", "command-open", "menu-open"]) assert.ok(j.steps[s] && j.steps[s].settleMs > 0, `${s} did not animate`);
  });

  await t("premium-app kit: interactions work and every page holds at 1440/390 (tests/kit-interactions.mjs)", () => {
    const r = node([path.join(SKILL, "tests/kit-interactions.mjs")], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
    assert.equal(r.status, 0, (r.stdout || "").split("\n").filter((l) => l.startsWith("FAIL")).join("\n") || r.stderr);
  });

  await t("premium-app kit: pipeline and settings pages pass motion-probe --check (board, bulk bar, row menu, save bar, modal, toast stack)", () => {
    for (const [page, steps, must] of [["pipeline.html", "motion-steps.pipeline.json", ["card-move", "bulkbar-show", "rowmenu-open"]], ["settings.html", "motion-steps.settings.json", ["savebar-show", "modal-open", "toast-stack"]]]) {
      const r = node([path.join(SKILL, "scripts/motion-probe.mjs"), path.join(SKILL, KIT, page), "--steps", path.join(SKILL, KIT, steps), "--check", "--json"], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
      assert.equal(r.status, 0, `${page}: ${r.stdout || r.stderr}`);
      const j = JSON.parse(r.stdout);
      for (const s of must) assert.ok(j.steps[s] && j.steps[s].settleMs > 0, `${page}: ${s} did not animate`);
    }
  });

  await t("craft-lint --render passes clean contrast and fails low-contrast page", () => {
    const rd = path.join(TMP, "lint-render");
    fs.mkdirSync(rd, { recursive: true });
    const okPage = path.join(rd, "ok.html");
    fs.writeFileSync(okPage, `<!doctype html><html lang="en"><body style="margin:0;background:#101418;color:#f5f7fa;padding:40px"><main><h1>Clear contrast</h1><p>Body text is crisp and readable.</p></main></body></html>`);
    const rOk = node([path.join(SKILL, "scripts/craft-lint.mjs"), okPage, "--render", "--json"], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
    assert.equal(rOk.status, 0, rOk.stdout || rOk.stderr);
    const badPage = path.join(rd, "low.html");
    fs.writeFileSync(badPage, `<!doctype html><html lang="en"><body style="margin:0;background:#101418;color:#1d2228;padding:40px"><main><h1>Unreadable contrast</h1></main></body></html>`);
    const rLow = node([path.join(SKILL, "scripts/craft-lint.mjs"), badPage, "--render", "--json"], { cwd: process.env.PLAYWRIGHT_DIR || process.cwd() });
    assert.equal(rLow.status, 2, "low contrast page must fail --render");
  });
}

// The rest of the suite: every other test file here, then the add-ons (when they are installed next door).
if (!process.argv.includes("--only")) {
  const more = fs.readdirSync(path.join(SKILL, "tests")).filter((f) => /^test-.*\.mjs$/.test(f)).sort().map((f) => path.join(SKILL, "tests", f));
  for (const a of ["pitch-studio", "print-studio"]) { const addon = path.join(SKILL, `../${a}/tests/validate.mjs`); if (fs.existsSync(addon)) more.push(addon); }
  for (const f of more) await t(`${path.relative(path.join(SKILL, ".."), f)} passes`, () => {
    console.log(`\n> ${path.basename(f)}`);
    const r = spawnSync(process.execPath, [f, ...(RENDER ? ["--render"] : [])], { stdio: "inherit" });
    assert.equal(r.status, 0, "see above");
  });
}
HX.done();
