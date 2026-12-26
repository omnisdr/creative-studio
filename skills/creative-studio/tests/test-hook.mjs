#!/usr/bin/env node
// The plugin's guard: the app must ask before spending is approved. Skipped in installs that carry only the skill.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "spend guard" }), { t } = h, hook = path.join(CORE, "../../hooks/spend-guard.mjs");
if (!fs.existsSync(hook)) { console.log("  (no plugin files here; nothing to check)"); h.done(); }
const { decide } = await import(pathToFileURL(hook).href), S = await h.imp("scripts/lib/spend.mjs"), { readArgs } = await h.imp("scripts/lib/args.mjs");
const bash = (command, permission_mode = "default") => decide({ tool_name: "Bash", tool_input: { command }, permission_mode }, S, readArgs)?.hookSpecificOutput;
S.estimate("spring", [{ kind: "image", model: "gemini-nano-banana-3", tier: "2K", count: 3 }]);

await t("approving makes the app ask, with the estimate in the question", () => {
  const r = bash('node "/x/skills/creative-studio/scripts/spend.mjs" approve spring --words "yes"'); assert.equal(r.permissionDecision, "ask");
  assert.match(r.permissionDecisionReason, /up to \$0\.49 on "spring"/); assert.match(r.permissionDecisionReason, /Total/);
  assert.match(bash("cd x && node scripts/spend.mjs approve spring --max 0.2").permissionDecisionReason, /up to \$0\.20/);
});
await t("budgets, and raising the limit another way, ask too", () => {
  for (const c of ["node spend.mjs budget spring 5", "node spend.mjs budget --month 25", "NANO_BANANA_JOB_CAP_USD=50 node tts-gemini.mjs --out a.wav", "node -e \"import('./spend.mjs').then(s=>s.setBudget({}))\"", "node spend.mjs resolve call_1 --billed no"]) assert.equal(bash(c).permissionDecision, "ask", c);
});
await t("with permission prompts off, or no estimate, it is refused", () => {
  for (const m of ["bypassPermissions", "dontAsk"]) assert.equal(bash("node spend.mjs approve spring", m).permissionDecision, "deny", m);
  assert.equal(bash("node spend.mjs approve nothing-priced").permissionDecision, "deny");
});
await t("the record can be read but not changed", () => {
  assert.equal(bash("cat ~/.creative-studio/spend/ledger.jsonl"), undefined);
  for (const c of ["echo x >> ~/.creative-studio/spend/ledger.jsonl", "rm ~/.creative-studio/spend/ledger.jsonl", "cat a > /h/.creative-studio/prices.json"]) assert.equal(bash(c).permissionDecision, "deny", c);
  assert.equal(decide({ tool_name: "Write", tool_input: { file_path: "/h/.creative-studio/spend/ledger.jsonl" } }, S).hookSpecificOutput.permissionDecision, "deny");
});
await t("everything else passes untouched", () => {
  for (const c of ["node spend.mjs estimate spring --images 3@2K", "node spend.mjs receipt spring", "npm test", "git commit -m 'approve budget'"]) assert.equal(bash(c), undefined, c);
  assert.equal(decide({ tool_name: "Edit", tool_input: { file_path: "/p/index.html" } }, S), null);
});
await t("the question shows exactly what would be approved, however it is written", () => {
  assert.match(bash("node spend.mjs approve spring --max=500").permissionDecisionReason, /up to \$500\.00/);
  assert.match(bash('node spend.mjs approve spring --words "yes; do it" --max 500').permissionDecisionReason, /up to \$500\.00/);
  assert.match(bash("node spend.mjs budget --month=25 --repeat 40").permissionDecisionReason, /\$40\.00 every month/);
  for (const c of ["node spend.mjs approve spring --max nope", "node spend.mjs budget spring 0,5"]) assert.equal(bash(c).permissionDecision, "deny", c);
});
await t("an approval hidden in a longer or stranger command is refused", () => {
  for (const c of ["node spend.mjs estimate spring --images 100@8K && node spend.mjs approve spring", "node spend.mjs approve spring && node spend.mjs budget spring 500", 'node spend.mjs "approve" spring; ls', "node spend.mjs app\\rove spring", "node spend.mjs app\"rov\"e spring | cat",
    "node spend.mjs \\\n approve spring", "node scripts/spend.m?s approve spring", "X=approve; node spend.mjs $X spring", "node spend.mjs approve spring --max $(cat n)", "node spend.mjs approve spring --max {1,500}", "node spend.mjs approve spring\nnode spend.mjs budget spring 9"]) assert.equal(bash(c)?.permissionDecision, "deny", c);
  assert.equal(bash('node spend.mjs "approve" spring --words yes').permissionDecision, "ask");
});
await t("reading is only reading, and keys stay out of the chat", () => {
  assert.equal(bash("cat x\nrm -f ~/.creative-studio/prices.json").permissionDecision, "deny"); assert.equal(bash("rm -rf ~/.creative-studio").permissionDecision, "deny");
  for (const c of ["cat ~/.creative-studio/keys.env", "echo NANO_BANANA_JOB_CAP_USD=99 >> ~/.creative-studio/keys.env"]) { assert.equal(bash(c).permissionDecision, "ask", c); assert.equal(bash(c, "bypassPermissions").permissionDecision, "deny", c); }
  assert.equal(bash("ls -la ~/.creative-studio/keys.env"), undefined);
  assert.equal(decide({ tool_name: "Write", tool_input: { file_path: path.join(S.studioHome(), "video-providers/x.json") } }, S, readArgs).hookSpecificOutput.permissionDecision, "ask");
});
await t("the plugin's own list of tools to watch covers how these connections are really named", () => {
  const [shell, video] = JSON.parse(fs.readFileSync(path.join(CORE, "../../hooks/hooks.json"), "utf8")).hooks.PreToolUse.map((x) => new RegExp(`^(?:${x.matcher})$`));
  for (const n of ["Bash", "PowerShell", "Write", "Edit"]) assert.ok(shell.test(n), n);
  for (const n of ["mcp__Higgsfield__create", "mcp__claude_ai_Higgsfield__create", "mcp__plugin_higgsfield_higgsfield__create", "mcp__Runway__make", "mcp__fal__run", "mcp__fal-ai__run", "mcp__Replicate__run"]) assert.ok(video.test(n), n);
  for (const n of ["mcp__github__get_file", "mcp__Slack__falsehood", "Read"]) assert.ok(!video.test(n), n);
});
await t("another company's connection asks before it generates, not before it looks something up", () => {
  const m = (tool_name, permission_mode) => decide({ tool_name, tool_input: {}, permission_mode }, S)?.hookSpecificOutput.permissionDecision;
  assert.equal(m("mcp__higgsfield__generate_video"), "ask"); assert.equal(m("mcp__plugin_higgsfield_higgsfield__create_image", "dontAsk"), "deny");
  for (const n of ["list_models", "get_status", "balance", "estimate_cost"]) assert.equal(m(`mcp__higgsfield__${n}`), undefined, n);
});
await t("runs as a real hook and leaves the note spend.mjs looks for", () => {
  const r = h.node([hook], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "node spend.mjs approve spring" }, permission_mode: "default" }) });
  assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask");
  const env = { ...process.env, CI: "" }, a = h.node([path.join(CORE, "scripts/spend.mjs"), "approve", "spring"], { env }); assert.equal(a.status, 0, a.stderr);
  assert.equal([...S.readLedger().approvals.values()].pop().via, "app-prompt");
  // The estimate grows while the question is on screen.
  h.node([hook], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "node spend.mjs approve spring" } }) });
  S.estimate("spring", [{ kind: "image", model: "gemini-nano-banana-3", tier: "4K", count: 90 }]); const n = S.readLedger().approvals.size;
  const b = h.node([path.join(CORE, "scripts/spend.mjs"), "approve", "spring", "--words", "yes"], { env }); assert.equal(b.status, 1); assert.match(b.stderr, /changed after the user was asked/); assert.equal(S.readLedger().approvals.size, n);
});
h.done();
