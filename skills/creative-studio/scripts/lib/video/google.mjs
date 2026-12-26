// Google's Gemini Omni: the default, on the same key as the pictures. One request, one answer.
import { call, googleHeaders, googleUrl } from "../http.mjs";
import { uploadToGoogle, deleteFromGoogle } from "../media.mjs";
import { VIDEO_MODEL } from "../models.mjs";
import { asBase64, mimeOf, secondsOf } from "./files.mjs";

const SIZES = ["360p", "720p", "1080p", "4k"], SHAPES = ["16:9", "9:16"];
const isPrivate = () => process.env.CREATIVE_STUDIO_PRIVATE === "1";
const INPUT_ONLY_USD = 0.003;   // a refused video bills what was sent, not the video

export default {
  id: "google", name: "Google Gemini Omni", key: "gemini", model: VIDEO_MODEL, draftSize: "360p", finalSize: "720p", sizes: SIZES, shapes: SHAPES,

  problems(r) {
    const bad = [], max = r.first && r.last ? 10 : r.extend ? 10 : 15;
    if (!SIZES.includes(r.size)) bad.push(`Size must be one of ${SIZES.join(", ")}.`);
    if (!r.change && !r.extend && !SHAPES.includes(r.shape)) bad.push(`Shape must be ${SHAPES.join(" or ")}. For a square or 4:5 ad, make 9:16 and crop it (export-formats.mjs).`);
    if (!Number.isInteger(r.seconds) || r.seconds < 3 || r.seconds > max) bad.push(`Length must be a whole number from 3 to ${max} seconds${max === 10 ? (r.extend ? " when carrying a clip on" : " between two pictures") : ""}.`);
    if (r.refs.length > 6) bad.push("At most 6 reference pictures.");
    if (r.last && !r.first) bad.push("A last picture needs a first one.");
    if ((r.change || r.extend) && r.first) bad.push("Changing or carrying on a clip can't also start from a picture. Give pictures as references.");
    if (/<(?:FIRST|LAST)_FRAME>|<(?:IMAGE|VIDEO)_REF_\d>/.test(r.prompt)) bad.push("Say how to use each picture in plain words. The <FIRST_FRAME> style of tag no longer works.");
    const len = r.change || r.extend ? secondsOf(r.change || r.extend) : null;
    if (r.change && len > 15.1) bad.push(`A clip to change can be at most 15 seconds; this one is ${len.toFixed(1)}.`);
    if (r.extend && len && len + r.seconds > 30.1) bad.push(`A carried-on clip can be at most 30 seconds in all; this would be ${(len + r.seconds).toFixed(1)}.`);
    return bad;
  },

  item: (r) => ({ units: r.change ? Math.max(3, Math.ceil(secondsOf(r.change) || r.seconds)) : r.seconds, tier: r.size, inputImages: r.refs.length + (r.first ? 1 : 0) + (r.last ? 1 : 0) }),

  async submit(r, key) {
    const input = [], video = r.change || r.extend, byId = video && r.previous && !isPrivate(); let uploaded = null;
    // A clip Omni made itself can be continued by its id for 55 days: better quality, and speech can carry on.
    if (video && !byId) { uploaded = await uploadToGoogle(video, mimeOf(video), key); input.push({ type: "video", uri: uploaded.uri, mime_type: mimeOf(video) }); }
    for (const f of [r.first, r.last, ...r.refs].filter(Boolean)) input.push({ type: "image", data: asBase64(f), mime_type: mimeOf(f) });
    input.push({ type: "text", text: promptFor(r) });
    const keep = !isPrivate();
    const body = { model: r.model, input: input.length > 1 ? input : input[0].text, store: keep, response_format: { type: "video", resolution: r.size, ...(keep ? { delivery: "uri" } : {}), ...(video ? {} : { aspect_ratio: r.shape }), ...(r.change ? {} : { duration: `${r.seconds}s` }) } };
    if (byId) body.previous_interaction_id = r.previous;
    if (r.options) Object.assign(body, r.options);
    try {
      const json = await call(googleUrl("v1beta/interactions"), { method: "POST", who: "Gemini Omni", headers: googleHeaders(key), json: body, timeoutMs: 20 * 60_000, slow: true });
      const parts = (json.steps || []).flatMap((s) => (s.type === "model_output" || !s.type ? s.content || [] : [])), v = parts.find((c) => c.type === "video");
      if (!v?.data && !v?.uri) {
        const said = parts.filter((c) => c.type === "text").map((c) => c.text).join(" ").slice(0, 300);
        throw Object.assign(new Error(`Gemini Omni sent no video back${said ? `: "${said}"` : "."} ${video ? "Google doesn't offer changing or carrying on an uploaded clip everywhere, and an empty answer is how that looks. A clip Omni made itself works everywhere." : "Its safety filter may have stopped it. Try plainer words, and no recognisable people."}`), { billedUsd: INPUT_ONLY_USD });
      }
      const handle = { id: json.id, uri: v.uri };
      if (v.data) return { state: "done", data: Buffer.from(v.data, "base64"), handle };
      return { state: "working", handle };
    } finally { if (uploaded?.name) await deleteFromGoogle(uploaded.name, key); }
  },

  // The video exists by now; Google is only getting the file ready.
  async poll(handle, key) {
    const file = /files\/([\w-]+)/.exec(handle.uri || "")?.[1]; if (!file) throw new Error("Google's answer had no file in it.");
    const st = await call(googleUrl(`v1beta/files/${file}`), { who: "Gemini Omni", headers: { "x-goog-api-key": key } });
    if (st.state === "FAILED") return { state: "failed", why: st.error?.message || "Google couldn't finish the file.", billed: undefined };
    if (st.state && st.state !== "ACTIVE") return { state: "working", handle };
    return { state: "done", url: googleUrl(`v1beta/files/${file}:download?alt=media`), headers: { "x-goog-api-key": key }, handle };
  },
  everyMs: 5000,
};

function promptFor(r) {
  let p = r.prompt.trim();
  const add = (re, s) => { if (!re.test(p)) p += ` ${s}`; };
  if (r.change) { add(/keep everything else/i, "Keep everything else the same."); return p; }
  if (r.extend) return p;
  const pics = [r.first && "the opening frame", r.last && "the closing frame", r.refs.length && (r.refs.length === 1 ? "a reference for how the subject looks" : "references for how the subjects look")].filter(Boolean);
  if (pics.length) p = `Use the pictures in order: ${pics.join(", then ")}. ${p}`;
  if (!r.cuts) add(/continuous|unbroken|single shot|no (?:scene )?cuts/i, "One single continuous shot, no scene cuts.");
  if (!r.speech) add(/no dialogue|says|speak|dialogue/i, "No dialogue.");
  if (!r.words) add(/no (?:on-screen )?(?:text|captions)|text|sign|label|caption/i, "No on-screen text, captions or logos added.");
  return p;
}
export { promptFor };
