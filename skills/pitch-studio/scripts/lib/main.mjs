import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** Was this file started by name, not imported? Works through links (npx skills add makes them) and in folders with spaces. */
export function isMain(url) {
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(url)); } catch { return false; }
}
