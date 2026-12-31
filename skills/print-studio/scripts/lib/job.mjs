// Reads a sliced file (.gcode.3mf or a sliced .3mf) and says exactly what the printer would do with it.
import crypto from "node:crypto";
import { readZip } from "./zip.mjs";

export const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const ABRASIVE = /-(?:CF|GF)\b|\b(?:CF|GF)\b|carbon|glass|glow|wood|metal|sparkle|marble/i;
const time = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

/** Facts, and problems that stop a print. `plate` counts from 1, like the slicer. */
export function readJob(buf, plate, p) {
  const zip = readZip(buf), code = zip.get(`Metadata/plate_${plate}.gcode`), plates = [...zip.keys()].map((n) => /^Metadata\/plate_(\d+)\.gcode$/.exec(n)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
  if (!plates.length) throw new Error("This file isn't sliced yet. Slice it first, and look at the preview: only a sliced file can be approved.");
  if (!code) throw new Error(`There is no plate ${plate} in this file. It has: ${plates.join(", ")}.`);
  const g = code().toString("latin1"), stop = [], know = [], conf = (k) => new RegExp(`^; ${k} = (.*)$`, "m").exec(g)?.[1].trim() ?? null;
  const info = zip.get("Metadata/slice_info.config")?.().toString("utf8") || "", mine = [...info.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map((m) => m[1]).find((x) => new RegExp(`key="index" value="${plate}"`).test(x)) || "";
  const meta = (k) => new RegExp(`key="${k}" value="([^"]*)"`).exec(mine)?.[1], filaments = [...mine.matchAll(/<filament\b([^>]*)>/g)].map((m) => ({ type: /\btype="([^"]*)"/.exec(m[1])?.[1] || "?", color: /\bcolor="([^"]*)"/.exec(m[1])?.[1] || "", grams: +(/\bused_g="([^"]*)"/.exec(m[1])?.[1] || 0) }));
  // Every heat command in the file, not only the setting the slicer says it used. (H on a Bambu line is the filament's own range, not a target.)
  const heat = (codes) => Math.max(0, ...[...g.matchAll(new RegExp(`^\\s*M(?:${codes})\\b([^;\\n]*)`, "gm"))].flatMap((m) => [...m[1].matchAll(/\b[SR](\d+(?:\.\d+)?)/g)].map((x) => +x[1])));
  const nozzle = heat("104|109"), bed = heat("140|190"), made = conf("printer_model"), size = parseFloat(conf("nozzle_diameter")), settings = conf("filament_settings_id") || "";
  if (!made || !p.sliced_as.includes(made)) stop.push(`It was sliced for ${made ? `the ${made}` : "an unknown printer"}, not the ${p.name}. Slice it again with the right printer chosen.`);
  if (!(size === p.nozzle.mm)) stop.push(`It was sliced for a ${size || "?"} mm nozzle, and yours is ${p.nozzle.mm} mm.`);
  if (nozzle > p.max_nozzle_c) stop.push(`It heats the nozzle to ${nozzle} °C. The ${p.name} goes up to ${p.max_nozzle_c} °C.`);
  if (bed > p.max_bed_c) stop.push(`It heats the bed to ${bed} °C. The ${p.name} goes up to ${p.max_bed_c} °C.`);
  if (!nozzle) stop.push("It never heats the nozzle, so it isn't a normal print file.");
  if (meta("outside") === "true") stop.push("Something sits outside the plate.");
  const kinds = [...new Set((filaments.length ? filaments.map((f) => f.type) : (conf("filament_type") || "?").split(/[;,]/)))];
  if (p.nozzle.type !== "hardened_steel" && kinds.concat(settings).some((k) => ABRASIVE.test(k))) stop.push(`This filament wears out a ${p.nozzle.type.replace("_", " ")} nozzle. Fit a hardened steel one first, then set PRINTER_NOZZLE=hardened_steel.`);
  const odd = kinds.filter((k) => !p.materials.some((m) => k.toUpperCase().startsWith(m))); if (odd.length) know.push(`${odd.join(", ")} isn't an everyday material for this printer: it can warp or smell on an open machine.`);
  const seconds = +meta("prediction") || 0, grams = filaments.reduce((n, f) => n + f.grams, 0) || +meta("weight") || 0;
  return { plate, plates, made, seconds, time: seconds ? time(seconds) : "unknown", grams: Math.round(grams * 10) / 10, filaments, kinds, nozzle, bed, bedType: conf("curr_bed_type"), supports: /^(?:1|true)$/.test(conf("enable_support") || ""), layers: +(/total layer number: (\d+)/.exec(g)?.[1] || 0), height: +(/max_z_height: ([\d.]+)/.exec(g)?.[1] || 0), stop, know };
}
export function jobText(name, j, p) {
  return [`Print ${name}${j.plates.length > 1 ? `, plate ${j.plate} of ${j.plates.length}` : ""} on the ${p.name}`,
    `  About ${j.time}, ${j.grams} g of ${j.filaments.map((f) => `${f.type}${f.color ? ` ${f.color}` : ""}`).join(" + ") || j.kinds.join(" + ")}, ${j.height || "?"} mm tall`,
    `  Nozzle up to ${j.nozzle} °C, bed up to ${j.bed} °C, on the ${j.bedType || "?"}. Supports: ${j.supports ? "yes" : "no"}`, ...j.know.map((k) => `  • ${k}`)].join("\n");
}
