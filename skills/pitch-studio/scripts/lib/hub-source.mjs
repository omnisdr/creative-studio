// Auto-sourcing for an automated demo build: the business's own logo, best photos and any video, found on its public
// website and booking pages, plus its brand colour taken from the logo. Free: plain page fetches and the system ffmpeg,
// no API calls, no spend. Login-walled sites (Instagram, Facebook) can't be read here; the rep's Gemini lists direct
// photo links from those in the brief instead (photos[].url), and those are fetched like any other.
//
// What it reads on each page: JSON-LD (logo, image, VideoObject), og:image / og:video, <link rel=icon|apple-touch-icon>,
// <img>/<source> srcset (largest candidate), inline background-image URLs, <video>/<source> files.
// Everything found is checked: real image or video, big enough, not a tracking pixel, not a duplicate.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { publicFetch } from "./net.mjs";

const UA = "Mozilla/5.0 (demo builder; reads one public business page)";
const MAX_IMAGE = 15 * 1024 * 1024, MAX_VIDEO = 80 * 1024 * 1024;
const SKIP = /(facebook\.com\/tr|google-analytics|doubleclick|pixel|spacer|blank\.gif|sprite|emoji|gravatar|badge|payment|visa|mastercard|stripe|paypal|apple-pay|google-play|app-store)/i;

const abs = (u, base) => { try { return new URL(String(u).replace(/&amp;/g, "&").trim(), base).href; } catch { return null; } };
const bestOfSrcset = (set, base) => {
  const c = String(set).split(",").map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([u, d]) => ({ u: abs(u, base), n: parseFloat(d) || 1 }));
  return c.sort((a, b) => b.n - a.n)[0]?.u || null;
};

/** Pull every logo, photo and video candidate out of one HTML page. Pure; exported for tests. */
export function harvest(html, base) {
  const logos = [], photos = [], videos = [], people = [];
  const add = (list, u, why) => { const x = abs(u, base); if (x && /^https?:/.test(x) && !SKIP.test(x) && !list.some((y) => y.url === x)) list.push({ url: x, why }); };
  // JSON-LD: the business's own structured data is the most reliable source.
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (o) => {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      const urlOf = (v) => (typeof v === "string" ? v : v?.url || v?.contentUrl);
      if (o.logo) add(logos, urlOf(o.logo), "structured data logo");
      for (const im of [].concat(o.image || [], o.photo || [])) add(photos, urlOf(im), "structured data");
      if (/VideoObject/i.test(o["@type"] || "") && o.contentUrl) add(videos, o.contentUrl, "structured data video");
      Object.values(o).forEach((v) => typeof v === "object" && walk(v));
    };
    walk(j);
  }
  const meta = (prop) => [...html.matchAll(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, "gi"))].map((m) => m[1] || m[2]);
  for (const u of meta("og:logo")) add(logos, u, "og:logo");
  for (const u of [...meta("og:image"), ...meta("og:image:secure_url"), ...meta("twitter:image")]) add(photos, u, "share image");
  for (const u of [...meta("og:video"), ...meta("og:video:url"), ...meta("og:video:secure_url")]) if (/\.(mp4|webm|mov)(\?|$)/i.test(u)) add(videos, u, "og:video");
  // Icons: apple-touch-icon (180px+) is often the cleanest square logo.
  for (const m of html.matchAll(/<link[^>]+rel=["'][^"']*(apple-touch-icon|icon)[^"']*["'][^>]*>/gi)) {
    const href = (m[0].match(/href=["']([^"']+)["']/i) || [])[1], size = parseInt((m[0].match(/sizes=["'](\d+)/i) || [])[1] || "0", 10);
    if (href && (m[1].toLowerCase() === "apple-touch-icon" || size >= 128)) add(logos, href, `site icon ${size || 180}px`);
  }
  // Images in the page: anything named or classed as a logo is a logo; the rest are photo candidates.
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0], attr = (n) => (t.match(new RegExp(`\\s${n}=["']([^"']*)["']`, "i")) || [])[1];
    const src = (attr("srcset") && bestOfSrcset(attr("srcset"), base)) || attr("data-src") || attr("src");
    if (!src || /^data:/.test(src)) continue;
    const hint = `${attr("class") || ""} ${attr("id") || ""} ${attr("alt") || ""} ${src}`;
    if (/logo|brand|wordmark/i.test(hint)) add(logos, src, "logo image on the page");
    else if (!/icon|avatar|thumb(nail)?s?\b|\b(16|24|32|48|64)x\1\b/i.test(hint)) add(photos, src, "photo on the page");
  }
  for (const m of html.matchAll(/<source\b[^>]*srcset=["']([^"']+)["'][^>]*>/gi)) if (!/video/i.test(m[0])) add(photos, bestOfSrcset(m[1], base), "photo on the page");
  for (const m of html.matchAll(/background(?:-image)?\s*:\s*url\(\s*["']?([^"')]+\.(?:jpe?g|png|webp)[^"')]*)/gi)) add(photos, m[1], "background photo");
  // Video files the page plays itself (YouTube/Vimeo embeds can't be hosted, so they're noted, not fetched).
  for (const m of html.matchAll(/<(?:video|source)\b[^>]*\ssrc=["']([^"']+\.(?:mp4|webm|mov)(?:\?[^"']*)?)["']/gi)) add(videos, m[1], "video on the page");
  // Booking platforms and app-built sites (GlossGenius, Vagaro, Square, Wix, Next.js…) keep their pictures in page
  // data, not <img> tags: read every image/video link in the raw page, JSON-escaped ones included.
  const raw = html.replace(/\\u002[fF]/g, "/").replace(/\\\//g, "/");
  for (const m of raw.matchAll(/https?:\/\/[^"'\s<>()\\]+?\.(?:jpe?g|png|webp|mp4|webm)(?:\?[^"'\s<>()\\]*)?(?=["'\s<>()\\]|$)/gi)) {
    const u = m[0];
    if (/\.(mp4|webm)/i.test(u)) add(videos, u, "video in page data");
    else if (/logo|brand[-_]?mark|wordmark/i.test(u)) add(logos, u, "logo in page data");
    else if (/avatar|profile|staff|team|owner|headshot/i.test(u)) add(people, u, "person photo in page data");
    else if (!/icon|favicon|sprite|emoji|placeholder/i.test(u)) add(photos, u, "photo in page data");
  }
  const embeds = [...new Set([...html.matchAll(/(?:youtube\.com\/embed\/|youtu\.be\/|player\.vimeo\.com\/video\/)([\w-]+)/gi)].map((m) => m[0]))];
  // Prefer the original over its size variants (thumb-, small-, medium-, -300x300 …) when both are present.
  const variant = /(?:^|\/)(?:thumb|thumbnail|small|medium|mini|tiny)[-_][^/]*$|-\d{2,4}x\d{2,4}(?=\.\w+(\?|$))/i;
  const prune = (list) => list.filter((x) => !variant.test(x.url) || !list.some((y) => y !== x && !variant.test(y.url) && y.url.slice(0, y.url.lastIndexOf("/")) === x.url.slice(0, x.url.lastIndexOf("/"))));
  return { logos: prune(logos), photos: prune(photos), videos, people: prune(people), embeds };
}

async function get(url, { accept = "html", max = MAX_IMAGE, timeout = 15000 } = {}) {
  try {
    const r = await publicFetch(url, { signal: AbortSignal.timeout(timeout), headers: { "user-agent": UA, accept: accept === "html" ? "text/html,*/*" : "*/*" } });
    if (!r.ok) return null;
    const type = (r.headers.get("content-type") || "").split(";")[0].trim();
    const len = Number(r.headers.get("content-length") || 0);
    if (len > max) return null;
    if (accept === "html") return /html/.test(type) ? { url: r.url, text: (await r.text()).slice(0, 3_000_000) } : null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > max ? null : { url: r.url, type, buf };
  } catch { return null; }
}

const ffprobe = (file) => {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file], { encoding: "utf8", windowsHide: true });
  try { const j = JSON.parse(r.stdout); const v = (j.streams || []).find((s) => s.codec_type === "video"); return v ? { w: v.width, h: v.height, dur: Number(j.format?.duration || 0) } : null; } catch { return null; }
};

/** The brand colour in a logo: the most saturated colour that covers a real share of it (ffmpeg palette, no spend). */
/**
 * A flat graphic (a logo or a text banner), not a photo: most of it near-white or near one flat colour, few distinct
 * colours. Booking pages often use the logo as their "cover" image, and a logo-on-white is no hero and no portrait.
 */
export function looksLikeGraphic(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-frames:v", "1", "-vf", "scale=48:48", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 20, windowsHide: true });
  const b = r.stdout;
  if (r.status !== 0 || !b || b.length < 48 * 48 * 3) return false;
  let white = 0; const buckets = new Map();
  for (let i = 0; i < b.length; i += 3) {
    if (b[i] > 225 && b[i + 1] > 225 && b[i + 2] > 225) white++;
    const k = (b[i] >> 5) * 64 + (b[i + 1] >> 5) * 8 + (b[i + 2] >> 5);
    buckets.set(k, (buckets.get(k) || 0) + 1);
  }
  const n = b.length / 3, top = Math.max(...buckets.values());
  return white / n > 0.42 || top / n > 0.6 || buckets.size < 14;
}

export function logoColour(file, tmp) {
  const pal = join(tmp, "logo-palette.png");
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-vf", "scale=96:-1,palettegen=max_colors=8:reserve_transparent=1:stats_mode=full", pal], { windowsHide: true });
  if (r.status !== 0 || !existsSync(pal)) return null;
  const raw = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", pal, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 20, windowsHide: true }).stdout;
  if (!raw?.length) return null;
  let best = null;
  for (let i = 0; i + 3 < raw.length; i += 4) {
    const [R, G, B, A] = [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]];
    if (A < 200) continue;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 510, s = mx === mn ? 0 : (mx - mn) / (255 - Math.abs(mx + mn - 255));
    if (s < 0.25 || l < 0.12 || l > 0.9) continue;   // greys, near-black and near-white say nothing about a brand
    if (!best || s > best.s) best = { s, hex: "#" + [R, G, B].map((x) => x.toString(16).padStart(2, "0")).join("") };
  }
  return best?.hex || null;
}

/**
 * Find and download the business's logo, photos and video. Returns
 * { photos: [{ use, path, url, from, w, h }], videos: [{ path, poster, url, from, w, h, dur }], accent, embeds, notes }.
 * Never throws; a site that can't be read just gives fewer results.
 */
export async function sourceMedia(brief, workDir, { maxPhotos = 8, video = true } = {}) {
  const B = brief?.business || {}, out = { photos: [], videos: [], accent: null, embeds: [], notes: [] };
  const dir = join(workDir, "sourced");
  mkdirSync(dir, { recursive: true });
  // Pages to read: the website and its gallery/about pages, plus any booking or website page the brief cites as a source.
  const site = B.website ? (/^https?:\/\//i.test(B.website) ? B.website : `https://${B.website}`) : null;
  const cited = (brief.sources || []).map((s) => s.where).filter((u) => /^https?:\/\//i.test(u || "") && !/instagram|facebook|tiktok|google\.|yelp/i.test(u));
  const pages = [...new Set([site, ...cited].filter(Boolean))];
  if (!pages.length) { out.notes.push("no website or booking page in the brief, so nothing was auto-sourced"); return out; }
  const found = { logos: [], photos: [], videos: [], people: [], embeds: [] };
  const seen = new Set();
  const read = async (u) => {
    if (seen.has(u) || seen.size >= 6) return null;
    seen.add(u);
    const p = await get(u);
    if (!p) return null;
    const h = harvest(p.text, p.url);
    for (const k of Object.keys(found)) for (const x of h[k]) if (!found[k].some((y) => (y.url || y) === (x.url || x))) found[k].push(x);
    return p;
  };
  for (const u of pages) {
    const p = await read(u);
    if (!p) continue;
    for (const m of p.text.matchAll(/href=["']([^"'#]+)["']/gi)) {   // one hop to the pages that hold the pictures
      const x = abs(m[1], p.url);
      if (x && new URL(x).host === new URL(p.url).host && /gallery|portfolio|photos|our-work|about|team|salon|studio|space/i.test(x)) await read(x);
    }
  }
  // Video links the rep's Gemini found (photos[] with use "video") go first.
  for (const p of (brief.photos || []).filter((x) => x.use === "video" && /^https?:\/\//.test(x.url || ""))) found.videos.unshift({ url: p.url, why: "from the brief" });
  out.embeds = found.embeds;
  const hashes = new Set();
  const keep = async (c, name, { minW, logo = false }) => {
    const r = await get(c.url, { accept: "any" });
    if (!r || !/^image\//.test(r.type) || /svg|gif/.test(r.type) || r.buf.length < (logo ? 800 : 12000)) return null;
    const h = createHash("sha1").update(r.buf).digest("hex");
    if (hashes.has(h)) return null;
    const file = join(dir, `${name}${r.type === "image/png" ? ".png" : r.type === "image/webp" ? ".webp" : ".jpg"}`);
    writeFileSync(file, r.buf);
    const d = ffprobe(file);
    // Big enough on its long side and not a sliver: portrait phone shots (562×1000) count, thumbnails don't.
    if (!d || Math.max(d.w, d.h) < minW || Math.min(d.w, d.h) < Math.min(minW, 450)) return null;
    hashes.add(h);
    return { path: file, w: d.w, h: d.h, graphic: !logo && looksLikeGraphic(file) };
  };
  // Logo: the first candidate that downloads as a real image (structured data and logo-named images come first).
  for (const [i, c] of found.logos.slice(0, 6).entries()) {
    const k = await keep(c, `logo${i}`, { minW: 96, logo: true });
    if (k) { out.photos.push({ use: "logo", ...k, url: c.url, from: c.why }); out.accent = logoColour(k.path, dir); break; }
  }
  // Photos of people: the first is most likely the owner, the rest the team. They go on the draft (people: true flags
  // them for the reviewer, who confirms with the owner before the link goes live).
  let nPeople = 0;
  for (const [i, c] of found.people.slice(0, 9).entries()) {
    const k = await keep(c, `person${i}`, { minW: 300 });
    if (k && !k.graphic) out.photos.push({ use: nPeople++ ? "team" : "owner", people: true, ...k, url: c.url, from: c.why });
    // A person-photo slot that looks flat may be their logo used as an avatar, or may be a portrait the graphic check
    // misread (seen 2026-12-16: a woman's photo became the logo and set the brand colour). Only take it as the logo
    // when its address says so; otherwise drop it.
    else if (k && /logo|brand|wordmark/i.test(c.url) && !out.photos.some((p) => p.use === "logo")) { out.photos.push({ use: "logo", ...k, url: c.url, from: `${c.why} (a logo graphic)` }); out.accent = logoColour(k.path, dir); }
  }
  // Photos: big, real, different from each other; the largest first.
  const got = [];
  for (const [i, c] of found.photos.slice(0, 30).entries()) {
    if (got.length >= maxPhotos * 2) break;
    const k = await keep(c, `photo${i}`, { minW: 900 });
    if (k && k.graphic) {   // their logo used as a banner or cover: the logo if none was found, never a photo
      if (!out.photos.some((p) => p.use === "logo")) { out.photos.push({ use: "logo", ...k, url: c.url, from: `${c.why} (a logo graphic)` }); out.accent = logoColour(k.path, dir); }
      continue;
    }
    if (k) got.push({ ...k, url: c.url, from: c.why });
  }
  got.sort((a, b) => b.w * b.h - a.w * a.h);
  // The cover/hero image of their own site is the best guess for the space; the rest are their work.
  got.sort((a, b) => (/cover|hero|banner|header/i.test(b.url) ? 1 : 0) - (/cover|hero|banner|header/i.test(a.url) ? 1 : 0));
  // A cover or interior shot is the space; the rest are their work (a salon's page is mostly finished looks).
  for (const g of got.slice(0, maxPhotos)) out.photos.push({ use: /cover|hero|banner|header|interior|salon|studio|shop|space/i.test(g.url) ? "space" : "gallery", ...g });
  // Video: one short, muted, web-ready loop made from the first playable file (it's a demo, not a film).
  if (video) for (const [i, c] of found.videos.slice(0, 3).entries()) {
    const r = await get(c.url, { accept: "any", max: MAX_VIDEO, timeout: 60000 });
    if (!r || !/^video\//.test(r.type)) continue;
    const raw = join(dir, `video${i}.src`), mp4 = join(dir, `video${i}.mp4`), poster = join(dir, `video${i}.jpg`);
    writeFileSync(raw, r.buf);
    const t = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-t", "15", "-vf", "scale='min(1280,iw)':-2", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4], { windowsHide: true, timeout: 180e3 });
    if (t.status !== 0 || !existsSync(mp4) || statSync(mp4).size > 20 * 1024 * 1024) continue;
    spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", mp4, "-frames:v", "1", "-q:v", "3", poster], { windowsHide: true });
    const d = ffprobe(mp4);
    if (d) { out.videos.push({ path: mp4, poster: existsSync(poster) ? poster : null, url: c.url, from: c.why, ...d }); break; }
  }
  if (!out.photos.some((p) => p.use === "logo")) out.notes.push("no logo found on their pages");
  if (found.embeds.length) out.notes.push(`their site embeds ${found.embeds.length} YouTube/Vimeo video(s); those can't be hosted on the demo`);
  writeFileSync(join(dir, "sourced.json"), JSON.stringify({ pages: [...seen], ...out }, null, 1));
  return out;
}
