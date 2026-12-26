#!/usr/bin/env node
// Turns a rep's pitch brief (omni-brief/1, written by the Gemini app skill gemini-app/omni-pitch) into a job folder
// the pitch-pack workflow can run: creative/<slug>/{brief.json, business.json, job.md}.
//
//   node scripts/omni-brief.mjs check  <file|->                       validate only; plain-English problems, exit 1
//   node scripts/omni-brief.mjs quote  <file|->                       what the pack will cost (no writes)
//   node scripts/omni-brief.mjs import <file|-> [--out creative] [--slot worker@host] [--photos <dir>] [--force] [--json]
//
// <file> may be the .json itself or anything with the brief pasted in it (an email, a .txt or .md export of the
// Gemini chat): the first ```json block, or the first {...} holding "omni-brief/1", is used. "-" reads stdin.
// Contract: references/omni-brief.schema.json. Exit codes: 0 ok · 1 brief problems · 2 usage · 3 job exists.
import "./lib/help.mjs";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CORE, needCore } from "./lib/core.mjs";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));

// ---- prices: Creative Studio's own table (scripts/lib/prices.mjs), so quotes never drift from what is charged --------
try { needCore(); } catch (e) { console.error(e.message); process.exit(2); }
const spend = await import(pathToFileURL(join(CORE, "scripts/lib/spend.mjs")).href);
const each = (item) => spend.price(item).totalMicro / spend.MICRO, most = (item) => spend.price(item).mostMicro / spend.MICRO, still = { kind: "image", model: "gemini-nano-banana-3" };
const ITEMS = { still2k: { ...still, tier: "2K" }, decompose1k: { ...still, tier: "1K", count: 5, thinking: "deep", calls: 1, inputImages: 1 }, lyriaClip: { kind: "music", model: "lyria-3-clip-preview" } };
const every = (fn) => Object.fromEntries(Object.entries(ITEMS).map(([k, i]) => [k, fn(i)]));
export const PRICE = every(each), MOST = every(most);
export const LIVE_VOICE_CAP_USD = 3;

export { SCHEMA, checkBrief, e164, extractBrief, normalize } from "./lib/brief-core.mjs";
import { checkBrief, e164, extractBrief, normalize } from "./lib/brief-core.mjs";
import { isMain } from "./lib/main.mjs";

export const COLOR_WORDS = { sage: "#8a9a73", olive: "#6b7a3a", moss: "#5f6f3a", forest: "#2f5d3a", emerald: "#2e8b62", mint: "#5fae8f", teal: "#2a7f7f",
  navy: "#22335a", cobalt: "#2f55c0", blue: "#3d6bff", sky: "#5b9bd5", blush: "#d9928c", pink: "#d97a9a", rose: "#c2627a", mauve: "#a3768c", lilac: "#a98bc9",
  lavender: "#9d8fcf", purple: "#7a4fa3", plum: "#6e3b5e", burgundy: "#7a2335", wine: "#7a2335", red: "#c23b3b", coral: "#e4735e", terracotta: "#c0643f",
  rust: "#b0532c", orange: "#e4572e", peach: "#e8946c", gold: "#c29a4b", brass: "#b08d57", bronze: "#a0703c", copper: "#b8693d", mustard: "#c99a2e",
  yellow: "#e0b43a", brown: "#7a5233", chocolate: "#5a3a24", caramel: "#b07a45", green: "#4f7a4a" };
export function accentFromWords(words = []) {
  for (const phrase of words) {
    const tokens = String(phrase).toLowerCase().match(/[a-z]+/g) || [];
    const hit = tokens.find((t) => COLOR_WORDS[t]);
    if (hit) return COLOR_WORDS[hit];
  }
  return null;
}

// ---- quote ---------------------------------------------------------------------------------------------------
export function quote(b) {
  const p = b.pack || {}, rows = [];
  let upTo = 0;
  const add = (item, what, note) => { const sum = (p) => Object.entries(what).reduce((n, [k, c]) => n + c * p[k], 0); upTo += sum(MOST); rows.push({ item, usd: Number(sum(PRICE).toFixed(4)), note }); };
  add("Demo site hero plates (desktop + phone, NB3 2K)", { still2k: 2 }, "demo site");
  if (p.brandKit !== false) add("Brand kit", {}, "workflow 01, read from their site");
  if (p.ads && p.ads !== false) add(`Ad visuals × ${p.ads.count} (every format of a visual is free)`, { still2k: p.ads.count }, "workflow 05");
  if (p.productShots) add(`Product shots × ${p.productShots}`, { still2k: p.productShots }, "workflow 02");
  if (p.layeredHero) add("Layered hero (decompose 1K)", { decompose1k: 1 }, "workflow 03");
  if (p.promo) add("Promo video (2 stills + music bed)", { still2k: 2, lyriaClip: 1 }, "workflow 07");
  const base = rows.reduce((s, r) => s + r.usd, 0);
  return { rows, baseUsd: round(base), upToUsd: round(upTo), liveVoiceCapUsd: p.voice === false ? 0 : LIVE_VOICE_CAP_USD };
}
const round = (n) => Math.ceil(n * 100) / 100;

// ---- brief → business.json -----------------------------------------------------------------------------------
const PALETTES = {
  warm: { ink: "#14110f", ink2: "#2f2824", sand: "#f5f1ea", paper: "#fffdf9", line: "#e2d9c9", muted: "#6a5f57", accent: "#c29a4b", deep: "#1d2621", deep2: "#2c3a33", display: "Cormorant Garamond", fam: "Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500" },
  luxe: { ink: "#121010", ink2: "#2b2724", sand: "#f3efe8", paper: "#fffcf7", line: "#e4dccd", muted: "#6b6157", accent: "#b08d57", deep: "#1b1a17", deep2: "#2a2824", display: "Cormorant Garamond", fam: "Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500" },
  modern: { ink: "#111316", ink2: "#2a2e35", sand: "#f2f3f5", paper: "#ffffff", line: "#e1e4e8", muted: "#5f6670", accent: "#3d6bff", deep: "#14181f", deep2: "#232a35", display: "Instrument Serif", fam: "Instrument+Serif:ital@0;1" },
  bold: { ink: "#0f0f0f", ink2: "#262626", sand: "#f4f1ec", paper: "#fffefb", line: "#e5e0d6", muted: "#5e5a54", accent: "#e4572e", deep: "#161616", deep2: "#262626", display: "Archivo Black", fam: "Archivo+Black" },
  natural: { ink: "#1a1c17", ink2: "#30332b", sand: "#f1efe6", paper: "#fbfaf5", line: "#dedbcc", muted: "#626457", accent: "#7a8f5a", deep: "#1f2a22", deep2: "#2f3d33", display: "Fraunces", fam: "Fraunces:ital,wght@0,400;0,500;0,600;1,400" },
};
const STOP = new Set(["and", "the", "with", "for", "full", "set", "our", "your", "of", "a", "an", "in", "on", "to", "or", "per", "plus", "mini", "deluxe", "signature", "classic"]);
const WORDS = ["midnight", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "noon"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SAMPLE_CLIENTS = ["Ana R.", "Mia T.", "Jordan K.", "Priya G.", "Nadia H.", "Sam W.", "Lucia M.", "Tara B."];

export const slugify = (s) => String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
const hourWord = (h) => (h === 0 || h === 24 ? "midnight" : h === 12 ? "noon" : WORDS[h % 12]);
const hourLabel = (h) => (h === 0 || h === 24 ? "midnight" : h === 12 ? "noon" : (h % 12) + (h < 12 ? "am" : "pm"));
// Open days as ranges in week order starting Monday: [[1,5],[6,6]] → "Monday to Friday", "Saturday".
function openRanges(closed) {
  const order = [1, 2, 3, 4, 5, 6, 0], open = order.filter((d) => !closed.includes(d)), out = [];
  for (const d of open) {
    const last = out[out.length - 1];
    if (last && order.indexOf(d) === order.indexOf(last[1]) + 1) last[1] = d; else out.push([d, d]);
  }
  return out.map(([a, z]) => (a === z ? DAYS[a] : `${DAYS[a]} ${order.indexOf(z) - order.indexOf(a) === 1 ? "and" : "to"} ${DAYS[z]}`));
}
export function hoursText(h) {
  const closed = [...new Set(h.closedDays)].sort(), ranges = openRanges(closed);
  const days = closed.length === 0 ? "every day" : ranges.join(", ");
  const closedNames = closed.map((d) => DAYS[d] + "s");
  const label = h.label?.length ? h.label : [`${closed.length ? ranges.join(", ") : "Every day"}, ${hourLabel(h.open)} to ${hourLabel(h.close)}`, ...(closed.length ? [`${closed.map((d) => DAYS[d]).join(" and ")} closed`] : [])];
  const spoken = `${hourWord(h.open)} to ${hourWord(h.close)}, ${closed.length === 0 ? "every day" : days.replace(/ to /g, " through ")}${closed.length ? `, and closed on ${closedNames.join(" and ")}` : ""}${h.note ? `. ${h.note}` : ""}`;
  return { label, spoken };
}
function mix(hex, toward, t) {
  const a = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), b = [1, 3, 5].map((i) => parseInt(toward.slice(i, i + 2), 16));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
const keywords = (name) => {
  const n = name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const words = n.split(" ").filter((x) => x.length > 2 && !STOP.has(x));
  return [...new Set([n, ...words])];
};

export function toBusiness(b, { slot } = {}) {
  const B = b.business, slug = slugify(B.short || B.name), pal = PALETTES[B.brand?.vibe] || PALETTES.warm;
  const accent = B.brand?.accent || accentFromWords(B.brand?.colorsSeen) || pal.accent;
  const city = B.address.line2.split(",")[0].trim();
  const short = B.short || B.name.replace(/\b(llc|inc|co)\.?$/i, "").trim();
  const [worker, host] = slot ? slot.split("@") : [`${slug}-preview`, `${slug}.preview.example.com`];
  const { label, spoken } = hoursText(B.hours);
  const used = new Set();
  const services = B.services.map((s) => {
    let id = s.id && /^[a-z0-9-]+$/.test(s.id) ? s.id : slugify(s.name) || "svc";
    for (let n = 2; used.has(id); n++) id = `${slugify(s.name)}-${n}`;
    used.add(id);
    return { id, cat: s.cat, name: s.name, mins: s.mins, price: s.price, kw: s.kw?.length ? s.kw : keywords(s.name) };
  });
  const rid = new Set();
  const resources = B.resources.map((r, i) => {
    let id = r.id || `${(r.type[0] || "r").toUpperCase()}${i + 1}`;
    while (rid.has(id)) id += "x";
    rid.add(id);
    return { id, name: r.name, type: r.type, ...(r.staff ? { staff: r.staff } : {}) };
  });
  const kind = B.kind || "studio";
  // No em or en dashes in visible copy (the craft floor): " — " reads as a comma.
  const undash = (t) => (t == null ? t : String(t).replace(/\s*[—–]\s*/g, ", ").replace(/,\s*,/g, ","));
  const tagline = undash(B.copy?.tagline) || `${B.name} in ${city}. Book in a minute.`;
  return {
    slug, name: B.name, short, initial: short[0].toUpperCase(), owner: B.owner, agency: b.rep.agency || "Your agency",
    callButtons: b.pack.voice !== false, host, worker, ...(b.pack.voice !== false ? { budgetUsd: LIVE_VOICE_CAP_USD } : {}),
    headline: undash(B.copy?.headline) || `${short}, <em>booked in a minute.</em>`,
    tagline,
    description: `${B.name}, a ${kind} in ${city}. Book online in a minute.`,
    ogDescription: tagline,
    say: {}, keyterms: short,
    address: { line1: B.address.line1, line2: B.address.line2, spoken: `${B.address.line1} in ${city}`, mapQuery: `${B.address.line1}, ${city}` },
    phone: B.phone, phoneE164: e164(B.phone),
    hours: { open: B.hours.open, close: B.hours.close, closedDays: [...new Set(B.hours.closedDays)].sort(), label, spoken },
    parking: B.parking || "", walkIns: B.walkIns || "",
    facts: B.facts || [], social: B.social || [],
    resourceNoun: B.resourceNoun, resources,
    categories: Object.fromEntries(Object.entries(B.categories).map(([k, c]) => [k, { label: c.label, blurb: c.blurb || "", uses: c.uses }])),
    services,
    extras: (B.extras || []).map((x, i) => ({ id: x.id || slugify(x.name) || `extra-${i + 1}`, tab: x.tab, name: x.name, blurb: x.blurb || "", price: x.price ?? 0, kw: keywords(x.name), spoken: x.spoken || `Yes, we have ${x.name.toLowerCase()}${x.price ? ` for ${x.price} dollars` : ""}.` })),
    menuNote: "Sample menu. Prices are starting prices and may vary.",
    sampleClients: SAMPLE_CLIENTS,
    images: { hero: "img/hero.jpg", heroAlt: B.copy?.heroAlt || `Inside ${B.name}`, heroMobile: "img/hero-mobile.jpg", logo: "img/logo.png", og: "img/og.jpg", ogAlt: B.copy?.heroAlt || `Inside ${B.name}` },
    gallery: [], about: null,
    // Kit headings that say something about them, not "The menu" / "The team" (the floor bans generic ones).
    menuTitle: (() => { const labels = Object.values(B.categories || {}).map((c) => String(c.label || "").toLowerCase()).filter(Boolean).slice(0, 3); return labels.length ? `${labels.length > 1 ? labels.slice(0, -1).join(", ") + " and " + labels.at(-1) : labels[0]} at ${short}`.replace(/^./, (c) => c.toUpperCase()) : `What ${short} does`; })(),
    ...((B.team || []).length ? { teamTitle: `Who you'll book with at ${short}` } : {}),
    team: (B.team || []).map((t) => ({ name: t.name, ...(t.role ? { role: t.role } : {}), ...(t.bio ? { bio: t.bio } : {}), ...(t.years ? { years: t.years } : {}), ...(t.recommends ? { recommends: t.recommends } : {}) })),
    brand: { ink: pal.ink, ink2: pal.ink2, sand: pal.sand, paper: pal.paper, line: pal.line, muted: pal.muted, accent, accentLight: mix(accent, "#ffffff", 0.35), accentDark: mix(accent, "#000000", 0.35), deep: pal.deep, deep2: pal.deep2, display: pal.display, fontsHref: `https://fonts.googleapis.com/css2?family=${pal.fam}&family=Geist:wght@400;500;600&display=swap` },
  };
}

// ---- job.md --------------------------------------------------------------------------------------------------
export function jobMd(b, biz, q, { photosCopied = [] } = {}) {
  const P = b.prospect, p = b.pack, li = (a) => (a?.length ? a.map((x) => `- ${x}`).join("\n") : "- none");
  const pack = [
    "- [ ] Demo site (09)" + (p.voice !== false ? " with live voice receptionist" : ", rules-only receptionist"),
    p.brandKit !== false ? "- [ ] Brand kit (01) → BRAND.md" : null,
    p.ads && p.ads !== false ? `- [ ] Ads (05): ${p.ads.count} visual(s) in ${(p.ads.formats?.length ? p.ads.formats : ["1:1", "9:16"]).join(", ")}${p.ads.angle ? ` · angle: ${p.ads.angle}` : ""}` : null,
    p.productShots ? `- [ ] Product shots (02) × ${p.productShots}` : null,
    p.layeredHero ? "- [ ] Layered hero (03)" : null,
    p.promo ? "- [ ] Promo video (07) of the finished demo" : null,
    "- [ ] Package for review, then the rep's talk-track card",
  ].filter(Boolean).join("\n");
  const photos = (b.photos || []).map((x) => `- [${photosCopied.includes(x.file) ? "x" : " "}] ${x.use}${x.people ? " (shows people: owner sign-off)" : ""}: ${x.file || x.url || "?"}${x.caption ? ` · ${x.caption}` : ""}`);
  const B = b.business;
  return `# Job: ${biz.name} pitch pack

- Slug: \`${biz.slug}\` · Rep: ${b.rep.name}${b.rep.createdAt ? ` · Brief ${b.rep.createdAt}` : ""} · Imported ${new Date().toISOString().slice(0, 10)}
- Workflow: Pitch Studio, 02-pitch-pack
- Deploy slot: \`${biz.worker}\` on \`${biz.host}\`

## Prospect
- Contact: ${P.contact || "not given"} · Stage: ${P.stage}${P.meetingAt ? ` · Meeting: ${P.meetingAt}` : ""}
- Lead with: ${P.showFirst || "booking"}
- Pains:
${li(P.pains)}
${P.notes ? `- Notes: ${P.notes}\n` : ""}
## Pack
${pack}

## Quote (approve before the first billed call)
| Item | USD | Where |
|---|---|---|
${q.rows.map((r) => `| ${r.item} | ${r.usd.toFixed(2)} | ${r.note} |`).join("\n")}
| **Up to (if every picture needs a lot of thinking)** | **${q.upToUsd.toFixed(2)}** | |
${q.liveVoiceCapUsd ? `\nLive voice on the deployed demo is capped at $${q.liveVoiceCapUsd} by the Worker meter (budgetUsd).\n` : ""}
## Photos to collect into \`img/\`
${photos.length ? photos.join("\n") : "- none listed: ask the rep for the logo and 2 to 4 photos of the space"}

## Sources
${b.sources.map((s) => `- ${s.what}: ${s.where}${s.seen ? ` (${s.seen})` : ""}`).join("\n")}

## Conflicts
${li(b.conflicts)}

## Not checked
${li([...(b.notChecked || []), ...(b.photos || []).some((x) => x.people) ? ["Owner sign-off on photos that show people"] : [], "Real-mic phone test of the voice receptionist"])}
${B.hours.note ? `\n## Hours note\n- ${B.hours.note} (the open/close pair cannot express this; check the receptionist says it)\n` : ""}${B.about ? `\n## About copy (needs an about photo before it goes on the site)\n- ${B.about.title || ""}: ${B.about.lede || ""} ${B.about.body || ""}\n` : ""}
## Spend
| When | What | USD |
|---|---|---|

## Rounds
`;
}

// ---- CLI -----------------------------------------------------------------------------------------------------
function readInput(src) {
  if (src === "-") return readFileSync(0, "utf8");
  if (!src || !existsSync(src)) { console.error(`no such file: ${src}`); process.exit(2); }
  return readFileSync(src, "utf8");
}
function main() {
  const [cmd, src] = process.argv.slice(2);
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const flag = (n) => process.argv.includes(n);
  if (!["check", "quote", "import"].includes(cmd) || !src) {
    console.error("usage: omni-brief.mjs check|quote|import <file|-> [--out creative] [--slot worker@host] [--photos <dir>] [--force] [--json]");
    process.exit(2);
  }
  let b;
  const dropped = [];
  try { b = normalize(extractBrief(readInput(src)), dropped); } catch (e) { console.error(e.message); process.exit(1); }
  const { errors, warnings } = checkBrief(b);
  if (flag("--json") && cmd === "check") { console.log(JSON.stringify({ ok: !errors.length, errors, warnings }, null, 2)); process.exit(errors.length ? 1 : 0); }
  if (errors.length) { console.error(`The brief has ${errors.length} problem(s):\n- ${errors.join("\n- ")}`); process.exit(1); }
  for (const w of warnings) console.log(`note: ${w}`);
  if (dropped.length) console.log(`note: ignored ${dropped.length} field(s) the brief format doesn't have: ${dropped.join(", ")}`);
  const q = quote(b);
  if (cmd === "check") { console.log(`brief ok: ${b.business.name}, ${b.business.services.length} services, pack up to $${q.upToUsd.toFixed(2)}`); return; }
  if (cmd === "quote") {
    if (flag("--json")) { console.log(JSON.stringify(q, null, 2)); return; }
    for (const r of q.rows) console.log(`${r.usd.toFixed(2).padStart(6)}  ${r.item}`);
    console.log(`${q.upToUsd.toFixed(2).padStart(6)}  up to, if every picture needs a lot of thinking${q.liveVoiceCapUsd ? `\n        live voice capped at $${q.liveVoiceCapUsd} on the deployed demo` : ""}`);
    return;
  }
  const slot = arg("--slot");
  if (slot && !/^[a-z0-9-]+@[a-z0-9.-]+$/.test(slot)) { console.error("--slot must look like worker-name@host.example.com"); process.exit(2); }
  const biz = toBusiness(b, { slot });
  const dir = resolve(arg("--out") || "creative", biz.slug);
  if (existsSync(join(dir, "business.json")) && !flag("--force")) { console.error(`${dir} already has a business.json; pass --force to overwrite (job.md rounds are kept)`); process.exit(3); }
  mkdirSync(join(dir, "img"), { recursive: true });
  const copied = [];
  const photosDir = arg("--photos");
  if (photosDir) {
    const files = readdirSync(photosDir);
    for (const ph of b.photos || []) if (ph.file && files.includes(ph.file)) { copyFileSync(join(photosDir, ph.file), join(dir, "img", ph.file)); copied.push(ph.file); }
    const logo = (b.photos || []).find((x) => x.use === "logo" && copied.includes(x.file));
    if (logo && extname(logo.file).toLowerCase() === ".png") copyFileSync(join(dir, "img", logo.file), join(dir, "img", "logo.png"));
  }
  writeFileSync(join(dir, "brief.json"), JSON.stringify(b, null, 2) + "\n");
  writeFileSync(join(dir, "business.json"), JSON.stringify(biz, null, 2) + "\n");
  const job = join(dir, "job.md");
  const md = jobMd(b, biz, q, { photosCopied: copied });
  if (existsSync(job)) { const old = readFileSync(job, "utf8"), i = old.indexOf("## Spend"); writeFileSync(job, i >= 0 ? md.slice(0, md.indexOf("## Spend")) + old.slice(i) : md); } else writeFileSync(job, md);
  const chk = spawnSync(process.execPath, [join(HERE, "omni-demo-scaffold.mjs"), "--biz", join(dir, "business.json"), "--check"], { encoding: "utf8" });
  if (chk.status !== 0) { console.error("business.json was written but the scaffold check failed (fix the brief, then re-import with --force):\n" + (chk.stderr || chk.stdout)); process.exit(1); }
  console.log(`job ready: ${dir}\n  ${chk.stdout.trim()}\n  pack up to $${q.upToUsd.toFixed(2)} · photos copied ${copied.length}/${(b.photos || []).filter((x) => x.file).length}\n  next: workflows/02-pitch-pack.md from step 2`);
}
if (isMain(import.meta.url)) main();
