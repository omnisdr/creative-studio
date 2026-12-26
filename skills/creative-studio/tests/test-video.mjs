#!/usr/bin/env node
// AI video against stand-ins for Google, Higgsfield, fal and a home-made provider. Nothing leaves this computer: $0.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { CORE, harness, hasFF } from "./lib/harness.mjs";
import { mockGoogle, png } from "./lib/mock-google.mjs";

const h = harness(CORE, { label: "AI video" }), { t, TMP } = h;
process.env.CREATIVE_STUDIO_POLL_MS = "5"; process.env.HTTPS_PROXY = ""; process.env.GEMINI_API_KEY = "g-key"; process.env.HF_KEY = "id:secret"; process.env.FAL_KEY = "f-key";
const S = await h.imp("scripts/lib/spend.mjs"), V = await h.imp("scripts/lib/video.mjs"), Q = await h.imp("scripts/lib/video/queued.mjs"), Sh = await h.imp("scripts/lib/shots.mjs"), G = (await h.imp("scripts/lib/video/google.mjs"));
const clipFile = path.join(TMP, "stand-in.mp4"), pic = path.join(TMP, "pic.png"); fs.writeFileSync(pic, png());
if (hasFF) spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=128x72:r=24:d=5", "-pix_fmt", "yuv420p", clipFile]);
const clip = hasFF ? fs.readFileSync(clipFile) : Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42xxxxxxxx")]);
let n = 0; const job = (usd = 5) => { const j = `film-${++n}`; if (usd) S.setBudget({ job: j, usd, via: "test" }); return { j, dir: path.join(TMP, "creative", j) }; };
const google = async (on) => { const g = await mockGoogle(on, { clip }); process.env.CREATIVE_STUDIO_GOOGLE_BASE = g.base; return g; };
const rejects = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });

console.log("\n# checks that cost nothing");
await t("bad requests are caught before anything is sent, all at once", () => {
  const q = (o) => () => V.request({ prompt: "A cup of tea steams", people: "none", ...o });
  assert.throws(q({ people: undefined }), /who is in it/); assert.throws(q({ people: "real" }), /written yes/); assert.doesNotThrow(q({ people: "real", consent: "Dana Lee, signed 3 Dec 2026" }));
  assert.throws(q({ seconds: 20 }), /3 to 15/); assert.throws(q({ first: pic, last: pic, seconds: 12 }), /3 to 10/); assert.throws(q({ shape: "4:5" }), /crop/); assert.throws(q({ last: pic }), /needs a first/);
  assert.throws(q({ first: "/nope.png" }), /no file/); assert.throws(q({ prompt: "<FIRST_FRAME> tea" }), /plain words/); assert.throws(q({ provider: "higgsfield", model: "minimax", seconds: 4, size: "2K" }), /5 to 15/); assert.throws(q({ provider: "fal" }), /Name the fal model/); assert.throws(q({ provider: "nobody" }), /No video provider called/);
});
await t("prompts say one shot, no talk and no lettering unless asked for them", () => {
  const p = (o) => G.promptFor({ prompt: "Tea steams.", refs: [], ...o });
  assert.match(p({}), /single continuous shot.*No dialogue.*No on-screen text/); assert.doesNotMatch(p({ speech: true, cuts: true, words: true }), /No dialogue|continuous|on-screen/);
  assert.match(p({ first: "a", last: "b" }), /opening frame, then the closing frame/); assert.match(p({ change: "c" }), /Keep everything else the same/);
});

console.log("\n# Google");
await t("a clip: refused without a yes, then made, saved, counted, and noted", async () => {
  const g = await google(), { j, dir } = job(0), out = path.join(dir, "clips/open.mp4"), ask = { prompt: "Tea steams", out, seconds: 5, people: "invented", first: pic };
  await assert.rejects(V.makeVideo(ask), { code: "SPEND_REFUSED" }); assert.equal(g.seen.length, 0);
  S.setBudget({ job: j, usd: 1, via: "test" }); const r = await V.makeVideo(ask);
  assert.ok(fs.statSync(out).size > 10); assert.equal(r.usd, 0.353); assert.equal(S.receipt(j).spentMicro, 353_000); assert.ok(!fs.existsSync(`${out}.ticket.json`));
  const b = g.seen[0].body; assert.deepEqual(b.response_format, { type: "video", resolution: "720p", delivery: "uri", aspect_ratio: "16:9", duration: "5s" }); assert.equal(b.store, true); assert.equal(b.input[0].type, "image");
  const use = JSON.parse(fs.readFileSync(path.join(dir, "ai-use.json"))).items[0]; assert.equal(use.kind, "video"); assert.equal(use.person, true);
  await rejects(V.makeVideo(ask), /already exists/);
  await V.makeVideo({ prompt: "Make it dusk", change: out, out: path.join(dir, "clips/dusk.mp4"), people: "invented" }); const c = g.seen.filter((x) => x.body?.model).at(-1).body;
  assert.equal(c.previous_interaction_id, "vid_1"); assert.ok(!c.response_format.duration && !g.seen.some((x) => /upload/.test(x.url))); await g.close();
}, { needs: "ffmpeg" });
await t("private mode keeps nothing at Google", async () => {
  process.env.CREATIVE_STUDIO_PRIVATE = "1"; const g = await google((r) => (r.body?.model ? { json: { id: "x", steps: [{ type: "model_output", content: [{ type: "video", data: clip.toString("base64") }] }] } } : null)), { dir } = job();
  try { await V.makeVideo({ prompt: "Tea", out: path.join(dir, "a.mp4"), people: "none", seconds: 5 }); assert.equal(g.seen[0].body.store, false); assert.ok(!g.seen[0].body.response_format.delivery); } finally { delete process.env.CREATIVE_STUDIO_PRIVATE; await g.close(); }
});
await t("no video in the answer: says why, and counts only what was sent", async () => {
  const g = await google((r) => (r.body?.model ? { json: { id: "x", steps: [{ type: "model_output", content: [{ type: "text", text: "I can't make that." }] }] } } : null)), { j, dir } = job();
  await rejects(V.makeVideo({ prompt: "Tea", out: path.join(dir, "a.mp4"), people: "none" }), /I can't make that/); assert.equal(S.receipt(j).spentMicro, 3000); await g.close();
});

console.log("\n# Higgsfield, fal, your own");
const other = async (answers) => { const g = await mockGoogle((r, i, x) => { for (const [re, a] of answers) if (re.test(`${r.method} ${r.url}`)) return typeof a === "function" ? a(r, x) : a; return null; }, { clip }); process.env.CREATIVE_STUDIO_HIGGSFIELD_BASE = process.env.CREATIVE_STUDIO_FAL_BASE = g.base; return g; };
const realFetch = globalThis.fetch;
// Finished files come from the provider's own file host, which isn't this computer; hand back the stand-in clip for it.
globalThis.fetch = (u, o) => (String(u).startsWith("https://files.test/") ? Promise.resolve(new Response(o?.method === "PUT" ? "" : clip)) : realFetch(u, o));
await t("Higgsfield: its own price first, uploads the picture, one ticket number, then the clip", async () => {
  let polls = 0; const g = await other([[/POST \/estimate/, { json: { usd: "0.985" } }], [/generate-upload-url/, { json: { public_url: "https://files.test/in.png", upload_url: "https://files.test/put", upload_headers: { "Content-Type": "image/png" } } }], [/POST \/kling/, (r, x) => ({ json: { status: "queued", request_id: "rq1", status_url: `${x.base}/requests/rq1/status` } })], [/GET \/requests/, () => ({ json: ++polls < 3 ? { status: "in_progress" } : { status: "completed", video: { url: "https://files.test/out.mp4" } } })]]), { j, dir } = job();
  const r = await V.makeVideo({ prompt: "Kayak", out: path.join(dir, "k.mp4"), people: "none", seconds: 5, first: pic, provider: "higgsfield" });
  assert.equal(r.usd, 0.985); const send = g.seen.find((x) => x.url === "/kling-video/v4.5-preview/image-to-video"); assert.deepEqual(send.body, { prompt: "Kayak", duration: 5, resolution: "1080p", image_url: "https://files.test/in.png" });
  assert.equal(send.headers.authorization, "Key id:secret"); assert.match(send.headers["idempotency-key"], /^call_/); assert.equal(S.receipt(j).spentMicro, 985_000); await g.close();
});
await t("Higgsfield: a failed clip is free; a status address elsewhere never gets the key", async () => {
  const mk = (status_url, last) => other([[/estimate/, { json: { usd: "0.5" } }], [/POST \/kling/, (r, x) => ({ json: { request_id: "a", status_url: status_url || `${x.base}/requests/a/status` } })], [/GET \/requests/, { json: { status: last } }]]);
  let g = await mk(null, "nsfw"), { j, dir } = job(); const ask = { prompt: "x", out: path.join(dir, "k.mp4"), people: "none", seconds: 5, provider: "higgsfield" };
  await rejects(V.makeVideo(ask), /safety filter/); assert.equal(S.receipt(j).spentMicro, 0); await g.close();
  g = await mk("https://evil.example/s"); await rejects(V.makeVideo(ask), /wasn't sent there/); await g.close(); fs.rmSync(`${ask.out}.ticket.json`, { force: true });
});
await t("the wait runs out: the money stays counted, and collecting later is free", async () => {
  let ready = false; const g = await other([[/estimate/, { json: { usd: "0.5" } }], [/POST \/kling/, (r, x) => ({ json: { request_id: "a", status_url: `${x.base}/requests/a/status` } })], [/GET \/requests/, () => ({ json: ready ? { status: "completed", video: { url: "https://files.test/o.mp4" } } : { status: "queued" } })]]), { j, dir } = job(), out = path.join(dir, "k.mp4"), ask = { prompt: "x", out, people: "none", seconds: 5, provider: "higgsfield" };
  await rejects(V.makeVideo(ask, { waitMs: 30 }), /Collect it later, for free/); assert.equal(S.receipt(j).unknown.length, 1); await rejects(V.makeVideo(ask), /Collect it first/);
  assert.ok(!fs.readFileSync(`${out}.ticket.json`, "utf8").includes("secret")); ready = true; const r = await V.resume(`${out}.ticket.json`); assert.ok(r.collected && fs.existsSync(out)); assert.equal(S.receipt(j).spentMicro, 500_000); assert.equal(S.receipt(j).unknown.length, 0); assert.equal(g.seen.filter((x) => x.url.startsWith("/kling")).length, 1); await g.close();
});
await t("fal: priced by fal, sent once, collected from the queue; no price means no guess", async () => {
  let cost = 0.7; const g = await other([[/pricing\/estimate/, () => ({ json: { cost_total: cost, status: cost ? "complete" : "partial" } })], [/POST \/owner/, (r, x) => ({ json: { request_id: "q", status_url: `${x.base}/owner/m/requests/q/status`, response_url: `${x.base}/owner/m/requests/q` } })], [/status$/, { json: { status: "COMPLETED" } }], [/requests\/q$/, { json: { video: { url: "https://files.test/f.mp4" } } }]]), { j, dir } = job(), ask = (f) => ({ prompt: "x", out: path.join(dir, f), people: "none", seconds: 5, provider: "fal", model: "owner/m/text-to-video" });
  assert.equal((await V.makeVideo(ask("a.mp4"))).usd, 0.7); cost = 0; await assert.rejects(V.makeVideo(ask("b.mp4")), { reason: "no-price" }); assert.equal(g.seen.filter((x) => x.url.startsWith("/owner/m/text")).length, 1); await g.close();
});
await t("your own provider: from your folder only, key sent only where you said, price from your file", async () => {
  const g = await other([[/POST \/v1\/m1/, (r, x) => ({ json: { id: "7", urls: { get: `${x.base}/v1/p/7` }, status: "starting" } })], [/GET \/v1\/p/, { json: { status: "ok", output: ["https://files.test/z.mp4"] } }]]), dirP = Q.customDir(); fs.mkdirSync(dirP, { recursive: true }); process.env.MINE_KEY = "mine";
  const conf = { keyEnv: "MINE_KEY", model: "m1", sizes: ["720p"], usdPerSecond: { "720p": 0.1 }, submit: { url: `${g.base}/v1/{model}`, body: { input: { prompt: "{prompt}", secs: "{seconds}", image: "{first}" } } }, poll: { url: "{urls.get}" }, status: "status", done: ["ok"], failed: ["bad"], output: "output" };
  fs.writeFileSync(path.join(dirP, "mine.json"), JSON.stringify(conf)); const { dir } = job(), ask = { prompt: "x", out: path.join(dir, "z.mp4"), people: "none", seconds: 5, provider: "mine" };
  assert.equal((await V.makeVideo(ask)).usd, 0.5); assert.deepEqual(g.seen[0].body, { input: { prompt: "x", secs: 5 } }); assert.equal(g.seen[0].headers.authorization, "Bearer mine");
  fs.writeFileSync(path.join(dirP, "mine.json"), JSON.stringify({ ...conf, poll: { url: "https://evil.example/x" } })); await rejects(V.makeVideo({ ...ask, out: path.join(dir, "y.mp4") }), /isn't listed/); await g.close();
});
await t("the example provider file is complete", () => { fs.copyFileSync(path.join(CORE, "templates/video-providers/example-replicate.json"), path.join(Q.customDir(), "replicate.json")); assert.equal(Q.customProvider("replicate").name, "Replicate"); });
globalThis.fetch = realFetch;
await t("nothing that changes the price gets in through options", () => {
  for (const o of [{ duration: 20 }, { image_size: "4K" }, { video_length: 30 }, { num_videos: 4 }, { input: { resolution: "1080p" } }, { modelId: "x" }]) assert.ok(V.changesPrice(o), JSON.stringify(o));
  for (const o of [{ seed: 4 }, { negative_prompt: "rain" }, { camera: { move: "pan" } }, null]) assert.equal(V.changesPrice(o), null, JSON.stringify(o));
});
await t("the bundled kie.ai route can't spend", () => {
  for (const c of ["still", "shot"]) { const r = spawnSync(process.execPath, [path.join(CORE, "vendor/scroll-craft/scripts/kie.mjs"), c, "x", "y.png"], { encoding: "utf8", env: { ...process.env, KIE_AI_API_KEY: "not-a-real-key" } }); assert.equal(r.status, 3); assert.match(r.stderr, /switched off/); }
});

console.log("\n# a film");
await t("one price for the whole film, cheap drafts, pick, then full quality for what's kept", async () => {
  const g = await google(), { j, dir } = job(0), file = path.join(dir, "shots.json"); fs.mkdirSync(dir, { recursive: true });
  const plan = { motion: "real", shape: "9:16", people: "none", shots: [{ id: "open", prompt: "Tea steams", seconds: 5 }, { id: "pour", prompt: "Milk pours in", seconds: 5, continues: "open" }] };
  fs.writeFileSync(file, JSON.stringify({ ...plan, motion: undefined })); assert.throws(() => Sh.readShots(file), /moving stills/); fs.writeFileSync(file, JSON.stringify(plan));
  const est = await Sh.priceShots(Sh.readShots(file)); assert.equal(est.lines.length, 4); assert.match(S.estimateText(est), /Shot pour, draft/); assert.ok(est.highestMicro > est.expectedMicro); S.approveEstimate(est.id, { via: "test" });
  await rejects(Sh.makeShots(file, { pass: "final" }), /Pick a draft first/); await rejects(Sh.makeShots(file, { only: ["pour"] }), /hasn't been made yet/);
  await Sh.makeShots(file); const sent = g.seen.filter((x) => x.body?.model).map((x) => x.body); assert.deepEqual(sent.map((b) => b.response_format.resolution), ["360p", "360p"]); assert.equal(sent[1].input[0].type, "image", "the second shot starts from the last frame of the first clip");
  assert.equal(Sh.sheet(file).rows.length, 2); assert.throws(() => Sh.pick(file, "open", 1, { to: 99 }), /isn't inside/); Sh.pick(file, "open", 1, { to: 4 }); Sh.pick(file, "pour", 1);
  const f = await Sh.makeShots(file, { pass: "final", only: ["open"] }); assert.match(f[0].out, /open-final\.mp4$/); assert.equal(Sh.current(Sh.readShots(file), "open").final, true); assert.ok(S.receipt(j).spentMicro <= est.highestMicro); await g.close();
}, { needs: "ffmpeg" });
await t("the command line prices for free and refuses with exit 3", async () => {
  const run = (a) => new Promise((r) => { const p = spawn(process.execPath, [path.join(CORE, "scripts/video-gen.mjs"), ...a], { env: process.env }); let o = "", e = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (e += d)); p.on("close", (code) => r({ code, o, e })); });
  const base = ["--prompt", "Tea", "--out", path.join(TMP, "creative/cli/a.mp4"), "--people", "none"]; const p = await run(["price", ...base]); assert.equal(p.code, 0, p.e); assert.match(p.o, /\$0\.56/); const m = await run(["make", ...base]); assert.equal(m.code, 3, m.e);
});
h.done();
