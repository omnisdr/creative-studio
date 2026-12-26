#!/usr/bin/env node
// Recipes from a reference film, brand from a website, remembered corrections, and ad tests. $0, offline.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "craft" }), { t, TMP } = h, D = path.join(TMP, "craft"); fs.mkdirSync(D, { recursive: true }); const f = (n) => path.join(D, n);
const R = await h.imp("scripts/recipe.mjs"), N = await h.imp("scripts/notes.mjs"), A = await h.imp("scripts/ad-tests.mjs"), { ffmpegBin } = await h.imp("scripts/lib/media.mjs"), hasFf = spawnSync(ffmpegBin(), ["-version"]).status === 0;
const cli = (s, a, o = {}) => h.node([path.join(CORE, "scripts", s), ...a], { cwd: D, ...o });

console.log("\n# own film, same craft");
const recipe = (o = {}) => ({ premise: "A bakery's oven replaces the car engine", signature: ["each cut lands on a stressed word"], rules: [{ id: "end-hold", measure: "end-hold", pass: [1.5, 3], from: "measured" }], carry: [{ boundary: "1→2", survives: "the round tray becomes the clock" }], sources: [{ file: "ref.mp4", take: "cut timing", leave: "story, music", rights: "reference-only" }], ...o });
await t("clock times, too many signature moves and missing rights are refused", () => {
  assert.deepEqual(R.faults(recipe()), []); assert.match(R.faults(recipe({ signature: ["a cut at 3.2 s"] }))[0], /clock time/); assert.match(R.faults(recipe({ rules: [{ id: "x", from: "seen", rule: "hold for 12 frames" }] }))[0], /clock time/); assert.equal(R.faults(recipe({ signature: ["a", "b", "c", "d"] })).length, 1); assert.match(R.faults(recipe({ sources: [{ file: "x", take: "a", leave: "b" }] }))[0], /rights/); assert.match(R.faults(recipe({ carry: [{ boundary: "2→3" }] }))[0], /carries across/);
});
if (hasFf) await t("rules are tried on the film they came from, then on ours; their files can't slip in", () => {
  const cut = (out, ...secs) => { const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", ...secs.flatMap((s, i) => ["-f", "lavfi", "-i", `color=c=black:s=160x90:d=${s}:r=25,drawbox=x=${i % 2 * 80}:y=${i > 1 ? 40 : 0}:w=80:h=${50 - i * 5}:c=white:t=fill`]), "-filter_complex", `${secs.map((_, i) => `[${i}]`).join("")}concat=n=${secs.length}[v]`, "-map", "[v]", "-pix_fmt", "yuv420p", f(out)], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
  cut("ref.mp4", 1, 1, 1, 2); cut("same.mp4", 0.6, 0.6, 0.6, 1.2); cut("off.mp4", 1, 1, 1, 1); fs.writeFileSync(f("r.json"), JSON.stringify(recipe()));
  assert.equal(cli("recipe.mjs", ["check", "r.json"]).status, 0, cli("recipe.mjs", ["check", "r.json"]).stdout); assert.equal(cli("recipe.mjs", ["score", "r.json", "same.mp4"]).status, 0); assert.equal(cli("recipe.mjs", ["score", "r.json", "off.mp4"]).status, 2);
  fs.writeFileSync(f("wrong.json"), JSON.stringify(recipe({ rules: [{ id: "end-hold", measure: "end-hold", pass: [5, 9], from: "measured" }] }))); assert.match(cli("recipe.mjs", ["check", "wrong.json"]).stdout, /Fix the rule/);
  fs.mkdirSync(f("build"), { recursive: true }); fs.writeFileSync(f("build/a.txt"), "ours"); assert.equal(cli("recipe.mjs", ["clean", "r.json", "build"]).status, 0); fs.copyFileSync(f("ref.mp4"), f("build/bg.mp4")); assert.equal(cli("recipe.mjs", ["clean", "r.json", "build"]).status, 2);
});

console.log("\n# learning");
await t("a correction becomes a rule only with the user's words; other sections stay as they were", () => {
  const md = "# BRAND\n## Voice\nShort\n## Source\nuser\n"; assert.throws(() => N.learn(md, { rule: "Never use orange", why: "it is a rival's colour" }), /Quote what the user said/); let out = N.learn(md, { rule: "Never use orange", why: "it is a rival's colour", said: "no orange please, that's BigCo" }); assert.ok(out.startsWith(md.trimEnd())); out = N.learn(`${out}\n## After\nx\n`, { rule: "Prices end in .00", why: "they look calmer", said: "drop the 99s" }); assert.equal(N.rulesIn(out).length, 2); assert.ok(out.includes("## After\nx")); assert.throws(() => N.learn(out, { rule: "never use orange", why: "again and again", said: "yes" }), /already there/);
});
await t("reads what was asked for from the job file, and remembers looks", () => { assert.deepEqual(N.asksIn("| Round | User Ask |\n| :-: | :-- |\n| 1 | Initial build | x | 0 | ok |\n| 2 | Make the bread bigger | crop | 0 | keep |").map((x) => x.ask), ["Make the bread bigger"]); assert.equal(cli("notes.mjs", ["used", "--job", "a", "--obvious", "marble top", "--look", "flour dust in a beam of light"]).status, 0); assert.match(cli("notes.mjs", ["recent"]).stdout, /flour dust/); });

console.log("\n# ad tests");
const plan = (o = {}) => ({ id: "t1", question: "Does a real review beat a benefit?", changes: "headline", evidence: "9 of 20 reviews say 'crust'", a: "Fresh daily", b: "'Best crust in town' – Dana", expect: "b", because: "it is in their words", counts: "clicks", now: 0.012, lift: 0.5, ends: "2027-02-01", ...o }), before = new Date("2027-01-01");
await t("hooks need a source or the word guess", () => { const r = A.checkHooks([{ text: "x", evidence: "review" }, { text: "y", evidence: "guess" }, { text: "z" }]); assert.equal(r.bad.length, 2); assert.equal(A.checkHooks([{ text: "y", evidence: "guess" }]).allGuesses, true); });
await t("a test changes one thing, has a prediction, and says how many people it needs", () => { assert.throws(() => A.planTest(plan({ changes: "headline and photo" }), [], before), /one thing/); assert.throws(() => A.planTest(plan({ expect: "" }), [], before), /expect to win/); assert.throws(() => A.planTest(plan({ ends: "2026-01-01" }), [], before), /end date/); const n = A.planTest(plan(), [], before).perAd; assert.ok(n > 5000 && n < 7000, n); });
await t("no early winners, no edited predictions, luck is called luck", () => {
  fs.writeFileSync(f("plan.json"), JSON.stringify(plan({ ends: "2099-01-01" }))); assert.equal(cli("ad-tests.mjs", ["plan", "plan.json"]).status, 0); assert.match(cli("ad-tests.mjs", ["result", "t1", "--shown", "a=9,b=9", "--acted", "a=1,b=2"]).stderr, /never locked/); assert.equal(cli("ad-tests.mjs", ["lock", "t1"]).status, 0);
  assert.match(cli("ad-tests.mjs", ["result", "t1", "--shown", "a=900,b=900", "--acted", "a=9,b=30"]).stdout, /Too early/); assert.match(cli("ad-tests.mjs", ["result", "t1", "--on", "2099-01-02", "--shown", "a=7000,b=7000", "--acted", "a=84,b=130"]).stdout, /"b" did better[\s\S]*what we expected/);
  const T = JSON.parse(fs.readFileSync(f("creative/_ads/tests.json"))); const x = { ...T[0], result: undefined }; assert.equal(A.judge(x, { a: 7000, b: 7000 }, { a: 84, b: 90 }, "2099-01-02").verdict, "no clear difference"); assert.throws(() => A.judge({ ...x, expect: "a" }, { a: 7000, b: 7000 }, { a: 84, b: 130 }, "2099-01-02"), /changed after it was locked/); assert.ok(Math.abs(A.chance(1000, 100, 1000, 130) - 0.0355) < 0.002);
});

console.log("\n# brand from a website");
let browser = true; try { (await h.imp("scripts/lib/browser.mjs")).loadPlaywright(); } catch { browser = false; h.skip("brand from a page", "playwright-core isn't installed"); }
if (browser) await t("finds colours, fonts, corners and claims; everything is a draft; a closed door says so", async () => {
  const B = await h.imp("scripts/brand-from-site.mjs"), page = `<title>Crumb | Bakery</title><meta name=description content="Bread from Main Street"><style>:root{--brand:#C2410C}body{margin:0;background:#FFF8F0;color:#22190F;font:16px Georgia}h1{font:700 60px Impact}button{background:#C2410C;color:#fff;border:0;border-radius:12px;padding:16px 24px}</style><header><a href=/><svg width=40 height=40 onload="x()"><circle r=20 /></svg></a></header><h1>Warm bread, every morning</h1><p>${"We bake by hand on Main Street. ".repeat(20)}</p><p>Over 12,000 loaves sold.</p><button>Order now</button>`;
  const srv = http.createServer((q, r) => { if (q.url === "/shut") { r.statusCode = 403; return r.end("<title>Access denied</title>"); } r.setHeader("content-type", "text/html"); r.end(page); }).listen(0); await new Promise((r) => srv.once("listening", r)); const u = `http://localhost:${srv.address().port}`;
  try {
    const p = await B.readSite([u], f("site"), { local: true }), d = B.decide(p); assert.equal(d.ground.hex, "#FFF8F0"); assert.equal(d.ink.hex, "#22190F"); assert.equal(d.accent.hex, "#C2410C"); assert.equal(d.display.family, "Impact"); assert.equal(d.text.family, "Georgia"); assert.equal(d.corners.px, 12); assert.ok(p[0].lines.some((l) => /12,000/.test(l)));
    const { parseBrand } = await h.imp("scripts/ad-compose.mjs"), md = B.draft("Crumb", d, p[0], [u]); assert.equal(parseBrand(md).accent, "#C2410C"); assert.equal(parseBrand(md).display, "Impact"); assert.match(md, /Nothing here is confirmed/); assert.match(B.designMd("Crumb", d), /primary: "#C2410C"/); await assert.rejects(B.readSite([`${u}/shut`], f("site"), { local: true }), /screenshots/); await assert.rejects(B.readSite([u], f("site")), /private network/);
  } finally { srv.close(); }
});
h.done();
