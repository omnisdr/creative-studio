// Providers that take a request, give back a ticket and finish it later: Higgsfield, fal, and any you describe yourself.
import fs from "node:fs";
import path from "node:path";
import { call } from "../http.mjs";
import { studioHome } from "../spend.mjs";
import { findKey, loadKeys, needKey } from "../keys.mjs";
import { asDataUri, mimeOf } from "./files.mjs";

const local = (v) => /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(v || "") ? v : null;   // tests only
const free = (e) => { throw Object.assign(e, { billed: false }); };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length)));
const kindOf = (r) => (r.change ? "video-edit" : r.extend ? "video-extend" : r.refs.length ? "reference-to-video" : r.first ? "image-to-video" : "text-to-video");
const basics = (r) => {
  const bad = [];
  if (r.last && !r.first) bad.push("A last picture needs a first one.");
  if (r.first && r.refs.length) bad.push("These models take a first picture or reference pictures, not both.");
  if (!(r.seconds > 0 && r.seconds <= 60)) bad.push("Length must be between 1 and 60 seconds.");
  return bad;
};

// ── Higgsfield ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Families we know the limits of (docs.higgsfield.ai, 2026-12-25). Any other endpoint id works too: Higgsfield checks it
// for free when it prices it.
const HF = {
  kling: { id: "kling-video/v4.5-preview", secs: [3, 45], sizes: ["480p", "1080p"], draft: "480p", final: "1080p" },
  seedance: { id: "bytedance/seedance-2.5", secs: [4, 30], sizes: ["480p", "720p", "1080p"], draft: "480p", final: "1080p" },
  minimax: { id: "minimax/h3", secs: [5, 15], sizes: ["2K"], draft: "2K", final: "2K" },
  wan: { id: "alibaba/wan-3.0", secs: [2, 30], sizes: ["480p", "720p", "1080p"], draft: "480p", final: "1080p" },
};
const hfBase = () => local(process.env.CREATIVE_STUDIO_HIGGSFIELD_BASE) || "https://api.higgsfield.ai";
const hfFamily = (m) => HF[m] || Object.values(HF).find((f) => m.startsWith(f.id));
const hfAuth = (key) => ({ Authorization: `Key ${key}` });
const hfPath = (r) => (r.finishDraft ? "kling-video/v4.5-preview/finalize-draft" : /(?:-to-video|video-edit|video-extend|video-reference|image-reference|first-last-frame)(?:\/|$)/.test(r.model) ? r.model : `${HF[r.model]?.id || r.model}/${kindOf(r)}`);
async function hfUpload(file, key) {
  const t = mimeOf(file), u = await call(`${hfBase()}/files/generate-upload-url`, { method: "POST", who: "Higgsfield", headers: hfAuth(key), json: { content_type: t }, idempotent: true }).catch(free);
  await call(u.upload_url, { method: "PUT", who: "Higgsfield's storage", headers: u.upload_headers || { "Content-Type": t }, body: fs.readFileSync(file), raw: true, idempotent: true }).catch(free);
  return u.public_url;
}
async function hfBody(r, key, { upload }) {
  if (r.finishDraft) return { draft_id: r.finishDraft };
  const at = (f) => (f ? (upload ? hfUpload(f, key) : "https://example.com/placeholder.png") : undefined);
  const refs = await Promise.all(r.refs.map(at)), first = await at(r.first), last = await at(r.last), clip = await at(r.change || r.extend);
  return clean({ prompt: r.prompt, duration: Math.round(r.seconds), resolution: r.size, aspect_ratio: first || clip ? undefined : r.shape, image_url: first, end_image_url: last, image_urls: refs, video_url: clip, ...r.options });
}
export const higgsfield = {
  id: "higgsfield", name: "Higgsfield", key: "higgsfield", model: "kling", draftSize: "480p", finalSize: "1080p", everyMs: 5000, canFinishDraft: true,
  optionsPriced: true,   // its price check is sent the same options
  sizeFor: (model, draft) => { const f = hfFamily(model); return f ? (draft ? f.draft : f.final) : undefined; },
  modelName: hfPath,
  problems(r) {
    const bad = basics(r), f = hfFamily(r.model); if (r.finishDraft) return [];
    if (f && (r.seconds < f.secs[0] || r.seconds > f.secs[1])) bad.push(`${r.model} makes clips of ${f.secs[0]} to ${f.secs[1]} seconds.`);
    if (f && !f.sizes.includes(r.size)) bad.push(`${r.model} makes ${f.sizes.join(" or ")}.`);
    return bad;
  },
  item: (r) => ({ units: r.seconds, tier: r.size }),
  async quote(r, key) {
    const j = await call(`${hfBase()}/estimate/${hfPath(r)}`, { method: "POST", who: "Higgsfield's price check", headers: hfAuth(key), json: await hfBody(r, key, { upload: false }), idempotent: true }).catch(free);
    const n = Number(j.usd); return Number.isFinite(n) && n > 0 ? n : null;   // no price, or $0, is "don't know", never "free"
  },
  async submit(r, key, { ticket }) {
    const j = await call(`${hfBase()}/${hfPath(r)}`, { method: "POST", who: "Higgsfield", headers: { ...hfAuth(key), "Idempotency-Key": ticket }, json: await hfBody(r, key, { upload: true }), idempotent: true });
    return { state: "working", handle: { id: j.request_id, status: j.status_url || `${hfBase()}/requests/${j.request_id}/status` } };
  },
  async poll(h, key) {
    const j = await call(sameHost(h.status, hfBase()), { who: "Higgsfield", headers: hfAuth(key) });
    if (j.status === "completed") return { state: "done", url: j.video?.url || j.videos?.[0]?.url, handle: h };
    if (["failed", "nsfw", "canceled"].includes(j.status)) return { state: "failed", billed: false, why: j.status === "nsfw" ? "Higgsfield's safety filter stopped it." : `Higgsfield says it ${j.status}${j.error ? `: ${typeof j.error === "string" ? j.error : j.error.message || ""}` : ""}.` };
    return { state: "working", handle: h };
  },
};

// ── fal ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const falQueue = () => local(process.env.CREATIVE_STUDIO_FAL_BASE) || "https://queue.fal.run", falApi = () => local(process.env.CREATIVE_STUDIO_FAL_BASE) || "https://api.fal.ai";
const falAuth = (key) => ({ Authorization: `Key ${key}` });
const falBody = (r, files) => { const f = (x) => (x ? (files ? asDataUri(x) : "https://example.com/placeholder.png") : undefined); return clean({ prompt: r.prompt, duration: r.seconds, resolution: r.size, aspect_ratio: r.first || r.change || r.extend ? undefined : r.shape, image_url: f(r.first), end_image_url: f(r.last), image_urls: r.refs.map(f), video_url: f(r.change || r.extend), ...r.options }); };
export const fal = {
  id: "fal", name: "fal", key: "fal", model: null, draftSize: "720p", finalSize: "1080p", everyMs: 3000, optionsPriced: true,
  problems: (r) => [...basics(r), ...(/^[\w.-]+(\/[\w.-]+)+$/.test(r.model || "") ? [] : ["Name the fal model, as on its page at fal.ai/models, such as --model owner/model/image-to-video. Field names differ from model to model; add or change them with --options."])],
  item: (r) => ({ units: r.seconds, tier: r.size }),
  async quote(r, key) {
    const j = await call(`${falApi()}/v1/models/pricing/estimate?expand=account_pricing`, { method: "POST", who: "fal's price check", headers: falAuth(key), json: { items: [{ endpoint_id: r.model, input: falBody(r, false) }] }, idempotent: true }).catch(free);
    const n = Number(j.cost_total); return j.status !== "partial" && Number.isFinite(n) && n > 0 ? n : null;
  },
  // fal has no way to say "this is the same request again", so silence after sending is never retried.
  async submit(r, key) {
    const j = await call(`${falQueue()}/${r.model}`, { method: "POST", who: "fal", headers: falAuth(key), json: falBody(r, true), tries: 1 });
    return { state: "working", handle: { id: j.request_id, status: j.status_url, response: j.response_url } };
  },
  async poll(h, key) {
    const s = await call(sameHost(h.status, falQueue()), { who: "fal", headers: falAuth(key) });
    if (s.status !== "COMPLETED") return { state: "working", handle: h };
    if (s.error) return { state: "failed", billed: undefined, why: `fal says: ${s.error}` };
    try { const j = await call(sameHost(h.response, falQueue()), { who: "fal", headers: falAuth(key) }); return { state: "done", url: j.video?.url || j.videos?.[0]?.url || j.output?.url, handle: h }; }
    catch (e) { return { state: "failed", billed: e.status === 422 ? false : undefined, why: e.message }; }
  },
};
// A status address comes from the provider's answer. Our key only ever goes back to the provider itself.
function sameHost(url, base) { const u = new URL(url, base); if (u.origin !== new URL(base).origin) throw new Error(`The answer pointed at ${u.host}, which isn't ${new URL(base).host}, so the key wasn't sent there.`); return u.href; }

// ── your own provider ───────────────────────────────────────────────────────────────────────────────────────────────
// ~/.creative-studio/video-providers/<name>.json. Only from your own folder: a project can't add one, because a provider
// decides where your key is sent. See templates/video-providers/.
export const customDir = () => path.join(studioHome(), "video-providers");
export const customNames = () => { try { return fs.readdirSync(customDir()).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)); } catch { return []; } };
const dig = (o, p) => String(p || "").split(".").reduce((v, k) => v?.[k], o);
export function fill(t, vars) {
  if (Array.isArray(t)) return t.map((x) => fill(x, vars)).filter((x) => x !== undefined);
  if (t && typeof t === "object") return clean(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, fill(v, vars)])));
  if (typeof t !== "string") return t;
  const whole = /^\{([\w.]+)\}$/.exec(t); if (whole) return dig(vars, whole[1]);
  return t.replace(/\{([\w.]+)\}/g, (_, k) => dig(vars, k) ?? "");
}
export function customProvider(name) {
  if (!/^[\w-]+$/.test(name)) throw new Error(`Unknown video provider: ${name}`);
  const file = path.join(customDir(), `${name}.json`); let c;
  try { c = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { throw new Error(e.code === "ENOENT" ? `No video provider called "${name}". There is google, higgsfield, fal${customNames().length ? `, ${customNames().join(", ")}` : ""}. To add one, see workflows/09-ai-video.md.` : `${file} isn't valid JSON: ${e.message}`); }
  for (const k of ["keyEnv", "submit", "status", "done", "output"]) if (!c[k]) throw new Error(`${file} is missing "${k}".`);
  const origins = [c.submit.url, ...(c.hosts || []).map((h) => `https://${h}`)].map((u) => new URL(u.replace(/\{[^}]*\}/g, "x")).origin);
  const safe = (url) => { const u = new URL(url); if (!origins.includes(u.origin) || (u.protocol !== "https:" && !local(u.origin))) throw new Error(`${u.host} isn't listed in ${path.basename(file)}, so the key wasn't sent there.`); return u.href; };
  const auth = (key) => ({ [c.authHeader || "Authorization"]: (c.auth || "Bearer {key}").replace("{key}", key) });
  const vars = (r) => ({ prompt: r.prompt, seconds: r.seconds, size: r.size, shape: r.shape, model: r.model, first: r.first && asDataUri(r.first), last: r.last && asDataUri(r.last), refs: r.refs.length ? r.refs.map(asDataUri) : undefined, clip: (r.change || r.extend) && asDataUri(r.change || r.extend) });
  const out = (j) => { const v = dig(j, c.output); return Array.isArray(v) ? v[0]?.url || v[0] : v?.url || v; };
  return {
    id: name, name: c.name || name, model: c.model || null, draftSize: c.draftSize || c.sizes?.[0] || "720p", finalSize: c.finalSize || c.sizes?.at(-1) || "1080p", everyMs: c.everyMs || 5000,
    getKey() { loadKeys(); const k = process.env[c.keyEnv]; if (!k) throw Object.assign(new Error(`No ${c.name || name} key yet. Add ${c.keyEnv} to ${path.join(studioHome(), "keys.env")}. Never paste a key into the chat.`), { billed: false, code: "NO_KEY" }); return k; },
    problems: (r) => [...basics(r), ...(c.sizes && !c.sizes.includes(r.size) ? [`${name} makes ${c.sizes.join(", ")}.`] : []), ...(c.seconds && (r.seconds < c.seconds[0] || r.seconds > c.seconds[1]) ? [`${name} makes clips of ${c.seconds[0]} to ${c.seconds[1]} seconds.`] : [])],
    item: (r) => ({ units: r.seconds, tier: r.size }),
    // The price you wrote in the file, dollars a second. Without one it can't run unless you cap each clip by name.
    quote: async (r) => { const p = typeof c.usdPerSecond === "object" ? c.usdPerSecond?.[r.size] : c.usdPerSecond; return Number.isFinite(p) && p > 0 ? p * r.seconds : null; },
    async submit(r, key) {
      const v = vars(r), j = await call(safe(fill(c.submit.url, v)), { method: "POST", who: c.name || name, headers: { ...auth(key), ...(c.headers || {}) }, json: { ...fill(c.submit.body || { prompt: "{prompt}" }, v), ...r.options }, tries: 1 });
      return { state: "working", handle: { answer: j } };
    },
    async poll(h, key) {
      const j = c.poll ? await call(safe(fill(c.poll.url, { ...h.answer, model: h.model })), { who: c.name || name, headers: auth(key) }) : h.answer, s = String(dig(j, c.status));
      if (c.done.includes(s)) return { state: "done", url: out(j), handle: h };
      if ((c.failed || []).includes(s)) return { state: "failed", billed: c.failedIsFree ? false : undefined, why: `${c.name || name} says it ${s}: ${JSON.stringify(dig(j, c.error || "error") ?? "").slice(0, 200)}` };
      return { state: "working", handle: h };
    },
  };
}
export const keyFor = (p) => (p.getKey ? p.getKey() : needKey(p.key));
export const hasKey = (p) => { try { return Boolean(p.getKey ? p.getKey() : findKey(p.key)); } catch { return false; } };
