// Small file helpers the video providers share.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ffmpegBin } from "../media.mjs";

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm" };
export function mimeOf(f) { const m = MIME[path.extname(f).toLowerCase()]; if (!m) throw Object.assign(new Error(`${path.basename(f)}: use PNG, JPG or WebP pictures, and MP4, MOV or WebM clips.`), { billed: false }); return m; }
export const isImage = (f) => /\.(png|jpe?g|webp)$/i.test(f);
export const asBase64 = (f) => fs.readFileSync(f).toString("base64");
export const asDataUri = (f) => `data:${mimeOf(f)};base64,${asBase64(f)}`;

export function probe(file) {
  const r = spawnSync(ffmpegBin("ffprobe"), ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate:stream_tags=rotate:stream_side_data=rotation", "-of", "json", file], { encoding: "utf8" });
  try {
    const j = JSON.parse(r.stdout), v = j.streams.find((s) => s.codec_type === "video"), rate = (t) => { const [a, b] = String(t || "0/1").split("/").map(Number); return b ? a / b : 0; }, top = rate(v?.r_frame_rate), mean = rate(v?.avg_frame_rate), uneven = top > 0 && mean > 0 && Math.abs(top - mean) / top > 0.02;
    const turned = Math.abs(Number(v?.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? v?.tags?.rotate ?? 0)) % 180 === 90;   // phones film sideways and note it
    return { seconds: Number(j.format.duration), width: turned ? v.height : v?.width, height: turned ? v.width : v?.height, fps: uneven ? mean : top, ...(uneven ? { uneven } : {}), sound: j.streams.some((s) => s.codec_type === "audio") };
  } catch { return null; }
}
export const secondsOf = (file) => probe(file)?.seconds ?? null;

/** Save one frame. `at` in seconds, or "last" for the very last one. */
export function frame(clip, out, at = "last") {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  // -update keeps overwriting the picture, so what is left at the end is the last frame that exists.
  const args = at === "last" ? ["-sseof", "-1", "-i", clip, "-update", "1"] : ["-ss", String(at), "-i", clip, "-frames:v", "1"];
  const r = spawnSync(ffmpegBin(), ["-v", "error", "-y", ...args, "-q:v", "1", out], { encoding: "utf8" });
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`Couldn't take a frame from ${path.basename(clip)}${r.stderr ? `: ${r.stderr.trim().slice(0, 200)}` : ". Is ffmpeg installed?"}`);
  return out;
}

/** Looks like a video, not an error page saved as .mp4. */
export function looksLikeVideo(file) {
  const fd = fs.openSync(file, "r"), b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd);
  return b.toString("latin1", 4, 8) === "ftyp" || b.readUInt32BE(0) === 0x1a45dfa3;
}
