#!/usr/bin/env node
// Ad safety: the AI disclosure, claims, the hidden tag, platform settings, and a yes that lapses. $0, offline.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";
import { png } from "./lib/mock-google.mjs";

const h = harness(CORE, { label: "ad safety" }), { t, TMP } = h;
const A = await h.imp("scripts/lib/ad-check.mjs"), T = await h.imp("scripts/lib/image-tags.mjs"), C = await h.imp("scripts/lib/claims.mjs"), R = await h.imp("scripts/lib/ad-rules.mjs"), F = await h.imp("scripts/finish.mjs"), P = await h.imp("scripts/lib/png.mjs"), U = await h.imp("scripts/lib/ai-use.mjs");
const cli = (s, a) => h.node([path.join(CORE, "scripts", s), ...a]);
const SAY = "This performance features a synthetic performer. Contains AI-generated content.";
let n = 0;
function job(ad = {}, items = []) {
  const dir = path.join(TMP, "creative", `ad-${++n}`); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "a1.png"), items.length ? T.withTag(png(), T.PART_AI) : png());
  fs.writeFileSync(path.join(dir, "ad.json"), JSON.stringify({ advert: true, industry: "other", platforms: ["pinterest"], ads: [{ name: "a1", files: ["a1.png"], text: "Fresh bread, baked this morning.", headline: "Still warm" }], looked: { cleanPicture: true, comparedWith: "real.jpg" }, answers: { "words-on-picture": { words: "none" }, "claim:industry:other": { words: "no rules I know of" }, "disclosure-lawyer": { words: "ok" } }, ...ad }));
  U.writeAiUse(dir, { items }); return dir;
}
const row = (dir, id) => A.checkAd(dir).rows.find((r) => r.id === id)?.status;
const voice = { file: "vo.wav", kind: "voice", realistic: true, person: null }, person = { file: "p.png", kind: "image", person: true, realistic: true };

console.log("\n# disclosure");
await t("no AI people or voice: nothing to disclose, and a clean ad is ready", () => { const d = job({}, [{ file: "bg.png", kind: "image", person: false }]), r = A.checkAd(d); assert.ok(r.ready, JSON.stringify(r.rows.filter((x) => !["pass", "n/a"].includes(x.status)))); assert.equal(r.disclosure, null); });
await t("an AI person or voice can't pass with the disclosure missing, buried, or reworded", () => {
  for (const it of [person, voice]) { const d = job({ spoken: "Come and see us." }, [it]); assert.equal(row(d, "disclosure-text"), "fail"); assert.equal(A.checkAd(d).ready, false); }
  assert.equal(row(job({ ads: [{ name: "a1", files: ["a1.png"], text: `Lovely bread.\n${SAY}` }] }, [person]), "disclosure-text"), "fail");
  assert.equal(row(job({ disclosure: { text: "Made with some AI help" } }, [person]), "disclosure-words"), "fail");
});
await t("with it first in the text and said early aloud, the same ad is fine for every state", () => {
  const good = { ads: [{ name: "a1", files: ["a1.png"], text: `${SAY}\nFresh bread.`, headline: "Still warm" }] };
  assert.ok(A.checkAd(job(good, [person])).ready); const spoken = `${SAY} Fresh bread, baked this morning, just down the road.`; assert.ok(A.checkAd(job({ ...good, spoken }, [voice])).ready);
  assert.equal(row(job({ ...good, spoken: `${"We bake bread every single morning. ".repeat(12)} ${SAY}` }, [voice]), "disclosure-spoken"), "fail");
  assert.equal(row(job({ ...good, spoken, seconds: 75 }, [voice]), "disclosure-spoken"), "fail"); assert.equal(row(job({ ...good, spoken: `${spoken} ${SAY}`, seconds: 75 }, [voice]), "disclosure-spoken"), "pass");
});
await t("the user can decide it isn't needed, with a reason, and it shows", () => { const d = job({}, [person]); assert.notEqual(cli("ad-check.mjs", ["not-needed", d, "--reason", "x"]).status, 0); assert.equal(cli("ad-check.mjs", ["not-needed", d, "--reason", "our lawyer says it is parody"]).status, 0); assert.equal(row(d, "disclosure"), "pass"); });
await t("never on the picture; stops for likeness, health people and politics; blanks must be filled", () => {
  assert.equal(row(job({ onScreen: ["Made with AI"] }, [person]), "clean-picture"), "fail"); assert.equal(row(job({}, [{ ...person, person: "real" }]), "likeness"), "fail"); assert.equal(row(job({}, [{ ...person, person: "real", consent: "Dana Lee, 3 Dec 2026" }]), "likeness"), undefined);
  assert.equal(row(job({ healthProfessional: true }, [person]), "health-pro"), "fail"); assert.equal(row(job({ politics: true }), "politics"), "fail"); assert.equal(row(job({}, [{ file: "x.png", kind: "image", person: null }]), "ai-record"), "fail");
  assert.equal(row(job({ industry: "property" }, [{ ...person, person: false }]), "property"), "fail"); assert.equal(row(job({ looked: {} }, [person]), "true-to-product"), "unknown");
});

console.log("\n# claims");
const claim = (text, facts = [], industry = "other") => C.checkClaims([{ where: "x", text }], facts, { industry }).filter((c) => c.rule !== "industry");
const yes = (text) => ({ text, source: "invoice book", by: "Sam", status: "confirmed" });
await t("a number with no source fails; the same number with one passes; unconfirmed doesn't count", () => {
  assert.equal(claim("Over 500 kitchens fitted.")[0].status, "fail"); assert.equal(claim("Over 500 kitchens fitted.", [yes("500 kitchens fitted since 2010")]).length, 0); assert.match(claim("Over 500 kitchens fitted.", [{ text: "500 kitchens fitted" }])[0].why, /nobody has confirmed/);
  assert.equal(claim("500 happy dogs.", [yes("500 kitchens fitted")])[0].status, "unknown"); assert.equal(claim("Twenty years of baking.", [yes("20 years of baking")]).length, 0); assert.equal(claim("10k loaves sold", [yes("We sold 10,000 loaves")]).length, 0); assert.equal(claim("Open since 2012.").length, 0);
});
await t("general and trade rules catch the usual trouble, with a source for each", () => {
  for (const [s, id, ind] of [["Made in the USA", "made-in-usa"], ["Free delivery", "free"], ["#1 bakery in town", "best"], ["Only 3 left", "false-hurry"], ["This cream cures eczema", "disease", "health"], ["FDA approved serum", "fda", "health"], ["Lose 20 pounds fast", "weight", "health"], ["Guaranteed returns", "sure-return", "money"], ["$199/month", "credit-terms", "money"], ["Licensed and insured", "licence", "home"], ["Perfect for singles", "fair-housing", "property"], ["Gluten-free loaf", "free-from", "food"]]) { const c = claim(s, [], ind).find((x) => x.rule === id); assert.ok(c, `${s} → ${id}`); assert.match(c.source, /^https:/); }
  for (const s of ["Free-range eggs", "A quiet morning, a warm loaf.", "Book your visit today."]) assert.equal(claim(s).length, 0, s);
});
await t("an unknown trade says not checked, never clear", () => { assert.match(C.checkClaims([], [], { industry: "falconry" })[0].why, /not checked, not clear/); assert.equal(C.checkClaims([], [], {})[0].status, "unknown"); });

await t("words printed on the picture are checked, without anyone copying them out", () => {
  const d = job(), rep = (words, more = []) => { fs.mkdirSync(path.join(d, "ads"), { recursive: true }); for (const f of ["a1", ...more]) fs.writeFileSync(path.join(d, `ads/${f}-1080x1080.png`), png()); fs.writeFileSync(path.join(d, "ads/ads-report.json"), JSON.stringify({ ads: ["a1", ...more].map((f) => ({ file: `/elsewhere/${f}-1080x1080.png`, ok: true, words })) })); };
  const set = (o) => { const f = path.join(d, "ad.json"); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), ...o })); };
  set({ ads: [{ name: "a1", files: ["ads/a1-1080x1080.png"], text: "Fresh bread.", headline: "Still warm" }] });
  rep({ headline: "Voted #1 bakery in Oklahoma", sub: "12,000 five-star reviews" }); let r = A.checkAd(d); assert.equal(r.ready, false); assert.ok(r.rows.some((x) => x.status === "fail" && /on the picture/.test(x.what)), JSON.stringify(r.rows));
  rep({ headline: "Still warm", sub: "Baked before dawn." }); assert.ok(A.checkAd(d).ready, JSON.stringify(A.checkAd(d).rows.filter((x) => x.status !== "pass")));
  rep({ headline: "Still warm" }, ["a2"]); assert.equal(row(d, "all-files"), "fail");
  set({ ads: [{ name: "a1", files: ["ads/a1-1080x1080.png"], text: "", headline: "", description: "" }] }); rep({ headline: "Still warm" }); assert.equal(row(d, "copy"), "fail");
});
await t("a picture nobody can read here has to be looked at", () => { const d = job({ answers: {} }); assert.equal(row(d, "words-on-picture"), "unknown"); assert.equal(cli("ad-check.mjs", ["answer", d, "words-on-picture", "--words", "no words on it"]).status, 0); assert.equal(row(d, "words-on-picture"), undefined); });

console.log("\n# the hidden tag");
await t("goes into PNG and JPEG without touching a pixel, once, and Amazon's keyword too", () => {
  const b = png(6, 5, [9, 8, 7, 255]), g = T.withTag(T.withTag(b, T.WHOLLY_AI), T.PART_AI, { keywords: [T.AMAZON_PERFORMER] }); assert.deepEqual(T.readTag(g), { ai: T.PART_AI, keywords: [T.AMAZON_PERFORMER], credentials: false }); assert.deepEqual(P.decodePng(g).data, P.decodePng(b).data);
  assert.equal(g.toString("latin1").split("DigitalSourceType>http").length, 2); const j = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]), k = T.withTag(j, T.WHOLLY_AI); assert.equal(T.readTag(k).ai, T.WHOLLY_AI); assert.ok(k.subarray(-9).equals(j.subarray(-9)));
});
await t("a signed picture is left alone; a missing tag fails a shopping feed", () => {
  const b = png(), at = 33, c = Buffer.concat([b.subarray(0, at), Buffer.from([0, 0, 0, 1]), Buffer.from("caBX"), Buffer.from([1, 0, 0, 0, 0]), b.subarray(at)]); assert.ok(T.withTag(c, T.WHOLLY_AI).equals(c)); assert.equal(T.readTag(c).credentials, true);
  const d = job({ shoppingFeed: true }, [{ file: "bg.png", kind: "image", person: false }]); fs.writeFileSync(path.join(d, "a1.png"), png()); assert.equal(row(d, "hidden-tag"), "fail"); assert.equal(cli("ad-check.mjs", ["tag", path.join(d, "a1.png")]).status, 0); assert.equal(row(d, "hidden-tag"), "pass");
});

console.log("\n# platforms and the last step");
await t("limits, banned categories and out-of-date notes", () => {
  const gpt = (a) => row(job({ platforms: ["chatgpt"], ads: [{ name: "a1", files: ["a1.png"], ...a }] }), "platform:chatgpt"); assert.equal(gpt({ headline: "x".repeat(51), text: "a" }), "fail"); assert.equal(gpt({ text: "Local craft beer" }), "fail");
  const late = A.checkAd(job(), { now: Date.parse("2027-12-01") }); assert.equal(late.rows.find((r) => r.id === "platform:pinterest").status, "unknown"); assert.equal(row(job({ platforms: ["myspace"] }), "platform:myspace"), "unknown");
  const s = A.platformSettings(job({ platforms: ["google"] }, [person])); assert.match(s, /Switch off:\*\* Text customisation/); assert.match(s, /First line of the ad text/);
});
await t("what's running is compared with what was approved", () => {
  const d = job({ ads: [{ name: "a1", files: ["a1.png"], text: `${SAY}\nFresh bread.`, headline: "Still warm" }] }, [person]); assert.ok(A.compareLive(d, "a1", `Sponsored ${SAY} Fresh bread. Still warm`).ok); const bad = A.compareLive(d, "a1", "Fresh bread. Hot deals, 40% off"); assert.equal(bad.problems.length, 4);
});
await t("a yes lapses when the file, or the ad, changes; the user can overrule, on the record", () => {
  const d = job(); assert.equal(F.checkJob(d).complete, false); F.approve(d, ["a1.png"], "love it"); assert.equal(F.checkJob(d).complete, false, "ad check not run"); const c = cli("ad-check.mjs", ["check", d]); assert.equal(c.status, 0, c.stdout + c.stderr); assert.equal(F.checkJob(d).complete, true, JSON.stringify(F.checkJob(d)));
  fs.writeFileSync(path.join(d, "a1.png"), png(9, 9)); const r = F.checkJob(d); assert.equal(r.complete, false); assert.match(r.rows[0].what, /changed after it was approved/); assert.throws(() => F.approve(d, ["a1.png"]), /own words/);
  assert.equal(cli("finish.mjs", ["ship", d, "--words", "ship it anyway"]).status, 0); assert.equal(cli("finish.mjs", ["check", d]).status, 0);
});
await t("start fills in what it can; every rule has a source and a date", () => {
  const d = path.join(TMP, "creative/fresh"); assert.equal(cli("ad-check.mjs", ["start", d, "--platforms", "meta", "--industry", "food"]).status, 0); assert.equal(cli("ad-check.mjs", ["check", d]).status, 2);
  for (const r of [...Object.values(R.LAWS), ...Object.values(R.PLATFORMS), ...Object.values(R.CLAIM_RULES).flat()]) { assert.match(r.source, /^https:\/\//); assert.match(r.checked, /^\d{4}-\d\d-\d\d$/); }
});
h.done();
