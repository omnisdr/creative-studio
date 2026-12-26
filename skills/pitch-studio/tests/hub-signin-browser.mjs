#!/usr/bin/env node
// Real-browser check of the demo hub sign-in: Chromium with a virtual platform authenticator (Face ID / fingerprint
// stand-in, via the DevTools WebAuthn domain) against the actual Worker code, served in-process through page.route.
// Walks: invite → passkey set-up → "add a password too" → demos page; sign out → passkey sign-in; password sign-in;
// add a second passkey from the demos page. Saves screenshots for a look.
//
//   node tests/hub-signin-browser.mjs --playwright <dir containing node_modules/playwright-core> [--out <dir>]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : null; };
const pwDir = arg("playwright") || process.env.PLAYWRIGHT_DIR;
if (!pwDir) { console.log("skipped: pass --playwright <dir with playwright-core>"); process.exit(0); }
const { chromium } = createRequire(path.join(path.resolve(pwDir), "package.json"))("playwright-core");
const OUT = path.resolve(arg("out") || path.join(os.tmpdir(), "hub-signin-shots"));
fs.mkdirSync(OUT, { recursive: true });

// Build a hub with one rep and no demos.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hub-signin-"));
const { assembleHub } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-build.mjs")).href);
assembleHub({ out: tmp, demos: [], cfg: { host: "preview.example.com", worker: "demo-hub", agency: "Test Agency", days: 30, reps: { sam: { name: "Sam", emails: ["sam@example.com"] } } } });
const hub = (await import(pathToFileURL(path.join(tmp, "src/hub.js")).href)).default;
const W = await import(pathToFileURL(path.join(tmp, "src/worker.js")).href);
const { Access, sha256 } = await import(pathToFileURL(path.join(tmp, "src/access.js")).href);
const mem = new Map();
const access = new Access({ storage: { get: async (k) => structuredClone(mem.get(k)), put: async (k, v) => void mem.set(k, structuredClone(v)), delete: async (k) => void mem.delete(k) } });
const pub = path.join(tmp, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const env = {
  HOST: "preview.example.com",
  ACCESS: { idFromName: (n) => n, get: () => ({ fetch: (u, init) => access.fetch(new Request(u, init)) }) },
  ASSETS: { fetch: async (req) => { let p = decodeURIComponent(new URL(req.url).pathname); if (p.endsWith("/")) p += "index.html"; const f = path.join(pub, p);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? new Response(fs.readFileSync(f), { headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } }) : new Response("nf", { status: 404 }); } },
};
const token = "browserTestInvite_" + Date.now().toString(36) + "abcdef";
hub.reps.sam.invites = [{ hash: await sha256(token), exp: new Date(Date.now() + 864e5).toISOString() }];

const browser = await chromium.launch();
const run = async (name, device, fn) => {
  const ctx = await browser.newContext(device);
  await ctx.route("https://preview.example.com/**", async (route) => {
    const r = route.request();
    const res = await W.default.fetch(new Request(r.url(), { method: r.method(), headers: r.headers(), body: ["GET", "HEAD"].includes(r.method()) ? undefined : r.postDataBuffer() }), env, { waitUntil() {} });
    const headers = {}; res.headers.forEach((v, k) => { headers[k] = v; });
    await route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  try { await fn(page, ctx, cdp, authenticatorId); console.log("ok  " + name); }
  finally { await ctx.close(); }
};
const shot = async (page, n) => { await page.waitForTimeout(700); return page.screenshot({ path: path.join(OUT, n + ".png"), fullPage: true }); };
const iphone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" };
const desktop = { viewport: { width: 1280, height: 860 }, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36" };

let credential;
await run("invite → Face ID set-up → add a password too → demos page (iPhone)", iphone, async (page, ctx, cdp, id) => {
  await page.goto(`https://preview.example.com/join/${token}`);
  assert.equal(await page.locator("#go .lbl").textContent(), "Set up Face ID");
  await shot(page, "1-join-iphone");
  await page.click("#go");
  await page.locator("#step2").waitFor({ state: "visible" });
  assert.match(await page.locator("#done").textContent(), /Face ID is on/);
  await shot(page, "2-join-done-iphone");
  await page.fill("#pw2 input[name=password]", "sams-password-1");
  await page.click("#pw2 button");
  await page.waitForURL("https://preview.example.com/");
  await page.getByRole("heading", { name: "Sam’s demos" }).waitFor();
  await shot(page, "3-demos-iphone");
  ({ credentials: [credential] } = await cdp.send("WebAuthn.getCredentials", { authenticatorId: id }));
  assert.ok(credential?.isResidentCredential, "a discoverable passkey was made");
  const r = await page.goto(`https://preview.example.com/join/${token}`); assert.equal(r.status(), 410, "the invite is used up");
});

await run("signed out → Sign in with Face ID (same passkey, synced)", iphone, async (page, ctx, cdp, id) => {
  await cdp.send("WebAuthn.addCredential", { authenticatorId: id, credential });
  await page.goto("https://preview.example.com/");
  assert.equal(await page.locator("#go .lbl").textContent(), "Sign in with Face ID");
  await shot(page, "4-signin-iphone");
  await page.click("#go");
  await page.getByRole("heading", { name: "Sam’s demos" }).waitFor();
});

await run("password sign-in on a computer, then add Windows Hello from the demos page", desktop, async (page, ctx, cdp, id) => {
  await page.goto("https://preview.example.com/");
  await shot(page, "5-signin-desktop");
  await page.fill("#pw input[name=email]", "sam@example.com");
  await page.fill("#pw input[name=password]", "wrong-password");
  await page.click("#pw button");
  await page.locator("#msg[data-kind=bad]").waitFor();
  await page.fill("#pw input[name=password]", "sams-password-1");
  await page.click("#pw button");
  await page.getByRole("heading", { name: "Sam’s demos" }).waitFor();
  assert.equal(await page.locator("#addKey").textContent(), "Add Windows Hello on this device");
  await page.click("#addKey");
  await page.locator("#acctMsg[data-kind=ok]").waitFor();
  await shot(page, "6-demos-desktop-added");
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId: id });
  assert.equal(credentials.length, 1, "the second device got its own passkey");
  await page.click("#signOut");
  await page.locator("#go").waitFor();
  await page.click("#go");
  await page.getByRole("heading", { name: "Sam’s demos" }).waitFor();
});

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`screenshots: ${OUT}`);
