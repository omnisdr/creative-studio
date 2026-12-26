// The demo hub's agent: plans each brief that arrives and, when the reviewer presses Edit, rewrites the brief to match
// their instruction. Runs Claude Code headless (`claude -p`, no tools, structured output) on the reviewer's own
// machine and subscription; no API key and no billed calls. If the CLI isn't there, a plain plan is made from the
// brief's own checks so the review card always has something to read.
//
//   cfg.agent = { cmd: "claude", model: "sonnet", designModel?: "opus", configDir?: "<CLAUDE_CONFIG_DIR>", hooks?: true, off?: true }
//   (hub.json, all optional). These runs start with every Claude Code hook off (disableAllHooks), so a rep's plans and
//   edits never fire the reviewer's own session hooks (session briefs, stop-time sweeps); hooks: true turns them back on.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkBrief, normalize } from "./brief-core.mjs";

// On Windows `claude` is an npm .cmd shim around claude.exe; run the .exe itself so the JSON schema argument needs no
// cmd.exe quoting.
export function resolveCmd(cmd = "claude") {
  if (process.platform !== "win32" || /[\\/]/.test(cmd)) return cmd;
  const r = spawnSync("where", [cmd], { encoding: "utf8", windowsHide: true });
  for (const line of (r.stdout || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
    if (/\.exe$/i.test(line)) return line;
    if (/\.cmd$/i.test(line)) {
      const m = readFileSync(line, "utf8").match(/"%dp0%\\([^"]+\.exe)"/i);
      if (m && existsSync(join(dirname(line), m[1]))) return join(dirname(line), m[1]);
    }
  }
  return cmd;
}

const PLAN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["summary", "angle", "checks", "risks", "verdict"],
  properties: {
    summary: { type: "string", description: "Two or three sentences: what this demo will show the owner and why it fits them." },
    angle: { type: "string", description: "The one line the rep should lead with on the call." },
    checks: { type: "array", maxItems: 5, items: { type: "string" }, description: "What the reviewer should look at in the preview before approving." },
    risks: { type: "array", maxItems: 5, items: { type: "string" }, description: "Facts that look shaky, missing, or could embarrass us in front of the owner." },
    verdict: { enum: ["ready", "fix-first"], description: "ready: fine to build and show. fix-first: something should change before it goes out." },
  },
};
const REVISE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["brief_json", "changes", "visual"],
  properties: {
    brief_json: { type: "string", description: "The whole revised brief as JSON text (omni-brief/1)." },
    visual: { type: "string", description: "Every part of the request about how the page looks or is laid out (colours, fonts, spacing, layout, section order or size, which photo goes where, animation, buttons, overall style), restated in full so a designer can act on it alone. Empty when the request is only about facts and words in the brief." },
    changes: { type: "array", maxItems: 10, items: { type: "string" }, description: "Each change made, in a few plain words." },
  },
};

const RULES = `You work for a small agency that builds demo websites to pitch local businesses. A rep researched the business and
wrote a pitch brief (JSON, schema omni-brief/1). Everything in it should be true and sourced. Never invent prices, services,
hours, names or reviews. Plain words, no hype, no em dashes.`;

// Claude's own usage limit (the reviewer's subscription), told apart from every other failure so the rep hears
// "creative usage limit" and when it resets, not a vague error. Seen texts: "Claude AI usage limit reached|<epoch>",
// "5-hour limit reached ∙ resets 3pm", "You've hit your limit · resets 9pm", "Usage limit reached ... resets at ...".
const LIMIT_RE = /usage limit|limit reached|hit your limit|rate.?limit|out of (extra )?usage|weekly limit|session limit/i;
export function limitOf(text) {
  const t = String(text || "");
  if (!LIMIT_RE.test(t)) return null;
  const epoch = t.match(/\|\s*(\d{10})\b/);
  if (epoch) return { resets: new Date(Number(epoch[1]) * 1000).toISOString() };
  const r = t.match(/resets?\s+(?:at\s+|in\s+)?([^\n.|·∙)]{1,40})/i);
  return { resets: r ? r[1].trim() : "" };
}
/** The rep-facing line for a creative usage limit. */
export function creativeLimitMessage(limit, what = "the change") {
  const when = !limit?.resets ? "" : /^\d{4}-\d\d-\d\dT/.test(limit.resets)
    ? ` It resets at ${new Date(limit.resets).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.` : ` It resets ${limit.resets}.`;
  return `Creative usage limit reached: the design studio (Claude, on the agency's plan) has used up its allowance for now, so ${what} wasn't made.${when} Nothing is lost; ask again after that. This isn't the Gemini connection.`;
}

/** One headless Claude Code run. No tools unless `tools` names them; with tools it works inside `cwd` only
 *  (acceptEdits lets it edit files there, nothing outside it, and shell and web tools are never on). */
export function run(cfg, prompt, schema, timeout = 240e3, { tools = "", cwd, model } = {}) {
  const a = cfg.agent || {};
  if (a.off) return { ok: false, why: "the agent is turned off in hub.json" };
  const args = ["-p", "--model", model || a.model || "sonnet", "--output-format", "json", "--json-schema", JSON.stringify(schema),
    "--no-session-persistence", "--tools", tools, "--strict-mcp-config",
    ...(a.hooks ? [] : ["--settings", JSON.stringify({ disableAllHooks: true })]),
    ...(tools ? ["--permission-mode", "acceptEdits", "--disallowedTools", "Bash,WebFetch,WebSearch,Task,NotebookEdit"] : [])];
  const r = spawnSync(resolveCmd(a.cmd || "claude"), args, { input: prompt, encoding: "utf8", timeout, windowsHide: true, ...(cwd ? { cwd } : {}),
    env: { ...process.env, ...(a.configDir ? { CLAUDE_CONFIG_DIR: a.configDir } : {}) }, maxBuffer: 8 * 1024 * 1024 });
  const lim = limitOf(`${r.stdout || ""}\n${r.stderr || ""}`);
  if (lim && (r.status !== 0 || /"is_error"\s*:\s*true/.test(r.stdout || ""))) return { ok: false, limit: lim, why: "the creative usage limit was reached" };
  if (r.error || r.status !== 0) return { ok: false, why: r.error?.code === "ENOENT" ? "the claude CLI isn't installed" : `the agent stopped (${(r.stderr || r.stdout || String(r.error || "")).trim().split("\n").pop()?.slice(0, 160)})` };
  try {
    const j = JSON.parse(r.stdout);
    if (j.is_error || !j.structured_output) return { ok: false, why: `the agent gave no plan (${String(j.result || j.subtype || "").slice(0, 160)})` };
    return { ok: true, out: j.structured_output };
  } catch { return { ok: false, why: "the agent's answer wasn't readable" }; }
}

/** A plain plan from the brief alone (no agent). */
export function basicPlan(brief, notes = []) {
  const { warnings } = checkBrief(brief);
  const B = brief.business || {};
  return {
    summary: `A demo site for ${B.name}${B.address?.line2 ? ` in ${B.address.line2.split(",")[0]}` : ""} with online booking for ${(B.services || []).length} services and the front-desk voice.`,
    angle: B.copy?.headline ? String(B.copy.headline).replace(/<\/?em>/g, "") : `Show ${B.owner || "the owner"} their own site taking a booking.`,
    checks: ["Open the preview on a phone and book one service end to end.", "Check the hours, prices and phone number against the sources."],
    risks: [...new Set([...warnings.slice(0, 3), ...notes, ...warnings])].slice(0, 5), verdict: warnings.length ? "fix-first" : "ready", by: "checks",
  };
}

/** The agent's plan for one brief: { summary, angle, checks[], risks[], verdict, by }. Never throws. */
export function planBrief(cfg, brief, { note = "", notes = [] } = {}) {
  const prompt = `${RULES}

Plan this demo for the reviewer, who will approve or deny it in one look. Be specific to this business.
${note ? `The rep added a note: ${JSON.stringify(note)}\n` : ""}${notes.length ? `The automatic build reported: ${notes.join("; ")}\n` : ""}
Brief:
${JSON.stringify(brief, null, 1)}`;
  const r = run(cfg, prompt, PLAN_SCHEMA);
  return r.ok ? { ...r.out, by: "agent" } : { ...basicPlan(brief, notes), agentProblem: r.why };
}

/** Rewrite the brief to follow the reviewer's instruction. Returns { ok, brief, changes } or { ok:false, problems }. */
export function reviseBrief(cfg, brief, instruction) {
  const prompt = `${RULES}

The reviewer asked for this change: ${JSON.stringify(String(instruction).slice(0, 2000))}
Split it in two. Facts and words that live in the brief (business details, services, prices, hours, headline, tagline,
copy, the vibe or brand colours named in the brief): apply those to the brief below and return the whole brief, changing
only what the instruction asks and keeping every other field as it is. Anything about the look or layout of the page
goes in "visual" for the designer, in full; don't try to express it in the brief. If the instruction needs a fact you
don't have, leave that field as it is and say so in changes. If nothing in the brief needs to change, return it as it is.

Brief:
${JSON.stringify(brief, null, 1)}`;
  // The brief comes back as JSON text inside the answer; a long brief occasionally comes back broken, so ask once more.
  let r, next;
  for (let attempt = 1; attempt <= 2; attempt++) {
    r = run(cfg, attempt === 1 ? prompt : `${prompt}\n\nYour last answer's brief_json wasn't valid JSON. Return the whole brief again as strict JSON text.`, REVISE_SCHEMA);
    if (!r.ok) return { ok: false, limit: r.limit, problems: [r.limit ? creativeLimitMessage(r.limit) : `Couldn't make the change: ${r.why}.`] };
    try { next = normalize(JSON.parse(r.out.brief_json)); break; } catch { next = null; }
  }
  if (!next) return { ok: false, problems: ["The change couldn't be read back twice in a row. Try saying it a different way, or split it into smaller changes."] };
  const { errors } = checkBrief(next);
  if (errors.length) return { ok: false, problems: errors.map((e) => `After the change: ${e}`) };
  return { ok: true, brief: next, changes: r.out.changes || [], visual: String(r.out.visual || "").trim() };
}
