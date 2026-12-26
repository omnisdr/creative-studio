#!/usr/bin/env node
// Reviewer side: makes the two files a builder needs, ready to send.
//   node scripts/make-builder-kit.mjs --name Sam [--reviewer Alex] [--key-file <file>] [--out ~/Desktop]
// Writes <out>/creative-studio.zip (this repo at HEAD, LF line endings via .gitattributes) and
// <out>/creative-studio-keys.env (GEMINI_API_KEY + BUILDER_NAME + REVIEWER_NAME). The key is read from --key-file
// (default ~/.creative-studio/keys.env, else nano-banana-mcp/.env) and never printed. Send the zip and the keys file separately.
import "../skills/creative-studio/scripts/lib/help.mjs";
import { readFileSync, writeFileSync, openSync, closeSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const die = (m) => { console.error(m); process.exit(2); };
const clean = (s) => String(s || "").replace(/[^A-Za-z .'-]/g, "").slice(0, 30).trim();

const name = clean(arg("name")) || die("needs --name <builder's first name>");
const reviewer = clean(arg("reviewer", process.env.CREATIVE_STUDIO_REVIEWER || "your reviewer"));
const out = resolve(arg("out", join(homedir(), "Desktop")).replace(/^~(?=$|[\\/])/, homedir()));
const mine = resolve(homedir(), ".creative-studio/keys.env"), keyFile = resolve(REPO, arg("key-file", existsSync(mine) ? mine : "nano-banana-mcp/.env"));
if (!existsSync(keyFile)) die(`no key file at ${keyFile}; pass --key-file <file with GEMINI_API_KEY=...>`);
const key = (readFileSync(keyFile, "utf8").match(/^\s*GEMINI_API_KEY\s*=\s*["']?([^"'\r\n]+)/m) || [])[1];
if (!key) die(`${keyFile} has no GEMINI_API_KEY line`);

const zip = join(out, "creative-studio.zip");
const fd = openSync(zip, "w");
const r = spawnSync("git", ["archive", "--format=zip", "--prefix=creative-studio/", "HEAD"], { cwd: REPO, stdio: ["ignore", fd, "inherit"] });
closeSync(fd);
if (r.status !== 0) die("git archive failed");

const keys = join(out, "creative-studio-keys.env");
writeFileSync(keys, `# Creative Studio keys for ${name}. Setup moves this into a private file and deletes it.\n` +
  `GEMINI_API_KEY=${key}\nBUILDER_NAME=${name}\nREVIEWER_NAME=${reviewer}\n`, { mode: 0o600 });

const mb = (statSync(zip).size / 1e6).toFixed(1);
console.log(`ready for ${name}:
  ${zip}  (${mb} MB)
  ${keys}  (holds the API key; send it separately, e.g. a password-manager share)

Message for ${name}:
  1. Save both files in Downloads, then double-click creative-studio.zip.
  2. Open Terminal (Cmd+Space, type Terminal), paste this line and press Return:
       bash ~/Downloads/creative-studio/scripts/setup-mac.sh
  3. When it says you're all set, open a new Terminal window and type: studio`);
