#!/usr/bin/env node
// Builds every example part for real, then checks each piece for the printer. Free, but needs uv: it fetches the design engines
// the first time (a few hundred MB each).
//
//   node skills/print-studio/tests/test-build.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { harness } from "../../creative-studio/tests/lib/harness.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), HX = harness(SKILL, { label: "example parts" }), { TMP, t, imp } = HX;
const { check } = await imp("scripts/part-check.mjs"), { findUv } = await imp("scripts/part-make.mjs"), dir = path.join(SKILL, "templates/parts");
if (!findUv()) { HX.skip("building the example parts", "needs uv"); HX.done(); }
const svg = path.join(TMP, "logo.svg"); fs.writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M5 5H35V15H15V35H5Z"/><path d="M22 22H35V35H22Z"/></svg>`);
const build = (f, ...more) => new Promise((ok) => {
  const out = path.join(TMP, `${path.basename(f)}${more.length}`), c = spawn(process.execPath, [path.join(SKILL, "scripts/part-make.mjs"), path.join(dir, f), "--out", out, "--json", ...more]); let o = "", e = "";
  c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (e += d)); c.on("close", (code) => ok({ code, e, out, r: code ? null : JSON.parse(o) }));
});
const sound = (x) => { assert.equal(x.code, 0, x.e); for (const p of x.r.parts) { const c = check(p.stl, { printer: "a1mini" }); assert.deepEqual(c.fix, [], `${p.name}: ${c.fix.join()}`); } return x; };
const parts = fs.readdirSync(dir).filter((f) => f.endsWith(".py")), extra = (f) => (f === "logo-tag.py" ? ["--set", `logo=${svg}`] : []);
// The first one fetches the engine; the rest then share it, side by side.
const [first, ...rest] = parts.filter((f) => f !== "smooth-creature.py"), done = { [first]: await build(first, ...extra(first)) };
const wide = build("box-with-lid.py", "--set", "inside_x=80", "--material", "PETG"), all = await Promise.all([...rest, "smooth-creature.py"].map(async (f) => [f, await build(f, ...extra(f))])); for (const [f, r] of all) done[f] = r;
for (const f of parts) await t(`${f} builds into solid parts that fit the smallest printer`, () => void sound(done[f]));
await t("changing one size changes the part, and leaves the rest", async () => { const a = sound(done["box-with-lid.py"]).r.parts[0].size, b = sound(await wide).r.parts[0].size; assert.ok(Math.abs(b[0] - a[0] - 20) < 0.01, `${a} → ${b}`); assert.equal(a[2], b[2]); });
await t("CAD parts come with a STEP file, several pieces with a 3MF, and Blender parts with a .blend", () => { const has = (f, e) => fs.readdirSync(done[f].out).some((n) => n.endsWith(e)); assert.ok(has("wall-hook.py", ".step") && has("box-with-lid.py", ".3mf") && has("smooth-creature.py", ".blend")); });
HX.done();
