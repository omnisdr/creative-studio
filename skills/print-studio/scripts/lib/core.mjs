// Finds the Creative Studio skill this add-on builds on (argument reader, PNG writer, the studio's private folder).
// It normally sits next door (skills/creative-studio); CREATIVE_STUDIO_SKILL points somewhere else.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PRINT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tries = [process.env.CREATIVE_STUDIO_SKILL, path.join(PRINT, "../creative-studio")].filter(Boolean).map((d) => path.resolve(d));
export const CORE = tries.find((d) => existsSync(path.join(d, "SKILL.md")));
if (!CORE) throw new Error("Print Studio needs the Creative Studio skill next to it. Install the creative-studio plugin, or set CREATIVE_STUDIO_SKILL to its folder.");
const lib = (f) => import(pathToFileURL(path.join(CORE, "scripts/lib", f)).href);

export const { readArgs, isMain, run } = await lib("args.mjs");
export const { encodePng } = await lib("png.mjs");
export const { studioHome } = await lib("spend.mjs");
export const { look } = await lib("setup.mjs");
