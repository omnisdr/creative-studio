// Import this first in a script that reads its own arguments: --help or -h prints the script's opening comment and stops,
// before anything is read, written or sent.
import fs from "node:fs";

/** The guide at the top of a script: its opening comment. */
function guide(file) {
  const s = fs.readFileSync(file, "utf8").replace(/\r/g, "").replace(/^#!.*\n/, "").trimStart(), block = /^\/\*+([\s\S]*?)\*\//.exec(s);
  return (block ? block[1].replace(/^[ \t]*\*? ?/gm, "") : (/^(?:\/\/.*\n?)+/.exec(s)?.[0] || "").replace(/^\/\/ ?/gm, "")).trim() || "This script has no guide.";
}

if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log(guide(process.argv[1])); process.exit(0); }
