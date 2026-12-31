#!/usr/bin/env node
// The printer connection. It starts bambu-printer-mcp (a separate program by D. Montgomery, GPL-2.0, fetched from npm, not part of
// this project) and stands in front of it: every call goes through lib/gate.mjs first, in every app.
// Your printer's address and code stay in the studio's private folder and never appear in a project file or the chat.
//
//   { "mcpServers": { "printer": { "command": "node", "args": ["<skill>/scripts/printer-server.mjs"] } } }
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { isMain } from "./lib/core.mjs";
import { allowed, decide, FIXED, PRINT_ARGS } from "./lib/gate.mjs";
import { home, readSettings } from "./lib/profile.mjs";

export const BRIDGE = "bambu-printer-mcp@1.1.150";
const PASS = ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "ComSpec", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "TEMP", "TMP", "TMPDIR", "LANG", "DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "npm_config_cache"];
/** Only what the printer program needs: none of the person's other keys. */
export function bridgeEnv(s, env = process.env) {
  const work = path.join(home(), "work"); fs.mkdirSync(work, { recursive: true });
  return { ...Object.fromEntries(PASS.filter((k) => env[k] !== undefined).map((k) => [k, env[k]])), MCP_TRANSPORT: "stdio", TEMP_DIR: work, BAMBU_TEMPLATE_DIR: path.join(home(), "templates"),
    PRINTER_HOST: s.PRINTER_ADDRESS || "127.0.0.1", BAMBU_SERIAL: s.PRINTER_SERIAL || "", BAMBU_TOKEN: s.PRINTER_ACCESS_CODE || "", BAMBU_MODEL: s.PRINTER_MODEL, SLICER_TYPE: s.SLICER || "orcaslicer", ...(s.SLICER_PATH ? { SLICER_PATH: s.SLICER_PATH } : {}), BED_TYPE: s.PRINTER_PLATE || "textured_plate", BAMBU_NOZZLE_TYPE: s.PRINTER_NOZZLE || "stainless_steel" };
}
const trim = (t) => {
  if (!allowed(t.name)) return null; const s = t.inputSchema || {}, props = Object.fromEntries(Object.entries(s.properties || {}).filter(([k]) => !FIXED.has(k) && (t.name !== "print_3mf" || PRINT_ARGS.has(k))));
  return { ...t, ...(t.name === "print_3mf" ? { description: "Start one print of a sliced file the person has said yes to with printer.mjs approve. Refused otherwise." } : {}), inputSchema: { ...s, properties: props, ...(s.required ? { required: s.required.filter((k) => k in props) } : {}) } };
};

export function serve({ input = process.stdin, output = process.stdout, start } = {}) {
  const s = readSettings(), say = (m) => output.write(`${JSON.stringify(m)}\n`), lists = new Set();
  if (!s.PRINTER_MODEL) return noPrinter(input, say);
  const child = start ? start(s) : spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["-y", BRIDGE], { env: bridgeEnv(s), stdio: ["pipe", "pipe", "inherit"], shell: process.platform === "win32", windowsHide: true });
  readline.createInterface({ input }).on("line", (l) => {
    if (!l.trim()) return; let m; try { m = JSON.parse(l); } catch { return; } if (!m || typeof m !== "object" || Array.isArray(m)) return;
    if (m.method === "tools/list") lists.add(m.id);
    if (m.method === "resources/read" || m.method === "resources/subscribe") return void say({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Use the printer tools instead." } });
    if (m.method === "tools/call") {
      let r; try { r = decide(m.params?.name, m.params?.arguments, { model: s.PRINTER_MODEL }); } catch (e) { r = { ok: false, why: e.message }; }
      if (!r.ok) return void say({ jsonrpc: "2.0", id: m.id, result: { isError: true, content: [{ type: "text", text: r.why }] } });
      m = { ...m, params: { ...m.params, arguments: r.args } };
    }
    child.stdin.write(`${JSON.stringify(m)}\n`);
  }).on("close", () => child.stdin.end());
  readline.createInterface({ input: child.stdout }).on("line", (l) => {
    let m; try { m = JSON.parse(l); } catch { return; }
    if (lists.delete(m.id) && m.result?.tools) m.result.tools = m.result.tools.map(trim).filter(Boolean);
    say(m);
  });
  child.stdin.on("error", () => {}); child.on("error", (e) => { console.error(`The printer connection couldn't start: ${e.message}`); process.exitCode = 1; });
  child.on("exit", (c) => { if (!start) process.exit(c ?? 0); }); return child;
}
/** Nothing set up yet: answer politely and fetch nothing. */
function noPrinter(input, say) {
  const text = "No printer is set up yet. Follow workflows/01-setup.md in the print-studio skill: node scripts/printer.mjs setup. Designing and checking parts works without one.";
  readline.createInterface({ input }).on("line", (l) => {
    let m; try { m = JSON.parse(l); } catch { return; } if (m?.id === undefined) return; const ok = (result) => say({ jsonrpc: "2.0", id: m.id, result });
    if (m.method === "initialize") ok({ protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "print-studio", version: "1" } });
    else if (m.method === "tools/list") ok({ tools: [{ name: "printer_setup", description: "Says how to connect a 3D printer to Print Studio.", inputSchema: { type: "object", properties: {} } }] });
    else if (m.method === "tools/call") ok({ content: [{ type: "text", text }] }); else if (m.method === "ping") ok({}); else say({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Not available" } });
  });
}
if (isMain(import.meta.url)) serve();
