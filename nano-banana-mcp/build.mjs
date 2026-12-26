#!/usr/bin/env node
// Pack the server into one file inside the skill, so installing the plugin needs no "npm install".
//   node build.mjs           write skills/creative-studio/mcp/{server,plate}.mjs and the licences of what's packed in
//   node build.mjs --check   fail if those files are out of date (CI runs this)
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, "../skills/creative-studio/mcp"), check = process.argv.includes("--check");
const files = {}, used = new Set();
for (const [src, name] of [["index.js", "server.mjs"], ["plate.mjs", "plate.mjs"]]) {
  const r = await build({
    entryPoints: [path.join(here, src)], bundle: true, platform: "node", format: "esm", target: "node22", minifySyntax: true, minifyWhitespace: true, write: false, metafile: true, legalComments: "none", absWorkingDir: here,
    banner: { js: `// Built from nano-banana-mcp/${src} by nano-banana-mcp/build.mjs. Don't edit: change the source and run \`npm run build\`.\nimport{createRequire as __cr}from"node:module";const require=__cr(import.meta.url);` },
  });
  files[name] = r.outputFiles[0].text.replace(/^#!.*\n/gm, "").replace(/\r\n/g, "\n");
  for (const f of Object.keys(r.metafile.inputs)) { const m = f.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//); if (m) used.add(m[0]); }
}
const licences = [...used].map((d) => {
  const dir = path.join(here, d), p = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const f = fs.readdirSync(dir).find((n) => /^licen[cs]e/i.test(n));
  return { name: p.name, head: `${p.name} ${p.version} (${p.license})`, body: f ? fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n").trim() : "Licence text not included in the package." };
}).sort((a, b) => a.name.localeCompare(b.name));
files["THIRD_PARTY_LICENSES.txt"] = `The files in this folder include these packages.\n\n${licences.map((l) => `${"=".repeat(80)}\n${l.head}\n${"=".repeat(80)}\n${l.body}\n`).join("\n")}`;

fs.mkdirSync(out, { recursive: true });
let old = 0;
for (const [name, body] of Object.entries(files)) {
  const f = path.join(out, name), now = fs.existsSync(f) ? fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n") : null;
  if (now === body) continue;
  if (check) { old++; console.error(`✖ mcp/${name} is out of date. Run: cd nano-banana-mcp && npm run build`); } else { fs.writeFileSync(f, body); console.log(`→ mcp/${name} (${Math.round(body.length / 1024)} KB)`); }
}
if (check && !old) console.log("✓ The packed server matches its source.");
process.exit(old ? 1 : 0);
