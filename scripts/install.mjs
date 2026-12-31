#!/usr/bin/env node
// Installer for Creative Studio skills + Nano Banana 3 MCP server.
// Targets Claude Code, Google Antigravity, Google Gemini CLI, and other Agent-Skills IDEs.
//
//   node scripts/install.mjs [--agent claude|antigravity|gemini|ide|all] [--scope project|global] [--target <dir>] [--with-mcp] [--with-pitch] [--with-print] [--dry-run]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_NAMES = ["creative-studio", "nano-banana-3", "nano-banana-diagrams"];   // the add-ons come only with --with-pitch and --with-print

function parseArgs(argv) {
  const get = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  const has = (n) => argv.includes(`--${n}`);
  return {
    agent: get("agent", "all"),
    scope: get("scope", "project"),
    target: path.resolve(get("target", process.cwd())),
    withMcp: has("with-mcp"),
    withPitch: has("with-pitch"),
    withPrint: has("with-print"),
    dryRun: has("dry-run"),
    help: has("help") || argv.includes("-h"),
  };
}

function selectedAgents(agentArg) {
  const keys = agentArg === "all"
    ? ["claude", "antigravity", "gemini", "ide"]
    : agentArg.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const k of keys) {
    if (!["claude", "antigravity", "gemini", "ide"].includes(k)) {
      throw new Error(`Unknown --agent "${k}". Supported: claude, antigravity, gemini, ide, or all.`);
    }
  }
  return [...new Set(keys)];
}

function skillDestDirs(agents, { scope, target }) {
  const home = os.homedir();
  const map = {
    claude: scope === "global" ? path.join(home, ".claude", "skills") : path.join(target, ".claude", "skills"),
    antigravity: scope === "global" ? path.join(home, ".gemini", "config", "skills") : path.join(target, ".agents", "skills"),
    gemini: scope === "global" ? path.join(home, ".gemini", "skills") : path.join(target, ".gemini", "skills"),
    ide: scope === "global" ? path.join(home, ".agents", "skills") : path.join(target, ".agents", "skills"),
  };
  const seen = new Set();
  const out = [];
  for (const a of agents) {
    const dir = map[a];
    if (!seen.has(dir)) { seen.add(dir); out.push({ agent: a, dir }); }
  }
  return out;
}

function copyDir(src, dst) {
  // Preserve any local *.local.md overlay files (e.g. references/design-layer.local.md) across syncs.
  const preserved = [];
  if (fs.existsSync(dst)) {
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".local.md")) preserved.push({ rel: path.relative(dst, p), buf: fs.readFileSync(p) });
      }
    };
    walk(dst);
    fs.rmSync(dst, { recursive: true, force: true });
  }
  fs.cpSync(src, dst, { recursive: true });
  for (const item of preserved) {
    const out = path.join(dst, item.rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, item.buf);
  }
}

function upsertJsonMcp(filePath, serverEntry, dryRun, name = "nano-banana") {
  let cfg = {};
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (raw) cfg = JSON.parse(raw);
  }
  cfg.mcpServers = cfg.mcpServers || {};
  // Keep what people set here themselves, above all a key.
  const env = { ...cfg.mcpServers[name]?.env, ...serverEntry.env };
  cfg.mcpServers[name] = { ...serverEntry, ...(Object.keys(env).length || serverEntry.env ? { env } : {}) };
  console.log(`→ Registering ${name} MCP in ${filePath}${dryRun ? " (dry-run)" : ""}`);
  if (!dryRun) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2) + "\n");
  }
}

function wireMcp(agents, opts) {
  const home = os.homedir();
  // One packed file with everything inside, so there is nothing to "npm install".
  const entry = path.join(REPO, "skills", "creative-studio", "mcp", "server.mjs");
  if (!fs.existsSync(entry)) throw new Error(`Missing ${entry}`);

  // Gemini CLI hides env vars named like *KEY* from MCP servers, so a team keys file path is passed explicitly.
  const keysFile = process.env.CREATIVE_STUDIO_KEYS || path.join(home, ".creative-studio", "keys.env");
  // Apps launched from the Dock (Antigravity) do not see nvm on PATH, so team setups pin node by absolute path.
  const nodeCmd = process.env.CREATIVE_STUDIO_ABS_NODE ? process.execPath : "node";
  const stdioEntry = fs.existsSync(keysFile)
    ? { command: nodeCmd, args: [entry], env: { CREATIVE_STUDIO_KEYS: keysFile } }
    : { command: nodeCmd, args: [entry] };

  const add = (file, one) => {
    upsertJsonMcp(file, one, opts.dryRun);
    // Print Studio reads the printer's details from its own private file, so nothing about the printer goes in here.
    if (opts.withPrint) upsertJsonMcp(file, { command: one.command, args: [path.join(REPO, "skills", "print-studio", "scripts", "printer-server.mjs")] }, opts.dryRun, "printer");
  };

  if (opts.scope === "project") {
    if (agents.includes("claude") || agents.includes("ide")) {
      add(path.join(opts.target, ".mcp.json"), stdioEntry);
    }
    if (agents.includes("antigravity")) {
      add(path.join(home, ".gemini", "config", "mcp_config.json"), stdioEntry);
    }
    if (agents.includes("gemini")) {
      add(path.join(opts.target, ".gemini", "settings.json"), stdioEntry);
    }
  } else {
    if (agents.includes("claude")) {
      add(path.join(home, ".claude.json"), { type: "stdio", command: "node", args: [entry], env: {} });
    }
    if (agents.includes("antigravity")) {
      add(path.join(home, ".gemini", "config", "mcp_config.json"), stdioEntry);
    }
    if (agents.includes("gemini")) {
      add(path.join(home, ".gemini", "settings.json"), stdioEntry);
    }
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log([
      "Creative Studio Installer (Claude Code · Google Antigravity · Gemini CLI · Other IDEs)",
      "",
      "Usage:",
      "  node scripts/install.mjs [options]",
      "",
      "Options:",
      "  --agent <list>     claude | antigravity | gemini | ide | all (default: all)",
      "  --scope <scope>    project | global (default: project)",
      "  --target <dir>     Project directory when --scope project (default: cwd)",
      "  --with-mcp         Connect the image, voice, music and video tools",
      "  --with-pitch       Also add Pitch Studio, for agencies that sell websites",
      "  --with-print       Also add Print Studio, for 3D printing",
      "  --dry-run          Print what would be written without modifying disk",
    ].join("\n"));
    return;
  }

  const agents = selectedAgents(opts.agent);
  for (const f of ["SKILL.md", "scripts/doctor.mjs", "mcp/server.mjs"]) if (!fs.existsSync(path.join(REPO, "skills/creative-studio", f))) throw new Error(`This copy is incomplete: skills/creative-studio/${f} is missing. Download it again.`);

  for (const { agent, dir } of skillDestDirs(agents, opts)) {
    for (const name of [...SKILL_NAMES, ...(opts.withPitch ? ["pitch-studio"] : []), ...(opts.withPrint ? ["print-studio"] : [])]) {
      const src = path.join(REPO, "skills", name);
      const dst = path.join(dir, name);
      if (path.resolve(src) === path.resolve(dst)) continue;
      console.log(`→ [${agent}] ${name} → ${dst}${opts.dryRun ? " (dry-run)" : ""}`);
      if (!opts.dryRun) {
        fs.mkdirSync(dir, { recursive: true });
        copyDir(src, dst);
      }
    }
  }

  if (opts.withMcp) wireMcp(agents, opts);

  if (!opts.dryRun) {
    console.log("\n→ Running creative-studio doctor...");
    spawnSync(process.execPath, [path.join(REPO, "skills", "creative-studio", "scripts", "doctor.mjs")], {
      cwd: opts.target,
      stdio: "inherit",
    });
  }
  console.log("\nDone.");
}

try { main(); }
catch (e) { console.error("✖", e.message); process.exit(1); }
