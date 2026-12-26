#!/usr/bin/env node
// What the studio remembers between jobs: looks already used, and what the user's corrections taught it. Plain files, theirs to edit.
//
//   node notes.mjs recent                                                   looks used lately, so the next one is different
//   node notes.mjs used --job <job> --obvious "<the usual version>" --look "<what we made instead>"
//   node notes.mjs asks creative/<job>/job.md                               what the user asked to change on this job
//   node notes.mjs learn --brand BRAND.md --rule "<do this>" --why "<reason>" --said "<their words>" --when "<where it applies>"
//   node notes.mjs rules --brand BRAND.md
//
// "learn" is only for something the user asked for and agreed to keep. One correction isn't a rule until they say so.
import fs from "node:fs";
import path from "node:path";
import { isMain, readArgs, run } from "./lib/args.mjs";

const RECENT = path.join("creative", "_styles", "recent.json"), HEAD = "## Learned from your corrections";
const line = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const readRecent = (f = RECENT) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return []; } };
export function asksIn(md) { return md.split("\n").filter((l) => /^\|\s*\d+\s*\|/.test(l)).map((l) => l.split("|").slice(1, -1).map(line)).filter((c) => !/^initial build$/i.test(c[1])).map(([round, ask, edit, , verdict]) => ({ round: +round, ask, edit, verdict })); }
export function rulesIn(md) { const i = md.indexOf(HEAD); if (i < 0) return []; return md.slice(i + HEAD.length).split(/\n## /)[0].split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2)); }
export function learn(md, { rule, why, said, when, date = new Date().toISOString().slice(0, 10) }) {
  for (const [k, v, n] of [["rule", rule, 8], ["why", why, 8], ["said", said, 3]]) if (line(v).length < n || v === true) throw new Error(k === "said" ? "Quote what the user said (--said). A rule they didn't ask for doesn't go in." : `--${k} is missing or too short.`);
  if (rulesIn(md).some((r) => r.toLowerCase().startsWith(line(rule).toLowerCase()))) throw new Error("That rule is already there.");
  const add = `- ${line(rule).replace(/\.$/, "")}.${when ? ` *When:* ${line(when)}.` : ""} *Why:* ${line(why).replace(/\.$/, "")}. *They said:* "${line(said).replace(/"/g, "'")}" (${date})`;
  if (!md.includes(HEAD)) return `${md.trimEnd()}\n\n${HEAD}\n${add}\n`;
  const i = md.indexOf(HEAD) + HEAD.length, next = md.indexOf("\n## ", i), end = next < 0 ? md.length : next; return `${md.slice(0, end).trimEnd()}\n${add}\n${md.slice(end)}`;
}

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv), cmd = a._[0];
  if (cmd === "recent") { const r = readRecent(); return console.log(r.length ? r.slice(-8).map((x) => `${x.at}  ${x.job}: ${x.look}`).join("\n") : "Nothing used yet."); }
  if (cmd === "used") { if (!a.job || !a.look || a.look === true) throw new Error("--job and --look are needed."); const r = [...readRecent(), { at: new Date().toISOString().slice(0, 10), job: line(a.job), obvious: line(a.obvious), look: line(a.look) }].slice(-40); fs.mkdirSync(path.dirname(RECENT), { recursive: true }); fs.writeFileSync(RECENT, JSON.stringify(r, null, 2) + "\n"); return console.log("Noted."); }
  if (cmd === "asks") { const r = asksIn(fs.readFileSync(a._[1], "utf8")); return console.log(r.length ? `${r.map((x) => `${x.round}. ${x.ask}`).join("\n")}\n\nWhich of these should apply every time? Offer each one as a rule with its reason. Save only what they agree to.` : "No changes were asked for on this job."); }
  if (!["learn", "rules"].includes(cmd) || !a.brand) throw new Error("Usage: node notes.mjs recent|used|asks|learn|rules … (learn and rules need --brand BRAND.md)");
  const md = fs.readFileSync(a.brand, "utf8"); if (cmd === "rules") return console.log(rulesIn(md).join("\n") || "Nothing learned yet.");
  fs.writeFileSync(a.brand, learn(md, a)); console.log(`Added to ${a.brand}: ${line(a.rule)}`);
});
