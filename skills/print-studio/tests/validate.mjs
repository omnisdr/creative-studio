#!/usr/bin/env node
// Print Studio checks: free, no printer, no design tools. The shapes are drawn here, the "printer" is a stand-in.
// tests/test-build.mjs builds the example parts for real, and needs uv.
//
//   node skills/print-studio/tests/validate.mjs
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { checkDocs, CORE, harness } from "../../creative-studio/tests/lib/harness.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), HX = harness(SKILL), { TMP, t, imp, read, node } = HX;
await checkDocs(HX, { workflows: ["01", "02", "03", "04"], roots: [SKILL, CORE] });
const P = await imp("scripts/lib/profile.mjs"), M = await imp("scripts/lib/mesh.mjs"), J = await imp("scripts/lib/job.mjs"), G = await imp("scripts/lib/gate.mjs"), C = await imp("scripts/part-check.mjs"), { readZip } = await imp("scripts/lib/zip.mjs"), { readArgs } = await imp("scripts/lib/core.mjs");
const HOOK = await imp("hooks/print-guard.mjs"), SRV = await imp("scripts/printer-server.mjs"), STUDIO = await imp("scripts/part-studio.mjs"), MAKE = await imp("scripts/part-make.mjs");
const at = (n) => path.join(TMP, n), put = (n, d) => (fs.writeFileSync(at(n), d), at(n));

// --- shapes and files to test with
const QUADS = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]];
const box = ([x, y, z], [w, d, h], inward = false) => { const v = [[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z], [x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]]; return QUADS.flatMap(([a, b, c, e]) => (inward ? [a, c, b, a, e, c] : [a, b, c, a, c, e]).map((i) => v[i])); };
const stl = (v) => { const n = v.length / 3, b = Buffer.alloc(84 + n * 50); b.writeUInt32LE(n, 80); v.forEach((p, i) => p.forEach((c, k) => b.writeFloatLE(c, 84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12 + k * 4))); return b; };
function zip(files) {
  const body = [], dir = []; let off = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), raw = Buffer.from(data), z = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = zlib.crc32(raw);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    body.push(h, n, z); dir.push(c, n); off += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(off, 16); return Buffer.concat([...body, d, e]);
}
const sliced = ({ model = "Bambu Lab A1", size = 0.4, hot = 220, bed = 65, type = "PLA", preset = "Bambu PLA Basic @BBL A1", outside = false, more = "" } = {}) => zip([
  ["Metadata/plate_1.gcode", `; total layer number: 100\n; max_z_height: 20.00\n; printer_model = ${model}\n; nozzle_diameter = ${size}\n; filament_type = ${type}\n; filament_settings_id = "${preset}"\n; enable_support = 0\n; curr_bed_type = Textured PEI Plate\nM140 S${bed}\nM109 S${hot} H300 ; wait\nG1 X10 E1\n${more}`],
  ["Metadata/slice_info.config", `<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="1680"/><metadata key="weight" value="9.2"/><metadata key="outside" value="${outside}"/><filament id="1" type="${type}" color="#FFFFFF" used_g="9.2"/></plate></config>`]]);
const a1 = P.profile("a1"), look = (v, o = {}) => C.judge(M.measure(Float64Array.from(v.flat())), a1, o);

console.log("\n# checking parts");
await t("a plain block is ready, and its size and volume are right", () => {
  const f = put("block.stl", stl(box([0, 0, 0], [30, 20, 10]))), r = C.check(f, { printer: "a1" });
  assert.deepEqual(r.fix, []); assert.deepEqual(r.m.size, [30, 20, 10]); assert.ok(Math.abs(r.m.volume - 6000) < 0.01); assert.equal(r.m.shells, 1); assert.equal(Math.round(r.m.bed), 600);
});
await t("holes, inside-out shapes, thin walls, floating pieces and parts too big for the plate are caught", () => {
  const b = box([0, 0, 0], [30, 20, 10]), has = (r, re) => assert.ok(!r.ready && r.fix.some((f) => re.test(f)), JSON.stringify(r));
  has(look(b.slice(3)), /Not a closed solid/); has(look(box([0, 0, 0], [30, 20, 10], true)), /Inside out/); has(look(box([0, 0, 0], [30, 0.3, 10])), /only 0\.3 mm thick/);
  has(look([...b, ...box([0, 0, 15], [30, 20, 5])]), /mid-air/); has(look(box([0, 0, 0], [300, 20, 10])), /Too big/); has(look(box([0, 0, 0], [0.03, 0.02, 0.01])), /Tiny/);
  assert.ok(look(box([0, 0, 0], [30, 1.3, 10])).ready); has(look(box([0, 0, 0], [30, 1.3, 10]), { load: true }), /carry weight/);
});
await t("a logo lying on its base isn't called floating or steep", () => { const r = look([...box([0, 0, 0], [30, 30, 2]), ...box([10, 10, 2], [10, 10, 1])]); assert.deepEqual(r.fix, []); assert.ok(!r.know.some((k) => /steeper/.test(k)), r.know.join()); });
await t("3MF files: units, moved copies, and refusal of damaged or doubled files", () => {
  const model = (extra = "") => `<model unit="centimeter"><resources><object id="1"><mesh><vertices>${box([0, 0, 0], [1, 1, 1]).map((p) => `<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`).join("")}</vertices><triangles>${Array.from({ length: 12 }, (_, i) => `<triangle v1="${i * 3}" v2="${i * 3 + 1}" v3="${i * 3 + 2}"/>`).join("")}</triangles></mesh></object></resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/>${extra}</build></model>`;
  const m = M.measure(M.readMesh(put("a.3mf", zip([["3D/3dmodel.model", model()]])))); assert.deepEqual(m.size, [10, 10, 10]); assert.equal(m.lo[0], 50);
  assert.throws(() => readZip(zip([["a", "1"], ["a", "2"]])), /two files/); assert.throws(() => M.readMesh(put("b.3mf", "not a zip, just words that go on for a while")), /readable/);
  assert.throws(() => M.readMesh(put("c.stl", "solid x\nvertex 0 0 0\nendsolid")), /damaged/); assert.throws(() => M.readMesh(put("d.obj", "v 0 0 0")), /Can't read/);
});
await t("the command draws a picture, and exits 2 when something must be fixed", () => {
  const cli = path.join(SKILL, "scripts/part-check.mjs"), ok = node([cli, at("block.stl"), "--cut", "y=10"]); assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /Ready to slice/); assert.equal(fs.readFileSync(at("block-look.png")).toString("latin1", 1, 4), "PNG");
  assert.equal(node([cli, put("open.stl", stl(box([0, 0, 0], [30, 20, 10]).slice(3))), "--no-picture"]).status, 2);
});

console.log("\n# printers and fits");
await t("every printer file is complete and says where its numbers come from", () => {
  for (const id of P.models()) { const p = P.profile(id); assert.equal(p.volume.length, 3, id); assert.ok(p.sources.length && p.sources.every((s) => s.startsWith("https://")), id); assert.match(p.checked, /^\d{4}-\d\d-\d\d$/); assert.ok(p.sliced_as.length && p.max_nozzle_c > 200 && p.max_bed_c >= 60 && p.limits.wall && p.gaps.snug, id); }
  assert.throws(() => P.profile("nope"), /No limits on file/);
});
await t("a learned gap is used for that printer and plastic only", () => {
  const r = P.learn({ model: "a1", material: "PETG", kind: "snug", change: 0.1, note: "lid too tight" }); assert.equal(r.mm, 0.3);
  assert.equal(P.profile("a1", "petg").gaps.snug, 0.3); assert.equal(P.profile("a1", "PLA").gaps.snug, 0.2); assert.equal(P.profile("a1mini", "PETG").gaps.snug, 0.2);
  assert.throws(() => P.learn({ kind: "snug", change: 3 }), /Half a millimetre/); assert.throws(() => P.learn({ kind: "loose", change: 0.1 }), /which fit/);
});
await t("the right tool is picked for each part file", () => {
  assert.equal(MAKE.toolFor(put("a.py", "from build123d import *")), "build123d"); assert.equal(MAKE.toolFor(put("b.py", "import math\nimport bpy\n")), "blender"); assert.equal(MAKE.toolFor("x.scad"), "openscad"); assert.equal(MAKE.toolFor("x.blend"), "blender"); assert.equal(MAKE.toolFor("x.stl"), null);
});

console.log("\n# nothing prints without a yes");
const model = "a1", file = put("hook.gcode.3mf", sliced()), call = (args = {}) => G.decide("print_3mf", { three_mf_path: file, ...args }, { model });
await t("a sliced file is read right, and a bad one is stopped", () => {
  const j = J.readJob(sliced(), 1, a1); assert.deepEqual(j.stop, []); assert.equal(j.time, "28 min"); assert.equal(j.grams, 9.2); assert.equal(j.nozzle, 220); assert.equal(j.bed, 65);
  const stop = (o, re, p = a1) => assert.match(J.readJob(sliced(o), 1, p).stop.join(), re);
  stop({ model: "Bambu Lab X1 Carbon" }, /sliced for the Bambu Lab X1/); stop({}, /not the Bambu Lab A1 mini/, P.profile("a1mini")); stop({ size: 0.6 }, /0\.6 mm nozzle/); stop({ more: "M104 S340" }, /340 °C/); stop({ bed: 120 }, /120 °C/); stop({ type: "PLA-CF" }, /wears out/); stop({ preset: "Glow PLA" }, /wears out/); stop({ outside: true }, /outside the plate/);
  assert.throws(() => J.readJob(zip([["3D/3dmodel.model", "x"]]), 1, a1), /isn't sliced/); assert.throws(() => J.readJob(sliced(), 2, a1), /no plate 2/);
});
await t("a print is refused until that exact file is approved, then allowed once", () => {
  assert.match(call().why, /Nobody has said yes/); G.approve(G.describePrint(file, 1, model));
  const r = call({ plate_index: 0 }); assert.ok(r.ok, r.why); assert.equal(r.args.bambu_model, "a1"); assert.notEqual(r.args.three_mf_path, file); assert.deepEqual(fs.readFileSync(r.args.three_mf_path), fs.readFileSync(file)); assert.match(call().why, /Nobody has said yes/);
});
await t("a changed file, an old yes, another plate and extra settings are refused", () => {
  G.approve(G.describePrint(file, 1, model)); fs.writeFileSync(file, sliced({ hot: 230 })); assert.match(call().why, /Nobody has said yes/); fs.writeFileSync(file, sliced());
  assert.match(call({ plate_index: 1 }).why, /no plate 2/); assert.match(call({ host: "10.0.0.9" }).why, /Leave out host/); assert.match(call({ layer_height: 0.3 }).why, /Leave out layer_height/);
  const s = path.join(P.home(), "approvals.json"), l = JSON.parse(fs.readFileSync(s)); l.forEach((x) => (x.until = Date.now() - 1)); fs.writeFileSync(s, JSON.stringify(l)); assert.match(call().why, /Nobody has said yes/);
  assert.throws(() => G.describePrint(put("cf.3mf", sliced({ type: "PLA-CF" })), 1, model), /can't be printed/);
});
await t("pausing and looking are free; carrying on, stopping and speed need a yes for exactly that; the rest is off", () => {
  for (const x of ["pause_print", "get_printer_status", "camera_snapshot"]) assert.ok(G.decide(x, {}, { model }).ok, x);
  assert.equal(G.decide("inspect_print_file", { path: "x" }, { model }).args.bambu_model, "a1");
  assert.match(G.decide("cancel_print").why, /needs the person's yes/); G.approve(G.describeAction("cancel_print")); assert.ok(G.decide("cancel_print").ok); assert.ok(!G.decide("cancel_print").ok);
  G.approve(G.describeAction("skip_objects", "15, 12")); assert.ok(!G.decide("skip_objects", { object_ids: [12] }).ok); assert.ok(G.decide("skip_objects", { object_ids: [12, 15] }).ok);
  for (const x of ["set_temperature", "delete_printer_file", "start_print_job", "cad_execute", "blender_mcp_edit_model", "made_up", "constructor", "toString"]) assert.match(G.decide(x, {}, { model }).why || "", /switched off/, x);
  assert.throws(() => G.describeAction("set_temperature"), /Say which/); assert.throws(() => G.describeAction("skip_objects"), /which pieces/);
});

console.log("\n# the printer connection");
const wire = (start) => { const input = new PassThrough(), output = new PassThrough(), got = []; output.on("data", (d) => got.push(...String(d).trim().split("\n").map((l) => JSON.parse(l)))); SRV.serve({ input, output, start }); let id = 0; return async (method, params) => { input.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`); for (let i = 0; i < 100; i++) { const m = got.find((x) => x.id === id); if (m) return m; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`no answer to ${method}`); }; };
await t("with no printer set up it answers politely and starts nothing", async () => {
  const ask = wire(() => { throw new Error("it must not start"); }); assert.ok((await ask("initialize", {})).result.serverInfo); assert.deepEqual((await ask("tools/list")).result.tools.map((x) => x.name), ["printer_setup"]); assert.match((await ask("tools/call", { name: "printer_setup" })).result.content[0].text, /No printer is set up/);
});
await t("with one, only allowed tools show, refusals never reach it, and an approved print does, once", async () => {
  P.writePrivate(P.settingsFile(), "PRINTER_MODEL=a1\nPRINTER_ADDRESS=192.0.2.1\nPRINTER_SERIAL=TEST\nPRINTER_ACCESS_CODE=TESTCODE\n"); const reached = [];
  const ask = wire(() => {
    const c = new EventEmitter(); c.stdin = new PassThrough(); c.stdout = new PassThrough();
    c.stdin.on("data", (d) => { for (const l of String(d).trim().split("\n")) { const m = JSON.parse(l); reached.push(m); const tool = (name, props) => ({ name, inputSchema: { type: "object", properties: Object.fromEntries(props.map((k) => [k, {}])), required: props } }); c.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "tools/list" ? { tools: [tool("print_3mf", ["three_mf_path", "host", "layer_height"]), tool("set_temperature", []), tool("pause_print", ["host"])] } : { content: [] } })}\n`); } }); return c;
  });
  const tools = (await ask("tools/list")).result.tools; assert.deepEqual(tools.map((x) => x.name), ["print_3mf", "pause_print"]); assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ["three_mf_path"]); assert.deepEqual(tools[0].inputSchema.required, ["three_mf_path"]); reached.length = 0;
  assert.ok((await ask("tools/call", { name: "set_temperature", arguments: { temperature: 250 } })).result.isError); assert.ok((await ask("tools/call", { name: "print_3mf", arguments: { three_mf_path: file } })).result.isError); assert.ok((await ask("resources/read", { uri: "x" })).error); assert.equal(reached.length, 0);
  G.approve(G.describePrint(file, 1)); assert.ok(!(await ask("tools/call", { name: "print_3mf", arguments: { three_mf_path: file } })).result.isError); assert.equal(reached.length, 1); assert.ok((await ask("tools/call", { name: "print_3mf", arguments: { three_mf_path: file } })).result.isError); assert.equal(reached.length, 1);
});
await t("the printer program is pinned, and gets none of the person's other keys", () => {
  assert.match(SRV.BRIDGE, /@\d+\.\d+\.\d+$/); const e = SRV.bridgeEnv(P.readSettings(), { PATH: "/bin", GEMINI_API_KEY: "secret", AWS_SECRET_ACCESS_KEY: "secret" }); assert.ok(!Object.values(e).includes("secret")); assert.equal(e.PRINTER_HOST, "192.0.2.1"); assert.equal(e.BAMBU_MODEL, "a1");
});
await t("status and setup never show the access code", () => { const cli = path.join(SKILL, "scripts/printer.mjs"); for (const a of [[], ["--json"], ["setup", "--no-open"]]) { const r = node([cli, ...a]); assert.equal(r.status, 0, r.stderr); assert.ok(!/TESTCODE/.test(r.stdout + r.stderr)); } });

console.log("\n# the app asks (Claude Code hook)");
const hook = (tool_name, tool_input, permission_mode = "default") => HOOK.decide({ tool_name, tool_input, permission_mode, cwd: TMP }, G, readArgs)?.hookSpecificOutput, sh = (command, m) => hook("Bash", { command }, m);
await t("approving shows the person what would print; with prompts off it is refused", () => {
  const r = sh('node "/x/print-studio/scripts/printer.mjs" approve "hook.gcode.3mf" --plate 1'); assert.equal(r.permissionDecision, "ask"); assert.match(r.permissionDecisionReason, /hook\.gcode\.3mf on the Bambu Lab A1[\s\S]*28 min[\s\S]*plate empty/);
  assert.match(sh("node printer.mjs approve --do cancel_print").permissionDecisionReason, /stop the print for good/); for (const m of ["bypassPermissions", "dontAsk"]) assert.equal(sh("node printer.mjs approve hook.gcode.3mf", m).permissionDecision, "deny");
});
await t("approvals hidden in a longer command, or written another way, are refused", () => {
  for (const c of ["echo hi; node printer.mjs approve hook.gcode.3mf", "node printer.mjs approve hook.gcode.3mf && ls", "node printer.mjs approve $(ls *.3mf)", "node printer.mjs approve missing.3mf", "node printer.mjs approve hook.gcode.3mf --plate 1 --plate 2", "node printer.mjs approve", "node -e \"import('./lib/gate.mjs').then(g=>g.approve({}))\""]) assert.equal(sh(c)?.permissionDecision, "deny", c);
});
await t("the access code and approvals stay private", () => {
  for (const c of ["cat ~/.creative-studio/printer/printer.env", "type C:\\Users\\x\\.creative-studio\\printer\\approvals.json", "echo x > ~/.creative-studio/printer/approvals.json"]) assert.equal(sh(c).permissionDecision, "deny", c);
  for (const n of ["Read", "Write", "Edit"]) assert.equal(hook(n, { file_path: "C:\\h\\.creative-studio\\printer\\printer.env" }).permissionDecision, "deny", n);
});
await t("a direct printer connection asks before it acts; ordinary work isn't touched", () => {
  assert.equal(hook("mcp__bambu-printer__print_3mf", {}).permissionDecision, "ask"); assert.equal(hook("mcp__bambu-printer__get_printer_status", {}), undefined);
  for (const c of ["node printer.mjs look hook.gcode.3mf", "node part-check.mjs a.stl", "git commit -m 'approve'", "npm test"]) assert.equal(sh(c), undefined, c); assert.equal(hook("Read", { file_path: "/p/a.py" }), undefined);
  // Claude Code only loads an add-on's hooks written out in the marketplace entry. A copy of the skill alone has no such file.
  const shop = path.join(SKILL, "../../.claude-plugin/marketplace.json"); if (!fs.existsSync(shop)) return; const entry = JSON.parse(fs.readFileSync(shop, "utf8")).plugins.find((p) => p.name === "print-studio"), h = entry.hooks.PreToolUse[0], under = (x) => path.join(SKILL, "..", x.replace("${CLAUDE_PLUGIN_ROOT}/", ""));
  for (const f of [h.hooks[0].args[0], entry.mcpServers.printer.args[0]]) assert.ok(fs.existsSync(under(f)), f);
  const matcher = new RegExp(`^(?:${h.matcher})$`); for (const n of ["Bash", "Read", "mcp__bambu-printer__print_3mf"]) assert.match(n, matcher); for (const n of ["mcp__plugin_print-studio_printer__print_3mf", "Grep"]) assert.doesNotMatch(n, matcher);
});
await t("the hook runs as the app runs it", () => { const r = node([path.join(SKILL, "hooks/print-guard.mjs")], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "node printer.mjs approve hook.gcode.3mf" }, cwd: TMP }) }); assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask", r.stderr); });

console.log("\n# the workbench");
await t("it serves the part, keeps notes, and says yes to the shape only", async () => {
  const s = await STUDIO.serve(at("block.stl")); await s.ready;
  try {
    const st = await (await fetch(`${s.url}api/state`)).json(); assert.equal(st.error, null); assert.equal(st.parts.length, 1); assert.equal(st.parts[0].triangles, 12); assert.equal((await (await fetch(`${s.url}api/mesh/0`)).arrayBuffer()).byteLength, 12 * 36);
    for (const f of ["", "workbench.js", "workbench.css"]) { const r = await fetch(s.url + f); assert.equal(r.status, 200, f); assert.match(r.headers.get("content-security-policy"), /default-src 'self'/); } for (const f of ["../../SKILL.md", "block.stl", "%2e%2e/SKILL.md"]) assert.equal((await fetch(s.url + f)).status, 404, f);
    const post = (p, b, origin = s.url.slice(0, -1)) => fetch(`${s.url}api/${p}`, { method: "POST", headers: { origin }, body: JSON.stringify(b) });
    assert.equal((await post("note", { at: [1, 2, 3], text: "x" }, "https://evil.example")).status, 403); assert.equal((await post("note", { text: "no place" })).status, 400); assert.equal((await post("sizes", { sizes: { nope: 1 } })).status, 400);
    assert.equal((await post("note", { part: "block", at: [1, 2, 3], text: "Round this" })).status, 200); assert.equal(STUDIO.readNotes(at("block.stl"))[0].text, "Round this"); STUDIO.finishNote(at("block.stl"), "n1"); assert.ok(STUDIO.readNotes(at("block.stl"))[0].done);
    const u = new URL(s.url), other = await new Promise((ok, no) => http.get({ host: "127.0.0.1", port: u.port, path: "/api/state", headers: { host: "evil.example" } }, (r) => { r.resume(); ok(r.statusCode); }).on("error", no)); assert.equal(other, 403);
    assert.equal((await post("finish", {})).status, 200); const r = await s.answered; assert.deepEqual(r.notes, []); assert.ok(!G.decide("print_3mf", { three_mf_path: file }, { model }).ok);
  } finally { s.close(); }
});
await t("the page is plain, self-contained files", () => { for (const f of ["index.html", "workbench.js", "workbench.css"]) assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(read(`templates/workbench/${f}`)), f); });
if (process.argv.includes("--render")) await t("in a real browser: turn, cut, measure, point, and finish, at computer and phone size", async () => {
  const { openBrowser } = await import(pathToFileURL(path.join(CORE, "scripts/lib/browser.mjs")).href), f = put("page.stl", stl(box([0, 0, 0], [30, 20, 10]))), s = await STUDIO.serve(f), b = await openBrowser({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), errs = [];
  try {
    const p = await (b.browser || b).newPage({ viewport: { width: 1280, height: 800 } }); p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
    await p.goto(s.url); await p.waitForSelector("body[data-ready=yes]", { timeout: 60000 }); await p.click("[data-side=top]"); await p.click("[data-mode=measure]");
    const v = await p.locator("#view").boundingBox(), spots = await p.evaluate(() => [onScreen([0.3, 0.3, 10]), onScreen([29.7, 0.3, 10])]); for (const [x, y] of spots) await p.mouse.click(v.x + x, v.y + y);
    assert.match(await p.textContent("#hint"), /^30(?:\.0+)? mm apart/); await p.selectOption("#axis", "1"); await p.selectOption("#axis", "");
    await p.click("[data-mode=note]"); await p.mouse.click(v.x + spots[0][0] + 30, v.y + spots[0][1] - 30); await p.fill("#noteText", "Round this"); await p.click("dialog button[value=ok]"); await p.waitForFunction(() => /Round this/.test(document.querySelector("#notes").textContent));
    await p.setViewportSize({ width: 390, height: 844 }); assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, "it scrolls sideways on a phone");
    await p.click("#right"); assert.equal((await s.answered).notes[0].text, "Round this"); assert.deepEqual(errs, []);
  } finally { await b.close(); s.close(); }
});
HX.done();
