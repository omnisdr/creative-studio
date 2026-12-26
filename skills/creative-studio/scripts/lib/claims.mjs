// Checks the words of an ad: every number, award and comparison has to match a fact somebody confirmed.
// Facts live in facts.json beside BRAND.md: { "facts": [ { "text", "source", "status": "confirmed"|"unconfirmed", "by", "date" } ] }
import fs from "node:fs";
import path from "node:path";
import { CLAIM_RULES, INDUSTRIES } from "./ad-rules.mjs";

export function findFacts(start) { for (let d = path.resolve(start); ; d = path.dirname(d)) { const f = path.join(d, "facts.json"); if (fs.existsSync(f)) return f; if (path.dirname(d) === d) return null; } }
export const readFacts = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")).facts || []; } catch (e) { if (f && fs.existsSync(f)) throw new Error(`${f} isn't valid JSON: ${e.message}`); return []; } };

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, thousand: 1000 };
const STOP = new Set("the and for with you your our are was were has have had this that from into over under more than they them their its it's just only all any can will not but out off get got per day new now one two".split(" "));
/** Numbers as people would compare them: "10,000" = "10k" = 10000, with % and $ kept. */
export function numbersIn(text) {
  const out = [], s = String(text);
  for (const m of s.matchAll(/(\$)?\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|million|thousand|billion)?\b\s*(%|percent|x\b)?/gi)) {
    if (/^(?:19|20)\d\d$/.test(m[2]) && !m[1] && !m[4]) { out.push({ raw: m[0].trim(), key: m[2], year: true }); continue; }
    const scale = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, billion: 1e9 }[(m[3] || "").toLowerCase()] || 1;
    out.push({ raw: m[0].trim(), key: `${m[1] || ""}${Number(m[2].replace(/,/g, "")) * scale}${m[4] ? (/x/i.test(m[4]) ? "x" : "%") : ""}` });
  }
  for (const m of s.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|forty|fifty|hundred|thousand)\b(?= (?:years?|decades?|awards?|customers?|clients?|times|locations?|generations?))/gi)) out.push({ raw: m[0], key: String(WORDS[m[1].toLowerCase()]) });
  return out;
}
const content = (t) => new Set((String(t).toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(?:ies|es|s|ed|ing)$/, "")));
const sentences = (t) => String(t).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** lines: [{ where, text }]. Returns [{ status, where, text, claim, why, fix, source }], worst first. */
export function checkClaims(lines, facts, { industry } = {}) {
  const ok = facts.filter((f) => f.status === "confirmed" && f.source && f.by), pending = facts.filter((f) => !ok.includes(f)), out = [];
  const backs = (f, n, line) => { const a = content(f.text), b = content(line); return numbersIn(f.text).some((x) => x.key === n.key) && ([...b].some((w) => a.has(w)) || !b.size); };
  const groups = ["everyone", ...(industry && CLAIM_RULES[industry] ? [industry] : [])];
  for (const { where, text } of lines) for (const line of sentences(text)) {
    for (const n of numbersIn(line)) {
      if (n.year || ok.some((f) => backs(f, n, line))) continue;
      const waiting = pending.find((f) => backs(f, n, line)), loose = ok.find((f) => numbersIn(f.text).some((x) => x.key === n.key));
      out.push({ status: loose ? "unknown" : "fail", where, text: line, claim: n.raw, why: waiting ? `"${waiting.text}" is in facts.json but nobody has confirmed it yet.` : loose ? `The number matches "${loose.text}", but the sentence seems to be about something else.` : "No confirmed fact has this number.", fix: "Get the source from the user and add it to facts.json, or take the number out." });
    }
    for (const g of groups) for (const rule of CLAIM_RULES[g]) {
      const m = rule.pattern.exec(line); if (!m) continue;
      const backed = rule.level === "warn" && ok.some((f) => rule.pattern.test(f.text) && [...content(line)].some((w) => content(f.text).has(w)));
      if (!backed) out.push({ status: rule.level === "block" ? "fail" : "unknown", rule: rule.id, where, text: line, claim: m[0].trim(), why: rule.why, fix: rule.fix, source: rule.source });
    }
  }
  if (!industry) out.push({ status: "unknown", rule: "industry", where: "ad.json", claim: "industry", why: "The kind of business isn't set, so only the general rules ran.", fix: `Set industry to one of: ${Object.entries(INDUSTRIES).map(([k, v]) => `${k} (${v})`).join("; ")}; or "other".` });
  else if (!CLAIM_RULES[industry]) out.push({ status: "unknown", rule: "industry", where: "ad.json", claim: industry, why: `There are no special rules here for "${industry}". That means not checked, not clear.`, fix: "Ask the user whether their trade has its own advertising rules." });
  return out.sort((a, b) => (a.status === "fail" ? 0 : 1) - (b.status === "fail" ? 0 : 1));
}
