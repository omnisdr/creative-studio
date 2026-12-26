// Where API keys come from. One list for every script and the image server.
//   1. the environment (your app, or the plugin's settings)
//   2. ~/.creative-studio/keys.env, or the file CREATIVE_STUDIO_KEYS points at
//   3. nano-banana-mcp/.env next to this skill (older installs)
//   4. a .env in the project: only the key names listed below. A project can come from someone else, so it can't set a spending
//      limit, a proxy, certificate checks or where things are kept.
// Keys are never printed, logged or passed on a command line.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { studioHome } from "./spend.mjs";

export const PROVIDERS = {
  gemini: { env: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], name: "Google Gemini", get: "https://aistudio.google.com/apikey", makes: "images, voice, music, video and transcripts" },
  higgsfield: { env: ["HF_KEY", "HF_CREDENTIALS"], pair: ["HF_API_KEY_ID", "HF_API_KEY_SECRET"], name: "Higgsfield", get: "https://platform.higgsfield.ai", makes: "video from Kling, Seedance, Veo and others" },
  fal: { env: ["FAL_KEY"], name: "fal", get: "https://fal.ai/dashboard/keys", makes: "video and images from many models" },
  groq: { env: ["GROQ_API_KEY"], name: "Groq", get: "https://console.groq.com/keys", makes: "transcripts" },
  openai: { env: ["OPENAI_API_KEY"], name: "OpenAI", get: "https://platform.openai.com/api-keys", makes: "transcripts" },
  elevenlabs: { env: ["ELEVENLABS_API_KEY"], name: "ElevenLabs", get: "https://elevenlabs.io/app/settings/api-keys", makes: "transcripts" },
};

const from = {}; // which file each key was read from
const KEY_NAMES = new Set(Object.values(PROVIDERS).flatMap((p) => [...p.env, ...(p.pair || [])]));
export function loadEnvFile(file, { keysOnly = false } = {}) {
  let raw; try { raw = fs.readFileSync(file, "utf8"); } catch { return false; }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.trim().match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/); if (!m || (keysOnly && !KEY_NAMES.has(m[1]))) continue;
    let v = m[2].trim(); if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    if (v && !real(process.env[m[1]])) { process.env[m[1]] = v; from[m[1]] = path.resolve(file); }
  }
  return true;
}
// A plugin setting left empty can arrive as "" or as its own ${placeholder}; neither is a key.
const real = (v) => (v && !/^\$\{.*\}$/.test(v) ? v : "");

export const teamKeysPath = () => process.env.CREATIVE_STUDIO_KEYS || path.join(studioHome(), "keys.env");

const here = path.dirname(fileURLToPath(import.meta.url));
function up(start, rel) {
  for (let d = path.resolve(start); ; d = path.dirname(d)) { const f = path.join(d, rel); if (fs.existsSync(f)) return f; if (path.dirname(d) === d) return null; }
}
let loaded = false;
export function loadKeys({ force = false } = {}) {
  if (loaded && !force) return;
  loaded = true;
  loadEnvFile(teamKeysPath());
  const own = up(here, "nano-banana-mcp/.env"); if (own) loadEnvFile(own);
  for (const f of [path.join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), ".env"), up(process.cwd(), "nano-banana-mcp/.env")]) if (f) loadEnvFile(f, { keysOnly: true });
}

/** The key for a provider, or "" when there is none. */
export function findKey(provider) {
  const p = PROVIDERS[provider]; if (!p) throw new Error(`Unknown provider: ${provider}`);
  loadKeys();
  for (const e of p.env) if (real(process.env[e])) return process.env[e];
  if (p.pair && p.pair.every((e) => real(process.env[e]))) return p.pair.map((e) => process.env[e]).join(":");
  return "";
}
/** Where a key came from, for messages: a file, or "this app's settings". Never the key. */
export function keySource(provider) { if (!findKey(provider)) return null; const p = PROVIDERS[provider], e = [...p.env, ...(p.pair || [])].find((n) => real(process.env[n])); return from[e] || "this app's settings"; }
export function needKey(provider) {
  const k = findKey(provider); if (k) return k;
  const p = PROVIDERS[provider];
  throw Object.assign(new Error(`No ${p.name} key yet, so nothing was sent or billed. Get one at ${p.get}, then add ${p.pair ? p.pair.join(" and ") : p.env[0]} in the plugin's settings or in ${teamKeysPath()}. Never paste a key into the chat.`), { billed: false, code: "NO_KEY" });
}
