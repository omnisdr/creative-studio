#!/usr/bin/env node
// What works on this computer right now, and what to add for the rest. Free, and it never prints a key.
//
//   node doctor.mjs                    the report; exit 1 only when something everyone needs is missing
//   node doctor.mjs --test-key         asks Google whether the Gemini key works (free: it only lists models)
//   node doctor.mjs --install browser  adds the small helper that drives Chrome, in the studio's own folder
//   node doctor.mjs --preflight        what would be read and written, without doing anything
//   node doctor.mjs --json             the same rows for a program
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome, loadPlaywright } from "./lib/browser.mjs";
import { call, googleUrl } from "./lib/http.mjs";
import { findKey, keySource, PROVIDERS, teamKeysPath } from "./lib/keys.mjs";
import { ffmpegBin } from "./lib/media.mjs";
import { IMAGE_MODELS, VIDEO_MODEL, VOICE_MODEL } from "./lib/models.mjs";
import PRICES from "./lib/prices.mjs";
import { isStale, studioHome } from "./lib/spend.mjs";
import { isMain } from "./lib/args.mjs";

export const ffmpegPath = ffmpegBin; // older scripts import it from here
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), WIN = process.platform === "win32", MAC = process.platform === "darwin";
const DRIVER = "playwright-core@1.66";

// Files the workflows call. tests/validate-skill.mjs fails when a doc names a script that is missing here.
export const REQUIRED_FILES = [
  "SKILL.md", "prompts/nb3-prompts.md", "mcp/server.mjs", "mcp/plate.mjs", "workflows/00-setup.md", "workflows/01-brand-kit.md",
  "workflows/02-product-shots.md", "workflows/03-layers.md", "workflows/04-scroll-site.md", "workflows/05-ad-creatives.md",
  "workflows/06-video-edit.md", "workflows/07-promo-video.md", "workflows/08-web-ui.md", "workflows/09-ai-video.md", "references/ad-tests.md", "references/business-page.md",
  "references/concept.md", "references/craft-floor.md", "references/design-layer.md", "references/disclosure.md", "references/film-check.md",
  "references/html-in-canvas.md", "references/job-template.md", "references/own-film.md", "references/show-and-ask.md",
  "references/standalone-mode.md", "references/ui-teardown.md", "references/visual-language.md", "scripts/ad-check.mjs", "scripts/ad-compose.mjs",
  "scripts/ad-tests.mjs", "scripts/beats.mjs", "scripts/brand-from-site.mjs", "scripts/craft-lint.mjs", "scripts/doctor.mjs",
  "scripts/film-check.mjs", "scripts/film-fix.mjs", "scripts/find-phrase-repeats.mjs", "scripts/finish.mjs", "scripts/layers-to-hero.mjs",
  "scripts/lyria-music.mjs", "scripts/motion-match.mjs", "scripts/motion-probe.mjs", "scripts/notes.mjs", "scripts/parallax-reel.mjs",
  "scripts/recipe.mjs", "scripts/remake-render.mjs", "scripts/remake-timeline.mjs", "scripts/remake-vo.mjs", "scripts/review.mjs", "scripts/sfx.mjs",
  "scripts/spend.mjs", "scripts/transcribe.mjs", "scripts/tts-gemini.mjs", "scripts/video-gen.mjs", "scripts/lib/ad-check.mjs",
  "scripts/lib/ad-rules.mjs", "scripts/lib/ai-use.mjs", "scripts/lib/args.mjs", "scripts/lib/beats.mjs", "scripts/lib/browser.mjs", "scripts/lib/help.mjs",
  "scripts/lib/claims.mjs", "scripts/lib/comments.mjs", "scripts/lib/film.mjs", "scripts/lib/http.mjs", "scripts/lib/image-tags.mjs",
  "scripts/lib/keys.mjs", "scripts/lib/media.mjs", "scripts/lib/models.mjs", "scripts/lib/moved.mjs", "scripts/lib/page-lint.mjs",
  "scripts/lib/pixel-qa.mjs", "scripts/lib/plan.mjs", "scripts/lib/png.mjs", "scripts/lib/prices.mjs", "scripts/lib/sfx.mjs",
  "scripts/lib/shots.mjs", "scripts/lib/spend.mjs", "scripts/lib/video.mjs", "scripts/lib/video/files.mjs", "scripts/lib/video/google.mjs",
  "scripts/lib/video/queued.mjs", "templates/review/index.html", "templates/review/inside.js", "templates/review/review.css",
  "templates/review/review.js", "templates/video-providers/example-replicate.json", "templates/premium-app/tokens.css",
  "templates/premium-app/app.css", "templates/premium-app/app.js", "vendor/scroll-craft/SKILL.md", "vendor/scroll-craft/LICENSE",
  "vendor/scroll-craft/engine/scrollcraft.js", "vendor/scroll-craft/engine/scrollcraft.css", "vendor/scroll-craft/scripts/serve.mjs",
  "vendor/scroll-craft/scripts/shoot.mjs", "vendor/scroll-craft/scripts/doctor.mjs", "vendor/scroll-craft/scripts/workspace.mjs",
  "vendor/scroll-craft/references/hero-depth.md", "vendor/scroll-craft/references/template.html", "vendor/herk-edit-kit/LICENSE",
  "vendor/herk-edit-kit/cut-silences/scripts/cut-silences.mjs", "vendor/herk-edit-kit/cut-mistakes/scripts/find-cut-candidates.mjs",
  "vendor/herk-edit-kit/cut-mistakes/scripts/apply-cuts.mjs",
];

/** One row per thing. `gives` says what it is for, in the user's words. */
export function run(cwd = process.cwd()) {
  const rows = [], add = (level, name, ok, detail, fix, gives) => rows.push({ level, name, ok: !!ok, detail, fix, gives });
  add("required", "Node.js 22 or newer", +process.versions.node.split(".")[0] >= 22, `version ${process.versions.node}`, "Install the LTS version from nodejs.org.");
  const missing = REQUIRED_FILES.filter((f) => !fs.existsSync(path.join(SKILL, f)));
  add("required", "Creative Studio's own files", !missing.length, missing.length ? `missing: ${missing.join(", ")}` : `all ${REQUIRED_FILES.length} there`, "Install Creative Studio again.");

  const gem = findKey("gemini"); add("pictures", "Google Gemini key", gem, gem ? `found (${keySource("gemini")})` : "none yet", `Get one at ${PROVIDERS.gemini.get}, then add it in the plugin's settings, or as a line GEMINI_API_KEY=… in ${teamKeysPath()}. Never in the chat.`, "new pictures, voice-overs, music, AI video and transcripts");
  const src = keySource("gemini"); if (src && /\.env$/.test(src) && !src.startsWith(studioHome())) {
    const git = spawnSync("git", ["check-ignore", "-q", src], { cwd: path.dirname(src) }); if (git.status === 1) add("required", "Your key file is kept out of git", false, `${src} could be uploaded with the project`, `Add a line .env to ${path.join(path.dirname(src), ".gitignore")}, or move the key to ${teamKeysPath()}.`);
  }
  const others = ["higgsfield", "fal"].filter((p) => findKey(p)); add("optional", "Another video service", others.length, others.length ? others.map((p) => PROVIDERS[p].name).join(" and ") : "none (Google makes video too)", "Only if you want Kling, Seedance or others: add a Higgsfield or fal key the same way.", "video from Kling, Seedance, Veo and others");

  const ff = ffmpegBin(), enc = spawnSync(ff, ["-hide_banner", "-encoders"], { encoding: "utf8" }), filt = spawnSync(ff, ["-hide_banner", "-filters"], { encoding: "utf8" }), probe = spawnSync(ffmpegBin("ffprobe"), ["-version"]).status === 0;
  const lacks = enc.status !== 0 ? [] : [["libx264", enc.stdout], ["libwebp", enc.stdout], ["xfade", filt.stdout], ["zoompan", filt.stdout], ["psnr", filt.stdout]].filter(([n, s]) => !new RegExp(`\\b${n}\\b`).test(s)).map(([n]) => n);
  add("video", "ffmpeg", enc.status === 0 && probe && !lacks.length, enc.status !== 0 ? "not installed" : lacks.length ? `a cut-down copy without ${lacks.join(", ")}` : probe ? "ready" : "ffprobe is missing beside it", WIN ? "winget install Gyan.FFmpeg" : MAC ? "brew install ffmpeg" : "sudo apt install ffmpeg", "cleaning up, cutting and checking video");
  const hears = ["gemini", "groq", "openai", "elevenlabs"].find((p) => findKey(p)); add("video", "Something that writes down speech", hears, hears ? PROVIDERS[hears].name : "none yet", "Your Gemini key does this too.", "finding ums, restarts and pauses in a recording");

  const chrome = findChrome(); add("pages", "Chrome or Edge", chrome, chrome || "not found", "Install Google Chrome, or set CHROME_PATH to where it is.", "ads in every size, and checking websites as people see them");
  let driver = true; try { loadPlaywright([cwd]); } catch { driver = false; } add("pages", "The helper that drives the browser", driver, driver ? "ready" : "not installed", `node "${path.join(SKILL, "scripts/doctor.mjs")}" --install browser`, "ads in every size, and checking websites as people see them");

  const kit = process.env.HERK_EDIT_KIT; add("optional", "The full video editing kit", kit && fs.existsSync(path.join(kit, ".claude/skills/short-form-edit")), kit || "not installed (clean cuts work without it)", "See workflow 06. About 1.2 GB.", "captioned shorts and motion graphics");
  try { const s = fs.statfsSync(cwd), gb = s.bavail * s.bsize / 1e9; add("advice", "2 GB of free space", gb >= 2, `${gb.toFixed(1)} GB free`, "Make room before working on video."); } catch { /* can't tell */ }
  const old = [...new Set(PRICES.rows.filter((r) => isStale(r)).map((r) => r.checked))].sort()[0]; add("advice", "Prices checked in the last 90 days", !old, old ? `some were last checked on ${old}` : "yes", "Update Creative Studio, or check the provider's price page before a big job.");
  const soon = PRICES.rows.filter((r) => r.retires && Object.values({ ...IMAGE_MODELS, VIDEO_MODEL, VOICE_MODEL }).includes(r.model) && Date.parse(r.retires) - Date.now() < 60 * 864e5); if (soon.length) add("advice", "Models that are staying", false, soon.map((r) => `${r.label} ends ${r.retires}`).join(", "), "Update Creative Studio.");
  return rows;
}

/** Free. Works with a key here, or one a cloud session adds on the way. */
export async function testKey() {
  const key = findKey("gemini");
  try {
    const r = await call(googleUrl("v1beta/models?pageSize=1000"), { who: "Google", headers: key ? { "x-goog-api-key": key } : {}, tries: 1, timeoutMs: 20_000 }), have = new Set((r.models || []).map((m) => m.name.replace(/^models\//, "")));
    const want = { pictures: IMAGE_MODELS.nb3, voice: VOICE_MODEL, video: VIDEO_MODEL }, gone = Object.entries(want).filter(([, m]) => !have.has(m)); return { ok: true, words: `The key works. Google lists ${have.size} models for it.${gone.length ? ` Not among them: ${gone.map(([k, m]) => `${m} (${k})`).join(", ")}.` : ""} Making pictures also needs billing turned on for the key's project, which this can't see.` };
  } catch (e) {
    const s = e.status; if (/^added-by-/.test(key || "") && [400, 401, 403].includes(s)) return { ok: false, words: "The key isn't being added to requests. In the environment's settings, open the network secret for generativelanguage.googleapis.com and check that the header name is x-goog-api-key, with nothing in the prefix." };
    return { ok: false, words: !key && (s === 401 || s === 403) ? "There is no Gemini key here." : s === 400 || s === 401 ? "Google says this key isn't valid. Copy it again from aistudio.google.com/apikey, the whole line." : s === 403 ? "Google knows the key but refuses it. Check that the Gemini API is allowed for it and that its project is active." : s === 429 ? "The key works, but it has hit its limit for now." : `Couldn't reach Google (${e.message.slice(0, 120)}). The key itself wasn't judged.` };
  }
}

const GROUPS = { pictures: "Make new pictures, voice, music and AI video", video: "Clean up and cut video", pages: "Make ads in every size and check websites" };
function report(rows) {
  const out = [], bad = rows.filter((r) => r.level === "required" && !r.ok); for (const r of bad) out.push(`✗ ${r.name}: ${r.detail}\n    ${r.fix}`); if (bad.length) out.push("");
  out.push("Ready now", "  ✓ Brand kits, websites, page designs and drawings, from your words and your own photos");
  const todo = []; for (const [g, words] of Object.entries(GROUPS)) { const need = rows.filter((r) => r.level === g && !r.ok); if (need.length) todo.push([words, need]); else out.push(`  ✓ ${words}`); }
  for (const r of rows.filter((x) => x.level === "optional" && x.ok)) out.push(`  ✓ ${r.gives[0].toUpperCase()}${r.gives.slice(1)}`);
  if (todo.length) { out.push("", "Add when you want it"); for (const [w, need] of todo) { out.push(`  ○ ${w}`); for (const r of need) out.push(`      ${r.name}: ${r.detail}\n        ${r.fix}`); } }
  for (const r of rows.filter((x) => x.level === "advice" && !x.ok)) out.push("", `! ${r.name}: ${r.detail}. ${r.fix}`);
  const gem = rows.find((r) => r.level === "pictures").ok; out.push("", gem ? "Mode: with AI tools. Nothing is spent without your yes." : "Mode: without a key. Everything under \"Ready now\" works and costs nothing.");
  return out.join("\n");
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a.includes("--preflight")) {
    console.log(JSON.stringify({ mode: "preflight (looks only: writes nothing, spends nothing)", skillDir: SKILL,
      reads: ["API keys from the environment, the plugin's settings, or " + teamKeysPath() + " (never printed)", ".env in the project", "BRAND.md, facts.json, creative/*/job.md", "photos and videos you point it at"],
      writes: ["creative/<job>/ in your project, when a workflow runs", path.join(studioHome(), "spend") + " (approvals and what was spent)", path.join(studioHome(), "node_modules") + " (only with --install browser)"],
      sends: ["What you ask to be made goes to the service that makes it: Google, or Higgsfield, fal, Groq, OpenAI or ElevenLabs if you add their key", "Fonts you use are fetched from Google Fonts. Nothing else is sent, and there is no tracking."],
      requiredFiles: REQUIRED_FILES.length }, null, 2));
  } else if (a.includes("--test-key")) { const r = await testKey(); console.log(r.words); process.exitCode = r.ok ? 0 : 1; }
  else if (a.includes("--install")) {
    if (a[a.indexOf("--install") + 1] !== "browser") { console.error("Only --install browser is available."); process.exit(1); }
    const home = studioHome(); fs.mkdirSync(home, { recursive: true });
    const r = spawnSync("npm", ["install", "--prefix", ".", "--no-audit", "--no-fund", "--silent", DRIVER], { cwd: home, stdio: "inherit", shell: WIN, env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" } });
    let ok = r.status === 0; if (ok) try { loadPlaywright(); } catch { ok = false; }
    console.log(ok ? `Installed in ${home}.${findChrome() ? "" : " Now install Google Chrome: no browser was found."}` : "That didn't work. Check the internet connection and try again."); process.exitCode = ok ? 0 : 1;
  } else { const rows = run(); console.log(a.includes("--json") ? JSON.stringify(rows, null, 2) : report(rows)); process.exitCode = rows.some((r) => r.level === "required" && !r.ok) ? 1 : 0; }
}
