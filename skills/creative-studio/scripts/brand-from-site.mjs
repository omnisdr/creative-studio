#!/usr/bin/env node
// Reads a brand off its own website: colours, fonts, corners, logo, and what it says about itself. Free. Everything found is
// a suggestion until the user says yes.
//
//   node brand-from-site.mjs https://example.com [https://example.com/about] [--out creative/brand] [--design] [--local]
//
// Writes site.png, brand-found.json, BRAND.draft.md (same shape as BRAND.md) and facts.draft.json (claims, all unconfirmed).
// --design also writes DESIGN.md, a brand file other design tools can read. If the site refuses, ask the user for screenshots.
import fs from "node:fs";
import path from "node:path";
import { contrast, hexToRgb, luminance } from "./ad-compose.mjs";
import { isMain, readArgs, run } from "./lib/args.mjs";
import { endedPrivate, keepPublic, openBrowser } from "./lib/browser.mjs";
import { numbersIn } from "./lib/claims.mjs";
import { fetchPublic, publicUrl } from "./lib/http.mjs";

const hex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const far = (a, b) => Math.hypot(...hexToRgb(a).map((v, i) => v - hexToRgb(b)[i]));
const vivid = (h) => { const c = hexToRgb(h), hi = Math.max(...c), lo = Math.min(...c); return hi ? (hi - lo) / hi * Math.min(1, (hi - lo) / 90) : 0; };
const pct = (n) => Math.round(n * 100);

/** Runs in the page. Weighs every visible element by how much of the screen, or how many letters, it covers. */
function look() {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (c) => { if (!c || c === "transparent") return null; cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return d[3] < 200 ? null : [d[0], d[1], d[2]]; };
  const add = (o, k, n) => { if (k) o[k] = (o[k] || 0) + n; }, bg = {}, ink = {}, btn = {}, link = {}, heads = {}, body = {}, radius = {}, card = {}, gap = {};
  const page = rgb(getComputedStyle(document.body).backgroundColor) || rgb(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255]; add(bg, page.join(), innerWidth * innerHeight * 2);
  for (const e of [...document.querySelectorAll("body *")].slice(0, 6000)) {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || +s.opacity < 0.1) continue;
    const b = rgb(s.backgroundColor), button = e.matches("button,[role=button],input[type=submit],a[class*=btn i],a[class*=button i]"), words = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join(" ").trim();
    if (b) { add(bg, b.join(), Math.min(r.width * r.height, innerWidth * innerHeight)); if (button && r.width < 600) add(btn, b.join(), 1); }
    if (button && r.width < 600 && r.height > 20) add(radius, Math.round(Math.min(parseFloat(s.borderTopLeftRadius) || 0, 999)), 1); else if (b && r.width > 160 && r.width < innerWidth * 0.7 && r.height > 80) add(card, Math.round(parseFloat(s.borderTopLeftRadius) || 0), 1);
    for (const v of [s.paddingTop, s.marginBottom, s.gap]) { const n = Math.round(parseFloat(v)); if (n >= 4 && n <= 160) add(gap, n, 1); }
    if (!words) continue; const f = s.fontFamily.split(",")[0].replace(/["']/g, "").trim(), size = parseFloat(s.fontSize), c = rgb(s.color), fam = `${f}|${s.fontWeight}|${Math.round(size)}`;
    if (c) add(e.closest("a") && !button ? link : ink, c.join(), words.length); if (/^h[1-3]$/i.test(e.tagName) || size >= 28) add(heads, fam, words.length * size); else add(body, fam, words.length);
  }
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return null; } }, meta = (n) => document.querySelector(`meta[name="${n}"],meta[property="${n}"]`)?.content || "";
  const logos = [...document.querySelectorAll("header img,nav img,[class*=logo i] img,img[class*=logo i],img[alt*=logo i],a[href='/'] img")].map((i) => ({ url: i.currentSrc || i.src, alt: i.alt })), svg = document.querySelector("header svg,nav a svg,[class*=logo i] svg");
  const vars = {}; for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) if (r.selectorText?.includes(":root")) for (const p of r.style) if (p.startsWith("--") && /brand|primary|accent|secondary/i.test(p)) { const v = getComputedStyle(document.documentElement).getPropertyValue(p).trim(), c = rgb(v); if (c && /^(#|rgb|hsl|okl|lab|lch|color)/i.test(v)) vars[p] = c; } } catch { /* a style sheet from another site can't be read */ } }
  return { bg, ink, btn, link, heads, body, radius, card, gap, vars, title: document.title, name: meta("og:site_name"), says: meta("description") || meta("og:description"), h1: document.querySelector("h1")?.innerText?.trim() || "", buttons: [...new Set([...document.querySelectorAll("button,a[class*=btn i],a[class*=button i]")].map((b) => b.innerText.trim()).filter((t) => t && t.length < 30))].slice(0, 8), logos: logos.filter((l) => l.url).slice(0, 4), svgLogo: svg?.outerHTML.length < 20000 ? svg?.outerHTML : null, icon: abs(document.querySelector("link[rel*=icon]")?.href), lines: [...new Set(document.body.innerText.split("\n").map((l) => l.trim()).filter((l) => /\d/.test(l) && l.length > 8 && l.length < 160))].slice(0, 60) };
}
const top = (o) => { const all = Object.values(o).reduce((a, b) => a + b, 0) || 1; return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ k, share: n / all })); };
const colours = (o) => top(o).map((x) => ({ hex: hex(x.k.split(",").map(Number)), share: x.share }));
const sure = (share) => (share > 0.6 ? "high" : share > 0.3 ? "medium" : "low");

export function decide(pages) {
  const sum = (k) => pages.reduce((o, p) => { for (const [a, n] of Object.entries(p[k])) o[a] = (o[a] || 0) + n; return o; }, {});
  const bg = colours(sum("bg")), ground = bg[0] || { hex: "#FFFFFF", share: 0 }, ink = colours(sum("ink")).find((c) => contrast(hexToRgb(c.hex), hexToRgb(ground.hex)) >= 3) || { hex: luminance(hexToRgb(ground.hex)) > 0.4 ? "#111111" : "#FFFFFF", share: 0 };
  const named = Object.entries(Object.assign({}, ...pages.map((p) => p.vars))).map(([k, v]) => ({ hex: hex(v), from: `the site's own "${k}"`, share: 0.7 })), pool = [...colours(sum("btn")).map((c) => ({ ...c, from: "buttons" })), ...named, ...colours(sum("link")).map((c) => ({ ...c, from: "links", share: c.share * 0.6 })), ...bg.slice(1).map((c) => ({ ...c, from: "blocks of colour", share: c.share * 0.8 }))].filter((c) => far(c.hex, ground.hex) > 40 && far(c.hex, ink.hex) > 40);
  const accent = pool.map((c) => ({ ...c, score: c.share * (0.15 + vivid(c.hex)) + (c.from === "buttons" ? 0.1 : 0) })).sort((a, b) => b.score - a.score)[0];
  const more = []; for (const c of [...pool, ...bg.slice(1)].filter((c) => c.share > 0.04)) if (more.length < 2 && [ground, ink, accent, ...more].filter(Boolean).every((o) => far(o.hex, c.hex) > 40)) more.push(c);
  const face = (o) => { const by = {}; for (const [k, n] of Object.entries(o)) { const [f, w, s] = k.split("|"); (by[f] ??= { n: 0, w: {}, s: {} }).n += n; by[f].w[w] = (by[f].w[w] || 0) + n; by[f].s[s] = (by[f].s[s] || 0) + n; } const all = Object.values(by).reduce((a, b) => a + b.n, 0) || 1, best = Object.entries(by).sort((a, b) => b[1].n - a[1].n)[0]; return best ? { family: best[0], weight: +top(best[1].w)[0].k, size: +top(best[1].s)[0].k, share: best[1].n / all } : null; };
  const display = face(sum("heads")), text = face(sum("body")) || display, r = top(sum("radius"))[0] || top(sum("card"))[0];
  return { ground: { ...ground, sure: sure(ground.share) }, ink: { ...ink, sure: sure(ink.share) }, accent: accent ? { hex: accent.hex, from: accent.from, sure: sure(accent.share) } : null, more: more.map((c) => c.hex), display: display && { ...display, sure: sure(display.share) }, text: text && { ...text, sure: sure(text.share) }, corners: r ? { px: +r.k, sure: sure(r.share) } : null, spacing: top(sum("gap")).slice(0, 4).map((g) => +g.k).sort((a, b) => a - b) };
}

export async function readSite(urls, out, { local = false } = {}) {
  if (!local) for (const u of urls) await publicUrl(u).catch((e) => { throw new Error(/private network/.test(e.message) ? `${e.message} If it is your own site running on this computer, add --local.` : e.message); });
  const browser = await openBrowser(), pages = []; fs.mkdirSync(out, { recursive: true });
  try {
    for (const [i, u] of urls.entries()) {
      if (!/^https?:$/.test(new URL(u).protocol)) throw new Error("Give a web address that starts with http:// or https://.");
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), own = local ? new URL(u).hostname : null; await keepPublic(page, own); const res = await page.goto(u, { waitUntil: "load", timeout: 45_000 }).catch((e) => { throw new Error(`${u} didn't open: ${e.message.split("\n")[0]}`); });
      if (endedPrivate(page, own)) throw new Error(`${u} sent us to a private network, so it wasn't read.`);
      await page.waitForTimeout(1200); await page.evaluate(() => document.fonts.ready.then(() => 1)); const p = await page.evaluate(look), shut = /just a moment|attention required|access denied|captcha|verify you are|are you a robot/i;
      if (res && res.status() >= 400 || shut.test(p.title) || shut.test(p.h1)) throw new Error(`${u} doesn't let automated visitors in (${res?.status()}). Ask the user for two or three screenshots of it instead.`);
      if (!i) await page.screenshot({ path: path.join(out, "site.png") }); pages.push({ url: page.url(), ...p }); await page.close();
    }
  } finally { await browser.close(); }
  return pages;
}

export function draft(name, d, first, urls) {
  const on = d.accent && Math.max(contrast(hexToRgb(d.ground.hex), hexToRgb(d.accent.hex)), contrast(hexToRgb(d.ink.hex), hexToRgb(d.accent.hex))).toFixed(1), q = (s) => (s === "high" ? "" : s === "medium" ? "   (fairly sure)" : "   (a guess: ask)");
  return `# BRAND — ${name}
<!-- Draft read from ${urls.join(", ")} on ${new Date().toISOString().slice(0, 10)}. Nothing here is confirmed yet. Show it, fix it, then save as BRAND.md. -->
## Product
"<their sentence>"   · buyer: <who>
The site says: "${(first.says || first.h1).replace(/\s+/g, " ").slice(0, 200)}"
## Palette (≤5, role · meaning)
- bg ${d.ground.hex} · background${q(d.ground.sure)}
- ink ${d.ink.hex} · text${q(d.ink.sure)}
${d.accent ? `- accent ${d.accent.hex} · from ${d.accent.from}; best text contrast on it ${on}:1${q(d.accent.sure)}` : "- accent <none found: ask>"}
${d.more.map((h, i) => `- extra${i + 1} ${h} · <meaning>`).join("\n")}
## Type
- display: ${d.display?.family || "<ask>"} ${d.display?.weight || ""}${q(d.display?.sure)}
- text: ${d.text?.family || "<ask>"} ${d.text?.weight || ""}${q(d.text?.sure)}
## Shape
- corners: ${d.corners ? `${d.corners.px >= 100 ? "fully round" : `${d.corners.px}px`}${q(d.corners.sure)}` : "<none found>"}
- spacing: ${d.spacing.join(", ") || "<none found>"} px
## Voice
<choice> — e.g. "${(first.h1 || first.title).replace(/\s+/g, " ").slice(0, 120)}" · buttons: ${first.buttons.slice(0, 4).map((b) => `"${b.replace(/\s+/g, " ")}"`).join(", ") || "<none found>"}
## Logo
path: ${first.logoFile || "<ask for the original file>"} · clearspace: <rule> · never: recolor, stretch
## Hard rules
- <each rule>
## Style preamble (paste verbatim, first paragraph of every NB3 prompt)
<paragraph>
## Source
[ ] user-supplied  [ ] derived from ${urls[0]}, confirmed  [ ] defaults, user declined
`.replace(/\n{2,}(?=## Type)/, "\n");
}
/** DESIGN.md: the brand as a header other design tools read, and a few lines for people. */
export const designMd = (name, d) => `---
name: ${JSON.stringify(name)}
colors:
  background: "${d.ground.hex}"
  text: "${d.ink.hex}"
${d.accent ? `  primary: "${d.accent.hex}"\n` : ""}${d.more.map((h, i) => `  extra-${i + 1}: "${h}"\n`).join("")}typography:
  heading: { fontFamily: ${JSON.stringify(d.display?.family || "system-ui")}, fontSize: ${d.display?.size || 40}px, fontWeight: ${d.display?.weight || 600} }
  body: { fontFamily: ${JSON.stringify(d.text?.family || "system-ui")}, fontSize: ${d.text?.size || 16}px, fontWeight: ${d.text?.weight || 400} }
rounded:
  md: ${Math.min(d.corners?.px ?? 8, 9999)}px
spacing:
${(d.spacing.length ? d.spacing : [8, 16, 32]).map((n, i) => `  s${i + 1}: ${n}px`).join("\n")}
---

# ${name}

${d.accent ? "Use the primary colour for the one main action on a page, and nowhere else." : "No strong brand colour was found on the site."}
Headings are set in ${d.display?.family || "the system font"}, everything else in ${d.text?.family || "the system font"}.
`;

/** Save the site's logo next to the draft, so later steps have a file to use. Null when it can't be had. */
async function keepLogo(url, out, local) {
  try {
    const r = await (local ? fetch : fetchPublic)(url, { signal: AbortSignal.timeout(15_000) }), type = (r.headers.get("content-type") || "").split(";")[0], ext = { "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[type];
    if (!r.ok || !ext) return null; const b = Buffer.from(await r.arrayBuffer()); if (b.length > 5e6) return null;
    fs.writeFileSync(path.join(out, `logo-found.${ext}`), ext === "svg" ? noScripts(b.toString("utf8")) : b); return `logo-found.${ext}`;
  } catch { return null; }
}
const noScripts = (s) => s.replace(/<script[\s\S]*?<\/script>|\son\w+="[^"]*"/gi, "");

if (isMain(import.meta.url)) run(async (argv) => {
  const a = readArgs(argv, { flags: ["design", "json", "local"] }), urls = a._.map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)); if (!urls.length) throw new Error("Which website? node brand-from-site.mjs https://example.com");
  const out = path.resolve(a.out || "creative/brand"), pages = await readSite(urls, out, { local: Boolean(a.local) }), d = decide(pages), first = pages[0], name = first.name || first.title.split(/\s[|–—·-]\s/)[0].trim() || new URL(urls[0]).hostname;
  if (first.svgLogo) { let s = first.svgLogo; if (!/xmlns=/.test(s)) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'); fs.writeFileSync(path.join(out, "logo-found.svg"), noScripts(s)); first.logoFile = "logo-found.svg (from the site; ask if it is the right one)"; } else if (first.logos[0]) first.logoFile = `${(await keepLogo(first.logos[0].url, out, Boolean(a.local))) || first.logos[0].url} (from the site; ask for the original file)`;
  const facts = [...new Set(pages.flatMap((p) => p.lines))].filter((l) => numbersIn(l).some((n) => !n.year) && !/©|cookie|\b\d{3}[-. ]\d{4}\b/i.test(l)).slice(0, 20).map((text) => ({ text, source: `${first.url} (their own website)`, status: "unconfirmed" }));
  fs.writeFileSync(path.join(out, "brand-found.json"), JSON.stringify({ name, read: new Date().toISOString(), pages: pages.map((p) => p.url), ...d, logos: first.logos, icon: first.icon }, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "BRAND.draft.md"), draft(name, d, first, urls)); fs.writeFileSync(path.join(out, "facts.draft.json"), JSON.stringify({ facts }, null, 2) + "\n"); if (a.design) fs.writeFileSync(path.join(out, "DESIGN.md"), designMd(name, d));
  if (a.json) return console.log(JSON.stringify({ name, ...d, facts: facts.length, out }, null, 2));
  const line = (what, v, s) => console.log(`${what.padEnd(12)}${v}${s ? `   ${s === "high" ? "sure" : s === "medium" ? "fairly sure" : "a guess"}` : ""}`);
  console.log(`${name}\n`); line("Background", d.ground.hex, d.ground.sure); line("Text", d.ink.hex, d.ink.sure); line("Accent", d.accent?.hex || "none found", d.accent?.sure); if (d.more.length) line("Also", d.more.join(" ")); line("Headings", `${d.display?.family} ${d.display?.weight}`, d.display?.sure); line("Text font", d.text?.family, d.text?.sure); if (d.corners) line("Corners", `${d.corners.px}px`, d.corners.sure);
  console.log(`\nSaved in ${out}. Show the user site.png and these values, ask what to change, then save BRAND.draft.md as BRAND.md.${facts.length ? `\n${facts.length} claims with numbers are in facts.draft.json. None may be used until the user confirms them.` : ""}`);
});
