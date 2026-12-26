#!/usr/bin/env node
// The last step of a job. The user's yes covers exactly the files they saw: change one and the yes lapses.
//
//   node finish.mjs approve creative/<job> <file> [<file> …] --words "<what the user said>"
//   node finish.mjs check   creative/<job>        may this job be called complete? Exit 0 yes · 2 not yet
//   node finish.mjs ship    creative/<job> --words "<why ship anyway>"     the user can always overrule; it is written down
//
// Looks at: approved files unchanged · the ad check passed on this exact version · the film check passed · no charge left open.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { adFingerprint, adPath } from "./lib/ad-check.mjs";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { receipt, usd } from "./lib/spend.mjs";

const print = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const file = (dir) => path.join(dir, "approved.json");
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const rel = (dir, f) => path.relative(dir, path.resolve(f)).split(path.sep).join("/");

export function approve(dir, files, words) {
  if (!words || words === true) throw new Error('Approval needs the user\'s own words: --words "…"');
  const rec = read(file(dir), { files: {} });
  for (const f of files) { const p = fs.existsSync(f) ? f : path.join(dir, f); if (!fs.existsSync(p)) throw new Error(`There's no file ${f}.`); rec.files[rel(dir, p)] = { sha256: print(p), words, at: new Date().toISOString() }; }
  delete rec.shippedAnyway; fs.writeFileSync(file(dir), JSON.stringify(rec, null, 2) + "\n"); return rec;
}
export function checkJob(dir) {
  const rec = read(file(dir), { files: {} }), names = Object.keys(rec.files), out = [];
  const add = (ok, what) => out.push({ ok, what });
  if (!names.length) add(false, "Nobody has approved a finished file yet.");
  for (const n of names) { const p = path.join(dir, n); add(fs.existsSync(p) && print(p) === rec.files[n].sha256, !fs.existsSync(p) ? `${n} was approved but is gone.` : print(p) === rec.files[n].sha256 ? `${n} is exactly what was approved.` : `${n} changed after it was approved. Show it again and ask again.`); }
  if (fs.existsSync(adPath(dir))) {
    const r = read(path.join(dir, "ad-check.json")); const same = r?.fingerprint === adFingerprint(dir);
    add(Boolean(r?.ready && same), !r ? "The ad check hasn't been run." : !same ? "Something in the ad changed since the ad check. Run it again." : r.ready ? "The ad check passed." : `The ad check isn't clean: ${r.fail} to fix, ${r.unknown} to look at.`);
    add(fs.existsSync(path.join(dir, "PLATFORM-SETTINGS.md")), "The platform settings page is in the folder.");
  }
  const seen = new Set();
  for (const f of fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".film-check.json"))) { const r = read(path.join(dir, f), {}), film = r.film && path.resolve(dir, path.dirname(f), path.basename(r.film)); if (names.length && !names.some((n) => path.resolve(dir, n) === film)) continue; seen.add(film); add(Boolean(r.ready && film && fs.existsSync(film) && print(film) === r.sha256), r.ready ? `${path.basename(film)}: film check passed${fs.existsSync(film) && print(film) === r.sha256 ? "" : ", but on an older version. Run it again"}.` : `${path.basename(film || f)}: the film check found something.`); }
  for (const n of names) if (/\.(mp4|mov|webm)$/i.test(n) && !seen.has(path.resolve(dir, n)) && fs.existsSync(path.join(dir, n))) add(false, `${n} hasn't been through the film check: film-check.mjs ${path.join(dir, n)}`);
  const money = receipt(path.basename(path.resolve(dir)));
  add(!money.unknown.length, money.unknown.length ? `${money.unknown.length} charge${money.unknown.length > 1 ? "s are" : " is"} still unclear: spend.mjs receipt ${money.job}` : `Spent on this job: ${usd(money.spentMicro)}. Nothing left open.`);
  return { complete: out.every((x) => x.ok) || Boolean(rec.shippedAnyway), rows: out, shippedAnyway: rec.shippedAnyway };
}

if (isMain(import.meta.url)) run(async (argv) => {
  const [cmd, ...rest] = argv, a = readArgs(rest), [dir, ...files] = a._;
  if (!dir || !["approve", "check", "ship"].includes(cmd)) throw new Error("Usage: node finish.mjs approve|check|ship creative/<job> …");
  if (cmd === "approve") { if (!files.length) throw new Error("Name the finished files the user saw."); approve(dir, files, a.words); return console.log(`Approved: ${files.join(", ")}. If one changes, ask again.`); }
  if (cmd === "ship") { if (String(a.words || "").length < 4 || a.words === true) throw new Error("Record the user's own words with --words."); const rec = read(file(dir), { files: {} }); rec.shippedAnyway = { words: a.words, at: new Date().toISOString(), open: checkJob(dir).rows.filter((r) => !r.ok).map((r) => r.what) }; fs.writeFileSync(file(dir), JSON.stringify(rec, null, 2) + "\n"); return console.log("Written down. Tell the user what was still open:\n" + rec.shippedAnyway.open.map((x) => `  - ${x}`).join("\n")); }
  const r = checkJob(dir); for (const x of r.rows) console.log(`${x.ok ? "✔" : "✖"} ${x.what}`);
  console.log(r.complete ? (r.shippedAnyway ? `\nShipped anyway, as the user asked: "${r.shippedAnyway.words}"` : "\nThis job is complete.") : "\nNot complete yet."); if (!r.complete) process.exitCode = 2;
});
