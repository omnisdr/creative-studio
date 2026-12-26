// Puts ANTHROPIC_API_KEY into this demo's Worker as a secret. Run it through your credential wrapper so the
// three values arrive as environment variables; it prints status only, never the value.
// Usage: node scripts/put-claude-secret.mjs [<file holding the key>]
// Values missing from the environment are read from the dotenv file named by CREATIVE_STUDIO_KEYS, if set.
import { readFileSync, existsSync } from "node:fs";
const kf = process.env.CREATIVE_STUDIO_KEYS;
if (kf && existsSync(kf)) for (const line of readFileSync(kf, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const worker = (toml.match(/^name\s*=\s*"([^"]+)"/m) || [])[1];
const { CLOUDFLARE_API_TOKEN: t, CLOUDFLARE_ACCOUNT_ID: a, ANTHROPIC_API_KEY: k0 } = process.env;
const k = (process.argv[2] ? readFileSync(process.argv[2], "utf8") : (k0 || "")).trim().replace(/^["']|["']$/g, "");
console.log("worker:", worker, "| key shape:", k.startsWith("sk-ant-") ? "sk-ant- prefix ok" : "NOT an sk-ant- key", "length", k.length);
if (!worker || !t || !a || !k) { console.error("missing:", [!worker && "worker name", !t && "CLOUDFLARE_API_TOKEN", !a && "CLOUDFLARE_ACCOUNT_ID", !k && "ANTHROPIC_API_KEY"].filter(Boolean).join(",")); process.exit(2); }
const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${a}/workers/scripts/${worker}/secrets`, {
  method: "PUT", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
  body: JSON.stringify({ name: "ANTHROPIC_API_KEY", text: k, type: "secret_text" }),
});
const j = await r.json().catch(() => ({}));
console.log("status", r.status, "success", !!j.success, (j.errors || []).map((e) => e.code + " " + e.message).join("; "));
process.exit(j.success ? 0 : 1);
