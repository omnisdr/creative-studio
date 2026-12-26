#!/usr/bin/env node
// Runs before each shell command and file edit in Claude Code. Three jobs:
//   1. A command that approves spending makes the app show you its own yes/no prompt, with the estimate in it.
//      With nobody there to click (permission prompts are off), it is refused.
//   2. The spending record, the price list, your keys and your video connections can't be quietly edited.
//   3. Another company's video connection (Higgsfield and the like) makes the app ask before it generates anything.
// Anything else passes untouched.
//
// What this is not: a lock. It reads commands as text, so a determined program running as you can get around it. The limit
// that holds whatever happens here is the one on your provider account (Google AI Studio → Spend).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), "../skills/creative-studio/scripts/lib/");
const answer = (permissionDecision, permissionDecisionReason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason } });

const RECORD = /[\\/]spend[\\/]+(?:ledger|asked)|\bledger\.jsonl\b|\.creative-studio[\\/]+(?:spend\b|prices\.json)|\.creative-studio[\\/]*(?=["'\s;|&)]|$)/i;
const PRIVATE = /\.creative-studio[\\/]+(?:keys\.env|video-providers)/i;
const READS = /^\s*(?:cat|less|more|head|tail|grep|rg|jq|wc|ls|stat|du|Get-Content|type)\b(?!.*--pre\b)[^>|;&\n\r`]*$/i, LISTS = /^\s*(?:ls|stat|du|dir)\b[^>|;&\n\r`]*$/i;
const only = (re, cmd) => re.test(cmd) && !/\$\(|<\(/.test(cmd);
const COMMANDS = ["approve", "budget", "resolve"];

/** What the shell would hand to the program, for a command made of plain words and quotes. null when it holds anything cleverer. */
export function plainWords(cmd, { powershell = false } = {}) {
  const s = cmd.trim().replace(/\$\{?CLAUDE_(?:PLUGIN_ROOT|SKILL_DIR)\}?/g, "/plugin"), out = []; let word = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === " " || c === "\t") { if (word !== null) { out.push(word); word = null; } continue; }
    if (c === '"' || c === "'") {
      const end = s.indexOf(c, i + 1); if (end < 0) return null;
      const part = s.slice(i + 1, end); if (c === '"' && /[$`]|\\["\\$`\n]/.test(part)) return null;
      if (/[\u201c-\u201f]/.test(part) || (powershell && c === "'" && /[\u2018-\u201b]/.test(part))) return null;
      word = (word ?? "") + part; i = end; continue;
    }
    if (/[;&|<>()$`*?[\]{}~!#^%@\n\r\u2018-\u201f]/.test(c)) return null;
    word = (word ?? "") + c;
  }
  if (word !== null) out.push(word);
  return out;
}
/** `node …/spend.mjs approve …`, alone or after one `cd folder &&`. Anything else around it could change what is approved. */
function approval(cmd, opts) {
  const m = /^\s*cd\s+("[^"$`\n]*"|'[^'\n]*'|[\w./:~\\-]+)\s*&&\s*([\s\S]*)$/.exec(cmd), w = plainWords(m ? m[2] : cmd, opts);
  if (!w || !/^node(?:\.exe)?$/i.test(w[0]) || !/(?:^|[\\/])spend\.mjs$/.test(w[1] || "") || !COMMANDS.includes(w[2]) || w.slice(2).some((x) => x.includes("\\"))) return null;
  return { what: w[2], args: w.slice(3) };
}
export const noteName = (what, target) => `asked-${crypto.createHash("sha256").update(`${what}\n${target}`).digest("hex").slice(0, 16)}.json`;

/** Pure, so the tests can call it. `S` is the spending library and `readArgs` its argument reader. */
export function decide(input, S, readArgs) {
  const t = input.tool_input || {}, alone = ["bypassPermissions", "dontAsk"].includes(input.permission_mode);
  const ask = (why, deny = why) => (alone ? answer("deny", `${deny} Permission prompts are off, so nobody can click yes. The user can do it themselves.`) : answer("ask", why));
  const home = S ? S.studioHome() : null, inHome = (f, names) => { if (!home || !f) return false; const r = path.relative(home, path.resolve(input.cwd || ".", f)).split(path.sep); return names.includes(r[0].toLowerCase()); };
  if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(input.tool_name)) {
    const f = t.file_path || t.notebook_path || "";
    if (RECORD.test(f) || inHome(f, ["spend", "prices.json"])) return answer("deny", "Creative Studio's spending record and price list are only changed by spend.mjs, or by the user in their own editor.");
    if (PRIVATE.test(f) || inHome(f, ["keys.env", "video-providers"])) return ask("Creative Studio: this changes your keys, your spending limit or where a key is sent. Only say yes if you asked for it.", "This changes the user's keys, spending limit or where a key is sent.");
    return null;
  }
  if (/^mcp__/.test(input.tool_name || "")) {
    // Another company's connection spends from its own account and Creative Studio can't see the price, so the app asks.
    const verb = input.tool_name.split("__").pop();
    if (/^(?:get|list|search|find|read|show|check|estimate|price|status|balance|fetch|describe|whoami|upload|cancel)(?![a-z])(?!.*(?:generat|creat|render|make|run|submit))|(?:_|-)(?:status|balance|cost|price|estimate|history|models|schema)$/i.test(verb)) return null;
    return alone ? answer("deny", "This may spend money with another company, and nobody is there to approve it.") : answer("ask", `Creative Studio: this uses your ${input.tool_name.split("__").slice(1, -1).join(" ")} account and may spend its credits. Creative Studio can't see or limit that cost.`);
  }
  const cmd = String(t.command || ""), powershell = input.tool_name === "PowerShell";
  const flat = cmd.replace(/[\\`]\r?\n/g, "").replace(/["'`^]/g, ""), bare = flat.replace(/\\(?=\w)/g, "");   // `"app"rove` and `app\rove` are both approve to a shell
  if ((RECORD.test(cmd) || RECORD.test(flat)) && !only(READS, cmd)) return answer("deny", "Creative Studio's spending record and price list are only changed by spend.mjs, or by the user.");
  if ((PRIVATE.test(cmd) || PRIVATE.test(flat)) && !only(LISTS, cmd)) return ask("Creative Studio: this command touches your private keys file or video connections. Reading it would put your keys in this chat. Only say yes if you asked for it.", "This touches the user's private keys file or video connections.");

  const plain = approval(cmd, { powershell });
  if (!plain) {
    if (only(READS, cmd)) return null;
    const runsSpend = /(?:^|[\s=/\\,(])spend(?![\w-])/i.test(bare) || /(?:^|[\s=/\\,(])spend(?![\w-])/i.test(flat), says = new RegExp(`(?:^|[\\s=,(])(?:${COMMANDS.join("|")})(?![\\w-])`, "i");
    if (runsSpend && /\bspend\S*\.\S|\bnode\b/i.test(flat) && (says.test(bare) || says.test(flat))) return answer("deny", "An approval has to be one plain command on its own, so the user sees exactly what they agree to: node <path>/spend.mjs approve <job>. No other commands, variables or symbols around it.");
    if (/NANO_BANANA_JOB_CAP_USD\s*=|\b(?:setBudget|approveEstimate)\b/.test(flat)) return ask("Creative Studio: this changes how much may be spent without asking you.", "This changes how much may be spent without asking.");
    return null;
  }
  const { what, args } = plain;
  if (alone) return answer("deny", "This would approve spending, and permission prompts are off, so nobody can click yes. The user can run the command themselves, or agree a budget in a session with prompts on.");
  if (!S || !readArgs) return answer("ask", `Creative Studio: ${what === "approve" ? "approve this spending" : what === "budget" ? "agree this budget" : "mark this charge as settled"}? ${args.join(" ")}`);
  const a = readArgs(args, { flags: ["json", "month", "repeat", "help"] }), target = what === "budget" && a.month ? "month" : String(a._[0] || "");   // the same reader spend.mjs uses, so both see the same numbers
  const note = { what, target };
  let why;
  if (what === "approve") {
    const led = S.readLedger(), est = led.estimates.get(target) || [...led.estimates.values()].filter((e) => e.job === S.cleanJob(target)).pop();
    if (!est) return answer("deny", `There is no estimate for "${target}" yet. Make one first and show it to the user.`);
    let max = est.highestMicro; try { if (a.max !== undefined) max = S.amountMicro(a.max, "--max"); } catch (e) { return answer("deny", e.message); }
    why = `Creative Studio asks to spend up to ${S.usd(max)} on "${est.job}":\n${S.estimateText(est)}`; Object.assign(note, { estimate: est.id, maxMicro: max });
  } else if (what === "budget") {
    let amount; try { amount = S.amountMicro(a.month ? a._[0] : a._[1], "A budget"); } catch (e) { return answer("deny", e.message); }
    why = `Creative Studio: agree a budget of ${S.usd(amount)} ${a.month ? (a.repeat ? "every month, until you cancel it" : "for this month") : `for "${S.cleanJob(target)}"`}? Work continues without asking while it fits.`; note.maxMicro = amount;
  } else why = `Creative Studio: record ${target} as ${/^yes$/i.test(a.billed) ? "billed" : "not billed"}${a.usd ? `, at $${a.usd}` : ""}?`;
  return { ...answer("ask", why), asked: note };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = {}; try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { process.exit(0); }
  let S = null, readArgs = null; try { S = await import(pathToFileURL(path.join(lib, "spend.mjs")).href); ({ readArgs } = await import(pathToFileURL(path.join(lib, "args.mjs")).href)); } catch { /* the core checks still work */ }
  const r = decide(input, S, readArgs); if (!r) process.exit(0);
  // A note of exactly what was asked, so spend.mjs can refuse if the estimate changed while the question was on screen.
  if (r.asked && S) { try { const d = path.join(S.studioHome(), "spend"); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(d, noteName(r.asked.what, r.asked.target)), JSON.stringify({ ...r.asked, at: Date.now() })); } catch { /* only a note */ } }
  delete r.asked; console.log(JSON.stringify(r));
}
