// Shared by every zero-spend test file: a tiny runner that counts passes, failures and honest skips, plus the checks
// every skill's docs must pass. A test that needs a tool this machine lacks is reported as skipped, never as passed.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const has = (cmd, args = ["-version"]) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0;
export const hasFF = has("ffmpeg") && has("ffprobe");
// GitHub-style heading slug.
export const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");

export function harness(SKILL, { label = path.basename(SKILL) } = {}) {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "cs-validate-"));
  // The browser helper that doctor.mjs installs in the real studio folder may be used, though.
  process.env.PLAYWRIGHT_DIR ||= process.env.CREATIVE_STUDIO_DATA || path.join(os.homedir(), ".creative-studio");
  // Nothing under test may read or write this machine's real spend records, budgets or keys.
  process.env.CREATIVE_STUDIO_DATA = path.join(TMP, "home");
  const counts = { passed: 0, failed: 0, skipped: 0 };
  async function t(name, fn, { needs = null } = {}) {
    if (needs === "ffmpeg" && !hasFF) { counts.skipped++; console.log(`  skip ${name} (needs ffmpeg)`); return; }
    try {
      const r = await fn();
      if (r === "skip") { counts.skipped++; console.log(`  skip ${name}`); return; }
      counts.passed++; console.log(`  ok  ${name}`);
    } catch (e) { counts.failed++; console.log(`  FAIL ${name}\n       ${String(e?.stack && !(e instanceof assert.AssertionError) ? e.stack : e?.message).split("\n").join("\n       ")}`); }
  }
  const read = (rel) => fs.readFileSync(path.join(SKILL, rel), "utf8");
  return {
    SKILL, TMP, t, counts, read,
    skip(name, why) { counts.skipped++; console.log(`  skip ${name} (${why})`); },
    imp: (rel) => import(pathToFileURL(path.join(SKILL, rel)).href),
    node: (args, opts = {}) => spawnSync(process.execPath, args, { encoding: "utf8", ...opts }),
    done() {
      fs.rmSync(TMP, { recursive: true, force: true });
      console.log(`\n${label}: ${counts.passed} passed, ${counts.failed} failed${counts.skipped ? `, ${counts.skipped} skipped` : ""}`);
      if (process.env.CI && counts.skipped && process.env.ALLOW_SKIPS !== "1") { console.log("CI must run everything: a skipped test counts as a failure here."); process.exit(1); }
      process.exit(counts.failed ? 1 : 0);
    },
  };
}

/** Structure, link and interview checks for one skill's own docs. Returns the doc lists for further checks. */
export async function checkDocs(h, { extraDocs = [], workflows, roots = [h.SKILL] }) {
  const { SKILL, t, read } = h;
  const REF_DOCS = fs.readdirSync(path.join(SKILL, "references")).filter((f) => f.endsWith(".md") && !f.endsWith(".local.md")).map((f) => `references/${f}`);
  const WORKFLOWS = fs.readdirSync(path.join(SKILL, "workflows")).filter((f) => f.endsWith(".md")).map((f) => `workflows/${f}`);
  const OWN_DOCS = ["SKILL.md", ...extraDocs, ...REF_DOCS, ...WORKFLOWS];
  const name = path.basename(SKILL);

  console.log("\n# structure");
  await t("SKILL.md frontmatter fits every host: name matches folder, description ≤ 1,024 characters, only standard fields", () => {
    const s = read("SKILL.md").replace(/\r/g, "");
    const fm = /^---\n([\s\S]*?)\n---/.exec(s);
    assert.ok(fm, "no frontmatter");
    assert.match(fm[1], new RegExp(`^name: ${name}$`, "m"));
    const d = /^description:\s*(?:>-?\s*\n)?([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(fm[1]);
    const desc = (d?.[1] || "").split("\n").map((l) => l.trim()).join(" ").trim();
    assert.ok(desc.length > 40, "description missing");
    assert.ok(desc.length <= 1024, `description is ${desc.length} characters (Agent Skills limit 1,024)`);
    assert.ok(!/[<>]/.test(desc), "claude.ai refuses < and > in a description");
    // claude.ai's uploader refuses any field outside the Agent Skills standard.
    const keys = [...fm[1].matchAll(/^([\w-]+):/gm)].map((m) => m[1]);
    const ok = new Set(["name", "description", "license", "allowed-tools", "compatibility", "metadata"]);
    assert.deepEqual(keys.filter((k) => !ok.has(k)), []);
    assert.ok(s.split("\n").length <= 160, `SKILL.md is ${s.split("\n").length} lines (cap 160)`);
  });
  await t(`workflows are numbered in order (${workflows.join(", ")})`, () => {
    assert.deepEqual(WORKFLOWS.map((w) => path.basename(w).slice(0, 2)), workflows);
  });
  await t("every workflow has Intake, Decide, Steps, Verify, Outputs", () => {
    for (const w of WORKFLOWS) {
      const heads = [...read(w).matchAll(/^## (.+)$/gm)].map((m) => m[1]);
      for (const need of ["Intake", "Decide", "Steps", "Verify", "Outputs"])
        assert.ok(heads.some((x) => x.startsWith(need)), `${w} lacks "## ${need}"`);
    }
  });
  await t("SKILL.md links every workflow", () => {
    const s = read("SKILL.md");
    for (const w of WORKFLOWS) assert.ok(s.includes(`(${w})`), `SKILL.md does not link ${w}`);
  });
  await t("every relative link (and #anchor) in own docs resolves", () => {
    const bad = [];
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = m[1];
      if (/^(https?:|mailto:)/.test(href)) continue;
      const [file, anchor] = href.split("#");
      const target = file ? path.resolve(path.dirname(path.join(SKILL, d)), file) : path.join(SKILL, d);
      if (!fs.existsSync(target)) { bad.push(`${d} → ${href}`); continue; }
      if (anchor && target.endsWith(".md")) {
        const slugs = [...fs.readFileSync(target, "utf8").matchAll(/^#+ (.+)$/gm)].map((x) => slug(x[1]));
        if (!slugs.includes(anchor)) bad.push(`${d} → ${href} (no heading #${anchor})`);
      }
    }
    assert.deepEqual(bad, []);
  });
  await t("script and vendor paths named in docs exist", () => {
    const bad = [];
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/(?<![\w/$-])((?:scripts|vendor|mcp)\/[\w./-]+\.(?:mjs|md|sh|js|css|html))/g))
      if (!roots.some((r) => fs.existsSync(path.join(r, m[1])))) bad.push(`${d}: ${m[1]}`);
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/\$K\/([\w./-]+\.mjs)/g))
      if (!fs.existsSync(path.join(CORE, "vendor", "herk-edit-kit", m[1]))) bad.push(`${d}: $K/${m[1]}`);
    assert.deepEqual([...new Set(bad)], []);
  });
  await t("prompt templates named in docs exist as headings in nb3-prompts.md", () => {
    const heads = [...fs.readFileSync(path.join(CORE, "prompts/nb3-prompts.md"), "utf8").matchAll(/^## (.+)$/gm)].map((m) => m[1].toLowerCase());
    const missing = [];
    for (const d of OWN_DOCS) for (const m of read(d).matchAll(/\*\*([A-Z][A-Za-z -]+?) template\*\*/g))
      if (!heads.includes(m[1].toLowerCase().replace(/-/g, " "))) missing.push(`${d}: ${m[1]}`);
    assert.deepEqual(missing, []);
  });
  await t("intake questions: headers ≤ 12 chars, 2–4 options, no 'Other' option, recommended option first", () => {
    const bad = [];
    for (const d of ["SKILL.md", ...WORKFLOWS]) {
      const lines = read(d).replace(/\r/g, "").split("\n");
      for (let i = 0; i < lines.length; i++) {
        const x = /header\s+`([^`]+)`/.exec(lines[i]);
        if (!x) continue;
        if (x[1].length > 12) bad.push(`${d}:${i + 1} header "${x[1]}" > 12 chars`);
        const opts = [];
        const inline = /options:(.*)$/.exec(lines[i]) || /options:(.*)$/.exec(lines[i + 1] || "");
        if (inline) for (const o of inline[1].matchAll(/\*\*([^*]+)\*\*/g)) opts.push(o[1]);
        else for (let j = i + 1; j < lines.length && j < i + 12; j++) {
          if (/^\s*>?\s*- \*\*/.test(lines[j])) opts.push(/\*\*([^*]+)\*\*/.exec(lines[j])[1]);
          else if (opts.length && !/^\s*>/.test(lines[j])) break;
        }
        if (opts.length < 2 || opts.length > 4) bad.push(`${d}:${i + 1} "${x[1]}" has ${opts.length} options`);
        if (opts.some((o) => /^other\b/i.test(o))) bad.push(`${d}:${i + 1} has an explicit Other option`);
        const rec = opts.findIndex((o) => /Recommended/.test(o));
        if (rec > 0) bad.push(`${d}:${i + 1} "${x[1]}" recommended option is not first`);
      }
    }
    assert.deepEqual(bad, []);
  });
  await t("context-budget caps: workflows ≤ 200 lines, references ≤ 120", () => {
    const n = (r) => read(r).replace(/\r/g, "").split("\n").length;
    for (const w of WORKFLOWS) assert.ok(n(w) <= 200, `${w} is ${n(w)} lines (cap 200)`);
    for (const r of REF_DOCS) assert.ok(n(r) <= 120, `${r} is ${n(r)} lines (cap 120)`);
  });
  return { OWN_DOCS, WORKFLOWS, REF_DOCS };
}
