#!/usr/bin/env node
// Requester side of the omni-demo deploy gate: localhost first, a signed approval before anything goes live.
//   local   --site <dir> [--port 4173]                 gates, then serves the site on localhost (no spend)
//   package --site <dir> [--budget 1] [--requester <name>]
//                                                       gates, then writes <slug>-<hash8>.omnidemo.tgz next to the site:
//                                                       the whole site plus its deploy-request.json, for the reviewer
//   review  --package <file.tgz> [--into <dir>] [--slot <worker>@<host>] [--port 4173] [--force] [--no-serve]
//                                                       --slot moves the demo onto a fixed registered Worker and host
//                                                       (one deploy slot per builder) and sets BUDGET_USD to the request
//                                                       reviewer side: unpacks, checks the files match the request's
//                                                       hash, runs the gates and serves it on localhost
//   request --site <dir> [--budget 1] [--requester <name>]
//                                                       gates, then writes <site>/deploy-request.json for the approver
//   deploy  --site <dir> --approval <approval.json> --pubkey <approver.pub.pem> [--dry-run]
//                                                       verifies the signature against this exact build, then
//                                                       runs `wrangler deploy --var BUDGET_USD:<approved budget>`
// Cloudflare credentials come from the environment, or from the dotenv file named by CREATIVE_STUDIO_KEYS.
// They go to wrangler's process only and are never printed. Any edit to the site after approval voids it.
import "./lib/help.mjs";
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdtempSync, rmSync, cpSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, resolve, basename } from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildHash, checkApproval, MAX_BUDGET_USD } from "./lib/omni-approval.mjs";
import { CORE } from "./lib/core.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);
const arg = (n, d) => { const i = rest.indexOf("--" + n); return i >= 0 ? rest[i + 1] : d; };
const has = (n) => rest.includes("--" + n);
const die = (m, c = 2) => { console.error(m); process.exit(c); };

if (cmd === "review") await review(); // never returns: serves until Ctrl+C
const site = resolve(arg("site") || die("needs --site <creative/<slug>/site>"));
const tomlPath = join(site, "wrangler.toml");
if (!existsSync(tomlPath)) die(`no wrangler.toml in ${site}; scaffold first`);
const toml = readFileSync(tomlPath, "utf8");
const pick = (re) => (toml.match(re) || [])[1];
const worker = pick(/^name\s*=\s*"([^"]+)"/m), host = pick(/pattern\s*=\s*"([^"]+)"/);
const slug = basename(resolve(site, ".."));

function gates({ strict = true } = {}) {
  const left = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n);
    if (statSync(p).isDirectory()) { if (!["node_modules", ".wrangler", "qa"].includes(n)) walk(p); }
    else if (/\.(html|js|css|toml|json|txt)$/.test(n) && /\{\{[a-zA-Z]+\}\}/.test(readFileSync(p, "utf8"))) left.push(p); } };
  walk(site);
  if (left.length) die("unfilled {{tokens}} in:\n  " + left.join("\n  ") + "\nre-run the scaffold", 3);
  if (!worker || !host) die("wrangler.toml has no worker name or custom-domain route", 3);
  const lint = spawnSync(process.execPath, [join(CORE, "scripts/craft-lint.mjs"), join(site, "public", "index.html")], { stdio: "inherit" });
  if (lint.status !== 0) {
    if (strict) die("craft-lint found errors; fix them before asking for a deploy", 3);
    console.log("craft-lint found errors above; previewing anyway (they must be fixed before packaging)");
  } else console.log(`gates passed: ${worker} → ${host}`);
}

// Builder and reviewer names from ~/.creative-studio/team.json (written by setup-mac.sh); empty when absent.
function team() {
  try { return JSON.parse(readFileSync(join(homedir(), ".creative-studio", "team.json"), "utf8")); } catch { return {}; }
}

function loadKeys() {
  const env = { ...process.env };
  const f = process.env.CREATIVE_STUDIO_KEYS || join(homedir(), ".creative-studio", "keys.env");
  if (f && existsSync(f)) for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

if (cmd === "local") {
  gates({ strict: false });
  const port = arg("port", "4173");
  console.log(`localhost only: nothing is deployed and nothing is billed. Ctrl+C to stop.`);
  spawn(process.execPath, [join(site, "serve-check.mjs"), port], { stdio: "inherit" });
  if (process.platform === "darwin" && !has("no-open")) setTimeout(() => spawn("open", [`http://localhost:${port}`]), 800);
} else if (cmd === "request" || cmd === "package") {
  gates();
  const budgetUsd = Number(arg("budget", 1));
  if (!(budgetUsd > 0) || budgetUsd > MAX_BUDGET_USD) die(`--budget must be above 0 and at most $${MAX_BUDGET_USD}`);
  const req = { slug, worker, host, hash: buildHash(site), budgetUsd, requester: arg("requester", team().builder || ""), requestedAt: new Date().toISOString() };
  const out = join(site, "deploy-request.json");
  writeFileSync(out, JSON.stringify(req, null, 2) + "\n");
  if (cmd === "package") {
    const tgz = join(site, "..", `${slug}-${req.hash.slice(0, 8)}.omnidemo.tgz`);
    const r = spawnSync("tar", ["-czf", basename(tgz), "--exclude=node_modules", "--exclude=.wrangler", "--exclude=qa", "--exclude=approval.json", basename(site)], { cwd: join(site, ".."), stdio: "inherit" }); // relative paths: GNU tar reads "C:" as a host
    if (r.status !== 0) die("tar failed; is tar on PATH?", 1);
    const who = team().reviewer || "your reviewer";
    console.log(`packaged ${tgz}\nsend that one file to ${who}; do not edit the site while you wait`);
    if (process.platform === "darwin" && !has("no-reveal")) spawnSync("open", ["-R", tgz]); // show it selected in Finder
  } else console.log(`wrote ${out}\nsend that file to your approver; do not edit the site while you wait (any change voids the approval)`);
} else if (cmd === "deploy") {
  const approval = JSON.parse(readFileSync(resolve(arg("approval") || die("deploy needs --approval <approval.json>")), "utf8"));
  const pub = readFileSync(resolve(arg("pubkey") || process.env.OMNI_DEMO_APPROVER_PUBKEY || die("deploy needs --pubkey <approver.pub.pem>")), "utf8");
  gates();
  const why = checkApproval(approval, pub, { slug, worker, host, hash: buildHash(site) });
  if (why) die(`not deploying: ${why}. Ask for a fresh approval with: omni-demo-deploy.mjs request --site ${site}`, 4);
  console.log(`approval ok: ${slug} → ${host}, budget $${approval.budgetUsd}, expires ${approval.expires}`);
  const args = ["wrangler", "deploy", "--var", `BUDGET_USD:${approval.budgetUsd}`];
  if (has("dry-run")) { console.log("dry run: would run npx " + args.join(" ") + " in " + site); process.exit(0); }
  const env = loadKeys();
  for (const k of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) if (!env[k]) die(`missing ${k}; set it or point CREATIVE_STUDIO_KEYS at your keys file`);
  const r = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", args, { cwd: site, env, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) die("wrangler deploy failed", r.status || 1);
  console.log(`deployed. Voice keys: node ${join(site, "scripts", "put-claude-secret.mjs")} (same keys file). DNS stays a human step.`);
} else {
  die("usage: omni-demo-deploy.mjs local|package|review|request|deploy --site <dir> (see the header of this file)");
}

// Reviewer side of a package: unpack to a fresh temp dir, prove the files are exactly what was requested,
// copy into the reviewer's tree, run the gates and serve it locally. Nothing is deployed here.
async function review() {
  const pkg = resolve(arg("package") || die("review needs --package <file.omnidemo.tgz>"));
  const tmp = mkdtempSync(join(tmpdir(), "omnidemo-"));
  cpSync(pkg, join(tmp, "pkg.tgz"));
  const x = spawnSync("tar", ["-xzf", "pkg.tgz"], { cwd: tmp, stdio: "inherit" });
  rmSync(join(tmp, "pkg.tgz"));
  if (x.status !== 0) die("could not unpack " + pkg, 1);
  const top = readdirSync(tmp);
  if (top.length !== 1) die("package should hold exactly one site folder", 4);
  const src = join(tmp, top[0]);
  const reqPath = join(src, "deploy-request.json");
  if (!existsSync(reqPath)) die("package has no deploy-request.json; ask for it to be made with omni-demo-deploy.mjs package", 4);
  const req = JSON.parse(readFileSync(reqPath, "utf8"));
  const hash = buildHash(src);
  if (hash !== req.hash) die(`files do not match the request (hash ${hash.slice(0, 8)} vs ${String(req.hash).slice(0, 8)}); ask for a fresh package`, 4);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(req.slug || "")) die("request has a bad slug", 4);
  const into = resolve(arg("into") || join(process.cwd(), "creative", req.slug, "site"));
  if (existsSync(into) && !has("force")) die(`${into} already exists; pass --force to replace it`, 2);
  if (existsSync(into)) rmSync(into, { recursive: true, force: true });
  cpSync(src, into, { recursive: true });
  rmSync(tmp, { recursive: true, force: true });
  const slot = arg("slot");
  if (slot) {
    const [w, h] = slot.split("@");
    if (!/^[a-z0-9-]+$/.test(w || "") || !/^[a-z0-9.-]+\.[a-z]+$/.test(h || "")) die("--slot must look like worker-name@host.example.com", 2);
    const swap = (f) => { const p = join(into, f); if (existsSync(p)) writeFileSync(p, readFileSync(p, "utf8").split(req.host).join(h)); };
    for (const f of ["public/index.html", "public/business.js", "public/robots.txt", "src/business.js", "README.md"]) swap(f);
    const t = join(into, "wrangler.toml");
    writeFileSync(t, readFileSync(t, "utf8").split(req.host).join(h).replace(/^name\s*=\s*"[^"]+"/m, `name = "${w}"`)
      .replace(/^BUDGET_USD\s*=\s*"[^"]*"/m, `BUDGET_USD = "${req.budgetUsd}"`));
    console.log(`slot: worker ${req.worker} → ${w}, host ${req.host} → ${h}, BUDGET_USD = ${req.budgetUsd}`);
  }
  console.log(`package ok:`);
  console.log(`  ${req.slug}, budget asked $${req.budgetUsd}, from ${req.requester || "unnamed"} at ${req.requestedAt}`);
  console.log(`unpacked to ${into}\nif it looks right: ${slot ? "deploy the slot through your deploy lane" : "sign deploy-request.json there with omni-demo-approve.mjs, then run deploy with our keys"}`);
  const lint = spawnSync(process.execPath, [join(CORE, "scripts/craft-lint.mjs"), join(into, "public", "index.html")], { stdio: "inherit" });
  if (lint.status !== 0) die("craft-lint found errors in the package", 3);
  if (has("no-serve")) process.exit(0);
  console.log("localhost only: nothing is deployed and nothing is billed. Ctrl+C to stop.");
  spawn(process.execPath, [join(into, "serve-check.mjs"), arg("port", "4173")], { stdio: "inherit" });
  await new Promise(() => {});
}
