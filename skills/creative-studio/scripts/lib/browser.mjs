// One place that finds playwright-core and a browser. Looks in the project, beside these scripts, and in the studio's own
// folder (where `doctor.mjs --install browser` puts it), then uses the Chrome or Edge that is already on the computer.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isPrivateHost, publicUrl } from "./http.mjs";
import { studioHome } from "./spend.mjs";

export function findChrome(env = process.env) {
  const local = env.LOCALAPPDATA;
  return [
    env.SCROLLCRAFT_CHROME, env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    local && `${local}/Google/Chrome/Application/chrome.exe`,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", env.HOME && `${env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium", "/usr/bin/microsoft-edge",
    "/opt/pw-browsers/chromium",
  ].find((p) => p && fs.existsSync(p)) || null;
}
export function loadPlaywright(extra = []) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const r of [process.env.PLAYWRIGHT_DIR, ...extra, process.cwd(), here, studioHome()].filter(Boolean)) for (const name of ["playwright-core", "playwright"]) {
    try { return createRequire(path.join(path.resolve(r), "package.json"))(name); } catch { /* try the next place */ }
  }
  throw new Error("This step needs a small helper for driving the browser (playwright-core), and it isn't installed yet. Run: node scripts/doctor.mjs --install browser");
}
export async function openBrowser({ from = [], ...options } = {}) {
  const { chromium } = loadPlaywright(from), executablePath = findChrome();
  try { return await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), ...options }); }
  catch (e) { throw new Error(executablePath ? `The browser at ${executablePath} wouldn't start: ${e.message.split("\n")[0]}` : "No Chrome or Edge was found on this computer. Install Google Chrome, or set CHROME_PATH to where it is."); }
}
/** Keep a page we don't know off this computer's own network. The site's own address is allowed when `own` says so. */
export async function keepPublic(page, own = null) {
  const seen = new Map();
  await page.route("**/*", async (r) => {
    let u; try { u = new URL(r.request().url()); } catch { return r.abort(); }
    if (!/^https?:$/.test(u.protocol) || u.hostname === own) return r.continue();
    if (!seen.has(u.host)) seen.set(u.host, publicUrl(u.href).then(() => true, (e) => !/private network/.test(e.message)));
    return (await seen.get(u.host)) ? r.continue() : r.abort();
  });
}
/** After opening: did a redirect end up on the local network? */
export const endedPrivate = (page, own = null) => { const h = new URL(page.url()).hostname; return h !== own && isPrivateHost(h); };
