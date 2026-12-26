#!/usr/bin/env node
// Rebuilds templates/omni-hub/src/vendor/mcp-oauth.js: the demo hub's OAuth 2.1 server (Gemini's "custom app" sign-in)
// and MCP server, bundled once so the hub deploys with no npm install. All MIT; licences in LICENSE-mcp-oauth.txt.
//
//   node scripts/lib/vendor-mcp-oauth.mjs            installs the pinned versions in a temp folder, bundles, writes both files
//
// Pinned (checked current on 2026-12-15): @cloudflare/workers-oauth-provider 1.4.2, @modelcontextprotocol/sdk 1.32.2,
// @cfworker/json-schema 4.1.8, esbuild 0.28.2. The SDK's default Ajv validator compiles schemas with new Function, which
// Workers block, so it is stubbed out here and the hub passes CfWorkerJsonSchemaValidator instead. cloudflare:workers is
// stubbed too (see the plugin), so the bundle has no imports at all.
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKGS = { "@cloudflare/workers-oauth-provider": "1.4.2", "@modelcontextprotocol/sdk": "1.32.2", "@cfworker/json-schema": "4.1.8", esbuild: "0.28.2" };
const OUT = join(dirname(fileURLToPath(import.meta.url)), "../../templates/omni-hub/src/vendor");
const dir = mkdtempSync(join(tmpdir(), "hub-vendor-"));
writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "hub-vendor", private: true, type: "module" }));
execSync(`npm i --no-audit --no-fund ${Object.entries(PKGS).map(([p, v]) => `${p}@${v}`).join(" ")}`, { cwd: dir, stdio: "inherit" });
writeFileSync(join(dir, "entry.js"), `export { OAuthProvider, AuthorizationError } from "@cloudflare/workers-oauth-provider";
export { Server } from "@modelcontextprotocol/sdk/server/index.js";
export { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
export { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker-provider.js";
export { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
`);
const { build } = await import(join(dir, "node_modules/esbuild/lib/main.js").replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:"));
const noAjv = { name: "no-ajv", setup(b) {
  b.onResolve({ filter: /ajv-provider\.js$/ }, () => ({ path: "ajv-stub", namespace: "stub" }));
  b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cf-stub", namespace: "stub" }));
  b.onLoad({ filter: /^ajv-stub$/, namespace: "stub" }, () => ({ contents: "export class AjvJsonSchemaValidator { getValidator() { throw new Error('use CfWorkerJsonSchemaValidator'); } }", loader: "js" }));
  // The provider imports WorkerEntrypoint only to recognise class-style handlers; the hub passes plain objects, so a
  // stand-in class keeps the bundle loadable in Node (the hub's tests) as well as on Workers.
  b.onLoad({ filter: /^cf-stub$/, namespace: "stub" }, () => ({ contents: "export class WorkerEntrypoint {}", loader: "js" }));
} };
await build({
  entryPoints: [join(dir, "entry.js")], absWorkingDir: dir, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"],
  conditions: ["workerd", "worker", "browser"], target: "es2022", minifySyntax: true, legalComments: "eof", plugins: [noAjv],
  outfile: join(OUT, "mcp-oauth.js"),
  banner: { js: "// Vendored bundle: @cloudflare/workers-oauth-provider, @modelcontextprotocol/sdk (+ zod, @cfworker/json-schema). MIT. See LICENSE-mcp-oauth.txt.\n// Rebuild: node scripts/lib/vendor-mcp-oauth.mjs (creative-studio skill); versions pinned there." },
});
const lic = ["@cloudflare/workers-oauth-provider", "@modelcontextprotocol/sdk", "zod", "@cfworker/json-schema"].map((p) => {
  const root = join(dir, "node_modules", p), v = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const f = readdirSync(root).find((x) => /^licen[cs]e/i.test(x));
  return `==== ${p} ${v} (MIT) ====\n${f ? readFileSync(join(root, f), "utf8") : `MIT License (see https://www.npmjs.com/package/${p})`}\n`;
});
writeFileSync(join(OUT, "LICENSE-mcp-oauth.txt"), lic.join("\n"));
console.log(`wrote ${join(OUT, "mcp-oauth.js")}`);
