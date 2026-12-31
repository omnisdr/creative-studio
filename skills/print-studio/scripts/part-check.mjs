#!/usr/bin/env node
// Looks at a part before it's sliced: does it fit, is it solid, are the walls thick enough, will it stand up? Free.
//
//   node part-check.mjs bracket.stl                    plain-word report, and bracket-look.png with four views
//   node part-check.mjs bracket.stl --printer a1mini --load
//       --load       it carries weight or gets pulled on: walls must be thicker
//       --supported  you're using supports, so steep undersides are only mentioned
//       --cut y=10   draw it sliced open there, to see inside (x, y or z)
//       --json       numbers for a program        --no-picture  skip the drawing
//
// Exit 0: ready to slice, perhaps with things to know. Exit 2: something must be fixed first.
// It measures the shape. It can't tell how strong a print will be, or whether it fits the real thing: measure and test for that.
import fs from "node:fs";
import path from "node:path";
import { isMain, readArgs, run } from "./lib/core.mjs";
import { drawPart } from "./lib/draw.mjs";
import { measure, readMesh } from "./lib/mesh.mjs";
import { profile } from "./lib/profile.mjs";

const mm = (v) => `${Math.round(v * 100) / 100} mm`;

export function judge(m, p, { load = false, supported = false } = {}) {
  const fix = [], know = [], L = p.limits, wall = load ? L.wall * 1.5 : L.wall, [x, y, z] = m.size, [X, Y, Z] = p.volume;
  if (z > Z || !((x <= X && y <= Y) || (x <= Y && y <= X))) fix.push(`Too big: ${m.size.map((v) => Math.round(v * 10) / 10).join(" × ")} mm. The ${p.name} prints up to ${p.volume.join(" × ")} mm. Make it smaller, turn it, or split it into parts.`);
  if (Math.max(...m.size) < 2) fix.push(`Tiny: the longest side is ${mm(Math.max(...m.size))}. The file was probably saved in inches or metres.`);
  if (m.open) fix.push(`Not a closed solid: ${m.open} edges have nothing on one side. Fix the design, or repair the mesh and check again.`);
  if (m.flipped || m.volume <= 0) fix.push("Inside out: some faces point the wrong way. Fix the design, or repair the mesh.");
  if (m.crowded) know.push(`${m.crowded} edges are shared by more than two faces, which happens where shapes only touch along a line. Overlap them slightly.`);
  if (m.floating) (supported ? know : fix).push(`${m.floating} separate piece${m.floating > 1 ? "s start" : " starts"} in mid-air. Join it to the part, or print it with supports.`);
  const walls = m.thickness.filter((t) => !t.flat), floors = m.thickness.filter((t) => t.flat), under = (list, v) => list.filter((t) => t.mm < v - 0.02), least = (list) => list.reduce((a, t) => (t.mm < a.mm ? t : a));
  const thinnest = walls.length ? least(walls) : null, where = (t) => `near x ${t.at.map((v) => Math.round(v * 10) / 10).join(", y ").replace(/, y ([^,]+)$/, ", z $1")}`;
  if (under(walls, L.thinnest).length) fix.push(`A wall is only ${mm(thinnest.mm)} thick (${where(thinnest)}). The nozzle can't draw that; it may vanish.`);
  else if (under(walls, wall).length) (load ? fix : know).push(`The thinnest wall is ${mm(thinnest.mm)} (${where(thinnest)}). ${load ? `Parts that carry weight need ${mm(wall)} or more.` : `${mm(wall)} or more is sturdier.`}`);
  const lowFloor = under(floors, L.floor); if (lowFloor.length) know.push(`A flat area is only ${mm(least(lowFloor).mm)} thick, a few layers. ${mm(L.floor)} or more holds up better.`);
  if (m.overhang > 5) know.push(`${Math.round(m.overhang)} mm² of undersides are steeper than ${L.overhang}° (red in the picture). ${supported ? "Supports will hold them." : "Short gaps between two walls print fine; anything else needs supports, a slope, or turning the part over."}`);
  if (m.bed < L.bed_contact) know.push(`Only ${Math.round(m.bed)} mm² touches the plate. Turn a flat side down, or add a brim.`);
  const narrow = Math.min(...m.foot);
  if (narrow > 0 && z / narrow > L.tall) know.push(`Tall and narrow: ${mm(z)} high on a ${mm(narrow)} base. Lay it down or add a brim.${p.moving_bed && m.foot[1] < m.foot[0] ? " This printer's bed moves front to back, so turn the long side of the base that way (along Y)." : ""}`);
  return { ready: !fix.length, fix, know };
}
export function check(file, opts = {}) {
  const p = profile(opts.printer, opts.material), tris = readMesh(file), m = measure(tris, { overhang: p.limits.overhang });
  return { tris, m, p, ...judge(m, p, opts) };
}

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["json", "load", "supported", "no-picture"] }), file = a._[0]; if (!file) throw new Error("Name the file: node part-check.mjs part.stl");
  const r = check(file, a), { m } = r; let picture = null;
  if (!a["no-picture"]) { picture = path.resolve(file).replace(/\.\w+$/, "-look.png"); const c = a.cut && /^([xyz])=(-?[\d.]+)$/.exec(a.cut); if (a.cut && !c) throw new Error("Write the cut as --cut y=10.");
    fs.writeFileSync(picture, drawPart(r.tris, m, { cut: c && { axis: "xyz".indexOf(c[1]), at: +c[2] } })); }
  if (!r.ready) process.exitCode = 2;
  if (a.json) return void console.log(JSON.stringify({ ready: r.ready, fix: r.fix, know: r.know, size: m.size, volume_mm3: m.volume, triangles: m.triangles, pieces: m.shells, printer: r.p.name, picture }, null, 2));
  console.log(`${r.ready ? "✔ Ready to slice" : "✖ Fix this first"}: ${path.basename(file)} for the ${r.p.name}\n  ${m.size.map((v) => Math.round(v * 10) / 10).join(" × ")} mm, ${m.shells} piece${m.shells > 1 ? "s" : ""}, ${Math.round(m.volume / 100) / 10} cm³ if solid`);
  for (const f of r.fix) console.log(`  ✖ ${f}`); for (const k of r.know) console.log(`  • ${k}`);
  if (picture) console.log(`  Look at it: ${picture}`);
});
