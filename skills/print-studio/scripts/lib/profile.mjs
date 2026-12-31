// The printer someone owns, what its limits are, and what their own test prints taught us.
import fs from "node:fs";
import path from "node:path";
import { PRINT, studioHome } from "./core.mjs";

export const home = () => path.join(studioHome(), "printer");
export const settingsFile = () => path.join(home(), "printer.env");
const mineFile = () => path.join(home(), "my-printer.json");
export const KINDS = ["press", "snug", "moving"];

export function readSettings() {
  try { return Object.fromEntries(fs.readFileSync(settingsFile(), "utf8").split(/\r?\n/).map((l) => /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l)).filter((m) => m && m[2]).map((m) => [m[1], m[2].replace(/^(["'])(.*)\1$/, "$2")])); } catch { return {}; }
}
export const models = () => fs.readdirSync(path.join(PRINT, "printers")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
export function readMine() { try { return JSON.parse(fs.readFileSync(mineFile(), "utf8")); } catch { return {}; } }
export function writePrivate(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); const t = `${file}.${process.pid}`; fs.writeFileSync(t, text, { mode: 0o600 }); fs.renameSync(t, file); }

/** Limits for one printer, with the owner's nozzle and measured gaps on top. */
export function profile(name, material = "PLA") {
  const set = readSettings(), id = String(name || set.PRINTER_MODEL || "a1").toLowerCase();
  if (!models().includes(id)) throw new Error(`No limits on file for "${id}". Known printers: ${models().join(", ")}. Others: copy printers/a1.json and fill it in from the maker's own specifications.`);
  const p = JSON.parse(fs.readFileSync(path.join(PRINT, "printers", `${id}.json`), "utf8")), learned = readMine()[id]?.gaps?.[material.toUpperCase()] || {};
  if (set.PRINTER_NOZZLE) p.nozzle.type = set.PRINTER_NOZZLE;
  for (const k of KINDS) if (Number.isFinite(learned[k]?.mm)) p.gaps[k] = learned[k].mm;
  return { ...p, id, material: material.toUpperCase(), learned: Object.keys(learned) };
}
/** A test print was too tight or too loose: remember a better gap for this printer and material. */
export function learn({ model, material, kind, change, note }) {
  if (!KINDS.includes(kind)) throw new Error(`Say which fit: ${KINDS.join(", ")}.`);
  if (!Number.isFinite(change) || !change || Math.abs(change) > 0.5) throw new Error("Say how much to change the gap in mm, such as 0.1 for looser or -0.1 for tighter. Half a millimetre at most in one go.");
  const p = profile(model, material), was = p.gaps[kind], mm = Math.round((was + change) * 100) / 100;
  if (mm < 0 || mm > 1.5) throw new Error(`That would make the gap ${mm} mm, which can't be right. Measure the print again.`);
  const all = readMine(); (((all[p.id] ||= {}).gaps ||= {})[p.material] ||= {})[kind] = { mm, was, note: String(note || ""), on: new Date().toISOString().slice(0, 10) };
  writePrivate(mineFile(), JSON.stringify(all, null, 2)); return { was, mm, material: p.material };
}
