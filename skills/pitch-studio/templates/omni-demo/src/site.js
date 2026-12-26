// Omni demo voice endpoints, shared by the single-site Worker (worker.js) and the demo hub (many demos, one Worker).
// Every business fact comes from the BIZ object the scaffold writes from business.json.
// POST <base>api/tts  {text}             -> audio/mpeg (Workers AI Deepgram Aura-1, Aura-2 backup)
// POST <base>api/stt  <audio blob>       -> {text}     (Workers AI Deepgram Nova-3, Whisper turbo backup)
// POST <base>api/chat {messages,context} -> {say, check, book, message, end}
//   (Claude Haiku 5.5 when the ANTHROPIC_API_KEY secret is set, else Workers AI Gemma 4 26B)
// GET  <base>api/usage                   -> {spentUsd, budgetUsd} (the site's running model spend)
// Spend meter: every paid call adds its estimated cost to a Durable Object counter. At the site budget (or the hub's
// shared monthly cap) the paid endpoints answer 402 and the page falls back to the free browser voice, browser speech
// recognition and the rules engine, so the demo keeps working at $0.

const MAX_CHARS = 400;
const MAX_AUDIO = 1_500_000; // about 15 s of opus; the page sends one utterance at a time
const API = ["/api/tts", "/api/stt", "/api/chat"];

// List prices (USD), checked 2026-12-14: Workers AI pricing page
// (https://developers.cloudflare.com/workers-ai/platform/pricing/) and Anthropic's model table.
const PRICE = {
  aura1PerChar: 0.015 / 1000, aura2PerChar: 0.030 / 1000,
  nova3PerMin: 0.0052, whisperPerMin: 0.0005,
  haikuIn: 0.10 / 1e6, haikuOut: 0.50 / 1e6,
  gemmaIn: 0.10 / 1e6, gemmaOut: 0.30 / 1e6,
};
const AUDIO_BYTES_PER_MIN = 120_000; // opus/webm at about 16 kbps; overstates short clips, which is the safe side

// One counter per name. SQLite-backed Durable Object (free plan), classic fetch interface.
export class Meter {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const u = new URL(req.url);
    let spent = (await this.state.storage.get("spent")) || 0;
    if (u.pathname === "/add") {
      spent += Math.max(0, Number(u.searchParams.get("usd")) || 0);
      await this.state.storage.put("spent", spent);
    }
    return Response.json({ spent });
  }
}

export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });

async function spentOn(env, name) {
  if (!env.METER || !name) return 0;
  try { return (await (await env.METER.get(env.METER.idFromName(name)).fetch("https://meter/get")).json()).spent || 0; } catch { return 0; }
}

/**
 * The voice API for one business. handle() answers <path> when it is one of the api routes, else returns null.
 * opts: { path (defaults to the URL path), budgetUsd, meterKey (defaults to BIZ.slug),
 *         pool: { key, budgetUsd } a second, shared meter (the hub's monthly cap) that every charge also adds to }
 */
export function createSite(BIZ) {
  const HOST = BIZ.host;
  const KEYTERMS = BIZ.keyterms || BIZ.short; // boosts the business name so speech-to-text hears it right
  const facts = [
    `hours ${BIZ.hours.spoken}`,
    BIZ.parking && `parking: ${BIZ.parking}`,
    BIZ.walkIns,
    ...(BIZ.facts || []),
    ...(BIZ.extras || []).map((x) => x.spoken),
  ].filter(Boolean).join(" ");
  // The receptionist's rules, built only from business.json. Facts not listed here must not be spoken.
  const RULES = `You are the front desk assistant on the phone for ${BIZ.name}, ${BIZ.address.spoken}.
You sound like a warm, relaxed, upbeat receptionist. This is a live phone call, so:
- Reply in one or two short spoken sentences, under 35 words. Never lists, bullets, emojis or markdown.
- Say times like "two thirty" or "10 am", prices like "sixty five dollars". Use contractions. Ask one question at a time.
- Only offer appointment times that appear in AVAILABILITY. If you need times for a service and day you do not have, set "check".
- To book you need service, date, time and the caller's first name. Confirm them once, then set "book".
- Anything personal, a complaint, or a request for ${BIZ.owner} or a person: take a name and number and set "message".
- You are an AI assistant, never a person. If asked whether you are a person, a robot or an AI, say plainly that you are an AI assistant.
- If asked about recording: yes, this call is transcribed by a service provider and the text is kept in the call log.
- When the caller is done, say a short goodbye and set "end": true.
- Facts you know: ${facts}
- Prices are only those listed under SERVICES. If a service or price is not there, say you do not have that price and offer to have the team call back.
- Never invent facts, prices, policies or times that are not written here. If you do not know, offer to have the team call back.
Reply ONLY with JSON: {"say": string, "check": {"service": id, "date": "YYYY-MM-DD"} or null, "book": {"service": id, "date": "YYYY-MM-DD", "time": "HH:MM", "name": string} or null, "message": {"name": string, "phone": string, "note": string} or null, "end": boolean}`;

  async function handle(req, env, ctx, opts = {}) {
    const url = new URL(req.url);
    const path = opts.path || url.pathname;
    if (path !== "/api/usage" && !API.includes(path)) return null;
    const siteKey = opts.meterKey || BIZ.slug || "site";
    const budget = Number.isFinite(opts.budgetUsd) && opts.budgetUsd >= 0 ? opts.budgetUsd : 3;
    const pool = opts.pool && opts.pool.key ? opts.pool : null;
    const charge = (usd) => {
      if (!env.METER || !(usd > 0)) return;
      for (const name of [siteKey, pool?.key].filter(Boolean))
        ctx.waitUntil(env.METER.get(env.METER.idFromName(name)).fetch(`https://meter/add?usd=${usd.toFixed(6)}`).catch(() => {}));
    };
    if (path === "/api/usage") {
      if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
      const spent = await spentOn(env, siteKey);
      return json({ spentUsd: Number(spent.toFixed(4)), budgetUsd: budget });
    }
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const origin = req.headers.get("origin") || "";
    if (origin) {
      let oh = ""; try { oh = new URL(origin).host; } catch { /* bad origin */ }
      if (oh !== HOST && oh !== url.host) return new Response("Forbidden", { status: 403 });
    }
    // Per-IP rate limit (Workers rate-limit binding, Wrangler 4.36+). Per Cloudflare location, so a loose
    // filter against abuse of the paid models, not an exact counter. Skipped when the binding is absent.
    // https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
    if (env.LIMITER) {
      const key = req.headers.get("cf-connecting-ip") || "anon";
      const { success } = await env.LIMITER.limit({ key });
      if (!success) return new Response("Slow down", { status: 429, headers: { "retry-after": "60" } });
    }
    if ((await spentOn(env, siteKey)) >= budget) return json({ error: "demo budget reached", budget: true }, 402);
    if (pool && (await spentOn(env, pool.key)) >= pool.budgetUsd) return json({ error: "demo budget reached", budget: true }, 402);
    if (path === "/api/stt") return stt(req, env, charge);
    if (path === "/api/chat") return chat(req, env, charge);
    let text = "";
    try { text = String((await req.json()).text || "").trim(); } catch { /* bad body */ }
    if (!text || text.length > MAX_CHARS) return new Response("Bad request", { status: 400 });
    try {
      const out = await tts(env, text);
      charge(text.length * (out.engine === "aura-2" ? PRICE.aura2PerChar : PRICE.aura1PerChar));
      const body = out.res instanceof Response ? out.res.body : out.res;
      return new Response(body, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store", "x-robots-tag": "noindex" } });
    } catch {
      return new Response("Voice unavailable", { status: 502 });
    }
  }

  async function stt(req, env, charge) {
    const type = (req.headers.get("content-type") || "audio/webm").split(";")[0];
    if (!/^audio\//.test(type)) return json({ error: "audio only" }, 415);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX_AUDIO) return json({ error: "bad size" }, 400);
    try {
      const out = await env.AI.run("@cf/deepgram/nova-3", {
        audio: { body: new Blob([buf]).stream(), contentType: type },
        smart_format: true, punctuate: true, language: "en", keyterm: KEYTERMS,
      });
      const text = out?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "";
      charge((buf.byteLength / AUDIO_BYTES_PER_MIN) * PRICE.nova3PerMin);
      return json({ text, engine: "nova-3" });
    } catch (e) {
      try {
        const b64 = btoa(Array.from(new Uint8Array(buf), (c) => String.fromCharCode(c)).join(""));
        const out = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: b64, language: "en", initial_prompt: `${BIZ.name} booking call.` });
        charge((buf.byteLength / AUDIO_BYTES_PER_MIN) * PRICE.whisperPerMin);
        return json({ text: out?.text || "", engine: "whisper" });
      } catch {
        return json({ error: "ears unavailable", detail: String(e && e.message || e).slice(0, 200) }, 502);
      }
    }
  }

  // Aura-1 is fast enough for a live call (about 1 s); Aura-2 measured about 5 s per reply, so it is only the backup.
  async function tts(env, text) {
    const speaker = BIZ.voiceSpeaker || "asteria";
    try { return { engine: "aura-1", res: await env.AI.run("@cf/deepgram/aura-1", { text, speaker, encoding: "mp3" }, { returnRawResponse: true }) }; }
    catch { return { engine: "aura-2", res: await env.AI.run("@cf/deepgram/aura-2-en", { text, speaker: "asteria", encoding: "mp3" }, { returnRawResponse: true }) }; }
  }

  async function chat(req, env, charge) {
    let body;
    try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
    const context = String(body.context || "").slice(0, 4000);
    const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-24)
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 1200) }));
    if (!msgs.length) return json({ error: "no messages" }, 400);
    if (env.ANTHROPIC_API_KEY) {
      try {
        const r = await claude(env, RULES + "\n\n" + context, msgs);
        charge(r.inTok * PRICE.haikuIn + r.outTok * PRICE.haikuOut);
        return json({ ...readReply(r.out), engine: "claude" });
      }
      catch { /* fall through to Workers AI */ }
    }
    try {
      const out = await env.AI.run(CHAT_MODEL, {
        messages: [{ role: "system", content: RULES + "\n\n" + context }, ...msgs],
        max_completion_tokens: MAX_REPLY, temperature: 0.3,
        chat_template_kwargs: { enable_thinking: false }, // with thinking on, this model's replies come back empty
        response_format: { type: "json_object" },
      });
      const inChars = RULES.length + context.length + msgs.reduce((n, m) => n + m.content.length, 0);
      // About 4 characters per token; the output is counted as if it used the whole limit. Charged before the reply is
      // read, because a reply we cannot use still costs money.
      charge((out?.usage?.prompt_tokens ?? inChars / 4) * PRICE.gemmaIn + (out?.usage?.completion_tokens ?? MAX_REPLY) * PRICE.gemmaOut);
      return json({ ...readReply(out), engine: "gemma" });
    } catch (e) {
      return json({ error: "brain unavailable", detail: String(e && e.message || e).slice(0, 200) }, 502); // the page's rules engine takes over
    }
  }

  return { handle };
}

const CHAT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_REPLY = 300;

/** One model reply as {say, check, book, message, end}. Reads both Workers AI answer formats. A reply that is empty, cut
 *  off or half-written JSON throws, so the page falls back to its rules engine instead of reading rubbish to a caller. */
export function readReply(out) {
  const choice = out?.choices?.[0];
  if (choice?.finish_reason === "length" || out?.finish_reason === "length") throw new Error("the reply was cut off");
  let r = out?.response ?? choice?.message?.content;
  if (typeof r === "string") {
    const text = r.replace(/<think>[\s\S]*?<\/think>/g, "").trim(), open = text.indexOf("{");
    if (!text) throw new Error("the reply was empty");
    if (open < 0) r = { say: text };                                     // plain words: speak them
    else { try { r = JSON.parse(text.slice(open, text.lastIndexOf("}") + 1)); } catch { throw new Error("the reply was not complete JSON"); } }
  }
  if (!r || typeof r !== "object") throw new Error("the reply was empty");
  const obj = (v) => (v && typeof v === "object" ? v : null);
  const o = { say: String(r.say || "").trim().slice(0, 380), check: obj(r.check), book: obj(r.book), message: obj(r.message), end: r.end === true };
  if (!o.say && !o.check && !o.book) throw new Error("the reply said nothing");
  return o;
}

// Claude Haiku 5.5. The key is a Worker secret (scripts/put-claude-secret.mjs), never in this folder.
// It takes no temperature. Thinking is on by default and would use up the short reply limit, so it is turned off.
const CLAUDE_MODEL = "claude-haiku-5-5";
const maybe = (properties) => ({ anyOf: [{ type: "object", properties, required: Object.keys(properties), additionalProperties: false }, { type: "null" }] });
const str = { type: "string" };
const REPLY_SCHEMA = {
  type: "object", additionalProperties: false, required: ["say", "check", "book", "message", "end"],
  properties: { say: str, check: maybe({ service: str, date: str }), book: maybe({ service: str, date: str, time: str, name: str }), message: maybe({ name: str, phone: str, note: str }), end: { type: "boolean" } },
};
async function claude(env, system, msgs) {
  const messages = msgs[0]?.role === "assistant" ? [{ role: "user", content: "(phone call connected)" }, ...msgs] : msgs;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 500, thinking: { type: "disabled" }, output_config: { effort: "low", format: { type: "json_schema", schema: REPLY_SCHEMA } }, system, messages }),
  });
  if (!r.ok) throw new Error("claude " + r.status + " " + (await r.text()).slice(0, 120));
  const j = await r.json();
  const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  const finish_reason = j.stop_reason === "end_turn" ? "stop" : "length"; // cut off or refused: not usable either way
  return { out: { response: text, finish_reason }, inTok: j.usage?.input_tokens || 0, outTok: j.usage?.output_tokens || 0 };
}
