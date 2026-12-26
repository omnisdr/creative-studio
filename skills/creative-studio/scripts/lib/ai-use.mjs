// creative/<job>/ai-use.json: which files AI made, with what. The makers add a line as they run; disclosure.mjs reads it.
import fs from "node:fs";
import path from "node:path";

/** The creative/<job>/ folder a file sits in, or null. */
export function jobDir(file) {
  const abs = path.resolve(file), m = abs.match(/^(.*[\\/]creative[\\/][^\\/]+)[\\/]/i);
  return m ? m[1] : null;
}
export const aiUsePath = (dir) => path.join(dir, "ai-use.json");
export function readAiUse(dir) {
  try { const r = JSON.parse(fs.readFileSync(aiUsePath(dir), "utf8")); return { items: [], ...r }; } catch { return { items: [] }; }
}
export function writeAiUse(dir, rec) {
  const f = aiUsePath(dir), part = `${f}.${process.pid}.tmp`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(part, JSON.stringify(rec, null, 2) + "\n"); fs.renameSync(part, f);
}
/**
 * Note one AI-made file. `person`, `realistic` and `voice_of` are left null when only a look at the result can tell:
 * the agent fills them in, and the disclosure check refuses to pass while they are blank on an ad.
 */
export function noteAiFile(file, { kind, tool, model, role, person = null, realistic = null, consent } = {}) {
  const dir = jobDir(file); if (!dir) return null;
  try {
    const rec = readAiUse(dir), rel = path.relative(dir, path.resolve(file)).split(path.sep).join("/");
    const item = { file: rel, kind, tool, model, role, person, realistic, consent, made: new Date().toISOString().slice(0, 10) };
    rec.items = [...rec.items.filter((i) => i.file !== rel), Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined))];
    writeAiUse(dir, rec);
    return item;
  } catch { return null; }   // never lose a finished file over its record
}
