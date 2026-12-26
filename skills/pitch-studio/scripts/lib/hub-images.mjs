// Free image prep for an automated demo build: the rep's attached photos, photo URLs from the brief and the business
// website's own preview image become the files the omni-demo kit needs (img/hero.jpg, hero-mobile.jpg, og.jpg,
// logo.png, optional gallery). Everything runs on this machine with the system ffmpeg; no API calls, no spend.
// Photos of people (owner, team, their work on a client) go on the page: the rep decides in the draft and the reviewer
// confirms before the link goes live. A missing hero photo becomes a brand-colour plate and a missing logo a wordmark,
// both flagged. AI plates (hub-imagery.mjs, imagery/hero.jpg and hero-mobile.jpg) take the hero when they exist.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { CORE, needCore } from "./core.mjs";
import { publicFetch } from "./net.mjs";

export const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff"]);
const MAX_DOWNLOAD = 15 * 1024 * 1024;
const SIZES = { hero: [1920, 1080], heroMobile: [1080, 1920], og: [1200, 630], gallery: [1080, 1350], place: [1200, 900], owner: [960, 1200], team: [720, 900] };

export function hasFfmpeg() {
  return spawnSync("ffmpeg", ["-hide_banner", "-version"], { encoding: "utf8" }).status === 0;
}
function ff(args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || "").trim().split("\n").slice(-1)[0] || "failed"}`);
}
/** Quote a value for an ffmpeg filter argument (Windows drive colons, backslashes, quotes). */
export const ffq = (s) => `'${String(s).replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "")}'`;

/** Width and height of an image, read by ffprobe (null when unreadable). */
export function probe(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" });
  const m = (r.stdout || "").trim().match(/^(\d+),(\d+)/);
  return m ? { w: +m[1], h: +m[2] } : null;
}

/** Cover-crop to exactly w×h (centre), JPEG quality ~90. */
export function cover(src, out, [w, h]) {
  ff(["-i", src, "-frames:v", "1", "-vf", `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`, "-q:v", "3", out]);
}

/** A soft brand-colour plate for when no usable photo exists. */
export function plate(out, [w, h], deep, accent) {
  const hex = (c) => "0x" + String(c).replace("#", "").slice(0, 6);
  const d = /^#[0-9a-f]{6}$/i.test(deep || "") ? deep : "#2b2420", a = /^#[0-9a-f]{6}$/i.test(accent || "") ? accent : "#c9a27e";
  const glow = mix(a, d, 0.5); // a lamp-lit corner, dark enough for white headline text
  ff(["-f", "lavfi", "-i", `gradients=s=${w}x${h}:c0=${hex(glow)}:c1=${hex(d)}:x0=${Math.round(w * 0.78)}:y0=${Math.round(h * 0.23)}:x1=0:y1=${h}:nb_colors=2:type=radial`,
    "-frames:v", "1", "-vf", "noise=alls=5:allf=u,format=yuv420p", "-q:v", "3", out]);
}

function mix(hex, toward, t) {
  const a = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), b = [1, 3, 5].map((i) => parseInt(toward.slice(i, i + 2), 16));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

/** A logo with a transparent background: PNGs with alpha pass through; flat logos lose their light backdrop. */
export function logoPng(src, out) {
  const keep = extname(src).toLowerCase() === ".png" && pngHasAlpha(src);
  ff(["-i", src, "-frames:v", "1", "-vf", `scale='min(800,iw)':-2${keep ? "" : ",format=rgba,colorkey=0xFFFFFF:0.22:0.08"}`, out]);
}
function pngHasAlpha(file) {
  try { const b = readFileSync(file); return b.length > 26 && (b[25] === 6 || b[25] === 4); } catch { return false; }
}

const FONTS = ["C:/Windows/Fonts/georgiab.ttf", "C:/Windows/Fonts/georgia.ttf", "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
  "/System/Library/Fonts/Supplemental/Georgia.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", "C:/Windows/Fonts/arial.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"];
/** Can this ffmpeg draw words? Homebrew's, the usual one on a Mac, can't. */
export const canDrawText = () => / drawtext /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout || "");
/** A wordmark (the business's short name) on transparent, used as the logo mask when the rep had no logo. */
export async function wordmark(out, text, tmpDir, { drawText = canDrawText() } = {}) {
  const font = FONTS.find((f) => existsSync(f));
  const t = String(text).trim().slice(0, 24) || "Studio";
  const size = 150, w = Math.max(420, Math.round(t.length * size * 0.62 + 120)), h = 300;
  if (!font || !drawText) return browserWordmark(out, t, { w, h, size });
  const tf = join(tmpDir, "wordmark.txt");
  writeFileSync(tf, t);
  ff(["-f", "lavfi", "-i", `color=c=black@0.0:s=${w}x${h},format=rgba`, "-frames:v", "1",
    "-vf", `drawtext=fontfile=${ffq(font)}:textfile=${ffq(tf)}:fontcolor=white:fontsize=${size}:x=(w-tw)/2:y=(h-th)/2`, out]);
}

/** The same wordmark drawn by Chrome or Edge, for an ffmpeg that can't. */
async function browserWordmark(out, text, { w, h, size }) {
  needCore();
  const { openBrowser } = await import(pathToFileURL(join(CORE, "scripts/lib/browser.mjs")).href);
  const browser = await openBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;color:#fff;white-space:nowrap;font:700 ${size}px Georgia,'DejaVu Serif',serif"><span></span></body>`);
    await page.evaluate(([s, room]) => {
      const el = document.querySelector("span"); el.textContent = s;
      const wide = el.getBoundingClientRect().width; if (wide > room) document.body.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(document.body).fontSize) * room / wide)}px`;
    }, [text, w - 24]);
    await page.screenshot({ path: out, omitBackground: true });
  } finally { await browser.close(); }
}

async function download(url, dir, name) {
  if (!/^https?:\/\//i.test(url)) return null;
  const ctl = AbortSignal.timeout(12000);
  const r = await publicFetch(url, { signal: ctl, headers: { "user-agent": "Mozilla/5.0 (demo builder; fetches one public image)" } });
  const type = r.headers.get("content-type") || "";
  if (!r.ok || !/^image\//.test(type) || /svg/.test(type)) return null;
  const len = Number(r.headers.get("content-length") || 0);
  if (len > MAX_DOWNLOAD) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_DOWNLOAD || buf.length < 2000) return null;
  const ext = { "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" }[type.split(";")[0]] || ".jpg";
  const file = join(dir, name + ext);
  writeFileSync(file, buf);
  return file;
}

/** The website's own share image (og:image / twitter:image), absolute URL or null. */
export async function websiteImage(site) {
  if (!site) return null;
  const url = /^https?:\/\//i.test(site) ? site : `https://${site}`;
  try {
    const r = await publicFetch(url, { signal: AbortSignal.timeout(12000), headers: { "user-agent": "Mozilla/5.0 (demo builder)" } });
    if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) return null;
    const html = (await r.text()).slice(0, 2_000_000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    return m ? new URL(m[1].replace(/&amp;/g, "&"), r.url).href : null;
  } catch { return null; }
}

/**
 * Builds <imgDir>/{hero.jpg, hero-mobile.jpg, og.jpg, logo.png, g1.jpg…}.
 * brief: normalized omni-brief/1. attachDir: folder with the rep's attachments (may be null).
 * Returns { gallery: [{src, alt, w, h, caption}], warnings: [], used: [] } and never throws for a missing photo.
 */
export async function prepareImages({ brief, attachDir, imgDir, workDir, brand, fetchRemote = true, sourced = [], plates = null }) {
  const warnings = [], used = [];
  const work = workDir || join(imgDir, "..", "_src");
  mkdirSync(work, { recursive: true });
  const files = attachDir && existsSync(attachDir) ? readdirSync(attachDir).filter((f) => IMAGE_EXT.has(extname(f).toLowerCase())) : [];
  const byName = new Map(files.map((f) => [f.toLowerCase(), join(attachDir, f)]));
  const photos = (brief.photos || []).filter((p) => p.use !== "video").map((p) => ({ ...p }));
  let n = 0;
  for (const p of photos) {
    if (p.file && byName.has(p.file.toLowerCase())) p.path = byName.get(p.file.toLowerCase());
    else if (p.url && fetchRemote) {
      try { p.path = await download(p.url, work, `u${++n}`); } catch { /* unreachable */ }
      if (!p.path) warnings.push(`couldn't download the ${p.use} photo at ${p.url} (sites like Instagram need a login); attach it to the email instead`);
    }
  }
  // Attachments the brief didn't list still count: a lone image is most likely the space.
  const listed = new Set(photos.filter((p) => p.path).map((p) => p.path));
  for (const [, path] of byName) if (!listed.has(path)) photos.push({ use: /logo/i.test(basename(path)) ? "logo" : "space", path, extra: true });
  // Auto-sourced (hub-source.mjs) come last: the rep's own photos always win. A sourced logo only fills a gap.
  const haveLogo = photos.some((p) => p.use === "logo" && p.path);
  for (const p of sourced) if (p.path && !(p.use === "logo" && haveLogo)) photos.push({ ...p, auto: true });
  const ok = photos.filter((p) => p.path && probe(p.path));
  const people = ok.filter((p) => p.people);
  if (people.length) warnings.push(`${people.length} photo(s) show people: they're on the draft; confirm with the owner before it goes live`);
  const usable = ok;

  // Hero: the space first, then the owner's chosen shots, then the website's own share image, then a colour plate.
  const order = ["space", "gallery", "product", "about"];
  let heroSrc = order.map((u) => usable.find((p) => p.use === u)).find(Boolean)?.path;
  const plated = plates?.hero && existsSync(plates.hero);
  if (plated) {
    // The art-directed AI plate (their room, merged): desktop, a phone recompose when there is one, and the share card.
    cover(plates.hero, join(imgDir, "hero.jpg"), [2200, 1238]);
    cover(plates.heroMobile && existsSync(plates.heroMobile) ? plates.heroMobile : plates.hero, join(imgDir, "hero-mobile.jpg"), SIZES.heroMobile);
    cover(plates.hero, join(imgDir, "og.jpg"), SIZES.og);
    heroSrc = null;   // the space photo it was made from stays free for the place section
  } else if (!heroSrc && fetchRemote) {
    const og = await websiteImage(brief.business?.website);
    if (og) { try { heroSrc = await download(og, work, "site-og"); } catch { /* ignore */ } if (heroSrc) warnings.push("hero photo is the website's own share image; attach a photo of the space for a stronger demo"); }
  }
  if (plated) { /* done above */ } else if (heroSrc && probe(heroSrc)) {
    cover(heroSrc, join(imgDir, "hero.jpg"), SIZES.hero);
    cover(heroSrc, join(imgDir, "hero-mobile.jpg"), SIZES.heroMobile);
    cover(heroSrc, join(imgDir, "og.jpg"), SIZES.og);
    used.push(basename(heroSrc));
    const d = probe(heroSrc);
    if (d && d.w < 1200) warnings.push(`hero photo is small (${d.w}px wide) and may look soft on a laptop`);
  } else {
    plate(join(imgDir, "hero.jpg"), SIZES.hero, brand.deep, brand.accent);
    plate(join(imgDir, "hero-mobile.jpg"), SIZES.heroMobile, brand.deep, brand.accent);
    plate(join(imgDir, "og.jpg"), SIZES.og, brand.deep, brand.accent);
    warnings.push("no photo of the space: the hero is a brand-colour plate (attach 1 to 4 photos to the email for a stronger demo)");
  }

  const logo = usable.find((p) => p.use === "logo");
  if (logo) { logoPng(logo.path, join(imgDir, "logo.png")); used.push(basename(logo.path)); if (logo.auto) warnings.push(`logo auto-sourced from their pages (${logo.from})`); }
  else { await wordmark(join(imgDir, "logo.png"), brief.business?.short || brief.business?.name, work); warnings.push("no logo attached: the crest is a wordmark of the name"); }

  const name = brief.business?.name || "The studio";
  const taken = new Set([heroSrc].filter(Boolean));
  const put = (p, file, size) => { cover(p.path, join(imgDir, file), size); taken.add(p.path); used.push(basename(p.path)); return { src: `img/${file}`, w: size[0], h: size[1] }; };
  // The owner: "Meet <owner>" beside their story.
  const ownerP = usable.find((p) => p.use === "owner" && !taken.has(p.path)) || usable.find((p) => p.use === "about" && p.people && !taken.has(p.path));
  const owner = ownerP ? { ...put(ownerP, "owner.jpg", SIZES.owner), alt: ownerP.caption || `${brief.business?.owner || "The owner"} at ${name}` } : null;
  // The team: a photo matched to each name by its caption, then in order.
  const team = {};
  const names = (brief.business?.team || []).map((t) => t.name);
  const teamPs = usable.filter((p) => p.use === "team" && !taken.has(p.path));
  for (const p of teamPs) {
    const cap = String(p.caption || "").toLowerCase();
    const who = names.find((n) => !team[n] && cap && cap.includes(String(n).toLowerCase().split(/\s+/)[0]));
    if (who) team[who] = put(p, `t-${Object.keys(team).length + 1}.jpg`, SIZES.team);
  }
  for (const p of teamPs.filter((x) => !taken.has(x.path))) {
    const who = names.find((n) => !team[n]);
    if (!who) break;
    team[who] = put(p, `t-${Object.keys(team).length + 1}.jpg`, SIZES.team);
  }
  // The place: a mosaic of their real space (3 or 4 photos).
  const spaceLeft = usable.filter((p) => p.use === "space" && !taken.has(p.path));
  const place = spaceLeft.length >= 3 ? spaceLeft.slice(0, 4).map((p, i) => ({ ...put(p, `p${i + 1}.jpg`, SIZES.place), alt: p.caption || `Inside ${name}`, ...(p.caption ? { caption: p.caption } : {}) })) : [];
  // Their work: the carousel beside the menu.
  const gallery = [];
  for (const p of usable.filter((x) => !taken.has(x.path) && ["gallery", "product", "about", "space", "team"].includes(x.use)).slice(0, 6)) {
    gallery.push({ ...put(p, `g${gallery.length + 1}.jpg`, SIZES.gallery), alt: p.caption || name, ...(p.caption ? { caption: p.caption } : {}) });
  }
  const autoUsed = ok.filter((p) => p.auto && p.use !== "logo" && used.includes(basename(p.path))).length;
  if (autoUsed) warnings.push(`${autoUsed} photo(s) auto-sourced from their website: check none show clients' faces before it goes live`);
  return { gallery: gallery.length >= 2 ? gallery : [], place, owner, team, warnings, used, plated: Boolean(plated) };
}

export function sizeOf(file) { try { return statSync(file).size; } catch { return 0; } }
export { copyFileSync };
