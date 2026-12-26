#!/usr/bin/env node
// Builds an Omni demo (client site + booking funnel + call demo + Omni-App lite CMS) from one business.json.
// Usage: node scripts/omni-demo-scaffold.mjs --biz <business.json> --out <dir> [--img <dir>] [--design <dir>] [--force] [--check]
//   --img    copy this folder's images into <out>/public/img before rendering (sizes are read from the files)
//   --design this demo's own look (lib/hub-design.mjs): site.html replaces the @design:site region of the page,
//            design.css loads after brand.css, head.html adds font links. Booking, call demo and Omni-App stay the kit's.
//   --force  overwrite an existing <out> (kit files only; public/img is kept)
//   --live   the business said yes: build their real site instead of a demo. No demo booking, call or owner's view, not
//            hidden from search, Book goes to business.json live.bookingUrl or the phone. Then run omni-golive.mjs check.
//   --check  validate business.json and exit; writes nothing
// Writes: public/business.js (window.BIZ), src/business.js (Worker module), public/brand.css, filled index.html
// and wrangler.toml. Exits 1 on a schema error, 3 when images are missing or a {{token}} is left unfilled.
import "./lib/help.mjs";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CORE } from "./lib/core.mjs";
import { esc, jsonLd, localBusiness, menuHtml } from "./lib/site-facts.mjs";

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), "../templates/omni-demo");
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = (n) => process.argv.includes(n);
const bizPath = arg("--biz"), outArg = arg("--out"), imgDir = arg("--img"), designDir = arg("--design"), LIVE = flag("--live");
if (!bizPath || (!outArg && !flag("--check"))) {
  console.error("usage: node scripts/omni-demo-scaffold.mjs --biz <business.json> --out <dir> [--img <dir>] [--force] [--live] [--check]");
  process.exit(2);
}

const B = JSON.parse(readFileSync(bizPath, "utf8"));
const errs = validate(B);
if (LIVE) {
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(B.live?.host || "")) errs.push(`"live.host" must be the real site's address, such as "lindenlane.com"`);
  if (B.live?.bookingUrl && !/^https:\/\//.test(B.live.bookingUrl)) errs.push(`"live.bookingUrl" must start with https://`);
  if (B.live?.host) B.host = B.live.host;
}
if (errs.length) { console.error("business.json has " + errs.length + " problem(s):\n- " + errs.join("\n- ")); process.exit(1); }
if (flag("--check")) { console.log("business.json ok: " + B.services.length + " services, " + B.resources.length + " " + B.resourceNoun + "s"); process.exit(0); }

const OUT = resolve(outArg);
if (existsSync(join(OUT, "public/index.html")) && !flag("--force")) { console.error(OUT + " already holds a demo; pass --force to rebuild it"); process.exit(2); }
if (LIVE) for (const p of ["public/omni.js", "public/omni.css", "public/brain.js", "public/rules.js", "src", "scripts"]) rmSync(join(OUT, p), { recursive: true, force: true });
for (const p of LIVE ? ["public", "serve-check.mjs"] : ["public", "src", "scripts", "wrangler.toml", "serve-check.mjs", "README.md"]) {
  if (existsSync(join(KIT, p))) cpSync(join(KIT, p), join(OUT, p), { recursive: true, filter: (s) => !/business\.(local|example)/.test(s) && !(LIVE && /[\\/](omni\.(js|css)|brain\.js|rules\.js)$/.test(s)) });
}
mkdirSync(join(OUT, "public/img"), { recursive: true });
if (imgDir) cpSync(resolve(imgDir), join(OUT, "public/img"), { recursive: true });

// ---- data files -------------------------------------------------------------------------------------------
const data = { ...B }; delete data._note;
if (LIVE) { for (const k of ["agency", "sampleClients", "keyterms", "worker", "say", "facts", "greeting"]) delete data[k]; data.live = true; } else delete data.live;
writeFileSync(join(OUT, "public/business.js"), "// Written by omni-demo-scaffold.mjs from business.json. Edit business.json and re-run, not this file.\nwindow.BIZ = " + JSON.stringify(data, null, 2) + ";\n");
const workerData = { slug: B.slug, name: B.name, short: B.short, owner: B.owner, host: B.host, keyterms: B.keyterms, voiceSpeaker: B.voiceSpeaker,
  address: B.address, hours: B.hours, parking: B.parking, walkIns: B.walkIns, facts: B.facts, extras: (B.extras || []).map((x) => ({ spoken: x.spoken })) };
if (!LIVE) writeFileSync(join(OUT, "src/business.js"), "// Written by omni-demo-scaffold.mjs from business.json. Only what the voice receptionist may say.\nexport default " + JSON.stringify(workerData, null, 2) + ";\n");

// ---- brand.css --------------------------------------------------------------------------------------------
const br = B.brand, img = (p) => join(OUT, "public", p);
const logoDim = dims(img(B.images.logo));
writeFileSync(join(OUT, "public/brand.css"), `/* Written by omni-demo-scaffold.mjs from business.json brand values. */
:root{
  --ink:${br.ink}; --ink2:${br.ink2}; --sand:${br.sand}; --paper:${br.paper}; --line:${br.line}; --muted:${br.muted};
  --accent:${fillAccent(br.accent, br.ink)}; --accent-l:${br.accentLight}; --accent-d:${br.accentDark}; --deep:${br.deep}; --deep2:${br.deep2};
  --display:"${br.display}",Georgia,"Times New Roman",serif; --on-accent:${onAccent(fillAccent(br.accent, br.ink), br.ink)};
  --logo:url(${B.images.logo}); --logo-ratio:${logoDim ? logoDim.w + "/" + logoDim.h : "2/1"};
}
`);

// ---- index.html -------------------------------------------------------------------------------------------
const rich = (s) => esc(s).replace(/&lt;(\/?)em&gt;/g, "<$1em>"); // headlines may carry <em> only
const wh = (src, w, h) => { const d = dims(img(src)) || (w && h ? { w, h } : null); return d ? ` width="${d.w}" height="${d.h}"` : ""; };
const noun = B.resourceNoun, Noun = noun[0].toUpperCase() + noun.slice(1);
const mapQ = encodeURIComponent(B.address.mapQuery).replace(/%20/g, "+").replace(/%2C/g, ",");
const im = B.images;

const heroPicture = `<picture>${im.heroMobile ? `<source media="(max-width: 860px)" srcset="${esc(im.heroMobile)}"${wh(im.heroMobile, 1080, 1920)}>` : ""}<img src="${esc(im.hero)}" alt="${esc(im.heroAlt)}"${wh(im.hero)} fetchpriority="high"></picture>`;

const gal = B.gallery || [];
const gallery = gal.length < 2 ? "" : `<div class="deck reveal" id="deck" role="region" aria-roledescription="carousel" aria-label="${esc(B.galleryLabel || "From our Instagram")}">
      <div class="deck-stage" id="deckStage">
${gal.map((g, i) => `        <figure class="post" data-i="${i}"><img src="${esc(g.src)}" alt="${esc(g.alt)}"${wh(g.src, g.w, g.h)}>${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ""}</figure>`).join("\n")}
      </div>
      <div class="deck-ctl">
        <button type="button" id="deckPrev" aria-label="Previous photo">&#8592;</button>
        <div class="dots" id="deckDots"></div>
        <button type="button" id="deckNext" aria-label="Next photo">&#8594;</button>
      </div>
    </div>`;

const P = B.place;
const placeSection = !P ? "" : `<section class="ground place" id="place">
  <div class="place-head reveal">
    <h2>${rich(P.title)}</h2>
    ${P.lede ? `<p>${esc(P.lede)}</p>` : ""}
  </div>
  <div class="mosaic">
${(P.photos || []).slice(0, 4).map((p, i) => `    <figure class="m${i + 1} reveal"><img src="${esc(p.src)}" alt="${esc(p.alt)}"${wh(p.src, p.w, p.h)} loading="lazy">${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ""}</figure>`).join("\n")}
  </div>
</section>`;

const A = B.about, team = B.team || [];
const aboutSection = !A && !team.length ? "" : `<section class="ground about" id="about">
${A ? `  <div class="about-grid">
    <figure class="about-photo reveal"><img src="${esc(A.photo)}" alt="${esc(A.photoAlt)}"${wh(A.photo, A.w, A.h)} loading="lazy"><i class="crest-sm" aria-hidden="true"></i></figure>
    <div class="about-copy reveal">
      <h2>${rich(A.title)}</h2>
      ${A.lede ? `<p class="lede">${esc(A.lede)}</p>` : ""}
      ${A.body ? `<p>${esc(A.body)}</p>` : ""}
      <button class="btn btn-accent btn-lg" data-book>Book an appointment</button>
    </div>
  </div>` : ""}
${team.length ? `  <div class="team-head reveal">
    <h2>${esc(B.teamTitle || "The team")}</h2>
    ${B.teamLede ? `<p>${esc(B.teamLede)}</p>` : ""}
  </div>
  <ul class="team">
${team.map((t) => `    <li class="tm${t.photo ? "" : " no-photo"} reveal">${t.photo ? `<div class="tm-img"><img src="${esc(t.photo)}" alt="${esc(t.name)}"${wh(t.photo, t.w, t.h)} loading="lazy">${t.years ? `<b class="yrs">${esc(t.years)}</b>` : ""}</div>` : `<span class="tm-mono" aria-hidden="true">${esc(String(t.name || "?").trim()[0] || "?")}</span>`}<div class="tm-copy"><h3>${esc(t.name)}</h3>${t.role || (!t.photo && t.years) ? `<p class="role">${esc([t.role, !t.photo && t.years].filter(Boolean).join(" · "))}</p>` : ""}${t.bio ? `<p>${esc(t.bio)}</p>` : ""}${t.recommends ? `<p class="rec"><span>Recommends</span> ${esc(t.recommends)}</p>` : ""}</div></li>`).join("\n")}
  </ul>` : ""}
</section>`;

const info = [
  ["Address", `${esc(B.address.line1)}<br>${esc(B.address.line2)}<a class="dir" href="https://www.google.com/maps/search/?api=1&amp;query=${mapQ}" target="_blank" rel="noopener">Get directions</a>`],
  ["Phone", `<a href="tel:${esc(B.phoneE164)}">${esc(B.phone)}</a>`],
  ["Hours", B.hours.label.map(esc).join("<br>")],
  B.parking && ["Parking", esc(B.parking)],
  (B.social || []).length && ["Follow", (B.social || []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join(""), "links"],
].filter(Boolean).map(([dt, dd, cls]) => `<div><dt>${dt}</dt><dd${cls ? ` class="${cls}"` : ""}>${dd}</dd></div>`).join("\n      ");

// A wide logo is a wordmark: it already says the name, so the header drops its tiny copy and shows the name in type.
const wordmark = logoDim && logoDim.w / logoDim.h >= 2.4;
const tokens = {
  title: esc(B.title || `${B.name} | Book online`), description: esc(B.description), ogDescription: esc(B.ogDescription || B.description),
  host: esc(B.host), name: esc(B.name), short: esc(B.short), initial: esc(B.initial || B.short[0]), agency: esc(B.agency),
  ogImage: esc(im.og), ogImageAlt: esc(im.ogAlt || im.heroAlt), themeColor: esc(br.deep), fontsHref: esc(br.fontsHref),
  bodyClass: wordmark ? "wordmark" : "emblem", build: new Date().toISOString().slice(0, 10).replace(/-/g, ""),
  navPlace: P ? `<a href="#place">${esc(P.nav || "The space")}</a>` : "", navAbout: A || team.length ? `<a href="#about">About</a>` : "",
  heroPicture, headline: rich(B.headline), tagline: esc(B.tagline), menuTitle: esc(B.menuTitle || "The menu"),
  menuGridClass: gallery ? "" : " solo", gallery, menuNote: esc(B.menuNote), placeSection, aboutSection,
  callPill: B.callButtons === false ? "" : `<button class="btn btn-quiet" data-call>Call now</button>`,
  callLarge: B.callButtons === false ? "" : `<button class="btn btn-glass btn-lg" data-call>Call now</button>`,
  structured: jsonLd(localBusiness(B)),
  addressInline: esc(`${B.address.line1}, ${B.address.line2}`), mapQ, noun: esc(noun), Noun: esc(Noun), infoList: info,
};
const fill = (s) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in tokens ? tokens[k] : m));
// The services go into the page itself, whatever the design, so it can be read before any script runs.
const withMenu = (s) => s.replace(/(<([a-z]+)\b[^>]*\bid="svcMenu"[^>]*>)\s*(<\/\2>)/, (_, a, _t, z) => `${a}\n${menuHtml(B)}\n${z}`);
let html = withMenu(fill(withDesign(readFileSync(join(KIT, "public/index.html"), "utf8")))).replace(/\n{3,}/g, "\n\n");
if (LIVE) html = goLive(html);
writeFileSync(join(OUT, "public/index.html"), html);
const limiterId = String(1000 + [...B.slug].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 8999, 7));
const toml = LIVE ? `# Written by omni-demo-scaffold.mjs --live: a plain website, no paid models.\nname = "${B.live.worker || B.slug}"\ncompatibility_date = "2026-12-01"\nworkers_dev = false\nroutes = [{ pattern = "${B.host}", custom_domain = true }]\n\n[assets]\ndirectory = "./public"\n` : readFileSync(join(KIT, "wrangler.toml"), "utf8").replace(/\{\{worker\}\}/g, B.worker).replace(/\{\{host\}\}/g, B.host).replace(/\{\{limiterId\}\}/g, limiterId).replace(/\{\{budgetUsd\}\}/g, String(B.budgetUsd ?? 3));
writeFileSync(join(OUT, "wrangler.toml"), toml);

// ---- report -----------------------------------------------------------------------------------------------
const refs = [im.hero, im.heroMobile, im.logo, im.og, ...gal.map((g) => g.src), ...(P?.photos || []).map((p) => p.src), A?.photo, ...team.map((t) => t.photo)].filter(Boolean);
const missing = [...new Set(refs)].filter((r) => !existsSync(img(r)));
const left = [...(html + toml).matchAll(/\{\{\w+\}\}/g)].map((m) => m[0]);
console.log(`Omni demo written to ${OUT}`);
console.log(`  ${B.services.length} services in ${Object.keys(B.categories).length} tabs${(B.extras || []).length ? " + " + B.extras.length + " extras" : ""}, ${B.resources.length} ${noun}s, gallery ${gal.length >= 2 ? gal.length + " posts" : "off"}, place ${P ? "on" : "off"}, about ${A ? "on" : "off"}, team ${team.length}`);
if (missing.length) console.log("  missing images (put them in public/img or pass --img):\n    " + missing.join("\n    "));
if (left.length) console.log("  unfilled tokens: " + [...new Set(left)].join(", "));
console.log(LIVE ? "  next: node omni-golive.mjs check --biz <business.json> --site " + OUT : "  next: node serve-check.mjs  ->  http://localhost:4173");
process.exit(missing.length || left.length ? 3 : 0);

// ---- helpers ----------------------------------------------------------------------------------------------
/** Turn the demo page into the real one: no demo booking, call or owner's view; not hidden from search. */
function goLive(page) {
  const tel = `tel:${B.phoneE164}`, url = B.live.bookingUrl;
  const link = (attr, href, words) => (_, pre, post, inner) => `<a${(pre + post).replace(/\stype="[^"]*"/, "")} href="${esc(href)}">${words ? words(inner) : inner}</a>`;
  const swap = (s, attr, href, words) => s.replace(new RegExp(`<button([^>]*?)\\s${attr}(?:="[^"]*")?([^>]*)>([\\s\\S]*?)</button>`, "g"), link(attr, href, words));
  const a = page.indexOf("<!-- @kit:booking"), b = page.indexOf('<div class="toast"');
  if (a > 0 && b > a) page = page.slice(0, a) + page.slice(b);
  page = swap(page, "data-book", url || tel, url ? null : (t) => t.replace(/\bBook( online| an appointment)?\b/, "Call to book"));
  page = url ? swap(page, "data-call", tel) : page.replace(/[ \t]*<button[^>]*?\sdata-call\b[^>]*>[\s\S]*?<\/button>\n?/g, ""); // Book already calls
  if (!url) page = page.replace("Pick a service, pick a time. Under a minute.", "Call us and we will find you a time.").replace(/Book (online|a chair|a time)[^.<"]*\./g, "Call to book.").replace(/ \| Book online/g, "");
  writeFileSync(join(OUT, "public/robots.txt"), "User-agent: *\nAllow: /\n");
  writeFileSync(join(OUT, "public/_headers"), "/*\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Content-Type-Options: nosniff\n/img/*\n  Cache-Control: public, max-age=86400\n");
  return page.replace(/<meta name="robots"[^>]*>\n?/g, "").replace(/<link rel="stylesheet" href="omni\.css[^>]*>\n?/, "").replace(/<script src="(rules|brain|omni)\.js[^>]*><\/script>\n?/g, "")
    .replace(/\s*Concept preview by [^.<]*\.?/g, "").replace(/\s*Sample menu and prices, not the live site\.?/g, "").replace(/<!--(?! @design)[\s\S]*?-->\n?/g, "");
}
/** Splice this demo's design (if any) into the kit page. The design was checked by hub-design.mjs before it was saved. */
function withDesign(page) {
  const SC = ["scrollcraft.css", "scrollcraft.js", "sc-mount.js"];
  const dropExtras = () => { for (const f of ["design.css", ...SC]) rmSync(join(OUT, "public", f), { force: true }); };
  if (!designDir || !existsSync(designDir)) { dropExtras(); return page; }
  dropExtras();
  const D = resolve(designDir), read = (f) => (existsSync(join(D, f)) ? readFileSync(join(D, f), "utf8") : "");
  const site = read("site.html"), head = read("head.html"), css = read("design.css");
  if (site.trim()) {
    const a = page.indexOf("<!-- @design:site"), b = page.indexOf("<!-- /@design:site -->");
    if (a < 0 || b < a) { console.error("the kit page has no @design:site markers"); process.exit(1); }
    page = page.slice(0, page.indexOf("\n", a) + 1) + site.trim() + "\n" + page.slice(b);
  }
  if (css.trim()) writeFileSync(join(OUT, "public/design.css"), css);
  // Scroll motion: a design that marks elements with data-sc-* gets the vendored scroll-craft engine (reviewed code, never
  // the design's own script) plus a one-line mount file.
  const motion = /\sdata-sc-[a-z-]+/.test(site);
  if (motion) {
    const ENG = join(CORE, "vendor/scroll-craft/engine");
    cpSync(join(ENG, "scrollcraft.css"), join(OUT, "public/scrollcraft.css"));
    cpSync(join(ENG, "scrollcraft.js"), join(OUT, "public/scrollcraft.js"));
    writeFileSync(join(OUT, "public/sc-mount.js"), "// Written by omni-demo-scaffold.mjs: starts the scroll-craft engine for this demo's design.\nScrollCraft.mount(document.body);\n");
    page = page.replace(/(<script src="omni\.js\?v=\{\{build\}\}"><\/script>)/, '$1\n<script src="scrollcraft.js?v={{build}}"></script>\n<script src="sc-mount.js?v={{build}}"></script>');
  }
  const extra = [head.trim(), motion ? `<link rel="stylesheet" href="scrollcraft.css?v={{build}}">` : "", css.trim() ? `<link rel="stylesheet" href="design.css?v={{build}}">` : ""].filter(Boolean).join("\n");
  return extra ? page.replace("<!-- @design:head -->", extra) : page;
}
function validate(b) {
  const e = [], need = (k, ok = (v) => typeof v === "string" && v.trim()) => { if (!ok(b[k])) e.push(`"${k}" is missing or empty`); };
  ["slug", "name", "short", "owner", "agency", "host", "worker", "headline", "tagline", "description", "phone", "phoneE164", "resourceNoun", "menuNote"].forEach((k) => need(k));
  if (b.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.slug)) e.push(`"slug" must be kebab-case`);
  if (b.budgetUsd !== undefined && !(typeof b.budgetUsd === "number" && b.budgetUsd > 0 && b.budgetUsd <= 25)) e.push(`"budgetUsd" must be a number above 0 and at most 25 (the live-site spend cap)`);
  if (!b.address?.line1 || !b.address?.line2 || !b.address?.spoken || !b.address?.mapQuery) e.push(`"address" needs line1, line2, spoken and mapQuery`);
  const h = b.hours || {};
  if (!(Number.isInteger(h.open) && Number.isInteger(h.close) && h.open >= 0 && h.close <= 24 && h.open < h.close)) e.push(`"hours.open" and "hours.close" must be whole hours with open < close`);
  if (!Array.isArray(h.closedDays) || h.closedDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) e.push(`"hours.closedDays" must be weekday numbers 0 (Sunday) to 6`);
  else if (h.closedDays.length >= 7) e.push(`"hours.closedDays" closes every day`);
  if (!Array.isArray(h.label) || !h.label.length || !h.spoken) e.push(`"hours" needs label[] and spoken`);
  const types = new Set((b.resources || []).map((r) => r.type));
  if (!Array.isArray(b.resources) || !b.resources.length) e.push(`"resources" needs at least one ${b.resourceNoun || "resource"}`);
  (b.resources || []).forEach((r, i) => { if (!r.id || !r.name || !r.type) e.push(`resources[${i}] needs id, name and type`); });
  const cats = b.categories || {};
  if (!Object.keys(cats).length) e.push(`"categories" is empty`);
  if (Object.keys(cats).length > 4) e.push(`"categories" has more than 4; the calendar has four tones (t0 to t3)`);
  for (const [k, c] of Object.entries(cats)) {
    if (!c.label) e.push(`categories.${k} needs a label`);
    if (!types.has(c.uses)) e.push(`categories.${k}.uses "${c.uses}" matches no resource type (${[...types].join(", ")})`);
  }
  const ids = new Set();
  (b.services || []).forEach((s, i) => {
    if (!s.id || ids.has(s.id)) e.push(`services[${i}] needs a unique id`); ids.add(s.id);
    if (!cats[s.cat]) e.push(`services[${i}] (${s.id}) has unknown category "${s.cat}"`);
    if (!(s.mins > 0 && s.mins % 15 === 0)) e.push(`services[${i}] (${s.id}) mins must be a positive multiple of 15`);
    if (!(s.price >= 0)) e.push(`services[${i}] (${s.id}) needs a price`);
    if (!Array.isArray(s.kw) || !s.kw.length) e.push(`services[${i}] (${s.id}) needs kw[] for the voice receptionist`);
  });
  if (!(b.services || []).length) e.push(`"services" is empty`);
  for (const c of Object.keys(cats)) if (!(b.services || []).some((s) => s.cat === c)) e.push(`category "${c}" has no services`);
  (b.extras || []).forEach((x, i) => { if (!x.id || !x.tab || !x.name || !x.spoken) e.push(`extras[${i}] needs id, tab, name and spoken`); });
  if (!b.images?.hero || !b.images?.heroAlt || !b.images?.logo || !b.images?.og) e.push(`"images" needs hero, heroAlt, logo and og`);
  const br = b.brand || {};
  for (const k of ["ink", "ink2", "sand", "paper", "line", "muted", "accent", "accentLight", "accentDark", "deep", "deep2"]) if (!/^#[0-9a-f]{6}$/i.test(br[k] || "")) e.push(`brand.${k} must be a #rrggbb hex`);
  if (!br.display || !br.fontsHref) e.push(`brand needs display and fontsHref`);
  if (JSON.stringify(b).includes("{{")) e.push(`a value contains "{{"`);
  return e;
}

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
// Text on accent buttons: whichever of the brand ink or white has the higher WCAG contrast.
function onAccent(accent, ink) {
  const a = lum(accent), cr = (x) => (Math.max(a, x) + 0.05) / (Math.min(a, x) + 0.05);
  return cr(lum(ink)) >= cr(1) ? ink : "#ffffff";
}

// Accent as a button fill: if neither the ink nor white reaches WCAG AA (4.5:1) on it, deepen it in small steps
// until white does, so every Book button passes with any brand colour. A passing accent is returned unchanged.
function fillAccent(accent, ink) {
  const cr = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const ok = (hex) => Math.max(cr(lum(hex), lum(ink)), cr(lum(hex), 1)) >= 4.5;
  let hex = accent;
  for (let i = 0; i < 30 && !ok(hex); i++) hex = "#" + [1, 3, 5].map((j) => Math.round(parseInt(hex.slice(j, j + 2), 16) * 0.97).toString(16).padStart(2, "0")).join("");
  return hex;
}

// Pixel size from PNG, JPEG or WebP headers, so width/height attributes match the real file (no layout shift).
function dims(file) {
  if (!file || !existsSync(file) || !statSync(file).isFile()) return null;
  const b = readFileSync(file);
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const t = b.toString("ascii", 12, 16);
    if (t === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (t === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (t === "VP8L") { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}
