#!/usr/bin/env node
// Builds the rep's Gemini app skill (skills/pitch-studio/gemini-app/omni-pitch) with names filled in, as a folder
// and a .zip with SKILL.md at its root: the shape the Gemini app's Customize > Skills > Upload accepts
// (support.google.com/gemini/answer/17094296, checked 2026-12-14). Upload it once, then share it with the rep as Viewer.
//
//   node scripts/make-gemini-skill.mjs --rep Sam [--reviewer Alex] [--agency OmniSDR] [--intake <email>] [--hub <host>] [--out ~/Desktop]
// --intake is the address the rep emails briefs to (the demo hub's Gmail mailroom); without it the skill says to
// email the reviewer by name. --hub is the demo hub's host: the rep's Gemini sends briefs straight there once they
// connect it as a custom app (https://<host>/mcp); email stays the fallback.
import "../skills/creative-studio/scripts/lib/help.mjs";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import zlib from "node:zlib";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "skills/pitch-studio/gemini-app/omni-pitch");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const clean = (s) => String(s || "").replace(/[^A-Za-z .'-]/g, "").trim();
const rep = clean(arg("--rep")), reviewer = clean(arg("--reviewer", process.env.CREATIVE_STUDIO_REVIEWER || "your reviewer")), agency = clean(arg("--agency", "OmniSDR"));
const intake = String(arg("--intake", "")).trim();
const hub = String(arg("--hub", "")).trim().toLowerCase();
if (hub && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(hub)) { console.error("--hub must be a bare host name like preview.example.com"); process.exit(2); }
if (!rep || (intake && !/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(intake))) { console.error("usage: node scripts/make-gemini-skill.mjs --rep <name> [--reviewer <name>] [--agency <name>] [--intake <email>] [--hub <host>] [--out <dir>]"); process.exit(2); }
const outDir = resolve(arg("--out", join(os.homedir(), "Desktop")).replace(/^~(?=$|[\\/])/, os.homedir()));

const fill = (s) => s.replaceAll("{{REP}}", rep).replaceAll("{{REVIEWER}}", reviewer).replaceAll("{{AGENCY}}", agency).replaceAll("{{INTAKE}}", intake || reviewer).replaceAll("{{HUB}}", hub ? hub : "the demos page");
const files = readdirSync(SRC).sort().map((name) => ({ name, data: Buffer.from(fill(readFileSync(join(SRC, name), "utf8"))) }));
files.push({ name: "brief-schema.json", data: readFileSync(join(ROOT, "skills/pitch-studio/references/omni-brief.schema.json")) });
// The example is a made-up business; its agency name follows the real one so the model copies the right value.
for (const f of files) if (f.name === "brief-example.json") f.data = Buffer.from(f.data.toString().replace('"agency": "Your agency"', `"agency": ${JSON.stringify(agency)}`).replace('"name": "Sam Rep"', `"name": ${JSON.stringify(rep)}`));
const left = files.filter((f) => /\{\{[A-Z]+\}\}/.test(f.data.toString()));
if (left.length) { console.error("unfilled placeholder in " + left.map((f) => f.name).join(", ")); process.exit(1); }

const slug = rep.toLowerCase().replace(/[^a-z]+/g, "-");
const folder = join(outDir, `omni-pitch-${slug}`);
mkdirSync(folder, { recursive: true });
for (const f of files) writeFileSync(join(folder, f.name), f.data);
const zipPath = join(outDir, `omni-pitch-${slug}.zip`);
writeFileSync(zipPath, zip(files));
// The rep's one-page guide, names baked in so it reads right when opened straight from an email attachment.
const guide = join(outDir, `pitch-assistant-${slug}.html`);
const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
writeFileSync(guide, readFileSync(join(ROOT, "skills/pitch-studio/docs/pitch-assistant.html"), "utf8")
  .replace(/(<span data-name>)[^<]*(<\/span>)/g, `$1${esc(rep)}$2`)
  .replace(/(<span data-reviewer>)[^<]*(<\/span>)/g, `$1${esc(reviewer)}$2`)
  .replace(/(<span data-intake>)[^<]*(<\/span>)/g, `$1${esc(intake || reviewer)}$2`)
  .replace(/(<span data-hub>)[^<]*(<\/span>)/g, `$1${esc(hub || "your demos page")}$2`)
  .replace("<title>Pitch assistant · Start here</title>", `<title>${esc(rep)}'s pitch assistant</title>`));
console.log(`Gemini app skill for ${rep} (${files.length} files):\n  ${zipPath}\n  ${folder}\n  ${guide}  (send this to ${rep})\n
Install (you, once): gemini.google.com > Customize > Skills > Upload > pick the .zip (or the folder from the Mac app).
Share: open the skill's menu > Share > ${rep}'s Google account > Viewer. ${rep} gets an email and taps "Add skill".`);

// Minimal ZIP writer (PKWARE APPNOTE 6.3.10: local headers, deflate, central directory, end record). No dependencies.
function zip(entries) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const locals = [], central = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), body = zlib.deflateRawSync(e.data), crc = crc32(e.data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(e.data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(e.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    locals.push(h, name, body); central.push(c, name); offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
