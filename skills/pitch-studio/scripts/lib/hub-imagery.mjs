// The demo hub's imagery step: Nano Banana 3 pictures made from the business's own photos, the way a hand-built demo
// gets them (workflow 09 step 4): their real room as an art-directed hero plate, the owner or their work merged in, a
// phone recompose, and anything else the art director thinks the page needs. Every image is billed, so:
//   - nothing runs without a spend approval the reviewer made (cfg.imagery.approvals: a module exporting
//     findApproval({scope}) and consume(found, now, usd); the scope is cfg.imagery.scope, default "spend:creative"),
//     charged before each call, so the approval's own dollar cap holds across every demo;
//   - one demo never passes cfg.imagery.maxUsdPerDemo (default $1), counted in imagery/manifest.json;
//   - the API key reaches only the generator process (cfg.imagery.runner: a command prefix such as your credential
//     broker, then `node <nano-banana-mcp>/plate.mjs <job.json>`).
// Without an approval the step is skipped and the page uses their photos as they are (the build says so).
//
//   cfg.imagery = { on?: true, approvals?: "<path>", scope?: "spend:creative", runner?: ["node", "<broker>", "<profile>", "--"],
//                   plate?: "<path to plate.mjs>", maxUsdPerDemo?: 1, size?: "2K", reviewRounds?: 2, unguarded?: false }
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { run, creativeLimitMessage } from "./hub-agent.mjs";
import { CORE } from "./core.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, "../..");
// Prices and the spending record are Creative Studio's own (scripts/lib/spend.mjs), so the hub can't drift from it.
const spend = await import(pathToFileURL(join(CORE, "scripts/lib/spend.mjs")).href);
export const PRICE = Object.fromEntries(["1K", "2K", "4K"].map((tier) => [tier, Math.ceil(spend.price({ kind: "image", model: "gemini-nano-banana-3", tier, inputImages: 8 }).mostMicro / 100) / 10_000]));   // the most one can cost: nobody is watching
const RATIOS = ["16:9", "9:16", "4:5", "3:4", "1:1", "4:3", "3:2", "2:3", "21:9"];

const JOB = {
  type: "object", additionalProperties: false, required: ["name", "purpose", "caption", "prompt", "refs", "aspectRatio"],
  properties: {
    name: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,30}$", description: "File name without extension: hero, hero-mobile, or your own (place-wide, crest, team-band…)" },
    purpose: { type: "string", description: "Where it goes on the page, a few words." },
    caption: { type: "string", maxLength: 140, description: "Plain alt text for the picture." },
    prompt: { type: "string", maxLength: 4000, description: "The full Nano Banana prompt: style preamble, then the scene (nb3-prompts.md)." },
    refs: { type: "array", maxItems: 8, items: { type: "string" }, description: "Reference images: REFERENCE/photos/<file> paths, or @<name> for an image made earlier in this plan (or already in REFERENCE/made/)." },
    aspectRatio: { enum: RATIOS },
    imageSize: { enum: ["1K", "2K", "4K"] },
  },
};
const PLAN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["jobs", "why"],
  properties: { jobs: { type: "array", maxItems: 8, items: JOB }, why: { type: "string", description: "One or two sentences: the idea behind these pictures." } },
};
const REVIEW_SCHEMA = {
  type: "object", additionalProperties: false, required: ["verdicts"],
  properties: {
    verdicts: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["name", "ok"], properties: {
      name: { type: "string" }, ok: { type: "boolean" },
      problem: { type: "string", description: "What is wrong, if not ok (warped faces, fake text, the room changed, a seam, wrong crop)." },
      fix: { type: "string", maxLength: 3000, description: "If not ok: the edit prompt. It edits the current picture, so start with what to keep (the keep clause), then the one change." },
    } } },
  },
};

// A logo, icon or share graphic isn't a photo of their place or work.
const NOT_A_PHOTO = /\b(logo|icon|wordmark|crest|graphic|favicon|share image|og image|badge|text)\b/i;
const GENERATE_ASK = /\b(generate|generated|make up|create|invent|ai[- ]made|from scratch|new (picture|photo|image)s?)\b/i;
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };

/** The spend approval the reviewer made. { ok, why, take(usd) → bool }. */
export async function spendGate(cfg) {
  const im = cfg.imagery || {};
  if (im.unguarded) return { ok: true, why: "unguarded", take: () => true };
  if (!im.approvals) return { ok: false, why: "no spend approval is set up for AI pictures (cfg.imagery.approvals)" };
  let lib;
  try { lib = await import(pathToFileURL(resolve(im.approvals)).href); } catch (e) { return { ok: false, why: `the spend approval check didn't load (${String(e.message).slice(0, 80)})` }; }
  const scope = im.scope || "spend:creative";
  const find = () => { try { return lib.findApproval({ scope }); } catch { return null; } };
  const found = find();
  if (!found || found.rec?.kind !== "grant") return { ok: false, why: `no live ${scope} spend grant; the reviewer mints one to turn AI pictures on` };
  const left = found.rec.max_usd != null ? Number(found.rec.max_usd) - Number(found.rec.spent_usd || 0) : Infinity;
  return { ok: left > 0, why: left > 0 ? "" : `the ${scope} grant is used up`, left, id: found.rec.id,
    take: (usd) => { const f = find(); try { return Boolean(f && lib.consume(f, Date.now(), usd)); } catch { return false; } } };
}

/** Generate one picture through the configured runner. { ok, out, error }. */
export function runPlate(cfg, jobFile) {
  const im = cfg.imagery || {};
  const source = join(CORE, "../../nano-banana-mcp/plate.mjs"), plate = im.plate || (existsSync(source) ? source : join(CORE, "mcp/plate.mjs"));
  const [cmd, ...pre] = im.runner?.length ? im.runner : [process.execPath];
  // Through a runner it is plain `node`: a credential broker matches the command line ("node *nano-banana-mcp*") and
  // starts node itself; a full path like C:\Program Files\nodejs\node.exe never matches and has a space in it.
  const args = im.runner?.length ? [...pre, "node", plate, jobFile] : [plate, jobFile];
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 420e3, windowsHide: true, cwd: dirname(dirname(plate)) });
  try { return JSON.parse((r.stdout || "").trim().split("\n").pop()); }
  catch { return { ok: false, error: (r.stderr || r.error?.message || "the image generator didn't run").trim().slice(0, 300) }; }
}

function jpg(src, out) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-frames:v", "1", "-vf", "scale='min(2560,iw)':-2", "-q:v", "2", out], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) cpSync(src, out);
}

function planPrompt({ first, direction, budget, perImage, notes, askedToGenerate = false }) {
  return `You are the art director on a small agency's demo websites for local businesses. ${first
    ? `This is a new demo. The page's pictures must reach the agency's floor (REFERENCE/floor-hero*.jpg, if present, is a
real example of the standard): the hero is never a plain snapshot. It is an art-directed plate made from THEIR OWN room:
their real space, recomposed and lit beautifully, ${"the owner blended in naturally on the right third when an owner photo exists, "}the
left third calm for the logo and headline.`
    : `The rep asked for new or changed pictures: ${JSON.stringify(String(direction).slice(0, 1500))}`}

Look at every photo in REFERENCE/photos/ (REFERENCE/photos.json says what each is) and read REFERENCE/business.json.
Then write Nano Banana 3 jobs. Read REFERENCE/nb3-prompts.md and REFERENCE/hero-recipe.md first and follow them: style
preamble first (camera, lens, light, palette from their brand and room, mood), then the scene; ban empty booster words;
name real physical detail. Reference their real photos in refs so the room, materials, colours and people stay true:
never invent a different room, signage, text, awards or people who don't work there.
${askedToGenerate ? "The rep asked for generated pictures, so you may compose new scenes, still true to their brand and facts." : `EDIT ONLY: every job starts from something real of theirs: a photo of their place, work or people (refs must include at
least one such REFERENCE/photos/ file), or their logo for logo and brand-mark jobs only. Improve it: relight, clean up, recompose,
extend the frame, upscale. Never generate a room, furniture, décor or scene that isn't in their photos. If their photos
can't make a good hero, plan fewer jobs; an empty plan is fine. The hero must come from a photo of their space or the
owner, never from a "their work" photo: those show clients.`}

${first ? `Required: "hero" (16:9, 2K) and "hero-mobile" (9:16, 2K, refs starting with "@hero": "recompose for a phone,
same room, same person, same light"). Then, only if it clearly lifts the page, extras such as a wide place plate when
their space photos are weak, or a cleaner version of a key photo.` : `Name a replacement "hero"/"hero-mobile" only if the rep asked about the hero; otherwise new names.`}
Budget: $${budget.toFixed(2)} left for this demo, about $${perImage.toFixed(3)} per 2K image (4K about $0.113; use 4K
only for something shown huge). Leave room for one round of fixes. Fewer, better pictures beat many.
${notes ? `\nNotes: ${notes}\n` : ""}
Answer with the jobs.`;
}

function reviewPrompt(names) {
  return `Check the AI pictures you planned: REFERENCE/made/ holds ${names.join(", ")} (jpg). Compare each with the real photos it
came from (REFERENCE/photos/) and the job it was meant to fill (REFERENCE/plan.json). Look hard, like a picky creative
director: faces and hands natural (no warping, extra fingers, plastic skin), the room recognisably theirs, no invented
text or signage, no seams where the person was blended, light and colour consistent, the hero's left third calm enough
for a headline, the phone version really recomposed (not a squashed crop). Mark each ok, or not ok with the problem and
an edit prompt that keeps everything else.`;
}

/**
 * Make AI pictures for one demo. Returns { ok, made: [names], spentUsd, notes: [], skipped?: why }.
 * demoDir/imagery/ ends up with <name>.jpg per picture and manifest.json; the next build places hero/hero-mobile and
 * copies the rest into img/ as ai-<name>.jpg.
 */
export async function makeImagery(cfg, demoDir, { first = false, direction = "", agent = run, generate = runPlate, gate, log = () => {} } = {}) {
  const im = cfg.imagery || {};
  if (im.on === false || cfg.agent?.off) return { ok: false, made: [], spentUsd: 0, notes: [], skipped: "AI pictures are off" };
  const g = gate || (await spendGate(cfg));
  if (!g.ok) return { ok: false, made: [], spentUsd: 0, notes: [], skipped: g.why };
  const out = join(demoDir, "imagery"), work = join(demoDir, "_imagery-work"), R = join(work, "REFERENCE");
  mkdirSync(out, { recursive: true });
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(R, "photos"), { recursive: true });
  mkdirSync(join(R, "made"), { recursive: true });
  const manifest = readJson(join(out, "manifest.json"), { spentUsd: 0, images: [] });
  const cap = Number(im.maxUsdPerDemo ?? 1), size = im.size || "2K";
  // Their photos: what the build placed in img/ (crops) plus the full sourced originals.
  const photoMap = readJson(join(demoDir, "photos.json"), {});
  const what = {};
  const imgDir = join(demoDir, "img");
  for (const f of existsSync(imgDir) ? readdirSync(imgDir) : []) {
    if (!/\.(jpe?g|png|webp)$/i.test(f) || /^(og|hero-mobile)\.jpg$|^ai-/.test(f)) continue;
    if (f === "hero.jpg" && manifest.images.some((x) => x.name === "hero")) continue;   // an earlier plate, not a photo
    cpSync(join(imgDir, f), join(R, "photos", f));
    what[f] = photoMap[`img/${f}`] || "their photo";
  }
  writeFileSync(join(R, "photos.json"), JSON.stringify(what, null, 2));
  // AI pictures are edits of their real photos (rule set 2026-12-16): relit, cleaned, recomposed, extended. A scene
  // made up from a description only happens when the rep asks for generated pictures in so many words.
  const real = Object.entries(what).filter(([, w]) => !NOT_A_PHOTO.test(w)).map(([f]) => f);
  const logos = Object.entries(what).filter(([, w]) => /\b(logo|wordmark|crest|icon|badge|mark)\b/i.test(w)).map(([f]) => f);
  const askedToGenerate = !first && GENERATE_ASK.test(String(direction));
  if (!real.length && !askedToGenerate) return { ok: false, made: [], spentUsd: 0, notes: [], skipped: "no real photos of the business were found, and AI pictures are only made from their real photos (the rep can ask for generated ones)" };
  for (const x of manifest.images) if (existsSync(join(out, x.file))) cpSync(join(out, x.file), join(R, "made", x.file));
  if (existsSync(join(demoDir, "business.json"))) cpSync(join(demoDir, "business.json"), join(R, "business.json"));
  const nb = join(CORE, "prompts/nb3-prompts.md");
  if (existsSync(nb)) cpSync(nb, join(R, "nb3-prompts.md"));
  writeFileSync(join(R, "hero-recipe.md"), heroRecipe());
  const floor = cfg.agent?.floorDir || join(CORE, "../../creative/floor");
  for (const f of ["hero.jpg", "hero-mobile.jpg"]) if (existsSync(join(floor, f))) cpSync(join(floor, f), join(R, `floor-${f}`));

  const model = cfg.agent?.designModel || cfg.agent?.model || "sonnet";
  const ask = (prompt, schema) => agent(cfg, prompt, schema, 600e3, { tools: "Read,Glob,Grep", cwd: work, model });
  const left = () => cap - manifest.spentUsd;
  const notes = [], made = [], jobName = `demo-${demoDir.split(/[\\/]/).pop()}`;
  // The reviewer's grant becomes this demo's budget in the shared spending record; plate.mjs refuses anything past it.
  const allow = () => { if (left() > 0) spend.setBudget({ job: jobName, usd: Math.max(cap, 0.01), via: "reviewer", words: `demo hub grant ${g.id || g.why || ""}`.trim() }); };
  const p = ask(planPrompt({ first, direction, budget: left(), perImage: PRICE[size], askedToGenerate }), PLAN_SCHEMA);
  if (!p.ok) return { ok: false, made, spentUsd: 0, notes: [p.limit ? creativeLimitMessage(p.limit, "the AI pictures") : `The picture plan didn't come back: ${p.why}.`], limit: p.limit };
  writeFileSync(join(R, "plan.json"), JSON.stringify(p.out, null, 2));
  log(`imagery plan: ${p.out.jobs.map((j) => j.name).join(", ")} (${p.out.why})`);
  let spent = 0;
  if (generate === runPlate) allow();

  const refPath = (r) => {
    const s = String(r).trim();
    if (s.startsWith("@")) { const f = join(out, `${s.slice(1)}.jpg`); return existsSync(f) ? f : null; }
    const f = resolve(work, s.replace(/^\.?[\\/]/, ""));
    return f.startsWith(resolve(work)) && existsSync(f) ? f : null;   // only their photos and our own pictures
  };
  const one = (job, refs) => {
    const sz = job.imageSize || size, usd = PRICE[sz] ?? PRICE["2K"];
    if (manifest.spentUsd + usd > cap + 1e-9) { notes.push(`skipped ${job.name}: it would pass the $${cap.toFixed(2)} limit for this demo`); return false; }
    if (!g.take(usd)) { notes.push(`skipped ${job.name}: the spend grant is used up or gone`); return false; }
    const raw = join(work, `${job.name}.out`), jf = join(work, `${job.name}.job.json`);
    writeFileSync(jf, JSON.stringify({ prompt: job.prompt, refs, aspectRatio: job.aspectRatio, imageSize: sz, out: raw, job: jobName, capUsd: cap }));
    const r = generate(cfg, jf);
    // Charged before the call either way: a failed call may still have been billed.
    manifest.spentUsd = Number((manifest.spentUsd + usd).toFixed(4)); spent += usd;
    if (!r.ok || !existsSync(raw)) { notes.push(`${job.name} didn't generate: ${String(r.error || "no image").slice(0, 160)}`); return false; }
    const file = `${job.name}.jpg`;
    jpg(raw, join(out, file));
    cpSync(join(out, file), join(R, "made", file));
    manifest.images = [...manifest.images.filter((x) => x.name !== job.name), { name: job.name, file, purpose: job.purpose, caption: job.caption, prompt: job.prompt, aspectRatio: job.aspectRatio, usd, at: new Date().toISOString() }];
    writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
    if (!made.includes(job.name)) made.push(job.name);
    return true;
  };
  // Checked here too, not only asked for: a job with no real photo behind it (directly, or through a picture already
  // made from one) isn't run unless the rep asked for generated pictures.
  // Their logo is a real source too, but only for logo or brand-mark work: a room built around a logo is still made up.
  const markJob = (job) => /\b(logo|crest|mark|icon|badge|seal|favicon|wordmark)\b/i.test(`${job.name} ${job.purpose}`);
  // The hero shows their place (or the owner), never a close-up from "their work": in a salon those are clients, and a
  // client's face can't be the face of the site (seen 2026-12-16). A hero needs a space or owner photo behind it.
  const placeOrOwner = Object.entries(what).filter(([, w]) => /\b(space|room|inside|interior|storefront|front|owner)\b/i.test(w) && !NOT_A_PHOTO.test(w)).map(([f]) => f);
  const heroOk = (job) => !/^hero(-mobile)?$/.test(job.name) || askedToGenerate || job.refs.some((r) => { const x = String(r).trim().replace(/\\/g, "/"); return x === "@hero" ? made.includes("hero") : placeOrOwner.some((f) => x.endsWith(`photos/${f}`)); });
  const fromReal = (job) => askedToGenerate || job.refs.some((r) => { const x = String(r).trim().replace(/\\/g, "/"); return x.startsWith("@") ? made.includes(x.slice(1)) || manifest.images.some((m) => m.name === x.slice(1)) : real.some((f) => x.endsWith(`photos/${f}`)) || (markJob(job) && logos.some((f) => x.endsWith(`photos/${f}`))); });
  for (const job of p.out.jobs) {
    if (!fromReal(job)) { notes.push(`skipped ${job.name}: it wasn't made from one of their real photos`); continue; }
    if (!heroOk(job)) { notes.push(`skipped ${job.name}: a hero needs a photo of their space or the owner, not a client from their work`); continue; }
    one(job, job.refs.map(refPath).filter(Boolean));
  }

  // Review: the art director looks at what came back and fixes what's off, inside the same limit.
  const jobs = new Map(p.out.jobs.map((j) => [j.name, j]));
  for (let round = 1; round <= Number(im.reviewRounds ?? 2) && made.length && left() >= PRICE[size]; round++) {
    const v = ask(reviewPrompt(made), REVIEW_SCHEMA);
    if (!v.ok) break;
    const bad = v.out.verdicts.filter((x) => !x.ok && x.fix && made.includes(x.name));
    log(`imagery review ${round}: ${bad.length ? bad.map((x) => `${x.name}: ${x.problem || "fix"}`).join("; ") : "all good"}`);
    if (!bad.length) break;
    for (const b of bad) {
      const job = jobs.get(b.name) || manifest.images.find((x) => x.name === b.name);
      one({ ...job, name: b.name, prompt: b.fix }, [join(out, `${b.name}.jpg`), ...(job.refs || []).map(refPath).filter(Boolean)].slice(0, 8));
    }
  }
  manifest.rounds = (manifest.rounds || 0) + 1;
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  return { ok: made.length > 0, made, spentUsd: Number(spent.toFixed(4)), notes, why: p.out.why };
}

function heroRecipe() {
  return `# The hero plate recipe (hand-built demos, workflow 09 step 4)

Desktop: refs = their space photos (the best 2 or 3) + the owner photo if there is one. aspectRatio 16:9, imageSize 2K.
Prompt = style preamble + scene: their real room (same walls, floor, chairs, mirrors, lights, colours), the owner
blended in naturally on the right third (same face, hair, clothes as their photo; working or standing at their station,
not posing for a catalogue), the left third calm and slightly darker for the logo crest and the headline. Real light:
name the key (window or practicals), its direction and warmth. No text, no logos, no watermark, no signage that isn't
in their photos.

Phone: refs = ["@hero", the same space photos]. aspectRatio 9:16. "Recompose for a phone screen: same room, same
person, same light and colour; the person in the lower half, calm space above for the headline." Never a squashed crop.

Extras are optional and must earn their place: a wide plate of the space when their space photos are dark or cluttered
(same room, cleaned up and relit, nothing invented), or a merged band for the team or their work. Each costs money.
`;
}
