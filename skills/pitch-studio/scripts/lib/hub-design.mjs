// A demo's own look, changed by talking. The rep says what they want ("make it feel like a magazine", "photos full
// width", "darker, gold buttons") and a design agent (Claude Code headless, file tools only, the reviewer's own
// subscription) edits this demo's design folder with the creative-studio design rules in hand:
//
//   demos/<id>/design/site.html   the client site's markup (the page's @design:site region, {{tokens}} kept)
//   demos/<id>/design/design.css  loaded after brand.css, so it can restyle anything on the site
//   demos/<id>/design/head.html   optional Google Fonts links
//
// The booking funnel, call demo, Omni-App view and every script stay the kit's: the design can't touch them. A change is
// kept only when it passes checkDesign() (no scripts, no outside URLs, the hooks the booking code needs) and the built
// page passes omni-demo-shots.mjs (no script errors, no sideways scroll, every Book button opens booking). The previous
// design is kept in design/history/<n>/ so "go back to how it was" works.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { creativeLimitMessage, run } from "./hub-agent.mjs";
import { CORE } from "./core.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, "../..");
const KIT_PAGE = join(SKILL, "templates/omni-demo/public/index.html");
const FILES = ["site.html", "design.css", "head.html"];

/** The kit's own site region (with {{tokens}}): where a design starts. */
export function kitSite(page = readFileSync(KIT_PAGE, "utf8")) {
  const a = page.indexOf("<!-- @design:site"), b = page.indexOf("<!-- /@design:site -->");
  return page.slice(page.indexOf("\n", a) + 1, b).trim() + "\n";
}

// What the kit's scripts look up on the client site. The booking/call dialogs and Omni-App live outside the region.
const NEED_IDS = ["svcTabs", "svcMenu"];
const NEED_TOKENS = ["{{agency}}"];   // the "Concept preview by … Sample menu and prices" line stays honest
const FONT_HOSTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com(\/|$)/;

/** Static checks on a design (file name → text). Returns problems in plain words; empty means it can be built. */
export function checkDesign(files) {
  const p = [];
  const site = files["site.html"] || "", css = files["design.css"] || "", head = files["head.html"] || "";
  if (site.trim()) {
    if (/<script\b/i.test(site)) p.push("site.html has a <script>; the design can't add scripts");
    if (/\son[a-z]+\s*=/i.test(site)) p.push("site.html has an inline event handler (onclick= and the like)");
    if (/javascript:/i.test(site)) p.push("site.html has a javascript: link");
    if (/<(iframe|object|embed|form|base|meta|link)\b/i.test(site.replace(/<iframe[^>]*src="https:\/\/www\.google\.com\/maps\?q=\{\{mapQ\}\}[^"]*"[^>]*>/gi, "")))
      p.push("site.html has an embed, form, meta or link tag; only the kit's map iframe is allowed in the page body");
    for (const m of site.matchAll(/\s(?:src|srcset|href|poster)\s*=\s*"([^"]*)"/gi)) {
      const v = m[1].trim();
      if (/^(#|img\/|tel:|mailto:|\{\{|https:\/\/www\.google\.com\/maps)/.test(v) || v === "") continue;
      if (/^https:\/\/(www\.)?(instagram|facebook|tiktok|yelp|google)\.com\//.test(v) && /href/i.test(m[0])) continue;
      p.push(`site.html points at ${v.slice(0, 60)}; pictures must come from img/ and links stay on the page`);
    }
    for (const m of site.matchAll(/\sdata-sc-[a-z-]+\s*=\s*"([^"]*)"/gi)) if (/:\/\/|^\/\//.test(m[1])) p.push(`site.html loads ${m[1].slice(0, 60)} through scroll-craft; clips and pictures must come from img/`);
    for (const id of NEED_IDS) if (!new RegExp(`id="${id}"`).test(site)) p.push(`site.html lost id="${id}" (the services menu draws into it)`);
    if (!/data-book\b/.test(site)) p.push("site.html has no Book button (data-book)");
    for (const t of NEED_TOKENS) if (!site.includes(t)) p.push(`site.html lost the footer line "Concept preview by ${t} … Sample menu and prices"`);
    if (/<dialog\b|id="(bookDlg|callDlg|omni|toast|swSite|swOmni)"/.test(site)) p.push("site.html redefines the booking, call or Omni-App parts; those stay the kit's");
  }
  if (css) {
    if (/@import\s+(?:url\()?["']?(?!https:\/\/fonts\.googleapis\.com\/)/i.test(css)) p.push("design.css imports something other than Google Fonts");
    for (const m of css.matchAll(/url\(\s*["']?([^"')]+)/gi)) {
      const v = m[1].trim();
      if (/^(img\/|data:image\/svg\+xml|#)/.test(v) || FONT_HOSTS.test(v)) continue;
      p.push(`design.css loads ${v.slice(0, 60)}; pictures must come from img/`);
    }
    if (/expression\(|behavior\s*:|-moz-binding/i.test(css)) p.push("design.css has a scripting property");
    if (/(#bookDlg|#callDlg|\.dlg\b|#omni\b|\.omni\b|\.o-[a-z])[^{]*\{[^}]*(display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0\b)/i.test(css))
      p.push("design.css hides part of booking, the call demo or Omni-App");
    if (css.length > 120000) p.push("design.css is over 120 KB");
  }
  if (head.trim()) {
    const tags = head.match(/<[^>]+>/g) || [];
    if (head.replace(/<[^>]+>/g, "").trim()) p.push("head.html has text outside tags");
    for (const t of tags) {
      const href = (t.match(/href="([^"]+)"/) || [])[1] || "";
      if (!/^<link\b/i.test(t) || !FONT_HOSTS.test(href)) p.push(`head.html may only hold Google Fonts <link> tags (found ${t.slice(0, 60)})`);
    }
  }
  return p;
}

// The design skills the agent studies, as files in its folder (it has file tools only, no Skill tool): the installed
// hallmark and impeccable skills from the reviewer's Claude skills folder, and this repo's own scroll-craft (vendored),
// creative-studio and nano-banana-3 skills. Scripts, images and binaries are left out; instructions in them to run
// commands or make pictures don't apply here (the agent has no shell, and pictures cost money: the reviewer's call).
// ---- the demo floor (references/demo-floor.md) -------------------------------------------------------------------
const GENERIC = /^((our|the)\s+)?(services|service menu|menu|gallery|about(\s+us)?|contact(\s+us)?|welcome|work|portfolio|location|visit us|team|stylists|staff)[.!]?$/i;
const textOf = (h) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
/**
 * The built page against the floor: sections for the material that exists, their photos used, no generic headings,
 * enough real words. html = the built index.html, css = design.css, photos = photos.json ({"img/x.jpg": "what"}),
 * biz = business.json. Returns problems (empty: at or above the floor).
 */
export function floorCheck(html, css = "", photos = {}, biz = {}) {
  const p = [];
  const site = (html.match(/<!-- @design:site[\s\S]*?<!-- \/@design:site -->/) || html.match(/<main[\s\S]*?<\/main>/i) || [html])[0].replace(/<dialog[\s\S]*?<\/dialog>/gi, "");
  const has = (re) => re.test(site);
  const used = (f) => site.includes(f) || css.includes(f);
  if (!has(/<section\b[^>]*class="[^"]*\bhero\b|img\/hero(-mobile)?\.jpg/)) p.push("floor: the hero with their picture is missing");
  const files = Object.keys(photos);
  const real = files.filter((f) => /^img\/(p\d|g\d|t-\d|owner|ai-)/.test(f) || /^their photo/.test(photos[f]));
  const unused = real.filter((f) => !used(f));
  // The kit's sections carry most photos; a custom layout must place them itself.
  if (unused.length > Math.max(1, Math.floor(real.length * 0.2))) p.push(`floor: ${unused.length} of their ${real.length} photos aren't on the page (${unused.slice(0, 6).join(", ")}); use every one somewhere (place mosaic, owner, team, their work)`);
  if (files.some((f) => /^img\/p\d/.test(f)) && !has(/id="place"|class="[^"]*\bplace\b/)) p.push("floor: the place section (a descriptive heading and a mosaic of their space) is missing");
  if (biz.about && !has(/id="about"|class="[^"]*\babout\b/)) p.push("floor: the meet-the-owner section is missing (their story is in business.json)");
  for (const t of (biz.team || []).slice(0, 8)) if (!site.includes(String(t.name).split(/\s+/)[0])) { p.push(`floor: the team member ${t.name} isn't on the page (the team section shows each person)`); break; }
  if (!has(/href="tel:/) || (biz.address?.line1 && !site.includes(String(biz.address.line1).replace(/&/g, "&amp;")) && !site.includes(biz.address.line1))) p.push("floor: the visit section (real address, phone, hours, map) is missing");
  const heads = [...site.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)].map((m) => textOf(m[1])).filter(Boolean);
  const generic = heads.filter((h) => GENERIC.test(h));
  if (generic.length) p.push(`floor: generic heading(s) ${generic.map((h) => `"${h}"`).join(", ")}: say something true and specific about this business instead`);
  const words = textOf(site).split(" ").length;
  if (words < 100) p.push(`floor: only about ${words} words on the page; the floor reads real and descriptive (their story, the place, the team, the menu blurbs)`);
  const sections = (site.match(/<section\b/gi) || []).length;
  const material = 3 + [files.some((f) => /^img\/p\d/.test(f)), Boolean(biz.about || (biz.team || []).length)].filter(Boolean).length;
  if (sections < material) p.push(`floor: ${sections} sections for the material this business has (${material} expected: hero, menu, ${material > 3 ? "place or about, " : ""}visit)`);
  return p;
}

export function skillSources(cfg = {}) {
  const homes = [...(cfg.agent?.skillDirs || []), cfg.agent?.configDir && join(cfg.agent.configDir, "skills"), process.env.CLAUDE_CONFIG_DIR && join(process.env.CLAUDE_CONFIG_DIR, "skills"), join(homedir(), ".claude/skills")].filter(Boolean);
  const find = (name) => homes.map((h) => join(h, name)).find((d) => existsSync(join(d, "SKILL.md")));
  return [
    ["hallmark", find("hallmark")], ["impeccable", find("impeccable")],
    ["scroll-craft", join(CORE, "vendor/scroll-craft")], ["creative-studio", CORE], ["pitch-studio", SKILL], ["nano-banana-3", join(CORE, "../nano-banana-3")],
    // Premium component kits: the premium-app kit (shadcn/Radix-style anatomy, tokens, motion) and the Pulse UI teardown
    // it was rebuilt from (creative/pulse-reference, local only).
    ["premium-kit", join(CORE, "templates/premium-app"), "tokens.css"],
    ["pulse", cfg.agent?.pulseDir || join(CORE, "../../creative/pulse-reference"), "teardown.md"],
  ].filter(([, d, marker = "SKILL.md"]) => d && existsSync(join(d, marker)));
}
const SKILL_KEEP = {
  "premium-kit": /^(components\.html|tokens\.css|app\.css|motion\.css|brands|brands\/(warm|luxe|modern|bold|natural)\.css)$/,
  pulse: /^(teardown\.md|motion|motion\/[^/]+\.json|kit-shots|kit-shots\/[^/]+-(m|d)\.png)$/, "creative-studio": /^(SKILL\.md|references(\/(design-layer|craft-floor|ui-teardown|html-in-canvas)\.md)?|workflows(\/(04|08)-[^/]+\.md)?)$/,
  "pitch-studio": /^(SKILL\.md|workflows(\/01-[^/]+\.md)?)$/ };
function copySkills(cfg, dest) {
  const got = [];
  for (const [name, dir] of skillSources(cfg)) {
    cpSync(dir, join(dest, name), { recursive: true, filter: (src) => {
      const rel = src.slice(dir.length + 1).replace(/\\/g, "/");
      if (!rel) return true;
      if (SKILL_KEEP[name]) return SKILL_KEEP[name].test(rel);
      if (/(^|\/)(node_modules|scripts|\.git|assets|tests?)(\/|$)/.test(rel)) return false;
      return !/\.[a-z0-9]+$/i.test(rel) || /\.(md|txt|css|html)$/i.test(rel);
    } });
    got.push(name);
  }
  return got;
}

const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } };
const readDesign = (dir) => Object.fromEntries(FILES.map((f) => [f, existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : ""]));
const imgList = (siteDir) => { const d = join(siteDir, "public/img"); return existsSync(d) ? readdirSync(d).filter((f) => /\.(jpe?g|png|webp|svg|avif|mp4|webm)$/i.test(f)) : []; };

/** Screenshot + working check of a built site. { ok, problems, shots } or { cantRun: true }. */
export function shoot(siteDir, outDir, { node = process.execPath, env = process.env } = {}) {
  const r = spawnSync(node, [join(SKILL, "scripts/omni-demo-shots.mjs"), "--site", siteDir, "--out", outDir], { encoding: "utf8", timeout: 120e3, windowsHide: true, env });
  try { return JSON.parse((r.stdout || "").trim().split("\n").pop()); } catch { return { ok: false, cantRun: true, problems: [`the page check didn't run (${(r.stderr || "").trim().slice(0, 120)})`] }; }
}

const DESIGN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["summary", "changes", "not_done"],
  properties: {
    summary: { type: "string", description: "One or two plain sentences for the rep: what the page looks like now." },
    changes: { type: "array", maxItems: 12, items: { type: "string" }, description: "Each visible change, a few plain words each." },
    not_done: { type: "array", maxItems: 6, items: { type: "string" }, description: "Anything asked for that couldn't be done here (for example a brand-new AI picture, which costs money and goes to the reviewer), and why." },
  },
};

function brief(work, request, problems, { first = false, skills = [] } = {}) {
  const intro = first
    ? `You are the designer on a small agency's demo websites. This is the FIRST version of a local business's demo site:
the rep will open it on their phone in a few minutes and judge the whole idea by it, so art-direct it properly. It
starts as the agency's plain kit page; make it feel made for this business (their trade, their place, their photos,
their brand), premium and specific, never a template. You have full freedom over the client site's look: layout,
section order and size, typography, colour, spacing, photo placement and crops, shapes, borders, shadows, motion.`
    : `You are the designer on a small agency's demo websites. A rep is shaping the demo site for a local business by
telling you what they want to see. Make the page look the way they ask, beautifully, with full freedom over the client
site's look: layout, section order and size, typography, colour, spacing, photo placement and crops, shapes, borders,
shadows, motion. Keep everything they didn't ask to change.`;
  return `${intro}
${skills.length ? `
Your design skills are in REFERENCE/skills/ (${skills.join(", ")}). Study them before you design, the way you would use
them in a real build: hallmark for direction (type and colour picks with a stated reason, layout grammar, its slop
test), impeccable for polish (its audit and finish checks), scroll-craft for scroll motion (its taste and feel notes),
premium-kit (shadcn/ui component anatomy rebuilt in plain HTML/CSS: components.html, tokens.css, motion.css) and pulse
(the Pulse UI teardown it came from) for premium components (their anatomy, states, radii, rings, segmented tabs, badges, cards,
motion timing: borrow the craft, restyle it to this business's brand, and remember this is the client's site that
persuades, not an app dashboard), creative-studio's references/design-layer.md for which rule wins, and nano-banana-3 only to know what a new AI picture
could do (you can't make one here: if a picture is missing, say exactly which in not_done and the hub's art director can make it within the demo's picture budget). You have file tools only: skip any step in
them that runs commands, installs packages, opens a browser or generates images.
` : ""}
Work only on these files in the current folder:

- site.html: the client site's markup. {{tokens}} are filled from the business's brief when the page builds (headline,
  tagline, gallery, place and about sections, contact list, buttons). Keep the tokens for content you show, move or
  wrap them as you like, and drop a section's token to drop the section. Write any new words in plain language and never
  invent facts: no prices, services, awards, reviews or quotes that aren't already on the page. Never describe what
  their place looks like (furniture, lamps, walls, décor, how many chairs) unless the brief or their real photos show
  it, and build the look from their logo, brand colours and real photos, not from an AI picture.
- design.css: loaded after the kit's styles.css and brand.css, so it can restyle everything on the site. Prefer
  restyling the kit's classes; add your own classes freely.
- head.html: optional Google Fonts <link> tags if you change fonts (fonts.googleapis.com only).

Scroll motion: you may use the scroll-craft engine by marking elements with its data-sc-* attributes (data-sc-act,
data-sc-reveal, data-sc-parallax, data-sc-span and the rest; see REFERENCE/skills/scroll-craft and its engine notes).
The build adds the vetted engine automatically when it sees them; you never write a script. One signature move per
page, and the page must read fine with motion reduced.

Hard rules, or the change is thrown away:
- Their own photos and any video are in img/ (REFERENCE/images.txt, described in REFERENCE/photos.json; video-N.mp4
  has a matching video-N.jpg poster): use them all. Open each one in REFERENCE/img/ before you place it (look at what
  it really shows: a photo labelled the space may be their work, a portrait may be a logo) and crop with
  object-position so faces and the work stay in frame. In the markup the path stays img/<file>. A video plays as <video src="img/video-1.mp4" poster="img/video-1.jpg" autoplay muted loop playsinline>.
- No scripts of your own, inline handlers, forms or iframes (the map iframe already in site.html may stay or go). Pictures only from
  img/ (the list is in REFERENCE/images.txt). Links stay on the page (#anchors, tel:, the business's social links).
- Keep id="svcTabs" and id="svcMenu" (the services menu draws into them), at least one button with data-book (opens
  booking; data-call opens the call demo), and the footer line with {{agency}} saying it is a concept preview with a
  sample menu.
- Booking, the call demo and the Omni-App view are not yours: don't hide or restyle #bookDlg, #callDlg, .dlg, #omni.
- It must work at 390 px wide with no sideways scroll, and at 1440 px.

The floor: REFERENCE/demo-floor.md is the minimum standard and REFERENCE/floor/ is the real demo that set it (page.html,
styles.css, desktop-1..6.jpg and mobile-1..6.jpg are its screenshots top to bottom). Study it before you design: match
or beat its imagery, its descriptive sections and its finish, in THIS business's own style (never copy its look or
words). REFERENCE/photos.json says what each of this business's pictures is (the hero plate, space, owner, team, their
work, AI images): put every one of them on the page where it belongs. Every heading says something true and specific
about this business. Each try is checked against the floor on the built page and sent back if it falls below.

Taste: follow REFERENCE/design-layer.md (rulings, page constraints) and REFERENCE/craft-floor.md. No eyebrows or
kickers, sentence case, no em dashes in visible copy, never transition: all, overflow-x: clip not hidden, text on the
accent stays readable (contrast 4.5:1 for body text). One signature move per page, not ten.

Look first: REFERENCE/now-mobile.png and REFERENCE/now-desktop.png are the page as it is (if present; after a
rejected try, REFERENCE/after-*.png show how that try rendered),
REFERENCE/page.html is the built page with real content, REFERENCE/styles.css and REFERENCE/brand.css are the kit
styles you're layering on, REFERENCE/business.json has the facts. To go back ("undo that", "the old colours were better"), REFERENCE/previous/
holds the design before the last change and REFERENCE/kit-site.html the original page.

The rep asked: ${JSON.stringify(String(request).slice(0, 3000))}
${problems ? `\nYour last attempt was rejected. Fix these and keep the rest of the change:\n- ${problems.join("\n- ")}\n` : ""}
Edit the files, then answer with what changed.`;
}

/**
 * Change one demo's look. `rebuild()` re-scaffolds demos/<id>/site from the brief + design folder.
 * Returns { ok, summary, changes, notDone } or { ok:false, problems }. The design folder only changes when it passes.
 */
export function designEdit(cfg, demoDir, request, { rebuild, agent = run, shootFn = shoot, lint = craftLint, floor = floorCheck, first = false, log = () => {} } = {}) {
  const designDir = join(demoDir, "design"), siteDir = join(demoDir, "site"), work = join(demoDir, "_design-work");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, "REFERENCE"), { recursive: true });
  const cur = readDesign(designDir);
  writeFileSync(join(work, "site.html"), cur["site.html"].trim() ? cur["site.html"] : kitSite());
  writeFileSync(join(work, "design.css"), cur["design.css"] || "/* This demo's own look. Loaded after styles.css and brand.css. */\n");
  writeFileSync(join(work, "head.html"), cur["head.html"] || "");
  const R = join(work, "REFERENCE");
  for (const [from, to] of [[join(siteDir, "public/index.html"), "page.html"], [join(siteDir, "public/styles.css"), "styles.css"], [join(siteDir, "public/brand.css"), "brand.css"],
    [join(demoDir, "business.json"), "business.json"], [join(CORE, "references/design-layer.md"), "design-layer.md"], [join(CORE, "references/craft-floor.md"), "craft-floor.md"]])
    if (existsSync(from)) cpSync(from, join(R, to));
  writeFileSync(join(R, "kit-site.html"), kitSite());
  // The floor: the written standard, the reference demo it came from (page, styles, phone and desktop screenshots in
  // order), and what each of this business's pictures is.
  if (existsSync(join(SKILL, "references/demo-floor.md"))) cpSync(join(SKILL, "references/demo-floor.md"), join(R, "demo-floor.md"));
  const floorDir = cfg.agent?.floorDir || join(CORE, "../../creative/floor");
  if (existsSync(join(floorDir, "page.html"))) cpSync(floorDir, join(R, "floor"), { recursive: true, filter: (src) => src === floorDir || /\.(html|css|jpe?g|png|md)$/i.test(src) });
  const photos = readJson(join(demoDir, "photos.json"));
  writeFileSync(join(R, "photos.json"), JSON.stringify(photos, null, 2));
  const skills = copySkills(cfg, join(R, "skills"));
  const H = join(designDir, "history"), hn = existsSync(H) ? readdirSync(H).map(Number).filter(Number.isFinite).sort((a, b) => a - b) : [];
  if (hn.length) cpSync(join(H, String(hn.at(-1))), join(R, "previous"), { recursive: true });
  writeFileSync(join(R, "images.txt"), imgList(siteDir).map((f) => `img/${f}`).join("\n") + "\n");
  // The pictures themselves, so the agent can look at each one before it crops or places it (REFERENCE/img/<file>).
  mkdirSync(join(R, "img"), { recursive: true });
  for (const f of imgList(siteDir)) if (/\.(jpe?g|png|webp)$/i.test(f)) cpSync(join(siteDir, "public/img", f), join(R, "img", f));
  const env = { ...process.env, ...(cfg.playwrightDir ? { PLAYWRIGHT_DIR: cfg.playwrightDir } : {}) };
  const before = shootFn(siteDir, join(work, "_now"), { env });
  for (const k of ["mobile", "desktop"]) if (before.shots?.[k] && existsSync(before.shots[k])) cpSync(before.shots[k], join(R, `now-${k}.png`));

  const model = cfg.agent?.designModel || cfg.agent?.model || "sonnet";
  const attempts = Math.max(1, cfg.agent?.designAttempts || 4);
  const ask = (prompt) => agent(cfg, prompt, DESIGN_SCHEMA, first ? 900e3 : 600e3, { tools: "Read,Edit,Write,Glob,Grep", cwd: work, model });
  const failed = (r) => ({ ok: false, limit: r.limit, problems: [r.limit ? creativeLimitMessage(r.limit, first ? "the first design pass" : "the design change") : `Couldn't make the design change: ${r.why}.`] });
  // Let the agent see how its work rendered (phone and desktop), so a retry or a review fixes what is really there.
  const showAfter = (shot) => { for (const k of ["mobile", "desktop"]) if (shot?.shots?.[k] && existsSync(shot.shots[k])) cpSync(shot.shots[k], join(R, `after-${k}.png`)); };
  // Build, gate and screenshot a candidate design. Returns the problems (empty: it's live in the design folder).
  const tryDesign = (files, { history = true } = {}) => {
    let p = checkDesign(files);
    if (!p.length) p = lint(files, work);
    if (p.length) return p;
    save(designDir, files, { history });
    const built = rebuild();
    if (!built.ok) return [`the page didn't build: ${built.error}`];
    const after = shootFn(siteDir, join(work, "_after"), { env });
    showAfter(after);
    const built2 = existsSync(join(siteDir, "public/index.html")) ? readFileSync(join(siteDir, "public/index.html"), "utf8") : "";
    const below = cfg.agent?.floor === false ? [] : floor(built2, files["design.css"] || "", photos, readJson(join(demoDir, "business.json")));
    return [...(after.cantRun ? [] : after.problems), ...below];   // no browser here: the static checks are the gate
  };
  let problems = null, out = null, firstOut = null;
  const prev = readDesign(designDir);
  // Sonnet keeps going until the design passes: every rejected try comes back with the reasons and how it rendered.
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const r = ask(brief(work, request, problems, { first, skills }));
    if (!r.ok) { if (attempt > 1) { save(designDir, prev, { history: false }); rebuild(); } return failed(r); }
    out = r.out; firstOut ||= r.out;   // a retry's answer is about the fix; the rep wants to hear about the change
    const next = readDesign(work);
    problems = tryDesign(next);
    if (!problems.length) {
      let review = null;
      if (first && cfg.agent?.designReview !== false) review = reviewPass(next);
      log(`design: ${firstOut.changes.join("; ")}${review ? ` | review: ${review.join("; ")}` : ""}`);
      return { ok: true, summary: firstOut.summary, changes: firstOut.changes, notDone: [...new Set([...(firstOut.not_done || []), ...(out.not_done || [])])].filter((x) => !/couldn't render|not been checked by eye/i.test(x)) };
    }
    save(designDir, prev, { history: false });   // the old look stays live while it tries again
    rebuild();
    log(`design attempt ${attempt} rejected: ${problems.join("; ")}`);
  }
  return { ok: false, problems: [`The design didn't pass its checks after ${attempts} tries, so the page is as it was: ${problems.slice(0, 3).join("; ")}.`] };

  // First preview only: the agent looks at its own rendered page and polishes it. A review that breaks a check is
  // dropped and the passing design stays.
  function reviewPass(passed) {
    const r = ask(`${brief(work, "Review your own first version and polish it.", null, { first, skills })}

Now look at REFERENCE/after-mobile.png and REFERENCE/after-desktop.png: that is how your design renders right now (outside
fonts and the map are blocked in these shots, so type may show a fallback face). Judge it like hallmark's slop test and
impeccable's audit would: hierarchy, spacing rhythm, photo crops, contrast, alignment on the phone, anything that looks
templated or broken. Fix what's off in the files. If it's genuinely good, change nothing.`);
    if (!r.ok) return null;
    const polished = readDesign(work);
    if (FILES.every((f) => polished[f] === passed[f])) return ["no changes needed"];
    const p = tryDesign(polished, { history: false });
    if (!p.length) return r.out.changes;
    save(designDir, passed, { history: false }); rebuild();
    log(`design review dropped: ${p.join("; ")}`);
    return null;
  }
}

/** Write a design; the one it replaces goes to design/history/<n>/ (kept: the last 20). */
function save(designDir, files, { history = true } = {}) {
  mkdirSync(designDir, { recursive: true });
  const old = readDesign(designDir);
  if (history && FILES.some((f) => old[f])) {
    const H = join(designDir, "history");
    mkdirSync(H, { recursive: true });
    const n = readdirSync(H).map(Number).filter(Number.isFinite);
    const next = (n.length ? Math.max(...n) : 0) + 1;
    mkdirSync(join(H, String(next)));
    for (const f of FILES) if (old[f]) writeFileSync(join(H, String(next), f), old[f]);
    for (const k of n.sort((a, b) => a - b).slice(0, Math.max(0, n.length + 1 - 20))) rmSync(join(H, String(k)), { recursive: true, force: true });
  }
  for (const f of FILES) { const p = join(designDir, f); if (files[f]?.trim()) writeFileSync(p, files[f]); else rmSync(p, { force: true }); }
}

/** "Go back to how it was": restore the previous design. Returns false when there's nothing to go back to. */
export function undoDesign(demoDir, rebuild) {
  const H = join(demoDir, "design/history");
  const n = existsSync(H) ? readdirSync(H).map(Number).filter(Number.isFinite).sort((a, b) => a - b) : [];
  const designDir = join(demoDir, "design");
  if (!n.length) {
    if (!FILES.some((f) => existsSync(join(designDir, f)))) return false;
    for (const f of FILES) rmSync(join(designDir, f), { force: true });   // back to the kit's look
  } else {
    const last = join(H, String(n.at(-1)));
    for (const f of FILES) { const p = join(last, f); existsSync(p) ? cpSync(p, join(designDir, f)) : rmSync(join(designDir, f), { force: true }); }
    rmSync(last, { recursive: true, force: true });
  }
  rebuild();
  return true;
}

/** Creative-studio's own linter (slop bans and browser-engine footguns) on the design files. Error findings only. */
export function craftLint(files, work) {
  const dir = join(work, "_lint");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of ["site.html", "design.css"]) if (files[f]?.trim()) writeFileSync(join(dir, f), files[f]);
  const r = spawnSync(process.execPath, [join(CORE, "scripts/craft-lint.mjs"), dir, "--json"], { encoding: "utf8", timeout: 60e3, windowsHide: true });
  try {
    const j = JSON.parse(r.stdout);
    return (j.findings || []).filter((x) => x.severity === "error").map((x) => `craft-lint ${x.rule} in ${x.file}: ${x.message}`);
  } catch { return []; }   // the linter not running never blocks a design; the page check still runs
}

/** The design pass on a first build: the agent art-directs the kit page for this business before the rep sees it. */
export function firstDesign(cfg, demoDir, briefJson, { note = "", ...opts } = {}) {
  const B = briefJson?.business || {}, brand = B.brand || {};
  const lines = [
    `Art-direct the first version of the demo site for ${B.name || "this business"}${B.address?.line2 ? ` in ${B.address.line2}` : ""}.`,
    B.type || B.category ? `What they are: ${B.type || B.category}.` : "",
    brand.vibe ? `The look the rep chose: ${brand.vibe}${brand.accent ? `, accent ${brand.accent}` : ""}.` : "",
    B.copy?.headline ? `Headline: ${String(B.copy.headline).replace(/<\/?em>/g, "")}.` : "",
    note ? `The rep's note: ${note}` : "",
    "Meet the floor (REFERENCE/demo-floor.md, the reference demo in REFERENCE/floor/) at the minimum: the hero plate, the menu beside their work, a descriptive place section, meet the owner, the team, the visit section, each with their real pictures (REFERENCE/photos.json) and specific words from business.json.",
    "Give the page one signature moment and keep booking front and centre.",
  ].filter(Boolean);
  return designEdit(cfg, demoDir, lines.join("\n"), { ...opts, first: true });
}
