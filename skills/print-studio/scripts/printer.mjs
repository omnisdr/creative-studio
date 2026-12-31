#!/usr/bin/env node
// Your printer: what is set up, what a sliced file would do, and your yes before anything prints. Never prints a code or a key.
//
//   node printer.mjs                                  what works on this computer and what to add
//   node printer.mjs setup [--model a1]               makes the private settings file and opens it, for the person to fill in
//   node printer.mjs look part.gcode.3mf [--plate 1]  time, filament, heat and anything wrong. Approves nothing
//   node printer.mjs approve part.gcode.3mf [--plate 1]   yes to ONE print of this exact file, good for an hour
//   node printer.mjs approve --do cancel_print        yes to one action: resume_print, cancel_print, skip_objects --detail 12,15,
//                                                     clear_hms_errors, set_print_speed --detail silent, set_ams_slot
//   node printer.mjs fit snug --change 0.1 --material PETG --note "lid too tight"    remember a better gap for this printer
//
// Only the person may approve. In Claude Code the app asks them itself; elsewhere, run it only after they said yes in the chat.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isMain, look, readArgs, run } from "./lib/core.mjs";
import { approve, describeAction, describePrint } from "./lib/gate.mjs";
import { jobText, readJob } from "./lib/job.mjs";
import { learn, models, profile, readSettings, settingsFile, writePrivate } from "./lib/profile.mjs";
import { findOpenscad, findUv } from "./part-make.mjs";

const W = process.platform === "win32", env = process.env;
export function findSlicer(s = readSettings()) {
  const pf = env.ProgramFiles || "C:/Program Files", list = W ? [["orcaslicer", path.join(pf, "OrcaSlicer/orca-slicer.exe")], ["bambustudio", path.join(pf, "Bambu Studio/bambu-studio.exe")]]
    : process.platform === "darwin" ? [["orcaslicer", "/Applications/OrcaSlicer.app/Contents/MacOS/OrcaSlicer"], ["bambustudio", "/Applications/BambuStudio.app/Contents/MacOS/BambuStudio"]] : ["orca-slicer", "bambu-studio"].flatMap((n) => (env.PATH || "").split(":").map((d) => [n === "orca-slicer" ? "orcaslicer" : "bambustudio", path.join(d, n)]));
  if (s.SLICER_PATH) return fs.existsSync(s.SLICER_PATH) ? { type: s.SLICER || "orcaslicer", file: s.SLICER_PATH } : null;
  const hit = list.filter(([t]) => !s.SLICER || s.SLICER === t).find(([, f]) => fs.existsSync(f)); return hit ? { type: hit[0], file: hit[1] } : null;
}
const get = (sys, win, brew, link) => (sys.os === "windows" && sys.winget ? `winget install --id ${win} -e --source winget --accept-package-agreements --accept-source-agreements` : sys.os === "mac" && sys.brew ? `${sys.brew} install ${brew}` : `See ${link}`);
export function status(sys = look()) {
  const s = readSettings(), slicer = findSlicer(s), node = +process.versions.node.split(".")[0];
  return [
    { name: "Design parts from code, or with Blender", ok: !!findUv(), need: "uv, which fetches build123d and Blender's engine", fix: get(sys, "astral-sh.uv", "uv", "https://docs.astral.sh/uv/getting-started/installation/") },
    { name: "Slice", ok: !!slicer, detail: slicer?.type, need: "OrcaSlicer or Bambu Studio", fix: get(sys, "SoftFever.OrcaSlicer", "--cask orcaslicer", "https://github.com/OrcaSlicer/OrcaSlicer/releases") },
    { name: "Watch and print", ok: !!(s.PRINTER_MODEL && s.PRINTER_ADDRESS && s.PRINTER_SERIAL && s.PRINTER_ACCESS_CODE), detail: s.PRINTER_MODEL && profile(s.PRINTER_MODEL).name, need: "the printer's address, serial number and access code", fix: "node printer.mjs setup" },
    { name: "OpenSCAD files", ok: !!findOpenscad(), optional: true, need: "OpenSCAD, only if you have .scad files", fix: get(sys, "OpenSCAD.OpenSCAD", "--cask openscad", "https://openscad.org/downloads.html") },
    ...(node < 24 ? [{ name: "Node.js 24", ok: false, optional: true, need: `the printer program is tested on Node 24; you have ${node}`, fix: "https://nodejs.org" }] : []),
  ];
}
const TEMPLATE = (model, slicer) => `# Your 3D printer. This file stays on this computer. Don't paste these into a chat.
# On the printer's screen: Settings, then the network page. "LAN Only Mode" and "Developer Mode" must be on.
PRINTER_MODEL=${model}
PRINTER_ADDRESS=
PRINTER_SERIAL=
PRINTER_ACCESS_CODE=

# Change these only if yours are different.
PRINTER_NOZZLE=stainless_steel
PRINTER_PLATE=textured_plate
SLICER=${slicer?.type || "orcaslicer"}
SLICER_PATH=${slicer?.file || ""}
`;

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["json", "no-open"] }), [cmd, file] = a._, plate = +(a.plate ?? 1); if (!Number.isInteger(plate) || plate < 1) throw new Error("Plates count from 1.");
  if (!cmd || cmd === "status") {
    const rows = status(); if (a.json) return void console.log(JSON.stringify(rows, null, 2));
    for (const r of rows) console.log(r.ok ? `✔ ${r.name}${r.detail ? `: ${r.detail}` : ""}` : `${r.optional ? "•" : "✖"} ${r.name}: needs ${r.need}\n    ${r.fix}`); return;
  }
  if (cmd === "setup") {
    const model = String(a.model || "a1").toLowerCase(); if (!models().includes(model)) throw new Error(`Known printers: ${models().join(", ")}.`);
    const f = settingsFile(); if (!fs.existsSync(f)) writePrivate(f, TEMPLATE(model, findSlicer({})));
    console.log(`Fill in the empty lines and save:\n  ${f}\nThen restart this app, so the printer connection picks them up.`);
    if (!a["no-open"]) { const [c, w] = W ? ["notepad", [f]] : process.platform === "darwin" ? ["open", ["-t", f]] : ["xdg-open", [f]]; spawn(c, w, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } return;
  }
  if (cmd === "look") { if (!file) throw new Error("Name the sliced file."); const p = profile(a.printer), j = readJob(fs.readFileSync(file), plate, p); console.log(jobText(path.basename(file), j, p)); for (const s of j.stop) console.log(`  ✖ ${s}`); if (j.stop.length) process.exitCode = 2; return; }
  if (cmd === "approve") {
    const d = a.do ? describeAction(String(a.do), a.detail) : file ? describePrint(file, plate) : null; if (!d) throw new Error("Name the sliced file, or --do and an action.");
    approve(d); console.log(`${d.text}\n✔ Approved once, for the next hour.${a.do ? "" : " If the file changes, it needs a new yes."}`); return;
  }
  if (cmd === "fit") { const r = learn({ model: a.printer, material: a.material || "PLA", kind: file, change: +a.change, note: a.note }); console.log(`✔ The ${file} gap for ${r.material} is now ${r.mm} mm (was ${r.was}). Parts that use gap("${file}") pick it up when you build them again.`); return; }
  throw new Error("Use: setup, look, approve or fit. Alone, it says what works here.");
});
