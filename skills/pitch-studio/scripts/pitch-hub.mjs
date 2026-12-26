#!/usr/bin/env node
// Demo hub: a rep's pitch brief (sent from their Gemini app, or emailed) becomes a live demo with one click from the
// reviewer, and many demos stay live
// at once on one Worker (https://<host>/<demo>/). No API spend: photos are cropped locally, the reel is recorded
// locally, and the paid extras (brand kit, ads, music) stay in the pitch-pack workflow behind its own quote.
//
//   node scripts/pitch-hub.mjs init     --host <host> --inbox <folder> --rep "Sam:sam@example.com" [--agency <name>]
//                                       [--reviewer <name>] [--deploy "<command>"] [--worker demo-hub] [--days 30]
//                                       [--postal-address "<street, city, state zip>"]  for follow-up emails (US law)
//                                       [--pool 20] [--plan free|paid] [--playwright <dir with playwright-core>]
//   node scripts/pitch-hub.mjs listen   stay connected to the hub: briefs from Gemini are built and planned the moment
//                                       they land, then wait on the review page (the logon task runs this, hidden)
//   node scripts/pitch-hub.mjs intake   build every new emailed brief in the inbox (the scheduled task runs this every 5 min)
//   node scripts/pitch-hub.mjs build    <brief file> --rep <key> [--photos <dir>]   one brief by hand
//   node scripts/pitch-hub.mjs approve  the review page: the agent's plan and the preview, then Approve, Edit or Deny
//                                       (your terminal only)
//   node scripts/pitch-hub.mjs publish  [--dry-run]   rebuild the hub from every live demo and deploy it
//   node scripts/pitch-hub.mjs dnc      list | add "<business>" [--phone <n>] [--email <a>] [--why "<text>"] | remove "<business>"
//                                       the do-not-contact list every rep shares; only here can a business come off it
//   node scripts/pitch-hub.mjs status   live demos (with visits and follow-ups), waiting demos, capacity, rep page links
//   node scripts/pitch-hub.mjs rebuild  <demo>        run a Gemini demo through today's full first build again (AI
//                                       pictures under the spend grant, design pass, floor), same link, edits kept
//   node scripts/pitch-hub.mjs retire   <demo>        take one demo down (then publishes)
//   node scripts/pitch-hub.mjs extend   <demo> [--days 30]
//   node scripts/pitch-hub.mjs install  the listener (at logon) and 5-minute intake tasks, hidden, the signing key, and an
//                                       "Approve demos" shortcut on the Desktop
//   node scripts/pitch-hub.mjs invite   <rep>   a one-time set-up link (7 days): Face ID / fingerprint and/or a password
//   node scripts/pitch-hub.mjs revoke   <rep>   sign the rep out everywhere and turn off their passkeys and password
// Every command takes --hub <dir> (default creative/hub). The hub folder holds hub.json (settings), state.json, one
// folder per demo under demos/, approved snapshots under live/, briefs from Gemini under web/, the deployable Worker
// under site/, and ops-signing-key.pem (this machine's key for the hub's /_ops feed; it never leaves the folder).
//
// Gemini briefs arrive through the hub (templates/omni-hub/src/inbox.js) and their status goes back there: the rep sees
// it on their demos page and by asking Gemini. Emailed briefs still work: the inbox is a folder of submissions (one
// subfolder each: meta.json, message.txt, attachments) written by the Gmail Apps Script in hub/apps-script.gs, and each
// gets a result.json back that the Apps Script turns into a short email. This script never sends anything itself.
import "./lib/help.mjs";
import { cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, platform, tmpdir } from "node:os";
import { basename, dirname, extname, join, normalize, resolve, sep } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { checkBrief, extractBrief, normalize as normalizeBrief, quote, slugify, toBusiness } from "./omni-brief.mjs";
import { hasFfmpeg, prepareImages } from "./lib/hub-images.mjs";
import { assembleHub, capacity, esc, handoffMd, talkTrack } from "./lib/hub-build.mjs";
import { planBrief, reviseBrief } from "./lib/hub-agent.mjs";
import { designEdit, firstDesign } from "./lib/hub-design.mjs";
import { sourceMedia } from "./lib/hub-source.mjs";
import { makeImagery } from "./lib/hub-imagery.mjs";
import { ensureOpsKey, opsClient, reviewLink } from "./lib/hub-ops.mjs";
import { omniClient, omniSync } from "./lib/hub-omniapp.mjs";
import { dncEntry, dncMatch, dncWhy } from "./lib/contact-rules.mjs";
import { isMain } from "./lib/main.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);
const arg = (n, d) => { const i = rest.indexOf("--" + n); return i >= 0 && rest[i + 1] !== undefined ? rest[i + 1] : d; };
const args = (n) => rest.flatMap((v, i) => (v === "--" + n && rest[i + 1] !== undefined ? [rest[i + 1]] : []));
const has = (n) => rest.includes("--" + n);
const die = (m, c = 2) => { console.error(m); process.exit(c); };
const hubAt = process.argv.indexOf("--hub");
const HUB = resolve(hubAt > 1 && process.argv[hubAt + 1] ? process.argv[hubAt + 1] : "creative/hub");
const P = { cfg: join(HUB, "hub.json"), state: join(HUB, "state.json"), demos: join(HUB, "demos"), live: join(HUB, "live"), site: join(HUB, "site"), lock: join(HUB, ".lock"),
    web: join(HUB, "web"), key: join(HUB, "ops-signing-key.pem"), omniKey: join(HUB, "omni-app-signing-key.pem"), outbox: join(HUB, "outbox.json"), dnc: join(HUB, "do-not-contact.json") };
const isWeb = (id) => /^w[0-9]{6}-[0-9a-f]{10}$/.test(String(id || ""));
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };
// The shared files (state, outbox) must never read as empty because another run was mid-write: only a missing file
// gives the default; anything else is retried, then fails loudly.
const readShared = (f, d) => {
  for (let i = 0; ; i++) {
    try { return JSON.parse(readFileSync(f, "utf8")); }
    catch (e) { if (e.code === "ENOENT") return d; if (i >= 40) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); }
  }
};
// Several runs can write at once (multi-run listener): each writes its own temp file, then renames it into place
// (Windows refuses a rename while another process has the file open for a moment, so it retries).
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const writeJson = (f, o) => {
  mkdirSync(dirname(f), { recursive: true });
  const t = `${f}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
  writeFileSync(t, JSON.stringify(o, null, 2) + "\n");
  for (let i = 0; ; i++) { try { renameSync(t, f); return; } catch (e) { if (i >= 40 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) { rmSync(t, { force: true }); throw e; } sleepMs(25); } }
};
/** A short cross-process lock around a read-modify-write of one shared file (state, outbox). */
export function withFileLock(name, fn) {
  const lf = join(HUB, `.${name}.lock`);
  mkdirSync(HUB, { recursive: true });
  for (let i = 0; ; i++) {
    try { writeFileSync(lf, String(process.pid), { flag: "wx" }); break; }
    catch (e) {
      // Windows says "not permitted" for a moment while the last owner's lock is being deleted. That is a wait too, but if it
      // never ends the folder itself can't be written to, and going ahead wouldn't help.
      if (e.code !== "EEXIST" && (i > 600 || !["EPERM", "EACCES", "EBUSY"].includes(e.code))) throw e;
      try { if (Date.now() - statSync(lf).mtimeMs > 30e3) { rmSync(lf, { force: true }); continue; } } catch { /* just let go: try again */ }
      if (i > 600) break;   // 15 s: something is badly wrong; go ahead rather than hang the build
      sleepMs(25);
    }
  }
  try { return fn(); } finally { try { rmSync(lf, { force: true }); } catch { /* gone */ } }
}
const now = () => new Date().toISOString();
const token = (n = 9) => randomBytes(n).toString("base64url").replace(/[-_]/g, "x");
const rand4 = () => randomBytes(4).toString("hex").slice(0, 4);

export function loadCfg() { return readJson(P.cfg, null); }
// Each run saves only what it changed: an entry (one demo, one submission) it changed since it loaded the state
// replaces the one on disk; every other entry stays as the other runs left it.
const BASE = new WeakMap();
const ENTRY_SECTIONS = ["submissions", "demos"];
export function loadState() { const s = readShared(P.state, { submissions: {}, demos: {} }); BASE.set(s, JSON.parse(JSON.stringify(s))); return s; }
export function mergeState(base, mine, disk) {
  const out = { ...disk }, J = (x) => JSON.stringify(x);
  for (const k of new Set([...Object.keys(mine), ...Object.keys(base)])) {
    if (ENTRY_SECTIONS.includes(k)) {
      const b = base[k] || {}, m = mine[k] || {}, d = { ...(disk[k] || {}) };
      for (const id of new Set([...Object.keys(m), ...Object.keys(b)])) {
        if (J(m[id]) === J(b[id])) continue;              // untouched here: disk wins
        if (m[id] === undefined) delete d[id]; else d[id] = m[id];
      }
      out[k] = d;
    } else if (J(mine[k]) !== J(base[k])) { if (mine[k] === undefined) delete out[k]; else out[k] = mine[k]; }
  }
  return out;
}
export const saveState = (s) => withFileLock("state", () => {
  const disk = readShared(P.state, { submissions: {}, demos: {} });
  const merged = BASE.has(s) ? mergeState(BASE.get(s), s, disk) : mergeState({}, s, disk);
  writeJson(P.state, merged);
  BASE.set(s, JSON.parse(JSON.stringify(s)));
});
const demoUrl = (cfg, id) => `https://${cfg.host}/${id}/`;
const repUrl = (cfg, key) => (cfg.reps?.[key] ? `https://${cfg.host}/` : null); // the rep's page: the hub's front door, behind their sign-in

// ---- lock (intake and publish never overlap) -------------------------------------------------------------------
function lock(what) {
  mkdirSync(HUB, { recursive: true });
  const cur = readJson(P.lock, null);
  if (cur && Date.now() - Date.parse(cur.at) < 30 * 60e3) {
    let alive = false; try { process.kill(cur.pid, 0); alive = true; } catch { /* gone */ }
    if (alive) return false;
  }
  writeJson(P.lock, { pid: process.pid, what, at: now() });
  return true;
}
const unlock = () => { try { if (readJson(P.lock, {}).pid === process.pid) rmSync(P.lock); } catch { /* ignore */ } };

// ---- telling the rep: Gemini briefs → the hub's status feed; emailed briefs → result.json (the Apps Script emails) ----
const WEB_STATUS = { "needs-fix": "needs-fix", review: "review", changes: "changes", rejected: "denied", live: "live", failed: "failed", planning: "planning", draft: "draft" };
function writeResult(cfg, submission, body) {
  if (isWeb(submission)) {
    const { status, problems, note, url, demo, draft, editsDone, editProblem, repPlan, updateNote } = body;
    queueStatus(submission, { status: WEB_STATUS[status] || status, problems, note, url, demo, draft, editsDone, editProblem, repPlan, updateNote });
    flushOutbox(cfg); return;
  }
  if (!submission || !cfg.inbox) return;
  const dir = join(cfg.inbox, submission);
  if (!existsSync(dir)) return;
  writeJson(join(dir, "result.json"), { ...body, submission, at: now() });
}

// Status updates for the hub wait in outbox.json until they're through (the hub may be mid-deploy or the PC offline).
function queueStatus(id, body) {
  withFileLock("outbox", () => {
    const box = readShared(P.outbox, []).filter((x) => !(x.id === id && x.body.status === body.status));
    box.push({ id, body: Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)), at: now() });
    writeJson(P.outbox, box);
  });
}
let flushing = null;
export function flushOutbox(cfg, client = hubClient(cfg)) {
  if (!client) return Promise.resolve(0);
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    for (const item of readShared(P.outbox, [])) {
      try { await client.status(item.id, item.body); sent++; withFileLock("outbox", () => writeJson(P.outbox, readShared(P.outbox, []).filter((x) => !(x.id === item.id && x.at === item.at)))); }
      catch { break; }   // try again on the next tick
    }
    return sent;
  })().finally(() => { flushing = null; });
  return flushing;
}
const hubClient = (cfg) => (cfg.opsKey && existsSync(P.key) ? opsClient({ host: cfg.host, keyFile: P.key, ...(cfg.opsOrigin ? { origin: cfg.opsOrigin } : {}) }) : null);

// ---- build one brief ---------------------------------------------------------------------------------------------
/** Brief text (an email body or a file) → a demo folder ready for review. Never throws for a bad brief. */
export async function buildDemo({ cfg, state, text, repKey, attachDir, submission, id: keepId, reel: wantReel = cfg.reel !== false, source = false }) {
  const dropped = [];
  let brief;
  try { brief = normalizeBrief(extractBrief(text), dropped); }
  catch (e) { return { status: "needs-fix", problems: [String(e.message || e)] }; }
  const { errors, warnings } = checkBrief(brief);
  const business = brief?.business?.name || "your brief";
  if (errors.length) return { status: "needs-fix", business, problems: errors };
  const no = dncMatch(await dncList(cfg), { business, phone: brief.business.phone });
  if (no) return { status: "needs-fix", business, problems: [dncWhy(no)] };
  const slug = slugify(brief.business.short || brief.business.name) || "demo";
  const prior = keepId ? state.demos[keepId] : Object.values(state.demos).find((d) => d.rep === repKey && d.slug === slug && !["retired", "rejected"].includes(d.status));
  const id = prior?.id || `${slug}-${rand4()}`;
  const dir = join(P.demos, id);
  mkdirSync(dir, { recursive: true });
  writeJson(join(dir, "brief.json"), brief);
  // Their own logo, photos and video from their public pages (once per demo, then cached), and the brand colour from
  // the logo when the brief doesn't name one. The rep's own photos still come first.
  // New demos only (or ones already sourced): a demo the rep has been shaping keeps the pictures they chose.
  const sourceIt = cfg.fetchPhotos !== false && cfg.autoSource !== false && (!prior || source || existsSync(join(dir, "_src", "sourced", "sourced.json")));
  const src = sourceIt ? await sourcedFor(dir, brief) : { photos: [], videos: [], notes: [] };
  const autoAccent = !brief.business?.brand?.accent && src.accent;
  const biz = toBusiness(autoAccent ? { ...brief, business: { ...brief.business, brand: { ...(brief.business.brand || {}), accent: src.accent } } } : brief, { slot: `${cfg.worker}@${cfg.host}/${id}` });
  biz.agency = cfg.agency || biz.agency;
  rmSync(join(dir, "img"), { recursive: true, force: true });
  mkdirSync(join(dir, "img"), { recursive: true });
  const imagery = readJson(join(dir, "imagery", "manifest.json"), null);
  const plateOf = (n) => imagery?.images?.find((x) => x.name === n && existsSync(join(dir, "imagery", x.file))) && join(dir, "imagery", imagery.images.find((x) => x.name === n).file);
  const img = await prepareImages({ brief, attachDir, imgDir: join(dir, "img"), workDir: join(dir, "_src"), brand: biz.brand, fetchRemote: cfg.fetchPhotos !== false, sourced: src.photos,
    plates: plateOf("hero") ? { hero: plateOf("hero"), heroMobile: plateOf("hero-mobile") } : null });
  // Every section the kit has gets filled when the material exists: the place mosaic, meet the owner, the team.
  const B = brief.business;
  if (img.place.length) biz.place = { title: B.place?.title || `Inside ${biz.short}`, ...(B.place?.lede ? { lede: B.place.lede } : {}), nav: "The space", photos: img.place };
  if (B.about && (img.owner || img.place[0] || img.gallery[0])) {
    const ph = img.owner || img.place[0] || img.gallery[0];
    biz.about = { title: B.about.title || `Meet ${B.owner}`, ...(B.about.lede ? { lede: B.about.lede } : {}), ...(B.about.body ? { body: B.about.body } : {}), photo: ph.src, photoAlt: ph.alt, w: ph.w, h: ph.h };
  }
  biz.team = (biz.team || []).map((t) => (img.team[t.name] ? { ...t, photo: img.team[t.name].src, w: img.team[t.name].w, h: img.team[t.name].h } : t));
  // The other AI images (the design agent asked for them) go in img/ as ai-<name>.jpg.
  for (const x of imagery?.images || []) if (!/^hero(-mobile)?$/.test(x.name) && existsSync(join(dir, "imagery", x.file))) cpSync(join(dir, "imagery", x.file), join(dir, "img", `ai-${x.name}.jpg`));
  // Sourced photos the kit layout didn't place, and any video, go in img/ for the design agent to use.
  let extraN = 0;
  for (const p of src.photos.filter((x) => x.use !== "logo" && !img.used.includes(basename(x.path)))) {
    try { spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", p.path, "-vf", "scale='min(1920,iw)':-2", "-q:v", "3", join(dir, "img", `photo-${++extraN}.jpg`)], { windowsHide: true }); } catch { /* skip */ }
  }
  for (const [i, v] of src.videos.entries()) {
    cpSync(v.path, join(dir, "img", `video-${i + 1}.mp4`));
    if (v.poster) cpSync(v.poster, join(dir, "img", `video-${i + 1}.jpg`));
  }
  if (autoAccent) img.warnings.push(`brand colour ${src.accent} taken from their logo`);
  if (src.videos.length) img.warnings.push(`${src.videos.length} video auto-sourced from their pages (a muted 15-second loop in img/ for the design)`);
  img.warnings.push(...src.notes);
  if (img.gallery.length) biz.gallery = img.gallery;
  if (img.plated) img.warnings.push(`hero is an AI plate made from their own photos (${imagery.images.length} AI image(s), about ${Number(imagery.spentUsd || 0).toFixed(2)})`);
  writeJson(join(dir, "business.json"), biz);
  writeJson(join(dir, "photos.json"), photoMap(dir, brief, img, imagery));
  const sc = scaffoldDemo(dir);
  if (!sc.ok) return { status: "failed", business, id, error: sc.error };
  // The importer's people warning is for hand builds; here those photos are kept off the page (img.warnings says so).
  const notes = [...warnings.filter((w) => !/^photos show people/.test(w)), ...img.warnings];
  let reel = false;
  if (wantReel) {
    const r = spawnSync(process.execPath, [join(HERE, "omni-demo-reel.mjs"), "--site", join(dir, "site"), "--out", join(dir, "reel.mp4")],
      { encoding: "utf8", timeout: 240e3, env: { ...process.env, ...(cfg.playwrightDir ? { PLAYWRIGHT_DIR: cfg.playwrightDir } : {}) } });
    reel = r.status === 0 && existsSync(join(dir, "reel.mp4"));
    if (!reel && cfg.reel !== false) notes.push("the reel didn't record on this machine (needs Chrome, playwright-core and ffmpeg); the demo is fine without it");
  }
  const q = quote(brief);
  // The automatic build uses the rep's photos for the hero, so only the extras the brief asked for are left over.
  const paid = q.rows.filter((r) => r.usd > 0 && !/^Demo site/.test(r.item)).map((r) => r.item.replace(/ \(.*\)$/, ""));
  if (paid.length) notes.push(`the brief also asked for ${paid.join(", ").toLowerCase()}: those cost money, so they're not in the automatic build (the pitch-pack workflow makes them after a quote)`);
  if (dropped.length) notes.push(`ignored ${dropped.length} field(s) the brief format doesn't have`);
  const talk = talkTrack(brief, biz);
  writeJson(join(dir, "talk.json"), talk);
  writeFileSync(join(dir, "HANDOFF.md"), handoffMd(brief.business.name, demoUrl(cfg, id), talk, reel));
  state.demos[id] = {
    ...(prior || {}), id, slug, name: brief.business.name, city: brief.business.address.line2.split(",")[0].trim(), rep: repKey,
    status: ["live", "live-update"].includes(prior?.status) ? "live-update" : "ready", submission: submission || null, builtAt: now(), notes, reel, talk,
    contact: { phone: brief.business.phone }, budgetUsd: biz.budgetUsd ?? null, people: (brief.photos || []).some((p) => p.people),
  };
  if (state.demos[id].status === "live-update") state.demos[id].pendingSubmission = submission || null;
  return { status: "review", business, id };
}

/** The shared do-not-contact list: the hub's copy when it answers (kept here too), else the last copy on this machine. */
export async function dncList(cfg, client = hubClient(cfg)) {
  try { const r = client && (await client.dnc()); if (Array.isArray(r?.list)) { writeJson(P.dnc, r.list); return r.list; } } catch { /* offline or an older hub: use the local copy */ }
  return readShared(P.dnc, []);
}

/** What each picture in img/ is, for the design agent: { "img/p1.jpg": "space · their real room", … }. */
function photoMap(dir, brief, img, imagery) {
  const out = {}, B = brief.business, d = join(dir, "img");
  const say = (f, what) => { if (existsSync(join(d, f))) out[`img/${f}`] = what; };
  say("hero.jpg", img.plated ? "hero: AI plate merged from their own space photos (desktop 16:9)" : "hero: their space photo, cropped 16:9");
  say("hero-mobile.jpg", img.plated ? "hero for phones: AI recompose (9:16)" : "hero for phones (9:16)");
  say("logo.png", "their logo (also used as a CSS mask crest)");
  say("og.jpg", "share card");
  if (img.owner) say("owner.jpg", `the owner, ${B.owner}`);
  for (const [name, t] of Object.entries(img.team || {})) say(t.src.slice(4), `team: ${name}`);
  for (const p of img.place || []) say(p.src.slice(4), `space: ${p.caption || p.alt}`);
  for (const g of img.gallery || []) say(g.src.slice(4), `their work: ${g.caption || g.alt}`);
  for (const x of imagery?.images || []) if (!/^hero(-mobile)?$/.test(x.name)) say(`ai-${x.name}.jpg`, `AI image (${x.purpose || x.name}): ${x.caption || ""}`.trim());
  for (const f of existsSync(d) ? readdirSync(d) : []) if (!out[`img/${f}`]) out[`img/${f}`] = /^video-\d+\.mp4$/.test(f) ? "video loop (muted)" : /^video-\d+\.jpg$/.test(f) ? "video poster" : "their photo (auto-sourced from their pages)";
  return out;
}

/** Auto-sourced media for a demo: read once, then reused from _src/sourced/sourced.json on every rebuild. */
async function sourcedFor(dir, brief) {
  const cache = join(dir, "_src", "sourced", "sourced.json");
  const c = readJson(cache, null);
  if (c && [...c.photos, ...c.videos].every((x) => existsSync(x.path))) return c;
  try { return await sourceMedia(brief, join(dir, "_src")); } catch (e) { return { photos: [], videos: [], notes: [`auto-sourcing failed: ${String(e.message || e).slice(0, 120)}`] }; }
}

/** Re-render demos/<id>/site from its business.json, photos and its own design folder (if it has one). */
export function scaffoldDemo(dir) {
  const args = [join(HERE, "omni-demo-scaffold.mjs"), "--biz", join(dir, "business.json"), "--out", join(dir, "site"), "--img", join(dir, "img"), "--force",
    ...(existsSync(join(dir, "design")) ? ["--design", join(dir, "design")] : [])];
  const sc = spawnSync(process.execPath, args, { encoding: "utf8" });
  return sc.status === 0 ? { ok: true } : { ok: false, error: `the site didn't build: ${(sc.stderr || sc.stdout).trim().split("\n").slice(-3).join(" ")}` };
}

/** One change request, end to end: facts and words go into the brief (rebuild), the look goes to the design agent.
 *  Returns { ok, changes } or { ok:false, problems }. Shared by the rep's edits and the reviewer's Edit.
 *  more(): requests the rep sent while this one was being made. Each is folded in (brief, pictures) before the design
 *  step, so a string of quick requests gets one design pass instead of one full pass after another. */
const WANTS_PICTURES = /\b(pictures?|photos?|images?|imagery|hero|plate|backgrounds?|banner|merge|generate|ai)\b/i;
export async function changeDemo(cfg, state, d, instruction, { revise = reviseBrief, design = designEdit, imagery = makeImagery, attachDir, submission, more = async () => [], log = () => {} }) {
  const dir = join(P.demos, d.id);
  if (!readJson(join(dir, "brief.json"), null)) return { ok: false, problems: ["This demo's brief is missing."] };
  const changes = [], visuals = [];
  const prepare = async (text) => {
    const brief = readJson(join(dir, "brief.json"), null);
    const r = revise(cfg, brief, text);
    if (!r.ok) return { ok: false, problems: r.problems };
    changes.push(...(r.changes || []));
    if (JSON.stringify(r.brief) !== JSON.stringify(brief) || !r.visual) {
      const b = await buildDemo({ cfg, state, text: JSON.stringify(r.brief), repKey: d.rep, attachDir, submission, id: d.id, reel: false });
      if (b.status !== "review") return { ok: false, problems: b.status === "needs-fix" ? b.problems : [`The rebuild failed: ${b.error || b.status}`] };
    }
    if (r.visual && WANTS_PICTURES.test(r.visual)) {
      // New or changed AI pictures first (inside the demo's picture budget), then the design places them.
      const im = await imagery(cfg, dir, { direction: r.visual, log }).catch((e) => ({ made: [], notes: [String(e.message || e)] }));
      if (im.made?.length) {
        const sd = state.demos[d.id] || d; sd.imageryUsd = Number(((sd.imageryUsd || 0) + (im.spentUsd || 0)).toFixed(4));
        changes.push(`new AI picture${im.made.length > 1 ? "s" : ""}: ${im.made.join(", ")}`);
        const b = await buildDemo({ cfg, state, text: JSON.stringify(r.brief), repKey: d.rep, attachDir, submission, id: d.id, reel: false });
        if (b.status !== "review") return { ok: false, problems: [`The rebuild failed: ${b.error || b.status}`] };
      } else if (im.limit) return { ok: false, limit: im.limit, problems: im.notes };
    }
    if (r.visual) visuals.push(r.visual);
    return { ok: true };
  };
  const first = await prepare(instruction);
  if (!first.ok) return first;
  // Anything the rep added meanwhile joins this pass (up to 6 rounds, so a steady stream still finishes).
  for (let round = 0; round < 6; round++) {
    const add = await more().catch(() => []);
    if (!add.length) break;
    log(`folding ${add.length} more request${add.length > 1 ? "s" : ""} into this one`);
    const p = await prepare(add.join("\n"));
    if (!p.ok) { changes.push(`Not done: ${add.join(" / ").slice(0, 200)} (${p.problems?.[0] || "it didn't build"})`); break; }
  }
  if (visuals.length) {
    const request = visuals.length === 1 ? visuals[0] : visuals.map((v, i) => `${i + 1}. ${v}`).join("\n") + "\nDo all of these; where two disagree, the later one wins.";
    const v = design(cfg, dir, request, { rebuild: () => scaffoldDemo(dir), log });
    if (!v.ok) {
      if (changes.length) return { ok: true, changes, problems: v.problems };   // the words changed; the look didn't
      return { ok: false, problems: v.problems };
    }
    changes.push(...v.changes);
    if (v.notDone?.length) return { ok: true, changes, problems: v.notDone.map((x) => `Not done: ${x}`) };
  }
  return { ok: true, changes };
}

function briefText(folder) {
  const parts = [];
  for (const f of ["message.txt", "message.html"]) if (existsSync(join(folder, f))) parts.push(readFileSync(join(folder, f), "utf8"));
  for (const f of readdirSync(folder)) if (/\.(json|txt|md)$/i.test(f) && !["meta.json", "result.json", "message.txt"].includes(f) && !f.startsWith("notified")) parts.push(readFileSync(join(folder, f), "utf8"));
  return parts.join("\n\n");
}
function repFor(cfg, email) {
  const e = String(email || "").toLowerCase().replace(/^.*<|>.*$/g, "").trim();
  return Object.entries(cfg.reps || {}).find(([, r]) => (r.emails || []).map((x) => x.toLowerCase()).includes(e))?.[0] || null;
}

// The 5-minute task also restarts the listener if it stopped (it writes listen.alive every minute).
function keepListenerAlive(cfg, now_ = false) {
  if (!cfg.opsKey || !existsSync(P.key)) return;
  const f = join(HUB, "listen.alive");
  const age = existsSync(f) ? Date.now() - statSync(f).mtimeMs : Infinity;
  if (age < 3 * 60e3 && !now_) return;
  const vbs = join(HUB, "listen-hidden.vbs");
  if (platform() === "win32" && existsSync(vbs)) {
    // Task Scheduler ends every process its task started when the task finishes, so ask WMI to start the listener:
    // a process WMI creates sits outside the task and keeps running.
    const cmdLine = `wscript.exe "${vbs}"`.replace(/'/g, "''");
    const ps = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${cmdLine}' } | Out-Null`;
    spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")], { timeout: 30000, windowsHide: true }); // encoded: no quoting to get wrong
  } else {
    const out = openSync(join(HUB, "listen.log"), "a");
    spawn(process.execPath, [fileURLToPath(import.meta.url), "listen", "--hub", HUB], { cwd: cfg.repo || process.cwd(), detached: true, windowsHide: true, stdio: ["ignore", out, out] }).unref();
  }
  console.log("the listener wasn't running; started it");
}

async function intake(cfg) {
  keepListenerAlive(cfg);
  if (!cfg.inbox && cfg.opsKey) return;   // Gemini-only hub: nothing to read from email
  if (!cfg.inbox || !existsSync(cfg.inbox)) die(`inbox folder not found: ${cfg.inbox || "(not set)"}; run init --inbox <folder>`);
  if (!hasFfmpeg()) die("ffmpeg isn't installed; the photo crops need it (winget install Gyan.FFmpeg or brew install ffmpeg)");
  if (!lock("intake")) { console.log("another intake or publish is running; skipping"); return; }
  const state = loadState();
  let built = 0;
  try {
    for (const id of readdirSync(cfg.inbox).sort()) {
      const folder = join(cfg.inbox, id);
      if (!statSync(folder).isDirectory() || state.submissions[id]?.done) continue;
      const meta = readJson(join(folder, "meta.json"), null);
      if (!meta) continue; // the Apps Script writes meta.json last; the folder is still syncing
      const repKey = repFor(cfg, meta.from);
      if (!repKey) { state.submissions[id] = { done: true, status: "ignored", from: meta.from, at: now() }; continue; }
      let r;
      try { r = await buildDemo({ cfg, state, text: briefText(folder), repKey, attachDir: folder, submission: id }); }
      catch (e) { r = { status: "failed", error: String(e.message || e).slice(0, 300) }; }
      state.submissions[id] = { done: true, status: r.status, demo: r.id || null, rep: repKey, at: now(), ...(r.error ? { error: r.error } : {}) };
      const name = cfg.reviewer || "your reviewer";
      if (r.status === "needs-fix") writeResult(cfg, id, { status: "needs-fix", business: r.business, problems: r.problems });
      else if (r.status === "review") { built++; planDemo(cfg, state, r.id, { note: "" }); writeResult(cfg, id, { status: "review", business: r.business, reviewer: name }); }
      else writeResult(cfg, id, { status: "failed", business: r.business || "", reviewer: name });
      console.log(`${id}: ${r.status}${r.id ? " → " + r.id : ""}${r.error ? " (" + r.error + ")" : ""}`);
      saveState(state);
    }
  } finally { saveState(state); unlock(); }
  const failed = Object.values(state.submissions).filter((x) => x.status === "failed" && Date.now() - Date.parse(x.at) < 10 * 60e3).length;
  if (failed) notifyDesktop(`${failed} brief${failed > 1 ? "s" : ""} failed to build`, "Run: node scripts/pitch-hub.mjs status");
  if (built) notifyDesktop(`${built} demo${built > 1 ? "s" : ""} waiting for your OK`, "Double-click \"Approve demos\" on your Desktop.");
}

/** What a customer would hit on the built demo (demo-check.mjs), as notes for the review card. A check that couldn't run
 *  says so: the reviewer must never read silence as a pass. hub.json "demoCheck": false turns it off. */
const TRIED = "Tried as a customer: ";
function tryDemo(cfg, id) {
  if (cfg.demoCheck === false) return [];
  const r = spawnSync(process.execPath, [join(HERE, "demo-check.mjs"), join(P.demos, id, "site"), "--biz", join(P.demos, id, "business.json"), "--json"],
    { encoding: "utf8", timeout: 180e3, env: { ...process.env, ...(cfg.playwrightDir ? { PLAYWRIGHT_DIR: cfg.playwrightDir } : {}) } });
  let rows; try { rows = JSON.parse(r.stdout); } catch { return [`${TRIED}not checked on this machine (it needs Chrome and playwright-core). Try the booking on your phone before you approve.`]; }
  return rows.filter((x) => ["fail", "unknown"].includes(x.state)).map((x) => `${TRIED}${x.state === "fail" ? "PROBLEM: " : "not checked: "}${x.what}. ${x.note || ""}`.trim());
}

/** The agent's plan for a built demo, kept beside it (demos/<id>/plan.json) and on the review card. */
function planDemo(cfg, state, id, { note = "" } = {}) {
  const d = state.demos[id];
  if (!d) return null;
  const brief = readJson(join(P.demos, id, "brief.json"), null);
  if (!brief) return null;
  d.notes = [...(d.notes || []).filter((n) => !n.startsWith(TRIED)), ...tryDemo(cfg, id)];
  const plan = { ...planBrief(cfg, brief, { note, notes: d.notes || [] }), at: now() };
  writeJson(join(P.demos, id, "plan.json"), plan);
  d.plan = plan; d.note = note || d.note || "";
  return plan;
}

// ---- briefs from Gemini (through the hub) ------------------------------------------------------------------------
const repPlanOf = (p) => (p ? { summary: p.summary, checks: (p.checks || []).slice(0, 4) } : undefined);

/** Put a build where its rep can see it: the demo's own files go to the hub (shared kit files are already there). */
export async function uploadDraft(client, sub, demoId) {
  const root = join(P.demos, demoId, "site/public"), kit = join(HERE, "../templates/omni-demo/public");
  const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
  const files = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : files.push(join(d, e.name)); };
  walk(root);
  await client.draftReset(sub);
  let n = 0;
  for (const f of files) {
    const rel = f.slice(root.length + 1).replace(/\\/g, "/");
    if (rel === "_headers" || rel === "robots.txt") continue;
    if (existsSync(join(kit, rel)) && hash(join(kit, rel)) === hash(f)) continue;   // served from /_kit/
    await client.draftPut(sub, rel, readFileSync(f), TYPES[extname(f)] || "application/octet-stream");
    n++;
  }
  return n;
}

/** The rep asked Gemini for changes: apply every request not done yet, rebuild, re-plan, and show them the new build. */
export async function applyRepEdits(cfg, client, id, { revise = reviseBrief, design = designEdit, log = console.log } = {}) {
  const x = await client.sub(id);
  const state = loadState(), s = state.submissions[id], d = s?.demo ? state.demos[s.demo] : null;
  const todo = (x.edits || []).slice(x.editsDone || 0);
  if (!d || !todo.length) return { status: "nothing" };
  let done = (x.edits || []).length;
  const dir = join(P.web, id);
  // Requests sent while this one is being made join it (see changeDemo), so they count as done with it.
  const more = async () => { const y = await client.sub(id); const add = (y?.edits || []).slice(done); done = Math.max(done, (y?.edits || []).length); todo.push(...add); return add.map((e) => e.text); };
  const r = await changeDemo(cfg, state, d, todo.map((e) => e.text).join("\n"), { revise, design, attachDir: existsSync(dir) ? dir : null, submission: id, more, log: (m) => log(`${id}: ${m}`) });
  if (!r.ok) {
    saveState(state);
    writeResult(cfg, id, { status: "draft", editsDone: done, editProblem: r.problems.join(" ").slice(0, 380) });
    log(`${id}: edit not made (${r.problems[0]})`);
    return { status: "edit-failed", problems: r.problems };
  }
  const nd = state.demos[d.id];
  nd.stage = "draft";
  // An edit to a live (or approved) demo is a new version for review; the live site stays until that's approved.
  if (["live", "approved"].includes(nd.status)) { nd.status = "live-update"; nd.pendingSubmission = id; }
  nd.edits = [...(d.edits || []), ...todo.map((e) => ({ by: "rep", instruction: e.text.slice(0, 600), changes: r.changes, at: now() }))];
  planDemo(cfg, state, d.id, { note: d.note || "" });
  const v = (s.draftV || 0) + 1; s.draftV = v;
  saveState(state);
  const files = await uploadDraft(client, id, d.id);
  writeResult(cfg, id, { status: "draft", demo: d.id, editsDone: done, editProblem: (r.problems || []).join(" ").slice(0, 380), draft: { v, files }, repPlan: repPlanOf(nd.plan) });
  log(`${id}: rep edit made (${r.changes.join("; ")})`);
  return { status: "draft", changes: r.changes };
}

/** The rep pressed send: the demo joins the review page. */
export function markForReview(id, note = "") {
  const state = loadState(), s = state.submissions[id], d = s?.demo ? state.demos[s.demo] : null;
  if (!d) return null;
  d.stage = "review"; d.sentAt = now(); if (note) d.sentNote = note;
  saveState(state);
  return d;
}

/** Fetch one Gemini submission (brief, note, photos) into web/<id>/, build it, plan it, and tell the rep where it is. */
export async function processWeb(cfg, client, id, { log = console.log, design = firstDesign, imagery = makeImagery, fresh = false } = {}) {
  const x = await client.sub(id);
  if (!x || !x.brief) return { status: "skipped" };
  const dir = join(P.web, id);
  mkdirSync(dir, { recursive: true });
  // Photos the reviewer attached on their machine (pitch-hub submit --photos) wait under _staged/<business> until the
  // build picks them up, so there is no race with the listener starting the job.
  const staged = join(P.web, "_staged", slugify(x.brief.business?.name || "") || "_");
  if (existsSync(staged)) { for (const f of readdirSync(staged)) if (!existsSync(join(dir, f))) cpSync(join(staged, f), join(dir, f)); rmSync(staged, { recursive: true, force: true }); }
  for (let n = 1; n <= (x.photos || 0); n++) {
    const f = join(dir, `photo-${n}.jpg`);
    if (existsSync(f)) continue;
    try { const p = await client.photo(id, n); writeFileSync(join(dir, `photo-${n}${p.type === "image/png" ? ".png" : p.type === "image/webp" ? ".webp" : ".jpg"}`), p.bytes); } catch { /* next time */ }
  }
  writeJson(join(dir, "brief.json"), x.brief);
  writeJson(join(dir, "meta.json"), { from: cfg.reps?.[x.rep]?.emails?.[0] || "", rep: x.rep, web: true, at: new Date(x.at).toISOString(), note: x.note || "", photos: x.photos || 0 });
  const state = loadState();
  const prev = state.submissions[id];
  if (!prev && x.status === "received") await client.status(id, { status: "planning", from: ["received"] }).catch(() => {});
  // A rebuild (new photos) starts from the demo's current brief, so the rep's edits so far are kept.
  const current = prev?.demo ? readJson(join(P.demos, prev.demo, "brief.json"), null) : null;
  let r;
  // fresh: an existing demo goes through the whole first-build path again (AI pictures, art-directed design), keeping
  // its id, the rep's link and the brief with their edits. Used when the pipeline improved after it was built.
  const isNew = !prev?.demo || fresh;
  if (fresh && prev?.demo) for (const d of ["design", "imagery", "_imagery-work", "_src/sourced"]) rmSync(join(P.demos, prev.demo, d), { recursive: true, force: true });
  const build = (opts = {}) => buildDemo({ cfg, state, text: JSON.stringify(current || x.brief), repKey: x.rep, attachDir: dir, submission: id, id: prev?.demo || undefined, ...opts });
  try { r = await build(isNew ? { reel: false, source: fresh } : {}); }
  catch (e) { r = { status: "failed", error: String(e.message || e).slice(0, 300) }; }
  // A new demo gets its AI pictures before anyone sees it (references/demo-floor.md): the art director makes the hero
  // plate from their own photos under the reviewer's spend grant, then the demo is built again around them.
  if (r.status === "review" && isNew) {
    let im = { made: [], notes: [], skipped: "" };
    try { im = await imagery(cfg, join(P.demos, r.id), { first: true, log: (m) => log(`${id}: ${m}`) }); }
    catch (e) { im = { made: [], notes: [`AI pictures failed: ${String(e.message || e).slice(0, 160)}`] }; }
    try { r = await build({ id: r.id }); } catch (e) { r = { status: "failed", error: String(e.message || e).slice(0, 300) }; }
    if (r.status === "review") {
      const dd = state.demos[r.id];
      dd.imageryUsd = Number(((dd.imageryUsd || 0) + (im.spentUsd || 0)).toFixed(4));
      dd.notes = [...(dd.notes || []), ...(im.skipped ? [`no AI pictures: ${im.skipped}`] : []), ...(im.notes || [])];
      if (im.made?.length) log(`${id}: AI pictures ${im.made.join(", ")} (${(im.spentUsd || 0).toFixed(2)})`);
      else log(`${id}: no AI pictures: ${[im.skipped, ...(im.notes || [])].filter(Boolean).join("; ").slice(0, 400) || "none planned"}`);
    }
  }
  // The first preview is art-directed, not the plain kit: the design agent studies the creative-studio skills and gives
  // this business its own look. It runs again when the rep's photos arrive after it, until the rep's first edit (from
  // then on the look is theirs and only changes when they ask).
  let designNote = "";
  if (r.status === "review" && !cfg.agent?.off && cfg.agent?.firstDesign !== false) {
    const dd = state.demos[r.id], ddir = join(P.demos, r.id), photos = x.photos || 0;
    const fresh = !existsSync(join(ddir, "design/site.html"));
    const morePhotos = !fresh && !(dd.edits || []).length && photos > (dd.designPhotos ?? photos);
    if (fresh || morePhotos) {
      if (morePhotos) rmSync(join(ddir, "design"), { recursive: true, force: true }), scaffoldDemo(ddir);
      log(`${id}: designing the first preview${morePhotos ? " again with the new photos" : ""}`);
      const v = design(cfg, ddir, readJson(join(ddir, "brief.json"), x.brief), { note: x.note || "", rebuild: () => scaffoldDemo(ddir), log: (m) => log(`${id}: ${m}`) });
      if (v.ok) { dd.designPhotos = photos; dd.design = { by: "agent", summary: v.summary, at: now() }; }
      else { designNote = v.limit ? v.problems[0] : "The first design pass didn't pass its checks, so this preview is the plain version. Ask for any look you want and it will be designed."; dd.design = { by: "kit", problem: v.problems[0], at: now() }; log(`${id}: first design not made (${v.problems[0]})`); }
    }
  }
  if (r.status === "review") planDemo(cfg, state, r.id, { note: x.note || "" });
  state.submissions[id] = { ...(prev || {}), done: true, status: r.status, demo: r.id || prev?.demo || null, rep: x.rep, web: true, photos: x.photos || 0, at: now(), ...(r.error ? { error: r.error } : {}) };
  // A demo the reviewer built for a rep (pitch-hub submit --send) goes straight in for approval once it's built.
  if (r.status === "review") state.demos[r.id].stage = x.status === "review" || x.autoSend ? "review" : "draft";
  saveState(state);
  if (r.status === "review") {
    const files = await uploadDraft(client, id, r.id);
    const d = state.demos[r.id], v = (prev?.draftV || 0) + 1;
    state.submissions[id].draftV = v; saveState(state);
    if (x.autoSend && d.stage === "review" && !prev?.demo) notifyDesktop(`${d.name} is built`, "It's ready for your OK. Open \"Approve demos\" on your Desktop.");
    writeResult(cfg, id, { status: d.stage === "review" ? "review" : "draft", demo: r.id, draft: { v, files }, repPlan: repPlanOf(d.plan), ...(designNote ? { editProblem: designNote.slice(0, 380) } : {}) });
  } else writeResult(cfg, id, r.status === "needs-fix" ? { status: "needs-fix", problems: r.problems } : { status: "failed" });
  log(`${id}: ${r.status}${r.id ? " → " + r.id : ""}${r.error ? " (" + r.error + ")" : ""}`);
  return r;
}

// ---- multi-run: each lead builds in its own process, several at once -----------------------------------------------
// The listener stays connected and hands every job to a child process (pitch-hub.mjs work <submission> <why>), up to
// hub.json maxRuns at once (default 3). One submission is never worked on by two runs at once: its jobs wait their turn
// and repeats of a waiting job collapse into one. State saves merge per demo and per submission (saveState).
const RUN_BUSY = 75;   // a child's exit code for "someone else holds this one; try again shortly"
const runFile = (id) => join(HUB, "runs", `${id}.json`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Demos being built right now by another process (approve waits for them, so it never copies a half-built folder). */
export function demosInRun() {
  const dir = join(HUB, "runs"), out = new Set();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) { const r = readJson(join(dir, f), null); if (r?.demo && r.pid !== process.pid && alive(r.pid)) out.add(r.demo); }
  return out;
}
export function makeRunner({ max = 3, run, log = () => {} }) {
  const pending = new Map(), running = new Set();   // id → [why, ...] in order, no repeats
  const pump = () => {
    for (const [id, whys] of pending) {
      if (running.size >= max) return;
      if (running.has(id)) continue;
      const why = whys.shift(); if (!whys.length) pending.delete(id);
      running.add(id);
      Promise.resolve().then(() => run(id, why)).catch((e) => { log(`${id}: ${e.message}`); return {}; })
        .then((r) => { running.delete(id); if (r?.retry) setTimeout(() => add(id, why), r.retry); pump(); });
    }
  };
  const add = (id, why) => { const w = pending.get(id) || []; if (!w.includes(why)) w.push(why); pending.set(id, w); pump(); };
  return { add, has: (id) => pending.has(id) || running.has(id), running: () => [...running], waiting: () => [...pending.keys()] };
}

/** One job for one submission, in its own process: a new brief, new photos, the rep's changes, or the rep's send. */
export async function handleOne(cfg, client, id, why, { log = console.log } = {}) {
  const mine = runFile(id), cur = readJson(mine, null);
  if (cur?.pid && cur.pid !== process.pid && alive(cur.pid)) return { retry: 20e3 };
  const st0 = loadState(), s0 = st0.submissions[id];
  writeJson(mine, { pid: process.pid, why, demo: s0?.demo || null, at: now() });
  let selfPublish = null;
  try {
    if (why === "edit") {
      const r = await applyRepEdits(cfg, client, id, { log });
      if (r.status === "edit-failed") notifyDesktop("A rep's change didn't build", "Run: node scripts/pitch-hub.mjs status");
    } else if (why === "review") {
      const x = await client.sub(id), d = markForReview(id, x.sentNote || "");
      await client.status(id, { status: "review", seen: true }).catch(() => {});
      // The reviewer approves a demo once; after that the rep's own updates go live when they send them
      // (hub.json repLiveEdits: false puts every update back on the review page).
      if (d?.status === "live-update" && cfg.repLiveEdits !== false) selfPublish = d;
      else {
        if (d) notifyDesktop(`${cfg.reps?.[d.rep]?.name || "A rep"} sent ${d.name} for your OK`, "The plan and preview are ready. Open \"Approve demos\" on your Desktop.");
        log(`${id}: sent for approval`);
      }
    } else {
      const d = s0?.demo ? st0.demos[s0.demo] : null;
      // New photos rebuild a demo that is still waiting for review; once it's approved, denied or needs a fix they wait.
      if (s0 && why === "photo" && !(d && ["ready", "live-update"].includes(d.status))) return {};
      if (s0 && why === "new") return {};
      const r = await processWeb(cfg, client, id, { log });
      if (r.status === "review" && loadState().demos[r.id]?.stage === "review") notifyDesktop(`New photos for ${r.business}`, "The preview is rebuilt. Open \"Approve demos\".");
      else if (r.status === "failed") notifyDesktop("A brief from Gemini failed to build", "Run: node scripts/pitch-hub.mjs status");
    }
  } finally { if (readJson(mine, null)?.pid === process.pid) rmSync(mine, { force: true }); }
  if (selfPublish) {
    const who = cfg.reps?.[selfPublish.rep]?.name || "The rep";
    let r;
    // Another lead may be publishing at this moment: wait for it (up to about 5 minutes) rather than drop the update.
    for (let i = 0; i < 20; i++) {
      r = await decide(cfg, selfPublish.id, "approve", "", { approver: `${who} (own update)` });
      if (r.ok || !/try again/i.test(r.message || "")) break;
      await new Promise((res) => setTimeout(res, 15e3));
    }
    log(`${id}: ${who}'s update to a live demo ${r.ok ? (r.published === false ? "approved, publish failed" : "published") : "not published: " + r.message}`);
    notifyDesktop(`${who} updated ${selfPublish.name}`, r.ok && r.published !== false ? "It's live now. Nothing for you to do." : "The update didn't publish. Run: node scripts/pitch-hub.mjs status");
  }
  await flushOutbox(cfg, client).catch(() => {});
  return {};
}

/** Stay connected to the hub: a WebSocket says when a brief or photo lands, a 60-second poll catches anything missed. */
async function listen(cfg) {
  const client = hubClient(cfg);
  if (!client) die(`no signing key yet; run: node scripts/pitch-hub.mjs install`);
  const log = (m) => console.log(`${new Date().toLocaleTimeString()} ${m}`);
  const pidFile = join(HUB, "listen.pid"), other = readJson(pidFile, null);
  if (other?.pid && other.pid !== process.pid) { try { process.kill(other.pid, 0); log(`another listener is running (pid ${other.pid}); exiting`); return; } catch { /* stale */ } }
  writeJson(pidFile, { pid: process.pid, at: now() });
  const queue = new Map();   // submission id → timer (a burst of photos becomes one rebuild)
  let busy = Promise.resolve();   // the agency-app sync, one at a time
  const max = Math.max(1, Math.min(6, Number(cfg.maxRuns ?? 3) || 3));
  const runner = makeRunner({ max, log, run: (id, why) => new Promise((res) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "work", id, why, "--hub", HUB], { cwd: cfg.repo || process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    const out = (c) => { buf += c; const lines = buf.split(/\r?\n/); buf = lines.pop(); for (const l of lines) if (l.trim()) console.log(l); };
    child.stdout.on("data", out); child.stderr.on("data", out);
    child.on("error", (e) => { log(`${id}: couldn't start its run (${e.message})`); res({ retry: 60e3 }); });
    child.on("exit", (code) => { if (buf.trim()) console.log(buf); res(code === RUN_BUSY ? { retry: 20e3 } : {}); if (code && code !== RUN_BUSY) log(`${id}: its run stopped (exit ${code})`); });
  }) });
  log(`running up to ${max} lead${max > 1 ? "s" : ""} at once`);
  // A rep's requests settle first: each new one restarts a short quiet wait (hub.json editSettleSec, default 20 s,
  // never more than 2 minutes from the first), so several quick requests start as one pass. Ones sent after the pass
  // has started are folded into it before the design step (changeDemo's more()).
  const settle = Math.max(0, Number(cfg.editSettleSec ?? 20)) * 1e3, firstAt = new Map();
  const work = (id, why, delay = 0) => {
    clearTimeout(queue.get(id));
    if (why === "edit") {
      const t0 = firstAt.get(id) ?? Date.now(); firstAt.set(id, t0);
      delay = Math.max(delay, Math.min(settle, t0 + 120e3 - Date.now()));
    }
    queue.set(id, setTimeout(() => { queue.delete(id); firstAt.delete(id); runner.add(id, why); }, Math.max(0, delay)));
  };
  const poll = async () => {
    writeFileSync(join(HUB, "listen.alive"), now());
    try {
      await flushOutbox(cfg, client);
      const done = loadState().submissions;
      for (const p of await client.pending()) {
        if (queue.has(p.id) || runner.has(p.id)) continue;
        if (p.status === "received" && !done[p.id]) work(p.id, "new");
        else if (p.status === "editing" && done[p.id]) work(p.id, "edit");
        else if (p.status === "review" && done[p.id]) work(p.id, "review");
      }
    } catch (e) { log(`poll: ${e.message}`); }
    // The agency app's demo screens: push what changed, apply the decisions made there. Queued behind any build.
    if (cfg.omniApp?.origin && existsSync(P.omniKey)) {
      busy = busy.then(async () => {
        const app = omniClient({ origin: cfg.omniApp.origin, keyFile: P.omniKey });
        const st = loadState();
        const preview = (d) => { const sub = d.pendingSubmission || d.submission; return isWeb(sub) && cfg.opsKey && existsSync(P.key) ? reviewLink(P.key, cfg.host, sub) : null; };
        const r = await omniSync(cfg, st, { client: app, decide: (id, act, note, who) => decide(cfg, id, act, note, who), preview, briefOf: (id) => readJson(join(P.demos, id, "brief.json"), null), loadState, log });
        const fresh = loadState(); fresh.omni = st.omni; saveState(fresh);
        if (r.applied) notifyDesktop("Decision from the agency app", `${r.applied} demo decision(s) applied.`);
      }).catch((e) => log(`omni-app: ${e.message}`));
    }
  };
  let backoff = 2e3;
  const connect = () => {
    let ws, ping;
    try { ws = new WebSocket(client.listenUrl()); } catch (e) { log(`socket: ${e.message}`); setTimeout(connect, backoff); return; }
    ws.addEventListener("open", () => { backoff = 2e3; log(`connected to https://${cfg.host}/`); ping = setInterval(() => { try { ws.send("ping"); } catch { /* closing */ } }, 30e3); poll(); });
    ws.addEventListener("message", (e) => {
      let m; try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.type === "new") work(m.id, "new", 1500);
      if (m.type === "photo") work(m.id, "photo", 25e3);
      if (m.type === "edit") work(m.id, "edit", 500);
      if (m.type === "review") work(m.id, "review", 500);
    });
    ws.addEventListener("close", () => { clearInterval(ping); log(`disconnected; retrying in ${Math.round(backoff / 1000)} s`); setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 120e3); });
    ws.addEventListener("error", () => { try { ws.close(); } catch { /* already */ } });
  };
  connect();
  setInterval(poll, 60e3);
  await new Promise(() => {});   // runs until the task stops it
}

function notifyDesktop(title, body) {
  if (platform() !== "win32") return;
  const ps = `[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]>$null;` +
    `$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(1);$t=$x.GetElementsByTagName('text');` +
    `$t.Item(0).AppendChild($x.CreateTextNode(${JSON.stringify(title).replace(/\$/g, "")}))>$null;$t.Item(1).AppendChild($x.CreateTextNode(${JSON.stringify(body).replace(/\$/g, "")}))>$null;` +
    `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Demo hub').Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
  spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 15000, windowsHide: true });
}

// ---- approve, snapshot, publish ------------------------------------------------------------------------------
function snapshot(id) {
  const src = join(P.demos, id), dst = join(P.live, id);
  rmSync(dst, { recursive: true, force: true });
  mkdirSync(dst, { recursive: true });
  cpSync(join(src, "site/public"), join(dst, "public"), { recursive: true });
  cpSync(join(src, "site/src/business.js"), join(dst, "worker-biz.js"));
  if (existsSync(join(src, "reel.mp4"))) cpSync(join(src, "reel.mp4"), join(dst, "reel.mp4"));
}

export function approveDemo(cfg, state, id) {
  const d = state.demos[id];
  if (!d || !["ready", "live-update"].includes(d.status)) throw new Error(`${id} isn't waiting for approval`);
  const no = dncMatch(readShared(P.dnc, []), { business: d.name, phone: d.contact?.phone });
  if (no) throw new Error(`${d.name}: ${dncWhy(no)}`);
  snapshot(id);
  const days = Number(cfg.days) || 30;
  d.status = "approved"; d.approvedAt = now(); d.expiresAt = new Date(Date.now() + days * 86400e3).toISOString();
  if (d.pendingSubmission) { d.submission = d.pendingSubmission; delete d.pendingSubmission; }
  return d;
}
export function rejectDemo(cfg, state, id, note) {
  const d = state.demos[id];
  if (!d) throw new Error(`no demo ${id}`);
  const wasLive = d.status === "live-update";
  d.status = wasLive ? "live" : "rejected"; d.rejectedAt = now();
  // Turning down an update to a live demo leaves the live one up, and the rep can keep editing it.
  if (wasLive) writeResult(cfg, d.pendingSubmission || d.submission, { status: "live", url: demoUrl(cfg, id), updateNote: String(note || "turned down").slice(0, 600) });
  else writeResult(cfg, d.pendingSubmission || d.submission, { status: "rejected", business: d.name, note: String(note || "").slice(0, 600), reviewer: cfg.reviewer || "" });
  delete d.pendingSubmission;
}

/** Edit: the agent rewrites the brief to the reviewer's instruction, the demo rebuilds and is planned again, and the
 *  card comes back for another look. The rep sees "being updated" meanwhile (Gemini briefs only). */
export async function editDemo(cfg, id, instruction, { revise = reviseBrief, design = designEdit } = {}) {
  instruction = String(instruction || "").trim();
  if (!instruction) return { ok: false, message: "Say what should change." };
  if (!lock("edit")) return { ok: false, message: "A build or publish is running; try again in a minute." };
  try {
    const state = loadState(), d = state.demos[id];
    if (!d || !["ready", "live-update"].includes(d.status)) return { ok: false, message: `${id} isn't waiting for review.` };
    const sub = d.pendingSubmission || d.submission, web = isWeb(sub);
    if (web) writeResult(cfg, sub, { status: "changes" });
    const folder = web ? join(P.web, sub) : sub && cfg.inbox ? join(cfg.inbox, sub) : null;
    const r = await changeDemo(cfg, state, d, instruction, { revise, design, attachDir: folder && existsSync(folder) ? folder : null, submission: sub });
    if (!r.ok) { saveState(state); if (web) writeResult(cfg, sub, { status: "review", demo: id }); return { ok: false, message: r.problems.join("\n") }; }
    state.demos[id].edits = [...(d.edits || []), { instruction: instruction.slice(0, 600), changes: r.changes, at: now() }];
    planDemo(cfg, state, id, { note: d.note || "" });
    saveState(state);
    if (web) {
      const client = hubClient(cfg);   // the rep's preview follows the reviewer's change too
      let draft; try { if (client) { const v = (state.submissions[sub]?.draftV || 0) + 1; draft = { v, files: await uploadDraft(client, sub, id) }; state.submissions[sub] = { ...(state.submissions[sub] || {}), draftV: v }; saveState(state); } } catch { /* the status still goes */ }
      writeResult(cfg, sub, { status: "review", demo: id, ...(draft ? { draft } : {}) });
    }
    return { ok: true, reload: true, message: `Changed: ${r.changes.join("; ") || "done"}.${r.problems?.length ? " " + r.problems.join(" ") : ""} Rebuilt and planned again; reloading.` };
  } finally { unlock(); }
}

/** Rebuild the hub from every approved and live demo, deploy it, then tell the reps (through result.json). */
export function publish(cfg, state, { dryRun = false, log = console.log } = {}) {
  const t = Date.now();
  for (const d of Object.values(state.demos)) if (d.status === "live" && d.expiresAt && Date.parse(d.expiresAt) < t) d.status = "expired";
  const going = Object.values(state.demos).filter((d) => ["live", "live-update", "approved", "expired"].includes(d.status) && existsSync(join(P.live, d.id, "worker-biz.js")));
  const demos = going.map((d) => ({ ...d, liveDir: join(P.live, d.id), liveAt: d.liveAt || now() }));
  const built = assembleHub({ out: P.site, demos, cfg });
  const stamp = randomBytes(8).toString("hex");   // proves which build the live hub serves (see liveServes)
  writeFileSync(join(P.site, "public/_kit/build.txt"), stamp);
  const cap = capacity({ files: built.files, demos: demos.length, plan: cfg.plan });
  log(`hub: ${demos.length} demo(s), ${built.files} files of ${cap.limit.toLocaleString()} (room for about ${cap.more.toLocaleString()} more)`);
  if (built.tooBig.length) log(`skipped files over 25 MiB: ${built.tooBig.join(", ")}`);
  if (built.files > cap.limit) return { ok: false, log: "the hub is over Cloudflare's file limit; retire old demos first" };
  if (!cfg.deploy) { log(`no deploy command set (init --deploy "..."); the Worker is ready in ${P.site}`); return { ok: false, notDeployed: true }; }
  const command = cfg.deploy + (dryRun ? " --dry-run" : "");
  log(`deploying: ${command}`);
  const r = spawnSync(command, { shell: true, encoding: "utf8", timeout: 600e3, cwd: cfg.repo || process.cwd() });
  const out = ((r.stdout || "") + (r.stderr || "")).trim();
  log(out.split("\n").slice(-25).join("\n"));
  let ok = r.status === 0;
  // Known Cloudflare fault (2026-12-15): on a Worker with a Durable Object, wrangler's last step (POST
  // /workers/scripts/<name>/subdomain) answers 500 / code 10013 although the new version is already active. Count the
  // deploy only if that is the sole error and the live hub now serves this exact build; any other failure stays failed.
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  if (!ok && !dryRun && /\/subdomain\) failed[\s\S]*code: 10013/.test(plain) && (plain.match(/\[ERROR\]/g) || []).length === 1 && /Uploaded \S+ \(/.test(plain)) {
    ok = liveServes(cfg, stamp);
    log(ok ? `the deploy's workers.dev step hit Cloudflare's 10013 fault, but https://${cfg.host}/ now serves this build (${stamp}); counting it as live`
           : `deploy failed and https://${cfg.host}/ is not serving this build`);
  }
  if (!ok || dryRun) return { ok, dryRun, log: out };
  for (const d of Object.values(state.demos)) {
    if (d.status !== "approved") continue;
    d.status = "live"; d.liveAt = now();
    writeResult(cfg, d.submission, { status: "live", business: d.name, url: demoUrl(cfg, d.id), repPage: repUrl(cfg, d.rep), lead: d.talk?.lead, tryIt: d.talk?.tryIt, toConfirm: d.talk?.toConfirm, expiresAt: d.expiresAt, reel: !!d.reel, updateNote: "" });
  }
  return { ok: true, log: out };
}

// True when https://<host>/_kit/build.txt returns this build's stamp (retries ~60 s while the edge catches up).
function liveServes(cfg, stamp) {
  // Resolves through public DNS: a home router may still cache "no such host" for a just-added domain.
  const code = `const https=require("node:https"),{Resolver}=require("node:dns");const res=new Resolver();res.setServers(["1.1.1.1","8.8.8.8"]);
const host=${JSON.stringify(cfg.host)},want=${JSON.stringify(stamp)};
const lookup=(h,o,cb)=>res.resolve4(h,(e,a)=>e?cb(e):o&&o.all?cb(null,a.map(x=>({address:x,family:4}))):cb(null,a[0],4));
const get=()=>new Promise(ok=>{const q=https.get({host,path:"/_kit/build.txt?t="+Date.now(),lookup,headers:{"cache-control":"no-cache"},timeout:15000},r=>{let b="";r.on("data",d=>b+=d);r.on("end",()=>ok(r.statusCode===200&&b.trim()===want))});q.on("error",()=>ok(false));q.on("timeout",()=>q.destroy())});
(async()=>{for(let i=0;i<12;i++){if(await get())process.exit(0);await new Promise(z=>setTimeout(z,5000))}process.exit(1)})()`;
  return spawnSync(process.execPath, ["-e", code], { timeout: 120e3 }).status === 0;
}

// ---- the review page (local only, opened from your own terminal) -----------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".txt": "text/plain", ".svg": "image/svg+xml", ".json": "application/json", ".mp4": "video/mp4" };

function planBlock(p) {
  if (!p) return "";
  const list = (title, items) => (items?.length ? `<p class="pl-h">${title}</p><ul class="pl">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  return `<section class="plan"><p class="pl-top"><span class="tag ${p.verdict === "ready" ? "ready" : "upd"}">${p.verdict === "ready" ? "Plan: ready" : "Plan: fix first"}</span><span class="by">${p.by === "agent" ? "by the agent" : `from the brief's checks${p.agentProblem ? ` (${esc(p.agentProblem)})` : ""}`}</span></p>
  <p class="sum">${esc(p.summary)}</p>${p.angle ? `<p class="angle"><b>Lead with</b> ${esc(p.angle)}</p>` : ""}${list("Look at", p.checks)}${list("Watch out", p.risks)}</section>`;
}

function reviewPage(cfg, state, key, side = "") {
  const waiting = Object.values(state.demos).filter((d) => ["ready", "live-update"].includes(d.status) && d.stage !== "draft").sort((a, b) => Date.parse(a.builtAt) - Date.parse(b.builtAt));
  const drafting = Object.values(state.demos).filter((d) => ["ready", "live-update"].includes(d.status) && d.stage === "draft");
  const live = Object.values(state.demos).filter((d) => d.status === "live").sort((a, b) => Date.parse(b.liveAt) - Date.parse(a.liveAt));
  const rep = (k) => esc(cfg.reps?.[k]?.name || k);
  const card = (d) => `<article class="c" data-id="${esc(d.id)}">
  <div class="phone"><iframe src="${side}/preview/${esc(d.id)}/" title="${esc(d.name)} preview" loading="lazy"></iframe></div>
  <div class="body">
    <h2>${esc(d.name)}</h2>
    <p class="k"><span class="tag${d.status === "live-update" ? " upd" : ""}">${d.status === "live-update" ? "Update to a live demo" : "New demo"}</span> from ${rep(d.rep)} · ${esc(new Date(d.builtAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }))}</p>
    <p class="m">${esc(d.city)} · goes live at <code>${esc(demoUrl(cfg, d.id))}</code> for ${esc(String(cfg.days || 30))} days</p>
    <p class="row"><a href="${side}/preview/${esc(d.id)}/" target="_blank">Open full size</a>${d.reel ? `<a href="${side}/reel/${esc(d.id)}" target="_blank">Watch the reel</a>` : ""}</p>
    ${d.note ? `<p class="note"><b>${rep(d.rep)}'s note</b> ${esc(d.note)}</p>` : ""}${d.sentNote ? `<p class="note"><b>When ${rep(d.rep)} sent it</b> ${esc(d.sentNote)}</p>` : ""}
    ${planBlock(d.plan)}
    ${d.notes?.length ? `<ul class="notes">${d.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : `<p class="ok">The build reported no warnings.</p>`}
    ${(d.edits || []).length ? `<details><summary>Edits so far (${d.edits.length})</summary><ul>${d.edits.map((e) => `<li>${esc(e.instruction)}${e.changes?.length ? `: ${esc(e.changes.join("; "))}` : ""}</li>`).join("")}</ul></details>` : ""}
    <details><summary>What ${rep(d.rep)} will be told to try</summary><ol>${(d.talk?.tryIt || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ol></details>
    <div class="act"><button class="go" data-act="approve">Approve and publish</button>
    <button class="no" data-open="edit">Edit…</button><button class="no" data-open="reject">Deny…</button></div>
    <form class="ask" data-form="edit" hidden><label>What should change? <textarea name="text" rows="3" required placeholder="e.g. Use the Saturday hours from their Google listing and lead with walk-ins"></textarea></label>
    <div class="act"><button class="go" type="submit">Make the change</button><button class="no" type="button" data-close>Cancel</button></div><p class="hint">The agent rewrites the brief, the demo rebuilds, and this card comes back for another look.</p></form>
    <form class="ask" data-form="reject" hidden><label>Why not? ${rep(d.rep)} sees this. <textarea name="text" rows="3" required placeholder="e.g. They closed in November; pick another salon"></textarea></label>
    <div class="act"><button class="go bad" type="submit">Deny</button><button class="no" type="button" data-close>Cancel</button></div></form>
    <div class="out" hidden></div>
  </div></article>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Approve demos</title>
<meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark">
<style>
:root{--bg:#f6f2ea;--paper:#fffdf8;--ink:#1d1a16;--ink2:#5d564c;--line:#e6ded0;--gold:#8a5f1f;--chip:#f1e8d8;--ok:#2f6f48;--bad:#a8432f;--serif:"Iowan Old Style","Palatino Linotype",Georgia,serif;--sans:-apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;--out:cubic-bezier(.22,1,.36,1)}
@media (prefers-color-scheme:dark){:root{--bg:#13110e;--paper:#1c1915;--ink:#f3ece0;--ink2:#b3a998;--line:#302a23;--gold:#e0b977;--chip:#28221b;--ok:#8fd1a6;--bad:#f0a08e}}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.w{max-width:1100px;margin:0 auto;padding:44px 24px 80px}
h1{font:400 clamp(34px,5vw,44px)/1.08 var(--serif);letter-spacing:-.015em;margin:0 0 8px}.lede{color:var(--ink2);margin:0 0 28px;max-width:62ch}
.c{display:grid;grid-template-columns:300px minmax(0,1fr);gap:28px;background:var(--paper);border:1px solid var(--line);border-radius:20px;padding:20px;margin-bottom:18px;box-shadow:0 1px 0 rgba(0,0,0,.03),0 18px 40px -28px rgba(40,25,5,.35);transition:opacity .3s var(--out)}
.phone{width:300px;height:600px;border-radius:30px;overflow:hidden;border:8px solid #1d1a16;background:#000;box-shadow:0 24px 50px -24px rgba(0,0,0,.5)}
.phone iframe{width:390px;height:780px;border:0;transform:scale(.7282);transform-origin:0 0}
.body{min-width:0;padding-top:4px}
h2{font:400 30px/1.15 var(--serif);margin:0;text-wrap:balance}
.k{margin:8px 0 0;color:var(--ink2);font-size:14px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.tag{display:inline-flex;align-items:center;min-height:24px;padding:0 10px;border-radius:999px;background:var(--chip);color:var(--ink);font-weight:600;font-size:13px}.tag.upd{color:var(--gold)}
.m{color:var(--ink2);margin:6px 0 12px}.m code{font-size:13px;overflow-wrap:anywhere}
.row{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0}.row a{display:inline-flex;align-items:center;min-height:44px;color:var(--gold);font-weight:600;text-underline-offset:.2em}
.notes{margin:10px 0 14px;padding-left:18px;color:var(--ink2)}.notes li{margin:4px 0}.ok{color:var(--ok);margin:8px 0}.warn{color:var(--bad)}
details{margin:12px 0;color:var(--ink2)}summary{cursor:pointer;color:var(--ink);font-weight:600;min-height:44px;display:flex;align-items:center}
.act{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}.act button{min-height:48px;font:600 15px var(--sans);border-radius:999px;padding:0 22px;cursor:pointer;border:1px solid var(--line);transition:background-color .2s var(--out),border-color .2s var(--out),transform .15s var(--out)}
.act button:active{transform:scale(.97)}.act button[disabled]{opacity:.5;cursor:progress}
.go{background:var(--ink);color:var(--bg);border-color:var(--ink)!important}.go:hover{background:color-mix(in oklab,var(--ink) 86%,var(--gold))}
.no{background:transparent;color:var(--ink)}.no:hover{border-color:var(--ink)}
.out{margin-top:14px;white-space:pre-wrap;font:12px/1.5 ui-monospace,Consolas,monospace;background:var(--chip);color:var(--ink);border-radius:12px;padding:12px 14px;max-height:260px;overflow:auto}
.plan{margin:14px 0;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:color-mix(in oklab,var(--chip) 55%,var(--paper))}
.pl-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px}.by{color:var(--ink2);font-size:13px}.tag.ready{color:var(--ok)}
.sum{margin:0 0 8px}.angle{margin:0 0 8px;color:var(--ink2)}.angle b,.note b{display:block;color:var(--gold);font-size:13px}
.pl-h{margin:10px 0 2px;font-weight:600;font-size:13px;color:var(--ink2)}.pl{margin:0;padding-left:18px}.pl li{margin:3px 0}
.note{margin:10px 0;color:var(--ink2)}
.ask{margin-top:14px}.ask label{display:grid;gap:6px;font-weight:600;font-size:14px}.ask textarea{font:15px/1.5 var(--sans);padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);resize:vertical}
.ask .act{margin-top:10px}.hint{margin:8px 0 0;color:var(--ink2);font-size:13px}.go.bad{background:var(--bad);border-color:var(--bad)!important}
.done{opacity:.55}.live{margin-top:40px}.live h2{font:600 15px/1.4 var(--sans);margin:0 0 6px}.live ul{margin:0;padding-left:18px}.live li{margin:4px 0}.live a{color:var(--gold)}
@media (max-width:760px){.c{grid-template-columns:minmax(0,1fr)}.phone{margin:0 auto}.act button{flex:1}}
@media (prefers-reduced-motion:reduce){.c,.act button{transition:none}}
</style></head><body><div class="w">
<h1>Approve demos</h1><p class="lede">${waiting.length ? `${waiting.length} waiting. Read the plan, click through the preview, then <b>Approve and publish</b>, <b>Edit</b> (say what to change; the agent redoes it) or <b>Deny</b>.` : "Nothing waiting. A brief from Gemini shows up here about a minute after the rep sends it."}</p>
${waiting.map(card).join("\n")}
${drafting.length ? `<section class="live"><h2>With the rep (${drafting.length})</h2><p class="m">Still being shaped by the rep in Gemini; they land here when they send them.</p><ul>${drafting.map((d) => `<li>${esc(d.name)} · ${rep(d.rep)} · ${(d.edits || []).filter((e) => e.by === "rep").length} change(s) so far</li>`).join("")}</ul></section>` : ""}
${live.length ? `<section class="live"><h2>Live now (${live.length})</h2><ul>${live.map((d) => `<li><a href="${esc(demoUrl(cfg, d.id))}" target="_blank">${esc(d.name)}</a> · ${rep(d.rep)} · ends ${esc(new Date(d.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</li>`).join("")}</ul></section>` : ""}
</div><script>
const KEY=${JSON.stringify(key)};
async function act(c,act,note){const out=c.querySelector(".out");c.querySelectorAll("button,textarea").forEach(x=>x.disabled=true);out.hidden=false;
out.textContent=act==="approve"?"Publishing… (about a minute)":act==="edit"?"The agent is making the change and the demo is rebuilding… (a minute or two)":"Telling the rep…";
try{const r=await fetch("/act",{method:"POST",headers:{"content-type":"application/json","x-key":KEY},body:JSON.stringify({id:c.dataset.id,act,note})});
const j=await r.json();out.textContent=j.message+(j.log?"\\n\\n"+j.log:"");
if(j.ok&&j.reload){setTimeout(()=>location.reload(),1200);return;}if(j.ok)c.classList.add("done");else c.querySelectorAll("button,textarea").forEach(x=>x.disabled=false);}
catch(err){out.textContent="Lost the local server: "+err;}}
document.addEventListener("click",e=>{const c=e.target.closest(".c");if(!c)return;
const b=e.target.closest("[data-act]");if(b){act(c,b.dataset.act,"");return;}
const o=e.target.closest("[data-open]");if(o){c.querySelectorAll("[data-form]").forEach(f=>f.hidden=f.dataset.form!==o.dataset.open);c.querySelector('[data-form="'+o.dataset.open+'"] textarea').focus();return;}
if(e.target.closest("[data-close]"))e.target.closest("form").hidden=true;});
document.addEventListener("submit",e=>{const f=e.target.closest("[data-form]");if(!f)return;e.preventDefault();act(f.closest(".c"),f.dataset.form,f.elements.text.value.trim());});
</script></body></html>`;
}

async function approveServer(cfg) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) die("approve opens only from your own terminal (double-click \"Approve demos\"), so nobody else can press it for you.", 3);
  const { url } = await startReviewServer(cfg);
  console.log(`Review page: ${url}\nLeave this window open while you review; close it when you're done.`);
  const opener = platform() === "win32" ? ["cmd", ["/c", "start", "", url]] : platform() === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(opener[0], opener[1], { stdio: "ignore", detached: true }).unref();
}

/** The local review server: 127.0.0.1, random ports, and actions need the per-run key baked into the page. Demos run on a second
 *  address, so a script inside a demo can't read that key or press Approve. */
export async function startReviewServer(cfg) {
  const key = token(18);
  const serveFile = (res, root, rel) => {
    const file = normalize(join(root, rel || "index.html"));
    if (file !== normalize(root) && !file.startsWith(normalize(root) + sep)) { res.writeHead(403).end(); return; }
    const f = existsSync(file) && statSync(file).isDirectory() ? join(file, "index.html") : file;
    if (!existsSync(f)) { res.writeHead(404).end("Not found"); return; }
    res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-store" }).end(readFileSync(f));
  };
  const at = (s) => `127.0.0.1:${s.address().port}`, listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", r));
  const demos = createServer((req, res) => {
    try {
      if (req.headers.host !== at(demos)) { res.writeHead(403).end(); return; }
      const u = new URL(req.url, "http://x");
      const m = u.pathname.match(/^\/preview\/([a-z0-9-]+)\/?(.*)$/);
      if (req.method === "GET" && m) {
        if (!u.pathname.startsWith(`/preview/${m[1]}/`)) { res.writeHead(301, { location: `/preview/${m[1]}/` }).end(); return; }
        serveFile(res, join(P.demos, m[1], "site/public"), decodeURIComponent(m[2])); return;
      }
      const rl = u.pathname.match(/^\/reel\/([a-z0-9-]+)$/);
      if (req.method === "GET" && rl) { serveFile(res, join(P.demos, rl[1]), "reel.mp4"); return; }
      res.writeHead(404).end("Not found");
    } catch { res.writeHead(400).end(); }
  });
  await listen(demos);
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, "http://x");
      if (req.headers.host !== at(server)) { res.writeHead(403).end(); return; }
      if (req.method === "GET" && u.pathname === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "frame-ancestors 'none'" }).end(reviewPage(cfg, loadState(), key, `http://${at(demos)}`)); return; }
      if (req.method === "POST" && u.pathname === "/act") {
        if (req.headers["x-key"] !== key || req.headers.origin !== `http://${at(server)}`) { res.writeHead(403).end(); return; }
        let body = ""; for await (const c of req) body += c;
        const { id, act, note } = JSON.parse(body || "{}");
        const reply = await decide(cfg, id, act, note, { approver: cfg.reviewer || "review page" });
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply)); return;
      }
      res.writeHead(404).end("Not found");
    } catch (e) { res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ ok: false, message: String(e.message || e) })); }
  });
  await listen(server); server.on("close", () => { demos.close(); demos.closeAllConnections?.(); });
  return { server, key, side: `http://${at(demos)}/`, url: `http://127.0.0.1:${server.address().port}/` };
}

/** One reviewer decision (the local review page's buttons, or a decision card in the agency app): approve publishes
 *  through the deploy command, reject tells the rep why, edit rebuilds and comes back for review. Who decided and the
 *  approval id are kept on the demo. Returns { ok, message }; ok:false means nothing was decided (try again). */
export async function decide(cfg, id, act, note, who = {}, { publishFn = publish } = {}) {
  const state = loadState(), d = state.demos[id];
  if (!d) return { ok: false, message: `no demo ${id}` };
  const stamp = (s) => { const x = s.demos[id]; x.decidedBy = who.approver || ""; x.approvalId = who.approvalId || null; x.decidedAt = now(); x.decision = act; };
  if (act === "reject") {
    if (!["ready", "live-update"].includes(d.status)) return { ok: false, message: `${id} isn't waiting for review` };
    if (!lock("decide")) return { ok: false, message: "A build or publish is running; try again in a minute." };
    try {
      const st = loadState();
      rejectDemo(cfg, st, id, note); st.demos[id].decisionNote = String(note || "").slice(0, 600); stamp(st); saveState(st);
      return { ok: true, message: `Denied. ${cfg.reps?.[st.demos[id].rep]?.name || "The rep"} sees why on their demos page${isWeb(st.demos[id].submission) ? " and in Gemini" : " by email"}.` };
    } finally { unlock(); }
  }
  if (act === "edit") {
    const r = await editDemo(cfg, id, note);
    if (r.ok) { const st = loadState(); if (st.demos[id]) { stamp(st); saveState(st); } }
    return r;
  }
  if (act === "approve") {
    if (demosInRun().has(id)) return { ok: false, message: "That demo is being rebuilt right now; try again in a minute." };
    if (!lock("publish")) return { ok: false, message: "An intake or publish is running; try again in a minute." };
    try {
      const st = loadState();
      approveDemo(cfg, st, id); stamp(st); saveState(st);
      const lines = [];
      const r = publishFn(cfg, st, { log: (l) => lines.push(l) });
      saveState(st);
      // Approved either way: a failed publish retries with the next one, so the decision itself is done.
      return r.ok ? { ok: true, message: `Live: ${demoUrl(cfg, id)}\n${isWeb(st.demos[id].submission) ? "The rep sees the link on their demos page and in Gemini now." : "The rep gets the link by email in a few minutes."}` }
        : { ok: true, published: false, message: r.notDeployed ? "Approved. Not published: there's no deploy command in hub.json." : "Approved, but the publish failed. It retries with the next approval, or run: node scripts/pitch-hub.mjs publish", log: lines.join("\n") };
    } catch (e) { return { ok: false, message: String(e.message || e) }; }
    finally { unlock(); }
  }
  return { ok: false, message: "unknown action" };
}

// ---- install (Windows: hidden 5-minute task + Desktop shortcut) -------------------------------------------------
function install(cfg) {
  const node = process.execPath, script = fileURLToPath(import.meta.url), repo = cfg.repo || process.cwd();
  // The signing key for the hub's /_ops feed: made once, the private half stays in the hub folder, the public half goes
  // into hub.json and reaches the hub with the next publish.
  const had = cfg.opsKey;
  cfg.opsKey = ensureOpsKey(P.key);
  if (cfg.opsKey !== had) {
    writeJson(P.cfg, cfg);
    console.log("Made this machine's signing key for the hub (it stays in the hub folder). Publishing so the hub knows it…");
    if (!lock("publish")) console.log("An intake or publish is running; run publish in a minute: node scripts/pitch-hub.mjs publish");
    else try { const st = loadState(); const r = publish(cfg, st, { log: () => {} }); saveState(st); console.log(r.ok ? "Published: the hub now accepts this machine." : "The publish failed; run: node scripts/pitch-hub.mjs publish"); } finally { unlock(); }
  }
  if (platform() !== "win32") {
    console.log(`On a Mac, add these to your crontab (crontab -e):\n@reboot cd "${repo}" && "${node}" "${script}" listen --hub "${HUB}" >> "${join(HUB, "listen.log")}" 2>&1\n*/5 * * * * cd "${repo}" && "${node}" "${script}" intake --hub "${HUB}" >> "${join(HUB, "intake.log")}" 2>&1\nApprove with: node "${script}" approve`);
    return;
  }
  const vbs = join(HUB, "intake-hidden.vbs");
  writeFileSync(vbs, `' Runs the demo hub intake with no window (Task Scheduler starts this every 5 minutes).\r\nSet sh = CreateObject("WScript.Shell")\r\nsh.CurrentDirectory = "${repo}"\r\nsh.Run "cmd /c """"${node}"" ""${script}"" intake --hub ""${HUB}"" >> ""${join(HUB, "intake.log")}"" 2>&1""", 0, False\r\n`);
  const r = spawnSync("schtasks", ["/Create", "/F", "/SC", "MINUTE", "/MO", "5", "/TN", "Demo hub intake", "/TR", `wscript.exe "${vbs}"`], { encoding: "utf8" });
  console.log(r.status === 0 ? "Scheduled \"Demo hub intake\" every 5 minutes (hidden)." : `schtasks failed: ${(r.stderr || r.stdout).trim()}`);
  // The listener: starts at logon, hidden, and keeps one connection to the hub open (it reconnects by itself).
  const lv = join(HUB, "listen-hidden.vbs");
  writeFileSync(lv, `' Keeps the demo hub listener running with no window (Task Scheduler starts this at logon).\r\nSet sh = CreateObject("WScript.Shell")\r\nsh.CurrentDirectory = "${repo}"\r\nsh.Run "cmd /c """"${node}"" ""${script}"" listen --hub ""${HUB}"" >> ""${join(HUB, "listen.log")}"" 2>&1""", 0, False\r\n`);
  const t = spawnSync("schtasks", ["/Create", "/F", "/SC", "ONLOGON", "/TN", "Demo hub listener", "/TR", `wscript.exe "${lv}"`], { encoding: "utf8" });
  if (t.status === 0) { spawnSync("schtasks", ["/Run", "/TN", "Demo hub listener"], { encoding: "utf8" }); console.log("Scheduled \"Demo hub listener\" at logon (hidden) and started it."); }
  else {
    // A logon task needs admin rights; the Startup folder doesn't. Same hidden launcher either way.
    const startup = join(process.env.APPDATA || join(homedir(), "AppData/Roaming"), "Microsoft/Windows/Start Menu/Programs/Startup", "Demo hub listener.vbs");
    writeFileSync(startup, `' Starts the demo hub listener at sign-in (written by pitch-hub install).\r\nCreateObject("WScript.Shell").Run "wscript.exe ""${lv}""", 0, False\r\n`);
    keepListenerAlive({ ...cfg, opsKey: cfg.opsKey }, true);
    console.log(`The listener starts at sign-in from your Startup folder (${startup}) and is running now.`);
  }
  const desk = join(homedir(), "Desktop", "Approve demos.cmd");
  writeFileSync(desk, `@echo off\r\ntitle Approve demos\r\ncd /d "${repo}"\r\n"${node}" "${script}" approve --hub "${HUB}"\r\necho.\r\necho Close this window when you're done.\r\npause >nul\r\n`);
  console.log(`Desktop shortcut: ${desk}`);
}

// ---- status ----------------------------------------------------------------------------------------------------
async function status(cfg) {
  const s = loadState(), all = Object.values(s.demos);
  const by = (st) => all.filter((d) => d.status === st);
  console.log(`Demo hub at https://${cfg.host}/  (inbox: ${cfg.inbox || "not set"})`);
  for (const [label, st] of [["Waiting for you", "ready"], ["Updates waiting", "live-update"], ["Approved, not yet published", "approved"], ["Live", "live"]]) {
    const list = by(st);
    if (!list.length) continue;
    console.log(`\n${label} (${list.length})`);
    for (const d of list) console.log(`  ${d.id.padEnd(34)} ${d.name}  · ${cfg.reps?.[d.rep]?.name || d.rep}${d.expiresAt ? `  · ends ${d.expiresAt.slice(0, 10)}` : ""}`);
  }
  try {
    const seen = (await hubClient(cfg)?.activity()) || [];
    if (seen.length) console.log(`\nVisits and follow-ups (open a demo once with #team at the end of its address and your own visits stop counting)`);
    for (const d of seen) console.log(`  ${d.id.padEnd(34)} ${d.seen} ${d.followUp.line}`);
  } catch { /* offline, or a hub published before visits were counted */ }
  const web = Object.entries(s.submissions).filter(([id]) => isWeb(id)).sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at)).slice(0, 10);
  if (web.length) { console.log(`\nRecent briefs from Gemini`); for (const [id, x] of web) console.log(`  ${id}  ${(s.demos[x.demo]?.name || "").padEnd(28)} ${x.status}${x.error ? ` (${x.error})` : ""}`); }
  const alive = join(HUB, "listen.alive");
  console.log(`\nListener: ${cfg.opsKey ? (existsSync(alive) && Date.now() - statSync(alive).mtimeMs < 3 * 60e3 ? "connected" : "not running (the 5-minute task restarts it, or run: pitch-hub.mjs listen)") : "not set up (run: pitch-hub.mjs install)"}`);
  // Apps refused at sign-in (their callback host isn't allowed yet): allow one with hub.json mcp.redirectHosts.
  try { const rej = await hubClient(cfg)?.rejected(); if (rej?.length) console.log(`\nApps that tried to connect and were refused:\n${rej.map((x) => `  ${x.host}  (${new Date(x.at).toLocaleString()})`).join("\n")}\n  allow one: add it to mcpRedirectHosts in hub.json (keep the three Google ones), then publish`); } catch { /* hub offline */ }
  const files = existsSync(join(P.site, "public")) ? assembleCount() : 0;
  const cap = capacity({ files, demos: by("live").length, plan: cfg.plan });
  console.log(`\nCapacity (${cfg.plan || "free"} plan): ${files.toLocaleString()} of ${cap.limit.toLocaleString()} files; about ${cap.perDemo} files per demo, so room for about ${cap.more.toLocaleString()} more (${cap.max.toLocaleString()} in all).`);
  for (const [k, r] of Object.entries(cfg.reps || {})) console.log(`${r.name}'s page: ${repUrl(cfg, k)}`);
}
function assembleCount() { let n = 0; const w = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? w(join(d, e.name)) : n++; }; w(join(P.site, "public")); return n; }

// ---- init --------------------------------------------------------------------------------------------------------
function init() {
  const cfg = loadCfg() || { worker: "demo-hub", days: 30, poolUsd: 20, plan: "free", reps: {} };
  for (const [k, v] of Object.entries({ host: arg("host"), inbox: arg("inbox"), agency: arg("agency"), reviewer: arg("reviewer"), deploy: arg("deploy"), worker: arg("worker"), playwrightDir: arg("playwright"), plan: arg("plan"), postalAddress: arg("postal-address") }))
    if (v !== undefined) cfg[k] = k === "inbox" || k === "playwrightDir" ? resolve(v) : v;
  if (arg("days")) cfg.days = Number(arg("days"));
  if (arg("pool")) cfg.poolUsd = Number(arg("pool"));
  cfg.repo = cfg.repo || process.cwd();
  for (const spec of args("rep")) {
    const [name, emails = ""] = spec.split(":");
    const key = slugify(name);
    cfg.reps[key] = { ...(cfg.reps[key] || {}), name: name.trim(), emails: emails.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean), token: cfg.reps[key]?.token || token(9) };
  }
  if (!cfg.host || !/^[a-z0-9.-]+$/.test(cfg.host)) die("--host must be a bare host name like preview.example.com");
  if (!/^[a-z0-9-]+$/.test(cfg.worker)) die("--worker must be a Worker name (letters, digits, dashes)");
  writeJson(P.cfg, cfg);
  console.log(`hub settings saved to ${P.cfg}`);
  for (const [k, r] of Object.entries(cfg.reps)) console.log(`  ${r.name} (${r.emails.join(", ") || "no email yet"}): ${repUrl(cfg, k)}`);
}

// ---- main ----------------------------------------------------------------------------------------------------------
async function main() {
  if (!cmd || cmd === "help") { console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 38).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); return; }
  if (cmd === "init") return init();
  const cfg = loadCfg();
  if (!cfg) die(`no hub settings at ${P.cfg}; run: node scripts/pitch-hub.mjs init --host <host> --inbox <folder> --rep "Name:email"`);
  if (cmd === "intake") return intake(cfg);
  if (cmd === "listen") return listen(cfg);
  if (cmd === "work") {
    const [id, why] = rest;
    if (!id || !["new", "photo", "edit", "review"].includes(why)) die("usage: pitch-hub.mjs work <submission> <new|photo|edit|review>  (the listener runs this)");
    const client = hubClient(cfg) || die("no signing key yet; run: node scripts/pitch-hub.mjs install");
    const log = (m) => console.log(`${new Date().toLocaleTimeString()} ${m}`);
    const r = await handleOne(cfg, client, id, why, { log });
    process.exit(r.retry ? RUN_BUSY : 0);
  }
  if (cmd === "submit") {
    // Build a demo for a rep through the full pipeline (sourcing, AI pictures, design pass), as if their AI app sent it.
    const file = rest[0] && !rest[0].startsWith("--") ? rest[0] : die("usage: pitch-hub.mjs submit <brief file> --rep <key> [--send] [--note <text>] [--photos <dir>]");
    const repKey = arg("rep") || die("--rep <key> needed: " + Object.keys(cfg.reps || {}).join(", "));
    if (!cfg.reps?.[repKey]) die(`no rep "${repKey}"`);
    const client = hubClient(cfg) || die("no signing key yet; run: node scripts/pitch-hub.mjs install");
    // --photos <dir>: files there (logo.png, photos) go into the build; list them in the brief's photos by file name.
    if (arg("photos")) {
      const from = resolve(arg("photos")), name = JSON.parse(readFileSync(file, "utf8"))?.business?.name || "";
      const to = join(P.web, "_staged", slugify(name) || "_");
      mkdirSync(to, { recursive: true });
      for (const f of readdirSync(from)) if (/\.(png|jpe?g|webp|svg|mp4|mov)$/i.test(f)) cpSync(join(from, f), join(to, f));
    }
    const r = await client.submit({ rep: repKey, brief_json: readFileSync(file, "utf8"), note: arg("note", ""), send: has("send") });
    if (!r.ok) die(`Not sent: ${(r.problems || [r.error]).join("; ")}`, 1);
    console.log(`${r.duplicate ? "Already sent" : "Sent"}: ${r.business} (${r.id}) for ${cfg.reps[repKey].name}. The listener builds it now${has("send") ? "; it goes to your approval queue once built" : "; it lands on their page as a draft"}.`);
    return;
  }
  if (cmd === "build") {
    const file = rest[0] && !rest[0].startsWith("--") ? rest[0] : die("usage: pitch-hub.mjs build <brief file> --rep <key> [--photos <dir>]");
    const repKey = arg("rep") || Object.keys(cfg.reps || {})[0] || die("--rep <key> needed (see init --rep)");
    const state = loadState();
    const r = await buildDemo({ cfg, state, text: readFileSync(file, "utf8"), repKey, attachDir: arg("photos") ? resolve(arg("photos")) : null });
    saveState(state);
    if (r.status === "needs-fix") die(`The brief has ${r.problems.length} problem(s):\n- ${r.problems.join("\n- ")}`, 1);
    if (r.status !== "review") die(`${r.status}: ${r.error || ""}`, 1);
    const d = state.demos[r.id];
    console.log(`ready for review: ${r.id} (${d.name})${d.reel ? " with reel" : ""}${d.notes.length ? "\n  note: " + d.notes.join("\n  note: ") : ""}\n  approve with: node scripts/pitch-hub.mjs approve`);
    return;
  }
  if (cmd === "approve") return approveServer(cfg);
  if (cmd === "publish") {
    if (!lock("publish")) die("an intake or publish is running; try again in a minute", 1);
    try { const s = loadState(); const r = publish(cfg, s, { dryRun: has("dry-run") }); saveState(s); process.exit(r.ok ? 0 : 1); } finally { unlock(); }
  }
  if (cmd === "status") return status(cfg);
  if (cmd === "dnc") {
    const [what = "list", name] = rest, client = hubClient(cfg), list = await dncList(cfg, client);
    if (what === "list") { console.log(list.length ? list.map((e) => `${new Date(e.at).toISOString().slice(0, 10)}  ${[e.business, e.phone, e.email].filter(Boolean).join(" · ")}${e.why ? `  (${e.why})` : ""}`).join("\n") : "Nobody is on the do-not-contact list."); return; }
    if (!["add", "remove"].includes(what)) die('usage: pitch-hub.mjs dnc list | add "<business>" [--phone] [--email] [--why] | remove "<business>"');
    const given = { business: name?.startsWith("--") ? "" : name, phone: arg("phone"), email: arg("email"), why: arg("why"), by: cfg.reviewer };
    let entry; try { entry = dncEntry(given); } catch (e) { die(e.message); }
    if (what === "remove" && !dncMatch(list, entry)) die("They aren't on the list.", 1);
    if (client) { const r = await client.dnc({ op: what, ...given }); if (r.ok) await dncList(cfg, client); else die(`Not changed: ${r.error || "the hub refused"}`, 1); }
    else writeJson(P.dnc, what === "add" ? (dncMatch(list, entry) ? list : [...list, entry]) : list.filter((e) => e !== dncMatch(list, entry)));
    if (what === "add") {
      const s = loadState(), up = Object.values(s.demos).filter((d) => ["live", "live-update"].includes(d.status) && dncMatch([entry], { business: d.name, phone: d.contact?.phone }));
      console.log(`Added. No rep can build for them or draft a message to them.${up.length ? ` Their demo is still up; take it down with: pitch-hub.mjs retire ${up[0].id}` : ""}`);
    } else console.log("Taken off the list.");
    return;
  }
  if (cmd === "rebuild") {
    const id = rest[0] && !rest[0].startsWith("--") ? rest[0] : die("usage: pitch-hub.mjs rebuild <demo>");
    const st = loadState(), sub = Object.entries(st.submissions || {}).find(([, s]) => s.demo === id)?.[0];
    if (!st.demos[id]) die(`no demo ${id}; see: pitch-hub.mjs status`);
    if (!isWeb(sub)) die(`${id} didn't come from Gemini; rebuild it with: pitch-hub.mjs build <brief> --rep <key>`);
    if (!["ready", "live-update", "live"].includes(st.demos[id].status)) die(`${id} is ${st.demos[id].status}; only a demo waiting for review or live is rebuilt`);
    // A live demo's rebuild is an update: the live site stays as it is until the reviewer approves the new version.
    const client = hubClient(cfg) || die("no signing key yet; run: node scripts/pitch-hub.mjs install");
    // Holds only this submission's run marker (like a listener job), so approving other demos isn't blocked meanwhile.
    const mine = runFile(sub), cur = readJson(mine, null);
    if (cur?.pid && cur.pid !== process.pid && alive(cur.pid)) die("that demo is being built right now; try again in a minute", 1);
    writeJson(mine, { pid: process.pid, why: "rebuild", demo: id, at: now() });
    let code = 1;
    try { const r = await processWeb(cfg, client, sub, { fresh: true }); await flushOutbox(cfg, client); code = r.status === "review" ? 0 : 1; }
    finally { rmSync(mine, { force: true }); }
    process.exit(code);
  }
  if (cmd === "retire" || cmd === "extend") {
    const id = rest[0]; const s = loadState(); const d = s.demos[id];
    if (!d) die(`no demo ${id}; see: pitch-hub.mjs status`);
    if (cmd === "retire") { d.status = "retired"; d.retiredAt = now(); }
    else { d.expiresAt = new Date(Math.max(Date.now(), Date.parse(d.expiresAt || 0)) + (Number(arg("days")) || cfg.days || 30) * 86400e3).toISOString(); if (d.status === "expired") d.status = "live"; }
    saveState(s);
    console.log(`${id}: ${cmd === "retire" ? "retired" : "now ends " + d.expiresAt.slice(0, 10)}; publishing`);
    if (!lock("publish")) die("an intake or publish is running; run publish in a minute", 1);
    try { const r = publish(cfg, s); saveState(s); process.exit(r.ok ? 0 : 1); } finally { unlock(); }
  }
  if (cmd === "install") return install(cfg);
  if (cmd === "omni-app") {
    // Connect the agency app's demo screens: --origin https://<app host>. Makes this machine's key for it (private half
    // stays in the hub folder) and prints the public half for the app's DEMO_HUB_PUBLIC_KEY. --off disconnects.
    if (has("off")) { delete cfg.omniApp; writeJson(P.cfg, cfg); console.log("The agency app is disconnected; the listener stops sending to it."); return; }
    if (!P.omniKey) die("this machine has no key file path for the agency app yet (P.omniKey in pitch-hub.mjs)");
    const origin = arg("origin") || cfg.omniApp?.origin || die("usage: pitch-hub.mjs omni-app --origin https://<app host>  (or --off)");
    if (!/^https:\/\/[^/\s]+$/.test(origin.replace(/\/+$/, "")) && !has("allow-http")) die("the origin must be https://<host> with no path");
    cfg.omniApp = { origin: origin.replace(/\/+$/, "") };
    writeJson(P.cfg, cfg);
    console.log(`Connected to ${cfg.omniApp.origin}. Its public key for DEMO_HUB_PUBLIC_KEY (safe to share; the private half stays here):\n\n  ${ensureOpsKey(P.omniKey)}\n\nThe listener sends demo events and picks up decisions on its next minute once the app has the key.`);
    return;
  }
  if (cmd === "invite" || cmd === "revoke") {
    const key = (rest[0] || "").toLowerCase(), rep = cfg.reps?.[key];
    if (!rep) die(`no rep "${rest[0] || ""}"; reps: ${Object.keys(cfg.reps || {}).join(", ") || "none (init --rep)"}`);
    let link = null;
    if (cmd === "invite") {
      const t = randomBytes(24).toString("base64url");
      rep.invites = [...(rep.invites || []).filter((i) => Date.parse(i.exp) > Date.now()), { hash: createHash("sha256").update(t).digest("hex"), exp: new Date(Date.now() + 7 * 86400e3).toISOString() }];
      link = `https://${cfg.host}/join/${t}`;
    } else { rep.epoch = (rep.epoch || 0) + 1; rep.invites = []; }
    writeFileSync(P.cfg, JSON.stringify(cfg, null, 2) + "\n");
    if (!lock("publish")) die("an intake or publish is running; try again in a minute", 1);
    let r; try { const s = loadState(); r = publish(cfg, s, { log: () => {} }); saveState(s); } finally { unlock(); }
    if (!r.ok) die(`saved, but the publish failed; run: pitch-hub.mjs publish${r.log ? "\n" + r.log.split("\n").slice(-8).join("\n") : ""}`, 1);
    if (cmd === "revoke") { console.log(`${rep.name} is signed out everywhere; old passkeys and password no longer work. New set-up link: pitch-hub.mjs invite ${key}`); return; }
    console.log(`Set-up link for ${rep.name} (works once, for 7 days):\n\n  ${link}\n\nSend it to ${rep.name} by text. On it they turn on Face ID / fingerprint, a password, or both;\nafter that they sign in at https://${cfg.host}/ on any device.`);
    return;
  }
  die(`unknown command ${cmd}; run pitch-hub.mjs help`);
}
if (isMain(import.meta.url)) await main();
