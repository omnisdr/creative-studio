// Finds the Creative Studio skill this add-on builds on (image tools, craft-lint, design rules, the scroll engine).
// It normally sits next door (skills/creative-studio); CREATIVE_STUDIO_SKILL points somewhere else.
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PITCH = join(HERE, "../..");
const tries = [process.env.CREATIVE_STUDIO_SKILL, join(PITCH, "../creative-studio")].filter(Boolean).map((d) => resolve(d));
export const CORE = tries.find((d) => existsSync(join(d, "SKILL.md"))) || tries.at(-1);
export const hasCore = existsSync(join(CORE, "SKILL.md"));
export function needCore() {
  if (!hasCore) throw new Error(`Pitch Studio needs the Creative Studio skill, which isn't at ${CORE}. Install the creative-studio plugin, or set CREATIVE_STUDIO_SKILL to its folder.`);
  return CORE;
}
