import fs from "node:fs";
import { fileURLToPath } from "node:url";

// The small argument reader every script shares: --name value, --name=value, --flag, and plain words.
export function readArgs(argv, { flags = [] } = {}) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const eq = a.indexOf("="), name = a.slice(2, eq > 0 ? eq : undefined);
    let v;
    if (eq > 0) v = a.slice(eq + 1);
    else if (flags.includes(name)) v = true;
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) v = argv[++i];
    else v = true;
    if (name in out) out[name] = [].concat(out[name], v); else out[name] = v;
  }
  return out;
}
/** Was this file started by name, not imported? Works through links (npx skills add makes them) and in folders with spaces. */
export function isMain(url) {
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(url)); } catch { return false; }
}
/** The guide at the top of a script: its opening comment. */
export function guide(file) {
  const s = fs.readFileSync(file, "utf8").replace(/\r/g, "").replace(/^#!.*\n/, "").trimStart(), block = /^\/\*+([\s\S]*?)\*\//.exec(s);
  return (block ? block[1].replace(/^[ \t]*\*? ?/gm, "") : (/^(?:\/\/.*\n?)+/.exec(s)?.[0] || "").replace(/^\/\/ ?/gm, "")).trim() || "This script has no guide.";
}
/** Wrap a script's main: plain errors, exit 1; a refusal to spend is exit 3 so callers can tell it apart. */
export function run(main) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) return void console.log(guide(process.argv[1]));
  main(process.argv.slice(2)).catch((e) => {
    console.error(`✖ ${e.message}`);
    process.exitCode = e.code === "SPEND_REFUSED" ? 3 : e.code === "NO_KEY" ? 4 : 1;
  });
}
