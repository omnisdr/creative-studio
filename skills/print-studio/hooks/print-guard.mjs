#!/usr/bin/env node
// Runs before shell commands, file edits and printer calls in Claude Code. Three jobs:
//   1. "printer.mjs approve" makes the app show the person its own yes/no question, with the print described in it.
//   2. The approvals and the printer's access code can't be quietly read or edited.
//   3. A printer connection that doesn't go through Print Studio's gate makes the app ask before it does anything but look.
// It reads commands as text, so it is a guard rail, not a lock. The printer's own screen always wins.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const answer = (permissionDecision, permissionDecisionReason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason } });
const PRIVATE = /printer[\\/]+(?:approvals\.json|printer\.env)|\bprinter\.env\b/i;
const PLAIN = /^\s*(?:cd\s+(?:"[^"$`\n]*"|[\w./:~\\-]+)\s*&&\s*)?node(?:\.exe)?\s+(?:"([^"$`\n]*[\\/])?printer\.mjs"|([\w./:~\\-]*[\\/])?printer\.mjs)\s+approve((?:\s+(?:"[^"$`\n]*"|[\w./:~\\,=-]+))+)\s*$/;
const LOOKS = /^(?:get|list|inspect|resolve|camera|design|cad_(?:status|examples|materials|check|view)|counterpart_(?!print_route)|blender_mcp_status|fusion_mcp_status|pause|set_light|slice)/i;

export function decide(input, gate, readArgs) {
  const t = input.tool_input || {}, alone = ["bypassPermissions", "dontAsk"].includes(input.permission_mode), name = input.tool_name || "";
  const ask = (why) => (alone ? answer("deny", `${why}\nPermission prompts are off, so nobody can click yes. The person can run the command themselves in a terminal.`) : answer("ask", why));
  if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(name)) return PRIVATE.test(t.file_path || t.notebook_path || "") ? answer("deny", "The printer's access code and approvals are changed by the person: node printer.mjs setup opens the settings file for them.") : null;
  if (name === "Read") return PRIVATE.test(t.file_path || "") ? answer("deny", "That file holds the printer's access code. node printer.mjs says whether it is filled in.") : null;
  if (name.startsWith("mcp__")) { const tool = name.split("__").pop(); return LOOKS.test(tool) ? null : ask(`This tells a 3D printer connection to run ${tool}, outside Print Studio's own checks. Only say yes if you are near the printer and asked for it.`); }
  const cmd = String(t.command || ""), flat = cmd.replace(/["'`^\\]/g, "");
  if (PRIVATE.test(cmd) || /printer\/*(?:approvals\.json|printer\.env)|\bprinter\.env\b/i.test(flat.replace(/\\/g, "/"))) return answer("deny", "The printer's access code and approvals stay private. node printer.mjs says what is set up.");
  if (!/printer\.mjs|printer\S*\.mjs/i.test(flat) || !/\bapprove\b/i.test(flat)) return /\bgate\.mjs\b/.test(flat) && /\bnode\b/.test(flat) ? answer("deny", "Approvals go through node printer.mjs approve, so the person sees what they agree to.") : null;
  const m = PLAIN.exec(cmd); if (!m) return answer("deny", "An approval has to be one plain command on its own: node <path>/printer.mjs approve \"<file>\" --plate 1. If the file name has unusual characters, rename the file.");
  if (!gate || !readArgs) return ask("Approve this on the 3D printer?");
  try {
    // Read the words exactly as printer.mjs will, so the question shows what would really be approved.
    const w = readArgs([...m[3].matchAll(/"([^"]*)"|(\S+)/g)].map((x) => x[1] ?? x[2]), { flags: ["json", "no-open"] }), plate = +(w.plate ?? 1);
    if (Object.values(w).slice(1).some(Array.isArray)) return answer("deny", "Give each option once.");
    if (!w.do && !w._[0]) return answer("deny", "Name the sliced file, or --do and an action."); if (!Number.isInteger(plate) || plate < 1) return answer("deny", "Plates count from 1.");
    const dir = /^\s*cd\s+(?:"([^"]*)"|(\S+))\s*&&/.exec(cmd), base = path.resolve(input.cwd || ".", dir ? dir[1] ?? dir[2] : ".");
    const d = w.do ? gate.describeAction(String(w.do), w.detail) : gate.describePrint(path.resolve(base, w._[0]), plate);
    return ask(`${d.text}\n${w.do ? "" : "Is the plate empty and clean, and is someone nearby? "}Say yes to do this once.`);
  } catch (e) { return answer("deny", e.message); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  let input = {}; try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { process.exit(0); }
  let gate = null, readArgs = null; const lib = (f) => import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "../scripts/lib", f)).href);
  try { gate = await lib("gate.mjs"); ({ readArgs } = await lib("core.mjs")); } catch { /* it still asks */ }
  const r = decide(input, gate, readArgs); if (r) console.log(JSON.stringify(r));
}
