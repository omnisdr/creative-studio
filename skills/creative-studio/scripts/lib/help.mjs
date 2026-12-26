// Import this first in a script that reads its own arguments: --help or -h prints the script's opening comment and stops,
// before anything is read, written or sent.
import { guide } from "./args.mjs";

if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log(guide(process.argv[1])); process.exit(0); }
