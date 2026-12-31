#!/usr/bin/env node
// Turns a part written as code into files a slicer can open. Free; runs on this computer.
//
//   node part-make.mjs bracket.py                      writes bracket.stl (to print) and bracket.step (to edit in other CAD)
//   node part-make.mjs bracket.py --set width=60       same part, another size (repeat --set for more)
//   node part-make.mjs bracket.py --material PETG --printer a1 --out creative/bracket
//   node part-make.mjs bracket.scad                    the same for an OpenSCAD file
//   node part-make.mjs dragon.py                       a Python file that says "import bpy" is built by Blender, and dragon.blend is saved too
//   node part-make.mjs dragon.blend                    takes the shapes out of a Blender file someone edited by hand
//
// Sizes chosen in the workbench are kept in bracket.sizes.json and used here too; --set wins over them.
// Python parts run through uv, which fetches what they need the first time: build123d, or Blender itself (its official "bpy" package,
// so the Blender app isn't needed). A few hundred MB each, once. A part file is a program: only run ones you wrote or have read.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isMain, PRINT, readArgs, run } from "./lib/core.mjs";
import { profile } from "./lib/profile.mjs";

export const BUILD123D = "0.15.0", BPY = "5.3.1", PYTHON = "3.13";
const first = (list) => list.find((c) => c && spawnSync(c, ["--version"], { stdio: "ignore" }).status === 0) || null;
const env = process.env, W = process.platform === "win32";
export const findUv = () => first([env.UV_PATH, "uv", path.join(env.HOME || env.USERPROFILE || "", ".local/bin/uv")]);
export const findOpenscad = () => first([env.OPENSCAD_PATH, "openscad", ...(W ? [path.join(env.ProgramFiles || "C:/Program Files", "OpenSCAD/openscad.com")] : ["/Applications/OpenSCAD.app/Contents/MacOS/OpenSCAD"])]);

/** Which tool a part file is written for. */
export const toolFor = (file) => { const e = path.extname(file).toLowerCase(); return e === ".scad" ? "openscad" : e === ".blend" || (e === ".py" && /^\s*(?:import|from)\s+bpy\b/m.test(fs.readFileSync(file, "utf8"))) ? "blender" : e === ".py" ? "build123d" : null; };
export const sizesFile = (file) => path.resolve(file).replace(/\.\w+$/, ".sizes.json");
const kept = (file) => { try { return JSON.parse(fs.readFileSync(sizesFile(file), "utf8")); } catch { return {}; } };

export function make(file, { out, set = {}, material, printer } = {}) {
  file = path.resolve(file); if (!fs.existsSync(file)) throw new Error(`There is no ${file}.`);
  const tool = toolFor(file), stem = path.basename(file, path.extname(file)), p = profile(printer, material); set = { ...kept(file), ...set };
  out = path.resolve(out || path.dirname(file)); fs.mkdirSync(out, { recursive: true });
  if (tool === "openscad") {
    const app = findOpenscad(); if (!app) throw new Error("OpenSCAD isn't installed. Get it from https://openscad.org/downloads.html, or write the part in Python instead.");
    const gaps = Object.entries(p.gaps).map(([k, v]) => [`gap_${k}`, v]), stl = path.join(out, `${stem}.stl`);
    const vars = [...gaps, ...Object.entries(set)].map(([k, v]) => { if (!/^\w+$/.test(k)) throw new Error(`"${k}" can't be a setting name.`); return `${k}=${v !== "" && Number.isFinite(+v) ? +v : ["true", "false"].includes(v) ? v : JSON.stringify(String(v))}`; });
    const r = spawnSync(app, ["-o", stl, ...vars.flatMap((v) => ["-D", v]), file], { encoding: "utf8", timeout: 600000 });
    if (r.status !== 0) throw new Error(`OpenSCAD stopped:\n${(r.stderr || r.error?.message || "").trim().split("\n").slice(-6).join("\n")}`);
    return { parts: [{ name: stem, stl }], settings: set };
  }
  if (!tool) throw new Error("A part file ends in .py (build123d or Blender), .scad (OpenSCAD) or .blend.");
  const job = JSON.stringify({ file, out, stem, set, gaps: p.gaps });
  const done = (r) => {
    const line = r.stdout?.split(/\r?\n/).findLast((l) => l.startsWith("RESULT "));
    if (r.status !== 0 || !line) throw new Error(`The part didn't build:\n${(r.stderr || r.error?.message || r.stdout || "").trim().split("\n").slice(-12).join("\n")}`);
    return JSON.parse(line.slice(7));
  };
  const uv = findUv(); if (!uv) throw new Error("uv isn't installed yet. It fetches the design tools. See https://docs.astral.sh/uv/getting-started/installation/");
  return done(spawnSync(uv, ["run", "--no-project", "--quiet", "--python", PYTHON, "--with", tool === "blender" ? `bpy==${BPY}` : `build123d==${BUILD123D}`, "python", path.join(PRINT, `scripts/lib/${tool === "blender" ? "make_blender" : "make"}.py`)],
    { encoding: "utf8", timeout: 900000, maxBuffer: 1 << 26, cwd: path.dirname(file), env: { ...env, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" }, input: job }));
}

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["json"] }), one = (v) => [v].flat().at(-1); if (!a._[0]) throw new Error("Name the part file: node part-make.mjs part.py");
  const set = Object.fromEntries([a.set ?? []].flat().map((s) => { const i = String(s).indexOf("="); if (i < 1) throw new Error("Write settings as --set name=value."); return [s.slice(0, i), s.slice(i + 1)]; }));
  const r = make(a._[0], { out: one(a.out), set, material: one(a.material), printer: one(a.printer) });
  if (a.json) return void console.log(JSON.stringify(r, null, 2));
  for (const p of r.parts) console.log(`✔ ${p.name}${p.size ? `: ${p.size.join(" × ")} mm` : ""}\n  ${p.stl}`);
  if (r.together) console.log(`  All parts together: ${r.together}`);
  const s = Object.entries(r.settings); if (s.length) console.log(`  Sizes you can change: ${s.map(([k, v]) => `${k}=${v?.value ?? v}`).join(", ")}`);
  console.log("  Next: node part-check.mjs on each file.");
});
