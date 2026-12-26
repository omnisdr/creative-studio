// One paid image call to Google's Interactions API, and the readers for what comes back.
import * as fs from "node:fs";
import { MODELS, inWork } from "./config.js";
import { sniffMime } from "./image.js";
import { call, googleHeaders, googleUrl } from "../../skills/creative-studio/scripts/lib/http.mjs";
import { needKey } from "../../skills/creative-studio/scripts/lib/keys.mjs";
import { jobOf, paid, price, priceRow, MICRO } from "../../skills/creative-studio/scripts/lib/spend.mjs";

export { sniffMime };

export function buildSearchTools({ useSearch, useImageSearch }, modelId, warnings) {
  if (!useSearch && !useImageSearch) return [];
  if (modelId === MODELS.nano || modelId === MODELS.lite) {
    warnings.push(`Google Search grounding is not supported on ${modelId} — ignored.`);
    return [];
  }
  const searchTypes = ["web_search"];
  if (useImageSearch) searchTypes.push("image_search");
  return [{ type: "google_search", search_types: searchTypes }];
}

export function extractInterleaved(interaction) {
  const parts = [];
  if (Array.isArray(interaction?.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === "model_output") {
        for (const block of step.content || []) {
          if (block?.type === "text" && block.text) {
            parts.push({ type: "text", text: block.text });
          } else if (block?.type === "image" && block.data) {
            parts.push({
              type: "image",
              data: block.data,
              mimeType: block.mime_type || block.mimeType || "image/png",
            });
          }
        }
      }
    }
  }
  if (parts.length === 0 && Array.isArray(interaction?.outputs)) {
    for (const item of interaction.outputs) {
      if (item?.type === "text" && item.text) {
        parts.push({ type: "text", text: item.text });
      } else if (
        (item?.type === "image" ||
          item?.mime_type?.startsWith("image/") ||
          item?.mimeType?.startsWith("image/")) &&
        item?.data
      ) {
        parts.push({
          type: "image",
          data: item.data,
          mimeType: item.mime_type || item.mimeType || "image/png",
        });
      }
    }
  }
  return parts;
}

export function extractThoughts(interaction) {
  const out = [];
  for (const step of interaction?.steps || []) {
    if (step?.type === "thought") {
      for (const block of step.summary || []) {
        if (block?.type === "text" && block.text) out.push(block.text.trim());
      }
    }
  }
  return out.join("\n");
}

export function extractGrounding(interaction) {
  const citations = [];
  let searchSuggestions = null;
  for (const step of interaction?.steps || []) {
    if (step?.type === "google_search_result" && step.search_suggestions) {
      searchSuggestions = step.search_suggestions;
    }
    if (step?.type === "model_output") {
      for (const block of step.content || []) {
        for (const ann of block.annotations || []) {
          if (ann?.type === "url_citation" && ann.url) {
            citations.push({ url: ann.url, title: ann.title || "" });
          }
        }
      }
    }
  }
  return { citations, searchSuggestions };
}

export function extractLastImage(result) {
  const direct = result?.outputImage || result?.output_image;
  if (direct?.data) {
    const buffer = Buffer.from(direct.data, "base64");
    return {
      buffer,
      mimeType: sniffMime(buffer) || direct.mimeType || direct.mime_type || "image/png",
      text: result?.text || "",
      interactionId: result?.id || null,
    };
  }

  const interleaved = extractInterleaved(result);
  let lastImg = null;
  const textParts = [];
  for (const p of interleaved) {
    if (p.type === "text") textParts.push(p.text.trim());
    if (p.type === "image") lastImg = p;
  }
  if (lastImg) {
    const buffer = Buffer.from(lastImg.data, "base64");
    return {
      buffer,
      mimeType: sniffMime(buffer) || lastImg.mimeType || "image/png",
      text: textParts.join("\n").trim(),
      interactionId: result?.id || null,
    };
  }

  // Fallback for generateContent responses
  for (const cand of result?.candidates || []) {
    for (const part of cand?.content?.parts || []) {
      if (part?.text) textParts.push(part.text.trim());
      const inline = part?.inlineData || part?.inline_data;
      if (inline?.data) {
        const buffer = Buffer.from(inline.data, "base64");
        return {
          buffer,
          mimeType: sniffMime(buffer) || inline.mimeType || inline.mime_type || "image/png",
          text: textParts.join("\n").trim(),
          interactionId: null,
        };
      }
    }
  }

  return null;
}

/**
 * Accepts plain paths or { path, role } where role is "base_image" | "mask".
 * Roles are sent as image_metadata annotations so the model knows which input is
 * the canvas and which is the edit mask (white = edit, black = keep).
 */
export function loadImageBlocks(items) {
  const interactionBlocks = [];
  const contentBlocks = [];
  for (const item of items) {
    const p = typeof item === "string" ? item : item.path;
    const role = typeof item === "string" ? undefined : item.role;
    const abs = inWork(p);
    if (!fs.existsSync(abs)) {
      throw new Error(`Input image not found: ${abs}`);
    }
    const buf = fs.readFileSync(abs);
    const b64 = buf.toString("base64");
    const mime = sniffMime(buf);
    if (!mime || mime === "image/svg+xml") throw Object.assign(new Error(`${p} isn't a picture (PNG, JPEG, WebP, GIF, HEIC or AVIF), so it wasn't sent. Nothing was billed.`), { billed: false });
    const block = { type: "image", data: b64, mime_type: mime };
    if (role) block.annotations = [{ type: "image_metadata", reference_type: role }];
    interactionBlocks.push(block);
    contentBlocks.push({ inlineData: { data: b64, mimeType: mime } });
  }
  return { interactionBlocks, contentBlocks };
}

/** Every image the interaction returned, in order (decomposition / upscale / story). */
export function extractAllImages(interaction) {
  const out = [];
  for (const p of extractInterleaved(interaction)) {
    if (p.type !== "image") continue;
    const buffer = Buffer.from(p.data, "base64");
    out.push({ buffer, mimeType: sniffMime(buffer) || p.mimeType || "image/png" });
  }
  if (out.length === 0) {
    const single = extractLastImage(interaction);
    if (single) out.push({ buffer: single.buffer, mimeType: single.mimeType });
  }
  return out;
}

/** SVG markup from an svg_layering response (as an image block or inline text). */
export function extractSvg(interaction) {
  for (const p of extractInterleaved(interaction)) {
    if (p.type === "image" && /svg/.test(p.mimeType || "")) {
      return Buffer.from(p.data, "base64").toString("utf8");
    }
    if (p.type === "image") {
      const buf = Buffer.from(p.data, "base64");
      if (sniffMime(buf) === "image/svg+xml") return buf.toString("utf8");
    }
    if (p.type === "text") {
      const m = p.text.match(/<svg[\s\S]*<\/svg>/i);
      if (m) return m[0];
    }
  }
  return null;
}

/** The request body, kept apart so tests can check it without sending anything. */
export function buildRequest({ modelId, prompt, blocks = [], previousInteractionId, aspectRatio, imageSize, transparentBackground, tools = [], interleaved, thinkingLevel, task, mimeType, store = false }) {
  // Upscale rejects any text input; everything else sends images first, then the instruction.
  const input = task === "upscale" ? blocks : blocks.length ? [...blocks, { type: "text", text: prompt }] : prompt;
  const req = { model: modelId, input, store };
  const generation = {};
  if (thinkingLevel) generation.thinking_level = thinkingLevel;
  if (task) generation.image_config = { task };
  if (Object.keys(generation).length) req.generation_config = generation;
  if (previousInteractionId) req.previous_interaction_id = previousInteractionId;
  if (tools.length) req.tools = tools;
  if (task === "svg_layering") {
    // SVG layering is configured through image_config, not response_format.
    if (aspectRatio) generation.image_config.aspect_ratio = aspectRatio;
    if (imageSize) generation.image_config.image_size = imageSize;
  } else if (!interleaved || aspectRatio || imageSize || transparentBackground || mimeType) {
    const format = { type: "image" };
    // Upscale rejects aspect_ratio: the output keeps each input's proportions.
    if (aspectRatio && task !== "upscale") format.aspect_ratio = aspectRatio;
    if (imageSize) format.image_size = imageSize;
    if (transparentBackground) { format.background = "transparent"; format.mime_type = "image/png"; }
    else if (mimeType) format.mime_type = mimeType;
    req.response_format = format;
  }
  return req;
}

/** What the call really cost: finished images at list price, plus the tokens Google reports for reading and thinking. */
export function realCostUsd(modelId, size, images, usage) {
  const row = priceRow(modelId, "image"), each = row && (row.usd[size] ?? row.usd["1K"]);
  if (!row?.tokensPerMillion || !usage || each === undefined) return undefined;
  const t = row.tokensPerMillion, out = usage.total_output_tokens || 0;
  const imageTokens = (usage.output_tokens_by_modality || []).filter((m) => /image/i.test(m.modality)).reduce((n, m) => n + (m.tokens || m.token_count || 0), 0);
  if (images && !imageTokens) return undefined;     // no breakdown: the price list is the better figure
  return images * each + ((usage.total_input_tokens || 0) * t.input + (Math.max(0, out - imageTokens) + (usage.total_thought_tokens || 0)) * t.text) / 1e6;
}

/**
 * Send one image request. `count` is the most images it can return, because that is what must be covered before sending.
 * Refused calls send nothing and cost nothing.
 */
export async function runImageInteraction({
  modelId, prompt, imagePaths = [], previousInteractionId, aspectRatio, imageSize, transparentBackground = false,
  useSearch = false, useImageSearch = false, interleaved = false, thinkingLevel, task, mimeType, store = false,
  count = 1, job, tool = "image", maxUsd, jobMaxUsd, warnings = [],
}) {
  const { interactionBlocks: blocks } = loadImageBlocks(imagePaths);
  const tools = buildSearchTools({ useSearch, useImageSearch }, modelId, warnings);
  const key = needKey("gemini"), size = imageSize || "1K";
  const item = { kind: "image", model: modelId, tier: size, count, inputImages: blocks.length, tool,
    thinking: task === "upscale" ? "none" : thinkingLevel === "high" ? "deep" : "usual", calls: 1 };
  const req = buildRequest({ modelId, prompt, blocks, previousInteractionId, aspectRatio, imageSize, transparentBackground, tools, interleaved, thinkingLevel, task, mimeType, store: store && process.env.CREATIVE_STUDIO_PRIVATE !== "1" });
  const r = await paid(job || jobOf(imagePaths), item, async () => {
    const raw = await call(googleUrl("v1beta/interactions"), { method: "POST", who: "Gemini images", headers: googleHeaders(key), json: req, timeoutMs: Number(process.env.NANO_BANANA_TIMEOUT_MS) || 300_000 });
    const images = task === "svg_layering" ? 1 : Math.max(extractInterleaved(raw).filter((p) => p.type === "image").length, extractLastImage(raw) ? 1 : 0);
    return { value: raw, count: images, actualUsd: realCostUsd(modelId, size, images, raw.usage) };
  }, { maxUsd, jobMaxUsd });
  return { raw: r.value, apiUsed: "interactions", usd: r.usd, leftUsd: r.leftMicro / MICRO, estimatedUsd: price(item).totalMicro / MICRO };
}
