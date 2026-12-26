// What a visitor would run into on the page as drawn: words under something, words cut off, things that never appear, a
// page that jumps when you point at it, buttons too small for a thumb, and looks that aren't the brand's.
// Everything here measures the real page. Each finding says what to do about it.
import { hexToRgb } from "../ad-compose.mjs";

const PASS = { "text-covered": "error", "text-cut-off": "error", "never-appears": "error", "hover-moves-page": "error", "tap-too-small": "warn", "placeholder-words": "error" };
const say = (rule, file, message, fix) => ({ rule, severity: PASS[rule] || "warn", file, message, fix });

/** Runs in the page: a corner of the window that isn't on this element, so the pointer can rest there. */
export function clear(el) { const c = [[1, 1], [innerWidth - 3, innerHeight - 3], [innerWidth - 3, 1], [1, innerHeight - 3]]; return c.find(([x, y]) => { const h = document.elementFromPoint(x, y); return !h || (h !== el && !el.contains(h)); }) || c[1]; }

/** Shared by every check below; put on the page once. */
function helpers() {
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
  const name = (e) => { const t = (e.innerText || e.alt || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 40); return `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : e.classList[0] ? "." + e.classList[0] : ""}${t ? ` "${t}"` : ""}`; };
  const alpha = (e) => { let a = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) a *= +getComputedStyle(x).opacity; return a; };
  const meant = (e) => !e.closest("[aria-hidden=true],[inert],[hidden],dialog:not([open]),[popover]:not(:popover-open),details:not([open]) > :not(summary),template,noscript,.sr-only,.visually-hidden,.skip,[class*=skip-link]");
  const ink = (e) => { const r = document.createRange(), out = []; for (const n of own(e)) { r.selectNodeContents(n); out.push(...[...r.getClientRects()].filter((q) => q.width > 2 && q.height > 2)); } return out; };
  const drawn = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 3 && r.height > 3 && s.visibility !== "hidden" && s.clipPath !== "inset(50%)" && e.checkVisibility({ contentVisibilityAuto: true }); };
  window.__pl = { own, name, alpha, meant, ink, drawn, texts: () => [...document.querySelectorAll("body *")].filter((e) => !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) && own(e).length && meant(e) && drawn(e)) };
}

/** Everything that can be judged from one screenful. */
function screen() {
  const { texts, ink, name, alpha } = window.__pl, out = { covered: [], faint: [] };
  for (const e of texts()) {
    const b = ink(e)[0]; if (!b || b.top < 4 || b.bottom > innerHeight - 4 || b.left < 0 || b.right > innerWidth) continue;
    if (alpha(e) < 0.1) { out.faint.push(name(e)); continue; }
    const over = [0.15, 0.5, 0.85].map((k) => document.elementFromPoint(b.left + b.width * k, b.top + b.height / 2)).map((h) => {
      if (!h || h === e || e.contains(h) || h.contains(e)) return null;
      for (let x = h; x && x !== document.body; x = x.parentElement) if (/fixed|sticky/.test(getComputedStyle(x).position)) return null; // a header sliding over the page is normal
      const s = getComputedStyle(h), c = /rgba?\(([^)]+)\)/.exec(s.backgroundColor)?.[1].split(/[ ,/]+/).map(Number); return /^(IMG|VIDEO|CANVAS)$/.test(h.tagName) || s.backgroundImage !== "none" || (c && (c[3] ?? 1) > 0.5) || !/^(rgba?\(|transparent)/.test(s.backgroundColor) ? h : null;
    });
    if (over.filter(Boolean).length >= 2) out.covered.push([name(e), name(over.find(Boolean))]);
  }
  for (const i of document.images) { const r = i.getBoundingClientRect(); if (r.width > 40 && r.top < innerHeight && r.bottom > 0 && window.__pl.meant(i) && alpha(i) < 0.1) out.faint.push(name(i)); }
  return out;
}
/** Words that don't fit, thumbs that miss, leftovers. The same wherever the page is scrolled to. */
function whole(phone) {
  const { texts, ink, name } = window.__pl, cut = [], small = [], left = [];
  for (const e of texts()) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), b = ink(e); if (!b.length) continue;
    const hides = /hidden|clip/.test(s.overflowX), told = s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none";
    if (hides && !told && e.scrollWidth > e.clientWidth + 2) { cut.push([name(e), "sideways"]); continue; }
    if (/hidden|clip/.test(s.overflowY) && !told && e.clientHeight && e.scrollHeight > e.clientHeight + 6 && b.some((q) => q.top > r.bottom - 2)) { cut.push([name(e), "at the bottom"]); continue; }
    // Words running out of the button, tag or card they belong to.
    let box = e; while (box && box !== document.body && getComputedStyle(box).display === "inline") box = box.parentElement;
    const bs = box && getComputedStyle(box), shaped = box && (bs.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(bs.borderTopWidth)); if (shaped && box !== document.body) { const q = box.getBoundingClientRect(); if (b.some((k) => k.right > q.right + 2 || k.left < q.left - 2)) cut.push([name(e), "past the edge of its box"]); }
    const t = own(e); if (/lorem ipsum|\byour (?:headline|text|tagline|logo) here\b|\bplaceholder text\b/i.test(t)) left.push(name(e));
  }
  function own(e) { return window.__pl.own(e).map((n) => n.data).join(" "); }
  if (phone) for (const e of document.querySelectorAll("button,[role=button],input:not([type=hidden]),select,summary,a[href]")) {
    if (!window.__pl.meant(e) || !window.__pl.drawn(e) || e.matches("input[type=checkbox],input[type=radio]") && e.closest("label")) continue; const s = getComputedStyle(e); if (s.display === "inline") continue; // a link inside a sentence is allowed to be small
    const r = e.getBoundingClientRect(), more = ["::before", "::after"].some((p) => { const q = getComputedStyle(e, p); return q.content !== "none" && q.position === "absolute" && (parseFloat(q.top) < -3 || parseFloat(q.height) > 24); }); if (!more && Math.min(r.width, r.height) < 24) small.push([name(e), Math.round(r.width), Math.round(r.height)]);
  }
  // The one thing to do, on screen before any scrolling. Only for pages that sell: a main button in the page's own content.
  const cta = [...document.querySelectorAll("main a[class*=btn i],main a[class*=button i],main a[class*=cta i],main button[class*=primary i],header a[class*=btn i],[class*=hero i] a,[class*=hero i] button")].filter((e) => window.__pl.meant(e) && window.__pl.drawn(e)), low = document.querySelector("h1") && !document.querySelector("aside,[role=tablist],table") && cta.length && !cta.some((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }) ? [name(cta[0]), Math.round(cta[0].getBoundingClientRect().bottom - innerHeight)] : null;
  const unsure = texts().filter((e) => /\bnot confirmed\b|\bto be confirmed\b|\bTBC\b/i.test(own(e))).map(name);
  return { cut, small, left, low, unsure };
}
/** Positions of everything near a control, to compare before and while pointing at it. */
function places(i) {
  const el = window.__pl.targets[i], up = el.closest("section,header,main,footer,nav,form") || document.body;
  return { h: document.documentElement.scrollHeight, at: [...up.querySelectorAll("*")].filter((e) => !el.contains(e) && !e.contains(el) && getComputedStyle(e).position !== "absolute" && e.getClientRects().length).slice(0, 150).map((e) => { const r = e.getBoundingClientRect(); return [e.tagName, Math.round(r.left + scrollX), Math.round(r.top + scrollY)]; }) };
}

export async function lintPage(page, { file, phone = false } = {}) {
  await page.evaluate(helpers); const out = [], some = (l) => l.slice(0, 4).join(", ") + (l.length > 4 ? ` and ${l.length - 4} more` : "");
  const covered = new Map(), faint = new Map(), h = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  for (let y = 0, n = 0; y < h[0] && n < 24; y += h[1] * 0.8, n++) {
    await page.evaluate((v) => scrollTo({ top: v, behavior: "instant" }), y); await page.waitForTimeout(120);
    let s = await page.evaluate(screen); if (s.faint.length) { await page.waitForTimeout(1300); s = await page.evaluate(screen); } // give a reveal time to finish
    for (const [a, b] of s.covered) covered.set(a, b); for (const f of s.faint) faint.set(f, 1);
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); await page.waitForTimeout(150);
  const w = await page.evaluate(whole, phone);
  for (const [a, b] of [...covered].slice(0, 6)) out.push(say("text-covered", file, `${a} is under ${b}`, "Give one of them its own space, or raise the words with position and z-index."));
  for (const [a, how] of w.cut.slice(0, 6)) out.push(say("text-cut-off", file, `${a} is cut off ${how}`, "Let it wrap (drop nowrap, add overflow-wrap: anywhere), or give the box min-height and not height."));
  if (faint.size) out.push(say("never-appears", file, `Still invisible over a second after scrolling to it: ${some([...faint.keys()])}`, "Show it by default and add the entrance on top (@supports (animation-timeline: view())), so a missed trigger can't hide it."));
  if (w.left.length) out.push(say("placeholder-words", file, `Stand-in words are still there: ${some(w.left)}`, "Replace them with real words, or remove the section."));
  if (w.unsure.length) out.push(say("placeholder-unconfirmed", file, `Visitors would see that something isn't confirmed: ${some(w.unsure)}`, "On a public page, ask the owner or leave the line out."));
  if (w.low) out.push(say("dom-button-low", file, `The main button, ${w.low[0]}, is ${w.low[1]} px below the first screen`, "Shorten what is above it, or make the picture less tall, so people can act without scrolling."));
  for (const [a, x, y] of w.small.slice(0, 6)) out.push(say("tap-too-small", file, `${a} is ${x}×${y} px on a phone`, "Make it at least 44 px tall with padding; 24 px is the least allowed."));
  if (!phone) {
    const n = await page.evaluate(() => (window.__pl.targets = [...document.querySelectorAll("a[href],button,[role=button],[class*=card]")].filter((e) => { const r = e.getBoundingClientRect(); return window.__pl.meant(e) && window.__pl.drawn(e) && r.top >= 0 && r.bottom <= innerHeight && r.width > 10; }).slice(0, 14)).length);
    for (let i = 0; i < n; i++) {
      await page.mouse.move(...(await (await page.evaluateHandle((k) => window.__pl.targets[k], i)).evaluate(clear))); await page.waitForTimeout(60); const a = await page.evaluate(places, i); await page.waitForTimeout(140); const b = await page.evaluate(places, i);
      const box = await page.evaluate((k) => { const r = window.__pl.targets[k].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, i); await page.mouse.move(...box); await page.waitForTimeout(260); const c = await page.evaluate(places, i);
      const moved = a.at.length === c.at.length ? c.at.filter((p, k) => a.at[k][0] === p[0] && a.at[k][1] === b.at[k]?.[1] && a.at[k][2] === b.at[k]?.[2] && (Math.abs(p[1] - a.at[k][1]) > 1 || Math.abs(p[2] - a.at[k][2]) > 1)).length : 0; // things already moving by themselves don't count
      if (moved || (a.h === b.h && Math.abs(c.h - a.h) > 1)) out.push(say("hover-moves-page", file, `Pointing at ${await page.evaluate((k) => window.__pl.name(window.__pl.targets[k]), i)} pushes ${moved || "other"} things around it`, "Change colour, shadow or transform on hover, not border width, padding, margin or font weight."));
    }
    await page.mouse.move(1, 1);
  }
  return out;
}

// ── the brand file ──
/** Colours, fonts and corners a BRAND.md allows. */
export function brandRules(md) {
  const part = (h) => new RegExp(`^## ${h}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "im").exec(md)?.[1] || "";
  const colours = [...part("Palette").matchAll(/^\s*-\s*([\w -]+?)\s*:?\s*(#[0-9a-f]{6})\b/gim)].map((m) => ({ role: m[1].trim(), hex: m[2].toUpperCase() }));
  const type = part("Type"), fonts = [...type.matchAll(/^\s*-\s*(display|text|mono|script)\s*:\s*([A-Za-z][A-Za-z0-9 ]*?)(?=\s+\d|\s*[(,·|]|\s*$)/gim)].map((m) => ({ role: m[1].toLowerCase(), name: m[2].trim() }));
  const c = /^\s*-\s*corners?\s*:\s*(fully round|\d+)/im.exec(md); return { colours, fonts, corners: c ? (/^\d/.test(c[1]) ? +c[1] : 999) : null };
}
function looks() {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true }), rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return d[3] < 128 ? null : "#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase(); };
  const colour = {}, font = {}, corner = {}, put = (o, k, e, what) => { if (!k) return; (o[k] ??= { n: 0, who: window.__pl.name(e), what }).n++; };
  for (const e of [...document.querySelectorAll("body, body *")].slice(0, 5000)) {
    if (/^(SCRIPT|STYLE)$/.test(e.tagName) || e.closest("svg,code,pre,kbd") || !window.__pl.drawn(e)) continue; const s = getComputedStyle(e), r = e.getBoundingClientRect(), btn = e.matches("button,[role=button],[class*=btn]");
    put(colour, rgb(s.backgroundColor), e, btn ? "a button" : "a background"); if (window.__pl.own(e).length) { put(colour, rgb(s.color), e, "words"); put(font, s.fontFamily.split(",")[0].replace(/["']/g, "").trim(), e); }
    if (btn && r.height > 20) put(corner, String(Math.round(Math.min(parseFloat(s.borderTopLeftRadius) || 0, r.height / 2))), e, Math.round(r.height));
  }
  return { colour, font, corner };
}
const lab = (h) => { const [r, g, b] = hexToRgb(h).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const apart = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i])), strength = (h) => { const [, a, b] = lab(h); return Math.hypot(a, b); }, hue = (h) => { const [, a, b] = lab(h); return Math.atan2(b, a) * 180 / Math.PI; };
/** Pure: what the page uses against what the brand file says. Tints and greys of brand colours are fine. */
export function drift(seen, brand, file) {
  const out = [], vivid = brand.colours.filter((c) => strength(c.hex) > 0.05), near = (h, l = brand.colours) => l.map((c) => ({ ...c, d: apart(h, c.hex) })).sort((a, b) => a.d - b.d)[0];
  if (brand.colours.length) for (const [h, u] of Object.entries(seen.colour).sort((a, b) => b[1].n - a[1].n)) {
    if (brand.colours.some((c) => apart(h, c.hex) < 0.012) || strength(h) < 0.05) continue; // an exact match, or a near-grey
    const twin = near(h), turn = vivid.length ? Math.min(...vivid.map((c) => { const d = Math.abs(hue(h) - hue(c.hex)) % 360; return Math.min(d, 360 - d); })) : 180;
    if (twin.d < 0.06 && u.what === "a button") out.push(say("brand-colour", file, `${h} on ${u.who} is almost ${twin.role} but not it`, `Use ${twin.hex} (${twin.role} in BRAND.md).`));
    else if (turn > 25) { const c = near(h, vivid.length ? vivid : brand.colours); out.push(say("brand-colour", file, `${h} (${u.what}, ${u.n}×, first on ${u.who}) isn't one of the brand's colours`, `Use ${c.hex} (${c.role}), or add ${h} to BRAND.md with what it means, such as "warning".`)); }
    if (out.length >= 5) break;
  }
  const fine = /^(monospace|ui-monospace|system-ui|sans-serif|serif|inherit)$/i; if (brand.fonts.length) for (const [f, u] of Object.entries(seen.font)) if (!fine.test(f) && !brand.fonts.some((b) => f.toLowerCase().replace(/ (variable|vf)$/, "") === b.name.toLowerCase())) out.push(say("brand-font", file, `${f} (${u.n}×, first on ${u.who}) isn't one of the brand's fonts`, `Use ${brand.fonts.map((b) => `${b.name} for ${b.role === "display" ? "headings" : b.role}`).join(" and ")}.`));
  if (brand.corners !== null) { const odd = Object.entries(seen.corner).filter(([k, u]) => { const want = Math.min(brand.corners, u.what / 2); return Math.abs(+k - want) > Math.max(2, want * 0.25); }); if (odd.length) out.push(say("brand-corners", file, `Buttons have ${odd.map(([k]) => `${k} px`).join(", ")} corners; first on ${odd[0][1].who}`, `Use ${brand.corners >= 100 ? "fully round" : `${brand.corners} px`} (corners in BRAND.md).`)); }
  return out;
}
export const lintBrand = async (page, brand, file) => { await page.evaluate(helpers); return drift(await page.evaluate(looks), brand, file); };
