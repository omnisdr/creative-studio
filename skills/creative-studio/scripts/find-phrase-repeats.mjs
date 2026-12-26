#!/usr/bin/env node
// find-phrase-repeats: adds multi-word restarts to herk-edit-kit's cut candidates.
//
// Upstream find-cut-candidates catches one-word stutters ("the the") and sentence-level retakes, but not short
// phrase restarts inside a sentence ("it took, it took three weeks", "we can, we can see"). This finds an n-gram
// (2–4 words) immediately repeated, proposes cutting the first copy, and MERGES the result into the existing
// <stem>.cut-candidates.json / .md so the review gate in workflow 06 sees one list.
//
//   node find-phrase-repeats.mjs <stem>.silence-transcript.json --out-dir <dir>
//
// Run it right after find-cut-candidates.mjs. Exit 0 ok · 1 usage/IO error.

import "./lib/help.mjs";
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib/args.mjs";

export const token = (t) => String(t ?? "").toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");

/** words: [{text,start,end}] → candidates [{type:"phrase_repeat", cut:{start,end}, removes, keeps, ...}] */
export function findPhraseRepeats(words, { maxN = 4, minN = 2, maxGap = 1.0 } = {}) {
  const w = words.filter((x) => (x.type ? x.type === "word" : true)).map((x) => ({ ...x, tok: token(x.text) }));
  const out = [];
  let i = 0;
  while (i < w.length) {
    let hit = 0;
    for (let n = maxN; n >= minN; n--) {
      if (i + 2 * n > w.length) continue;
      const a = w.slice(i, i + n), b = w.slice(i + n, i + 2 * n);
      if (a.some((x) => !x.tok)) continue;
      if (a.every((x, k) => x.tok === b[k].tok) && b[0].start - a[n - 1].end <= maxGap) { hit = n; break; }
    }
    if (!hit) { i++; continue; }
    const a = w.slice(i, i + hit), b = w.slice(i + hit, i + 2 * hit);
    const ctx = w.slice(Math.max(0, i - 5), Math.min(w.length, i + 2 * hit + 5)).map((x) => x.text).join(" ");
    out.push({
      type: "phrase_repeat",
      confidence: hit >= 3 ? "high" : "medium",
      recommend: "cut",
      cut: { start: +a[0].start.toFixed(3), end: +b[0].start.toFixed(3) },
      removes: a.map((x) => x.text).join(" "),
      keeps: b.map((x) => x.text).join(" "),
      context: ctx,
      note: `repeated ${hit}-word phrase "${a.map((x) => x.tok).join(" ")}" — check it isn't deliberate emphasis`,
    });
    i += 2 * hit;
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const src = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--out-dir");
  const outDir = args.includes("--out-dir") ? args[args.indexOf("--out-dir") + 1] : path.dirname(src || ".");
  if (!src || !fs.existsSync(src)) { console.error("usage: find-phrase-repeats.mjs <silence-transcript.json> --out-dir <dir>"); process.exit(1); }
  const words = JSON.parse(fs.readFileSync(src, "utf8")).words || [];
  const found = findPhraseRepeats(words);

  // Same stem rule as upstream: strip "(.silence)-transcript" / ".silence-transcript".
  const stem = path.basename(src, ".json").replace(/[.-]?silence-transcript$/, "").replace(/[.-]?transcript$/, "") || "transcript";
  const jPath = path.join(outDir, `${stem}.cut-candidates.json`);
  const mPath = path.join(outDir, `${stem}.cut-candidates.md`);
  const existing = fs.existsSync(jPath) ? JSON.parse(fs.readFileSync(jPath, "utf8")) : { candidates: [] };
  const list = Array.isArray(existing) ? existing : (existing.candidates ||= []);
  // Skip a phrase repeat that overlaps a candidate upstream already proposed.
  const overlaps = (c) => list.some((u) => u.cut && u.cut.start < c.cut.end && c.cut.start < u.cut.end);
  const added = found.filter((c) => !overlaps(c)).map((c, k) => ({ id: `p${String(k + 1).padStart(3, "0")}`, ...c }));
  list.push(...added);
  list.sort((a, b) => a.cut.start - b.cut.start);
  fs.writeFileSync(jPath, JSON.stringify(existing, null, 2));

  if (added.length) {
    const md = ["", "## Phrase restarts (creative-studio find-phrase-repeats)", ""];
    for (const c of added)
      md.push(`- **${c.id}** ${c.cut.start.toFixed(2)}–${c.cut.end.toFixed(2)}s · ${c.confidence} · removes "${c.removes}", keeps "${c.keeps}"  \n  …${c.context}…`);
    fs.appendFileSync(mPath, md.join("\n") + "\n");
  }
  console.log(JSON.stringify({ found: found.length, added: added.length, json: jPath, md: mPath }));
}

if (isMain(import.meta.url)) main();
