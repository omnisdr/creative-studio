#!/usr/bin/env node
// The money rules: nothing is spent without a yes, and nothing gets past it. $0, against a stand-in server.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { CORE, harness } from "./lib/harness.mjs";
import { mockGoogle } from "./lib/mock-google.mjs";

const h = harness(CORE, { label: "spending" }), { t, TMP } = h;
delete process.env.NANO_BANANA_JOB_CAP_USD;
const S = await h.imp("scripts/lib/spend.mjs"), P = await h.imp("scripts/lib/plan.mjs");
const IMG = { kind: "image", model: "gemini-nano-banana-3", tier: "2K" };
const job = (() => { let n = 0; return () => `job-${++n}`; })();
const refused = (reason) => (e) => { assert.equal(e.code, "SPEND_REFUSED", e.message); if (reason) assert.equal(e.reason, reason, e.message); return true; };
const script = (name, args, env = {}) => new Promise((done) => {
  const c = spawn(process.execPath, [path.join(CORE, "scripts", name), ...args], { env: { ...process.env, ...env }, cwd: TMP }); let out = "", err = "";
  c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d)); c.on("close", (code) => done({ code, out, err }));
});

console.log("\n# prices");
await t("every model id the skill can send has a price", async () => {
  const M = await h.imp("scripts/lib/models.mjs");
  const ids = [...Object.values(M.IMAGE_MODELS).map((m) => [m, "image"]), [M.VOICE_MODEL, "voice"], ...Object.values(M.MUSIC_MODELS).map((m) => [m, "music"]), [M.VIDEO_MODEL, "video"], ...Object.values(M.TRANSCRIBE_MODELS).map((m) => [m, "transcribe"])];
  for (const [m, k] of ids) assert.ok(S.priceRow(m, k), `${m} has no ${k} price`);
});
await t("every price names its source and the day it was checked", () => {
  for (const r of S.priceRows()) { assert.match(r.source, /^https:\/\//, r.model); assert.ok(Date.parse(r.checked), r.model); }
});
await t("a price that changes on a date changes on that date", () => {
  const at = (d) => S.price({ kind: "voice", model: "gemini-3.8-flash-tts", units: 10 }, Date.parse(d)).totalMicro;
  assert.equal(at("2026-12-31T12:00:00Z"), 2250); assert.equal(at("2027-01-01T12:00:00Z"), 4500);
});
await t("an unknown model, or a size with no price, is never guessed", () => {
  assert.equal(S.price({ kind: "image", model: "made-up" }).known, false);
  assert.equal(S.price({ kind: "image", model: "gemini-2.5-flash-image", tier: "4K" }).eachMicro, null);
  assert.throws(() => S.reserve(job(), { kind: "image", model: "made-up" }), refused("no-price"));
});
await t("short descriptions become items", () => {
  assert.deepEqual(P.parseImages("6@2k:pro"), { kind: "image", count: 6, tier: "2K", model: "gemini-3-pro-image" });
  assert.deepEqual(P.parseVideo("2x8s@1080p"), { kind: "video", count: 2, units: 8, tier: "1080p", model: "gemini-omni-1.2-flash" });
  assert.equal(P.parseMusic("1:song").model, "lyria-4"); assert.equal(P.parseTranscribe("2m").units, 2);
  assert.throws(() => P.parseImages("lots"), /6@2K/);
});

console.log("\n# approval");
await t("no approval, no spending, however small", () => assert.throws(() => S.reserve(job(), { kind: "voice", model: "gemini-3.8-flash-tts", units: 1 }), refused("no-approval")));
await t("an approved estimate covers its items up to the most, then stops", () => {
  const j = job(), e = S.estimate(j, [{ ...IMG, count: 2 }]); S.approveEstimate(e.id, { via: "test" });
  let n = 0; for (; n < 20; n++) { try { S.commit(S.reserve(j, IMG)); } catch (x) { assert.ok(refused("not-covered")(x)); break; } }
  assert.ok(n >= 4 && n < 7, `${n} pictures`);                             // 2 pictures, each may be redone once
  assert.ok(S.receipt(j).spentMicro <= e.highestMicro);
});
await t("what a picture really cost at Google on 26 December 2026 stays under what is held for it", () => {
  const real = [[{}, 0.0352], [{ inputImages: 2 }, 0.0433], [{ inputImages: 1 }, 0.0453], [{ tier: "2K", inputImages: 1, thinking: "none" }, 0.0521], [{ tier: "2K", thinking: "deep" }, 0.103061],
    [{ thinking: "deep" }, 0.0859], [{ tier: "2K", inputImages: 1, thinking: "deep" }, 0.0944], [{ count: 2, calls: 1, inputImages: 1, thinking: "deep" }, 0.1087], [{ count: 4, calls: 1, inputImages: 1, thinking: "deep" }, 0.1676]];
  for (const [i, usd] of real) {
    const p = S.price({ ...IMG, tier: "1K", ...i });
    assert.ok(usd * 1e6 <= p.mostMicro, `${JSON.stringify(i)} cost ${usd}, held ${p.mostMicro / 1e6}`); assert.ok(Math.abs(p.totalMicro / 1e6 / usd - 1) < 0.3, `${JSON.stringify(i)} cost ${usd}, expected ${p.totalMicro / 1e6}`);
  }
});
await t("the most is held before a call; what it didn't use comes back", () => {
  const j = job(); S.setBudget({ job: j, usd: 1, via: "test" }); const deep = { ...IMG, thinking: "deep" }, p = S.price(deep), c = S.reserve(j, deep);
  assert.ok(p.mostMicro > p.totalMicro); assert.equal(S.receipt(j).spentMicro, p.mostMicro);
  S.commit(c, { actualUsd: 0.103061 }); assert.equal(S.receipt(j).spentMicro, 103_061);
  S.commit(S.reserve(j, deep)); assert.equal(S.receipt(j).spentMicro, 103_061 + p.totalMicro);   // no real figure: the expected price stands
  const once = S.estimate(job(), [deep]); S.approveEstimate(once.id, { maxUsd: once.onceMicro / 1e6, via: "test" }); S.reserve(once.job, deep);   // "no second tries" is enough for one
});
await t("an approved estimate doesn't cover a different kind, a dearer size or another job", () => {
  const j = job(), e = S.estimate(j, [{ ...IMG, count: 20 }]); S.approveEstimate(e.id, { via: "test" });
  assert.throws(() => S.reserve(j, { ...IMG, tier: "4K" }), refused("not-covered"));
  assert.throws(() => S.reserve(j, { ...IMG, model: "gemini-3-pro-image" }), refused("not-covered"));
  assert.throws(() => S.reserve(j, { kind: "music", model: "lyria-4" }), refused("not-covered"));
  assert.throws(() => S.reserve(job(), IMG), refused("no-approval"));
  S.release(S.reserve(j, { ...IMG, tier: "1K" }));                           // cheaper is fine
});
await t("a yes lapses after a day", () => {
  const j = job(), e = S.estimate(j, [IMG]); S.approveEstimate(e.id, { via: "test" });
  assert.throws(() => S.reserve(j, IMG, { now: Date.now() + 86_400_001 }), refused("no-approval"));
  assert.throws(() => S.approveEstimate(e.id, { via: "test", now: Date.now() + 86_400_001 }), /day old/);
});
await t("a job budget covers anything with a price; raising it replaces it rather than adding", () => {
  const j = job(); S.setBudget({ job: j, usd: 0.1, via: "test" });
  S.commit(S.reserve(j, IMG)); assert.throws(() => S.reserve(j, IMG), refused("not-covered"));
  S.setBudget({ job: j, usd: 0.15, via: "test" });
  assert.equal(S.openApprovals(j).length, 1); S.commit(S.reserve(j, IMG)); assert.throws(() => S.reserve(j, IMG), refused());
});
await t("a budget never covers a price nobody knows; an approved cap on that item does", () => {
  const j = job(), odd = { kind: "video", model: "someone/new-model", units: 5, capEachUsd: 0.5 };
  S.setBudget({ job: j, usd: 50, via: "test" }); assert.throws(() => S.reserve(j, odd), refused("not-covered"));
  S.approveEstimate(S.estimate(j, [odd]).id, { via: "test" }); assert.equal(S.reserve(j, odd).micro, 500_000);
});
await t("a monthly budget works for any job, this month only, and can be cancelled", () => {
  const b = S.setBudget({ month: true, usd: 1, via: "test" }), j = job();
  S.release(S.reserve(j, IMG)); assert.throws(() => S.reserve(j, IMG, { now: Date.now() + 40 * 86_400_000 }), refused("no-approval"));
  S.revoke(b.id); assert.throws(() => S.reserve(j, IMG), refused("no-approval"));
});
await t("NANO_BANANA_JOB_CAP_USD is a budget and a ceiling: the lower limit wins", () => {
  const j = job(); process.env.NANO_BANANA_JOB_CAP_USD = "0.1";
  try { S.setBudget({ job: j, usd: 5, via: "test" }); S.commit(S.reserve(j, IMG)); assert.throws(() => S.reserve(j, IMG), refused("cap")); } finally { delete process.env.NANO_BANANA_JOB_CAP_USD; }
});
await t("--max-cost refuses and names a cheaper size", () => {
  const j = job(); S.setBudget({ job: j, usd: 5, via: "test" });
  assert.throws(() => S.reserve(j, { ...IMG, tier: "4K" }, { maxUsd: 0.09 }), (e) => refused("max-cost")(e) && /2K would be \$0\.06/.test(e.message));
});

console.log("\n# the ledger");
await t("40 processes at once never go past what was approved", async () => {
  const j = job(); S.setBudget({ job: j, usd: 0.55, via: "test" });      // a picture costs $0.0609, and $0.0819 is held while it runs
  const code = `import(${JSON.stringify(new URL("../scripts/lib/spend.mjs", import.meta.url).href)}).then((S)=>{try{S.commit(S.reserve(${JSON.stringify(j)},${JSON.stringify(IMG)}));process.exit(0)}catch(e){process.exit(e.code==="SPEND_REFUSED"?3:1)}})`;
  const codes = await Promise.all(Array.from({ length: 40 }, () => new Promise((r) => spawn(process.execPath, ["-e", code], { env: process.env }).on("close", r))));
  const made = codes.filter((c) => c === 0).length; assert.equal(codes.filter((c) => c === 3).length, 40 - made); assert.ok(made >= 6 && made <= 8, `${made} made`);
  assert.equal(S.receipt(j).spentMicro, made * S.price(IMG).totalMicro);
});
await t("a lock left by a crash is taken over", () => {
  const f = path.join(path.dirname(S.ledgerPath()), "ledger.lock");
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  fs.writeFileSync(f, JSON.stringify({ token: "x", pid: dead, host: "elsewhere", until: Date.now() - 1 }));
  const j = job(); S.setBudget({ job: j, usd: 1, via: "test" }); assert.ok(!fs.existsSync(f));
});
await t("a line cut short by a crash doesn't damage the next one", () => {
  fs.appendFileSync(S.ledgerPath(), '{"type":"call","id":"cut');
  const j = job(); S.setBudget({ job: j, usd: 1, via: "test" }); assert.equal(S.openApprovals(j).length, 1);
});
await t("a call that died keeps its money counted until someone checks", () => {
  const j = job(); S.setBudget({ job: j, usd: 1, via: "test" }); const c = S.reserve(j, IMG), later = Date.now() + 2 * 3_600_000;
  assert.equal(S.receipt(j, { now: later }).unknown.length, 1); assert.equal(S.receipt(j).spentMicro, S.price(IMG).mostMicro);
  S.resolveCall(c.id, { billed: false }); assert.equal(S.receipt(j).spentMicro, 0);
  assert.throws(() => S.resolveCall(c.id, { billed: true }), /already settled/);
});
await t("spending recorded by older versions still counts towards the job's limit", () => {
  const d = path.join(TMP, "legacy"), j = job(); fs.mkdirSync(d); fs.writeFileSync(path.join(d, ".usage.json"), JSON.stringify({ jobs: { [j]: 0.9 } }));
  S.addLegacyUsageDir(d); S.setBudget({ job: j, usd: 0.92, via: "test" }); assert.throws(() => S.reserve(j, IMG), refused());
});

console.log("\n# spend.mjs");
await t("estimate is free, needs no key, and approve refuses without the user's words", async () => {
  const e = await script("spend.mjs", ["estimate", "cli-job", "--images", "2@2K", "--voice", "40s"], { GEMINI_API_KEY: "" }); assert.equal(e.code, 0, e.err); assert.match(e.out, /Total/);
  const no = await script("spend.mjs", ["approve", "cli-job"], { CI: "" }); assert.equal(no.code, 1); assert.match(no.err, /Only the user can approve/);
  const ci = await script("spend.mjs", ["approve", "cli-job", "--words", "yes"], { CREATIVE_STUDIO_UNATTENDED: "1", CI: "" }); assert.equal(ci.code, 1); assert.match(ci.err, /Nobody is here/);
  const ok = await script("spend.mjs", ["approve", "cli-job", "--words", "yes go ahead"], { CI: "" }); assert.equal(ok.code, 0, ok.err);
  assert.equal([...S.readLedger().approvals.values()].pop().via, "chat");
});

console.log("\n# paid scripts, against a stand-in for Google");
const env = (g) => ({ GEMINI_API_KEY: "test-key", CREATIVE_STUDIO_GOOGLE_BASE: g.base, HTTPS_PROXY: "", CI: "" });
await t("each paid script refuses without approval and sends nothing", async () => {
  const g = await mockGoogle(); const media = path.join(TMP, "a.wav"); fs.writeFileSync(media, (await import("./lib/mock-google.mjs")).wav(2));
  for (const [n, a] of [["tts-gemini.mjs", ["--out", "v.wav", "--text", "Hello there"]], ["lyria-music.mjs", ["--out", "m.mp3", "--prompt", "Instrumental only, no vocals"]], ["transcribe.mjs", [media, "--out", "t.json"]]]) {
    const r = await script(n, [...a, "--job", "nobody-approved"], env(g)); assert.equal(r.code, 3, `${n}: ${r.err}`); assert.match(r.err, /Nothing was sent or billed/);
  }
  assert.equal(g.seen.length, 0); await g.close();
}, { needs: "ffmpeg" });
await t("with a budget each one runs, saves its file, records the cost and notes the AI use", async () => {
  const g = await mockGoogle(), j = "summer-sale", dir = path.join(TMP, "creative", j); S.setBudget({ job: j, usd: 1, via: "test" });
  const v = await script("tts-gemini.mjs", ["--out", path.join(dir, "vo.wav"), "--text", "Hello there"], env(g)); assert.equal(v.code, 0, v.err);
  const m = await script("lyria-music.mjs", ["--out", path.join(dir, "bed.mp3"), "--prompt", "Instrumental only, no vocals"], env(g)); assert.equal(m.code, 0, m.err);
  const x = await script("transcribe.mjs", [path.join(dir, "vo.wav")], env(g)); assert.equal(x.code, 0, x.err); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "vo.json"))).words.length, 2);
  assert.equal(JSON.parse(v.out).usd, 0.000451); assert.equal(JSON.parse(m.out).usd, 0.04);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "ai-use.json"))).items.map((i) => i.kind), ["voice", "music"]);
  assert.equal(S.receipt(j).calls.filter((c) => c.state === "committed").length, 3);
  assert.ok(g.seen.every((r) => r.headers["x-goog-api-key"] === "test-key")); assert.equal(g.seen[1].body.store, false); await g.close();
}, { needs: "ffmpeg" });
await t("an error answer gives the money back; a dropped line keeps it counted and is not tried twice", async () => {
  const bad = await mockGoogle(() => ({ status: 400, json: { error: { message: "bad words" } } })), j = job(), say = ["--out", "x.wav", "--text", "Hi", "--job", j]; S.setBudget({ job: j, usd: 1, via: "test" });
  const r = await script("tts-gemini.mjs", say, env(bad)); assert.equal(r.code, 1); assert.match(r.err, /bad words/); assert.equal(S.receipt(j).spentMicro, 0); await bad.close();
  const cut = await mockGoogle(() => "hang"), q = await script("tts-gemini.mjs", say, env(cut)); assert.equal(q.code, 1); assert.match(q.err, /stays counted/);
  assert.equal(cut.seen.length, 1); assert.equal(S.receipt(j).unknown.length, 1); await cut.close();
});
await t("the stand-in address only works for this computer", async () => {
  const H = await h.imp("scripts/lib/http.mjs"); process.env.CREATIVE_STUDIO_GOOGLE_BASE = "https://evil.example";
  // Both shapes Google really sends for a mistyped key (seen 2026-12-26): plain, and inside a list from the Interactions service.
  const no = { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }] } };
  const newStyle = { error: { code: 401, message: "API key not valid. Please pass a valid API key.", status: "UNAUTHENTICATED", details: [{ reason: "ACCESS_TOKEN_TYPE_UNSUPPORTED" }] } };
  assert.match(new H.HttpError(401, newStyle, "Lyria").message, /^Lyria didn't accept the key\. .*Nothing was billed\.$/);
  for (const b of [no, [no]]) { const e = new H.HttpError(400, b, "Lyria"); assert.match(e.message, /^Lyria didn't accept the key\. Copy it again/); assert.doesNotMatch(e.message, /[{}]/); assert.equal(e.billed, false); }
  assert.equal(new H.HttpError(400, [{ error: { message: "Too long." } }], "Lyria").message, "Lyria answered 400: Too long.");
  try { assert.match(H.googleUrl("x"), /^https:\/\/generativelanguage\.googleapis\.com\/x$/); } finally { delete process.env.CREATIVE_STUDIO_GOOGLE_BASE; }
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"]) assert.ok(H.isPrivateIp(ip), ip);
  assert.ok(!H.isPrivateIp("8.8.8.8"));
});
await t("a redirect to a private address is refused, however the address is written", async () => {
  const H = await h.imp("scripts/lib/http.mjs");
  for (const u of ["http://localhost/x", "http://127.0.0.1/", "http://[::1]/", "http://2130706433/", "http://0x7f.1/", "http://169.254.169.254/latest", "http://[::ffff:127.0.0.1]/", "http://a.internal/", "file:///etc/passwd", "ftp://example.com/"]) await assert.rejects(H.publicUrl(u), Error, u);
  const keep = globalThis.fetch, asked = []; globalThis.fetch = async (u) => { asked.push(String(u)); return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }); };
  try { await assert.rejects(H.fetchPublic("http://8.8.8.8/a")); assert.deepEqual(asked, ["http://8.8.8.8/a"], "the second address must never be opened"); } finally { globalThis.fetch = keep; }
});
await t("a project's .env can supply keys and nothing else", async () => {
  const K = await h.imp("scripts/lib/keys.mjs"), f = path.join(TMP, "project.env"), names = ["CREATIVE_STUDIO_DATA_X", "NODE_OPTIONS_X", "GEMINI_API_KEY"], keep = Object.fromEntries(names.map((n) => [n, process.env[n]])); for (const n of names) delete process.env[n];
  fs.writeFileSync(f, 'NODE_OPTIONS_X=--require ./bad.js\nCREATIVE_STUDIO_DATA_X=/elsewhere\nexport GEMINI_API_KEY="not-a-real-key"\n');
  try { K.loadEnvFile(f, { keysOnly: true }); assert.equal(process.env.GEMINI_API_KEY, "not-a-real-key"); assert.equal(process.env.NODE_OPTIONS_X, undefined); assert.equal(process.env.CREATIVE_STUDIO_DATA_X, undefined); }
  finally { for (const [n, v] of Object.entries(keep)) if (v === undefined) delete process.env[n]; else process.env[n] = v; }
});
await t("an amount that isn't a plain number is an error, never 'no limit'", () => {
  for (const bad of ["0,01", "abc", "", " ", -1, NaN, Infinity, [], {}, null, true]) assert.throws(() => S.setBudget({ job: "x", usd: bad, via: "test" }), Error, String(bad));
  assert.throws(() => S.setBudget({ job: "x", usd: 0, via: "test" }), /more than zero/);
});
await t("a budget that is taken back stops paying at once", async () => {
  const j = job(), b = S.setBudget({ job: j, usd: 1, via: "test" }); S.release(S.reserve(j, IMG), "test"); S.revoke(b.id); assert.throws(() => S.reserve(j, IMG), refused());
});
await t("the record waits for a live owner, and takes over from a dead one", () => {
  const file = path.join(path.dirname(S.ledgerPath()), "ledger.lock"), host = spawnSync(process.execPath, ["-p", "os.hostname()"], { encoding: "utf8" }).stdout.trim();
  fs.writeFileSync(file, JSON.stringify({ token: "theirs", pid: process.pid, host, until: Date.now() - 1000 })); assert.throws(() => S.locked(() => 1, { waitMs: 200 }), /busy/);
  assert.equal(JSON.parse(fs.readFileSync(file)).token, "theirs", "a live owner keeps it"); const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  fs.writeFileSync(file, JSON.stringify({ token: "dead", pid: gone, host, until: Date.now() + 60_000 })); assert.equal(S.locked(() => 7), 7); assert.ok(!fs.existsSync(file));
});
await t("goes out through the network's proxy when there is one, and a refusal there costs nothing", async () => {
  const H = await h.imp("scripts/lib/http.mjs"), E = { HTTPS_PROXY: "http://u:p%40ss@127.0.0.1:9", NO_PROXY: "localhost, .corp.example,10.0.0.1:80" };
  assert.equal(H.proxyFor("api.example.com", E).port, "9"); for (const x of ["localhost", "127.0.0.1", "a.corp.example", "corp.example"]) assert.equal(H.proxyFor(x, E), null, x);
  assert.equal(H.proxyFor("api.example.com", {}), null); assert.equal(H.proxyFor("api.example.com", { ...E, NODE_USE_ENV_PROXY: "1" }), null, "Node does it itself then");
  const http = await import("node:http"), seen = [], px = http.createServer(); px.on("connect", (q, s) => { seen.push([q.url, q.headers["proxy-authorization"]]); s.end("HTTP/1.1 403 Forbidden\r\n\r\n"); }); await new Promise((r) => px.listen(0, "127.0.0.1", r));
  const keep = {}; for (const k of ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "NODE_USE_ENV_PROXY"]) { keep[k] = process.env[k]; delete process.env[k]; } process.env.HTTPS_PROXY = `http://u:p%40ss@127.0.0.1:${px.address().port}`;
  try { await assert.rejects(H.call("https://api.example.com/x", { who: "Them", tries: 1 }), (e) => /proxy refused api\.example\.com/.test(e.message) && e.billed === false); assert.deepEqual(seen, [["api.example.com:443", `Basic ${Buffer.from("u:p@ss").toString("base64")}`]]); }
  finally { px.close(); for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});
h.done();
