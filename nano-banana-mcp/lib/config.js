// Settings for the image server. Prices, budgets and keys live in the skill's shared modules, so the server and the
// command-line scripts always agree on what something costs and whether it may run.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { IMAGE_MODELS, imageModel } from "../../skills/creative-studio/scripts/lib/models.mjs";
import { findKey, loadEnvFile, loadKeys, teamKeysPath } from "../../skills/creative-studio/scripts/lib/keys.mjs";
import * as spend from "../../skills/creative-studio/scripts/lib/spend.mjs";

export const SERVER_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export { loadEnvFile as loadDotEnvIfPresent, teamKeysPath };
export const loadTeamKeys = () => loadKeys({ force: true });
export const resolveApiKey = () => findKey("gemini");
loadKeys();                                  // at start, so a spend limit in the keys file applies before the first call
spend.addLegacyUsageDir(SERVER_ROOT);        // totals recorded before v3 still count towards a job's limit

export const MODELS = IMAGE_MODELS;
export const resolveModel = imageModel;

// All 14 aspect ratios supported by Gemini image models.
export const RATIOS = ["1:1", "1:4", "4:1", "1:8", "8:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
export const SIZES = ["512", "1K", "2K", "4K", "8K"];
export const MAX_REFERENCE_IMAGES = 14;

export const jobOf = spend.jobOf;
export const jobCapUsd = () => { const m = spend.jobCapMicro(); return m ? m / spend.MICRO : null; };
export const jobSpentUsd = (job) => spend.spentOn(job) / spend.MICRO;
/** List price for finished images, before thinking and input. null when the model has no listed price. */
export function estimateCostUsd(model, size, count = 1) {
  const row = spend.priceRow(model, "image"); if (!row) return null;
  const each = row.usd[size] ?? (size === "512" ? row.usd["1K"] : undefined);
  return each === undefined ? null : Number((each * count).toFixed(4));
}
export const readUsageSummary = () => spend.summary();

export function mapRatio(ratio) {
  if (!ratio) return undefined;
  if (RATIOS.includes(ratio)) return ratio;
  const [w, h] = String(ratio).split(":").map(Number);
  if (!w || !h) return "1:1";
  const off = (r) => { const [rw, rh] = r.split(":").map(Number); return Math.abs(rw / rh - w / h); };
  return RATIOS.reduce((best, r) => (off(r) < off(best) ? r : best));
}
export function normalizeSize(size) {
  if (!size) return "2K";
  if (size === "0.5K") return "512";
  return SIZES.includes(size) ? size : "2K";
}

const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };
export const mimeFromPath = (f) => MIME[path.extname(f).toLowerCase()] || "image/png";
export function extForMime(mimeType) {
  if (/svg/.test(mimeType || "")) return ".svg";
  if (/jpe?g/.test(mimeType || "")) return ".jpg";
  if (/webp/.test(mimeType || "")) return ".webp";
  return ".png";
}
export function slugify(text, fallback = "image") {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42).replace(/-+$/g, "") || fallback;
}

/** The folder the user is working in. Apps opened from an icon start servers in "/", so fall back to the home folder. */
export function workDir() {
  const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  if (path.parse(dir).root !== path.resolve(dir)) { try { fs.accessSync(dir, fs.constants.W_OK); return dir; } catch { /* read-only */ } }
  return path.join(spend.studioHome(), "output");
}
export const inWork = (p) => path.resolve(workDir(), p);
export const defaultOut = (name) => path.join(process.env.IMAGE_OUTPUT_DIR ? path.resolve(process.env.IMAGE_OUTPUT_DIR) : path.join(workDir(), "assets"), name);

/**
 * Where to save an image. If the caller asked for "hero.png" but the model returned JPEG bytes, the extension is
 * corrected (hero.jpg) and a warning is added, so no file ever lies about its format.
 */
export function resolveOutputPath(requestedPath, fallbackSlug, mimeType, warnings = []) {
  if (requestedPath) {
    const abs = inWork(requestedPath), want = extForMime(mimeType), have = path.extname(abs).toLowerCase();
    if (!have || have === want || (want === ".jpg" && have === ".jpeg")) return have ? abs : abs + want;
    warnings.push(`Model returned ${mimeType}; saved as ${want} instead of ${have} so the extension matches the bytes.`);
    return abs.slice(0, -have.length) + want;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return defaultOut(`${slugify(fallbackSlug, "nano-banana")}-${stamp}${extForMime(mimeType)}`);
}
