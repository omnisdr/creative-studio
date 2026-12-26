#!/usr/bin/env node
// Is this ad safe to run? Checks the AI disclosure, the claims, the hidden tag and each platform's settings. Free, offline.
//
//   node ad-check.mjs start creative/<job> [--platforms meta,tiktok] [--industry health]    make ad.json to fill in
//   node ad-check.mjs check creative/<job>        the report, plus PLATFORM-SETTINGS.md. Exit 0 ready · 2 not yet
//   node ad-check.mjs note  creative/<job> <file> --person no|yes|real [--realistic yes|no] [--consent "who, when"] [--unused]
//   node ad-check.mjs looked creative/<job> [--compared-with photo.jpg]     you opened every finished file
//   node ad-check.mjs answer creative/<job> <row id> --words "<what the user said>"
//   node ad-check.mjs not-needed creative/<job> --reason "<why>"            the user decided against a disclosure
//   node ad-check.mjs tag <picture> [--part] [--amazon] [--out copy.png]    put the hidden AI tag in. --part: real product, AI scene
//   node ad-check.mjs live creative/<job> <ad name> --seen "<text on the screenshot>"
//
// A checklist from dated, public sources; not legal advice. Industries: health, food, money, home, property, other.
import fs from "node:fs";
import path from "node:path";
import { adPath, checkAd, compareLive, platformSettings, readAd } from "./lib/ad-check.mjs";
import { INDUSTRIES } from "./lib/ad-rules.mjs";
import { readAiUse, writeAiUse } from "./lib/ai-use.mjs";
import { readArgs, run } from "./lib/args.mjs";
import { AMAZON_PERFORMER, PART_AI, tagFile, WHOLLY_AI } from "./lib/image-tags.mjs";

const save = (dir, ad) => fs.writeFileSync(adPath(dir), JSON.stringify(ad, null, 2) + "\n");
const yesNo = (v, what) => { if (v === undefined) return undefined; if (!["yes", "no"].includes(v)) throw new Error(`--${what} must be yes or no.`); return v === "yes"; };

run(async (argv) => {
  const [cmd, ...rest] = argv, a = readArgs(rest, { flags: ["unused", "part", "amazon", "json"] }), dir = a._[0];
  if (cmd === "tag") { const t = tagFile(dir, a.part ? PART_AI : WHOLLY_AI, { out: a.out, keywords: a.amazon ? [AMAZON_PERFORMER] : [] }); if (!t.ai) throw new Error(t.credentials ? "This file is signed (Content Credentials), and changing it would break the signature. Tag the finished ad instead." : "Only PNG and JPG files can carry the tag."); return console.log(JSON.stringify({ file: a.out || dir, ...t })); }
  if (!dir) throw new Error("Usage: node ad-check.mjs start|check|note|looked|answer|not-needed|tag|live creative/<job> …");
  if (cmd === "start") {
    if (fs.existsSync(adPath(dir))) throw new Error(`${adPath(dir)} is already there.`);
    const reports = ["ads-report.json", "ads/ads-report.json"].map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f)).flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")).ads.map((x) => path.relative(dir, x.file).split(path.sep).join("/")));
    const names = [...new Set(reports.map((f) => path.basename(f).replace(/-\d+x\d+\.\w+$/, "")))];
    fs.mkdirSync(dir, { recursive: true });
    const at = (name) => reports.filter((f) => path.basename(f).replace(/-\d+x\d+\.\w+$/, "") === name);
    save(dir, { advert: true, industry: a.industry || "", platforms: a.platforms ? String(a.platforms).split(",") : [], language: "en-US", ads: (names.length ? names : ["a1"]).map((name) => ({ name, files: at(name), text: "", headline: "", description: "" })), spoken: "", onScreen: [], seconds: 0, shoppingFeed: false });
    return console.log(`Made ${adPath(dir)}. Fill in the ad's words, where it runs, and the industry (${Object.keys(INDUSTRIES).join(", ")}, other).`);
  }
  if (cmd === "note") {
    const rec = readAiUse(dir), f = String(a._[1] || "").replace(/^\.\//, ""), i = rec.items.find((x) => x.file === f || path.basename(x.file) === f); if (!i) throw new Error(`"${f}" isn't in ${dir}/ai-use.json. It has: ${rec.items.map((x) => x.file).join(", ") || "nothing"}.`);
    if (a.person !== undefined) { if (!["no", "yes", "real"].includes(a.person)) throw new Error("--person must be no, yes or real."); i.person = a.person === "real" ? "real" : a.person === "yes"; }
    const r = yesNo(a.realistic, "realistic"); if (r !== undefined) i.realistic = r; if (a.consent) i.consent = a.consent; if (a.unused) i.unused = true;
    writeAiUse(dir, rec); return console.log(JSON.stringify(i));
  }
  const ad = readAd(dir);
  if (cmd === "looked") { ad.looked = { ...ad.looked, cleanPicture: true, ...(a["compared-with"] ? { comparedWith: a["compared-with"] } : {}), at: new Date().toISOString().slice(0, 10) }; save(dir, ad); return console.log("Noted."); }
  if (cmd === "answer") { if (!a._[1] || !a.words || a.words === true) throw new Error('Give the row and the user\'s own words: answer <job> <row id> --words "…"'); ad.answers = { ...ad.answers, [a._[1]]: { words: a.words, at: new Date().toISOString().slice(0, 10) } }; save(dir, ad); return console.log("Noted."); }
  if (cmd === "not-needed") { if (String(a.reason || "").length < 10) throw new Error("Give the user's reason in a few words: --reason \"…\""); ad.disclosure = { needed: false, reason: a.reason, decidedBy: "user" }; save(dir, ad); return console.log("Noted. The report will show it."); }
  if (cmd === "live") { const r = compareLive(dir, a._[1], a.seen === true ? "" : a.seen); console.log(r.ok ? "✔ What's running matches what was approved." : r.problems.map((x) => `✖ ${x}`).join("\n")); if (!r.ok) process.exitCode = 2; return; }
  if (cmd !== "check") throw new Error(`I don't know "${cmd}".`);
  fs.writeFileSync(path.join(dir, "PLATFORM-SETTINGS.md"), platformSettings(dir));
  const r = checkAd(dir); fs.writeFileSync(path.join(dir, "ad-check.json"), JSON.stringify(r, null, 2) + "\n");
  if (a.json) console.log(JSON.stringify(r, null, 2));
  else {
    const sign = { fail: "✖", unknown: "?", pass: "✔", "n/a": "–" };
    for (const x of r.rows) { console.log(`${sign[x.status]} ${x.what}${x.law ? ` [${x.law}]` : ""}`); if (x.fix) console.log(`    → ${x.fix}  (${x.id})`); }
    console.log(`\n${r.ready ? "Ready to run." : `Not ready: ${r.fail} to fix, ${r.unknown} to look at or ask about.`} ${r.note}\nSettings page: ${path.join(dir, "PLATFORM-SETTINGS.md")}`);
  }
  if (!r.ready) process.exitCode = 2;
});
