#!/usr/bin/env node
// Ad ideas with evidence, and tests that can teach you something. One file, creative/_ads/tests.json, kept between jobs. Free.
//
//   node ad-tests.mjs evidence creative/<job>/hooks.json        does every hook say where it comes from?
//   node ad-tests.mjs plan  plan.json                           add a test: one change, a prediction, a sample and an end date
//   node ad-tests.mjs lock  <test>                              before launch: the prediction can't be changed after this
//   node ad-tests.mjs result <test> --shown a=5200,b=5100 --acted a=61,b=92 [--on 2027-01-20]
//   node ad-tests.mjs list
//
// hooks.json: { "hooks": [{ "text", "evidence": "review|call|comment|past-ad|competitor|guess", "source" }] }
// plan.json:  { "id", "question", "changes": "the one thing that differs", "evidence", "a": "the current ad", "b": "the new one",
//               "expect": "a|b|same", "because", "counts": "clicks", "now": 0.012, "lift": 0.3, "ends": "2027-01-20" }
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isMain, readArgs, run } from "./lib/args.mjs";

const FILE = path.join("creative", "_ads", "tests.json"), KINDS = ["review", "call", "comment", "past-ad", "competitor", "guess"];
const print = (t) => crypto.createHash("sha256").update(JSON.stringify(["question", "changes", "a", "b", "expect", "because", "counts", "ends", "perAd"].map((k) => t[k]))).digest("hex").slice(0, 16);

export function checkHooks(hooks) {
  const bad = []; for (const h of hooks) { if (!KINDS.includes(h.evidence)) bad.push(`"${h.text}": say where it comes from (${KINDS.join(", ")}).`); else if (h.evidence !== "guess" && !(String(h.source || "").length > 5)) bad.push(`"${h.text}": which ${h.evidence}? Quote it or name it.`); }
  const guesses = hooks.filter((h) => h.evidence === "guess").length; return { bad, guesses, allGuesses: hooks.length > 0 && guesses === hooks.length };
}
/** People needed in each group to notice a change of this size 8 times in 10, wrongly seeing one 1 time in 20. */
export function sample(now, lift) { const b = Math.min(0.99, now * (1 + lift)), v = now * (1 - now) + b * (1 - b); return Math.ceil(7.85 * v / (b - now) ** 2 / 10) * 10; }
/** Chance of a gap this big if the two were really the same. */
export function chance(sa, aa, sb, ab) { const p = (aa + ab) / (sa + sb), se = Math.sqrt(p * (1 - p) * (1 / sa + 1 / sb)); if (!se) return 1; const z = Math.abs(ab / sb - aa / sa) / se, t = 1 / (1 + 0.2316419 * z), d = 0.3989423 * Math.exp(-z * z / 2); return Math.min(1, 2 * d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))); }
export function planTest(p, all = [], now = new Date()) {
  const need = { question: "what we want to find out", changes: "the one thing that differs", evidence: "why this is worth testing", a: "the current ad", b: "the new ad", because: "why we expect that", counts: "what we count (clicks, messages, sales)" };
  for (const [k, what] of Object.entries(need)) if (!(String(p[k] || "").trim().length > 0)) throw new Error(`The plan is missing "${k}": ${what}.`);
  if (/\band\b|,|\+|;/.test(p.changes)) throw new Error(`Change one thing at a time. "${p.changes}" is more than one, so the result couldn't tell you which one worked.`);
  if (!["a", "b", "same"].includes(p.expect)) throw new Error('Write down which one you expect to win: "a", "b" or "same".');
  if (!(p.now > 0 && p.now < 1) || !(p.lift > 0)) throw new Error("Give today's rate (now, such as 0.012 for 1.2%) and the smallest improvement worth having (lift, such as 0.3 for 30% better).");
  if (!(Date.parse(p.ends) > now.getTime())) throw new Error("Give an end date in the future (ends).");
  if (all.filter((t) => !t.result).length >= 5) throw new Error("Five tests are already open. Finish one first.");
  if (all.some((t) => t.id === p.id)) throw new Error(`There is already a test called "${p.id}".`);
  return { ...p, id: p.id || `test-${all.length + 1}`, perAd: sample(p.now, p.lift), added: now.toISOString().slice(0, 10) };
}
export function judge(t, shown, acted, on = new Date().toISOString().slice(0, 10)) {
  if (!t.locked) throw new Error("This test was never locked, so there was no prediction to check. Lock it before launch next time.");
  if (print(t) !== t.locked) throw new Error("The prediction was changed after it was locked. The result can't be used.");
  for (const k of ["a", "b"]) if (!(shown[k] > 0) || !(acted[k] >= 0) || acted[k] > shown[k]) throw new Error("Give how many people saw each ad and how many acted: --shown a=5200,b=5100 --acted a=61,b=92");
  const p = chance(shown.a, acted.a, shown.b, acted.b), rate = { a: acted.a / shown.a, b: acted.b / shown.b }, enough = Math.min(shown.a, shown.b) >= t.perAd, ended = on >= t.ends;
  const verdict = !enough || !ended ? "too early" : p < 0.05 ? (rate.b > rate.a ? "b" : "a") : "no clear difference";
  return { on, shown, acted, rate, chance: +p.toFixed(3), verdict, right: verdict === "too early" ? null : verdict === t.expect || (verdict === "no clear difference" && t.expect === "same"), ...(verdict === "too early" ? { need: `${!enough ? `${t.perAd} people for each ad` : ""}${!enough && !ended ? ", and " : ""}${!ended ? `the end date, ${t.ends}` : ""}` } : {}) };
}

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv), [cmd, x] = a._, all = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : [], save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(all, null, 2) + "\n"); };
  if (cmd === "evidence") { const r = checkHooks(JSON.parse(fs.readFileSync(x, "utf8")).hooks || []); console.log(r.bad.length ? r.bad.map((b) => `✖ ${b}`).join("\n") : `✔ Every hook says where it comes from.${r.guesses ? ` ${r.guesses} ${r.guesses > 1 ? "are guesses" : "is a guess"}: say so when you show them.` : ""}`); if (r.allGuesses) console.log("? They are all guesses. Ask the user for reviews, messages from customers, or past ads before making a batch."); if (r.bad.length) process.exitCode = 2; return; }
  if (cmd === "plan") { const t = planTest(JSON.parse(fs.readFileSync(x, "utf8")), all); all.push(t); save(); return console.log(`Added "${t.id}". Each ad has to be shown to about ${t.perAd.toLocaleString("en-US")} people. If that is more than the budget can reach, test something bigger. Lock it before launch: ad-tests.mjs lock ${t.id}`); }
  if (cmd === "list" || !cmd) return console.log(all.length ? all.map((t) => `${t.result ? (t.result.verdict === "too early" ? "…" : "✔") : t.locked ? "▶" : "–"} ${t.id}: ${t.question} ${t.result ? `→ ${t.result.verdict}${t.result.right === null ? "" : t.result.right ? " (as expected)" : " (not what we expected)"}` : t.locked ? `running until ${t.ends}` : "not locked yet"}`).join("\n") + (all.filter((t) => t.result?.right !== null && t.result).length < 20 ? "\n\nFewer than 20 finished tests: treat any pattern as a hunch." : "") : "No tests yet.");
  const t = all.find((y) => y.id === x); if (!t) throw new Error(`There's no test called "${x}".`);
  if (cmd === "lock") { if (t.locked) throw new Error("It's already locked."); t.locked = print(t); t.lockedAt = new Date().toISOString(); save(); return console.log(`Locked. Our prediction: ${t.expect === "same" ? "no real difference" : `${t.expect} wins`}, because ${t.because}. Come back on ${t.ends}.`); }
  if (cmd !== "result") throw new Error("Usage: node ad-tests.mjs evidence|plan|lock|result|list …");
  if (t.result && t.result.verdict !== "too early") throw new Error("This test already has its result."); const nums = (s) => Object.fromEntries(String(s).split(",").map((p) => p.split("=")).map(([k, v]) => [k.trim(), Number(v)]));
  t.result = judge(t, nums(a.shown), nums(a.acted), a.on); save(); const r = t.result, pc = (n) => `${(n * 100).toFixed(2)}%`;
  console.log(`a ${pc(r.rate.a)} · b ${pc(r.rate.b)}\n${r.verdict === "too early" ? `Too early to say. Wait for ${r.need}.` : r.verdict === "no clear difference" ? "No clear difference. Keep whichever is cheaper to run, and test something bigger next." : `"${r.verdict}" did better. A gap this big would turn up by luck about ${Math.max(1, Math.round(r.chance * 100))} time${Math.round(r.chance * 100) > 1 ? "s" : ""} in 100.`}${r.right === null ? "" : r.right ? " That is what we expected." : ` We expected ${t.expect === "same" ? "no difference" : `"${t.expect}"`}. What does that say about "${t.because}"?`}`);
});
