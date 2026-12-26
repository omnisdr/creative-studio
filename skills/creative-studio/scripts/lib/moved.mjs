// v3 moved the agency pitch tools to the Pitch Studio add-on. Old commands (saved shortcuts, scheduled hubs) still work:
// each old file forwards to its new home with the same arguments.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function moved(name) {
  const dir = process.env.PITCH_STUDIO_SKILL || join(dirname(fileURLToPath(import.meta.url)), "../../../pitch-studio");
  const file = join(dir, "scripts", name);
  if (!existsSync(file)) {
    console.error(`${name} is part of the Pitch Studio add-on since v3. Install it next to creative-studio:\n  Claude Code: /plugin install pitch-studio@creative-studio\n  Other apps: copy skills/pitch-studio from the repo beside skills/creative-studio`);
    process.exit(4);
  }
  process.argv[1] = file;
  return import(pathToFileURL(file).href);
}
