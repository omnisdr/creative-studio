#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";

import {
  MODELS, RATIOS, SIZES, MAX_REFERENCE_IMAGES, resolveModel, mapRatio, normalizeSize, extForMime, slugify,
  resolveApiKey, resolveOutputPath, readUsageSummary, inWork, defaultOut, teamKeysPath,
} from "./lib/config.js";
import { runImageInteraction, extractLastImage, extractInterleaved, extractThoughts, extractGrounding, extractAllImages, extractSvg } from "./lib/gemini.js";
import { sniffMime, imageDimensions, pngAlphaStats, makeRectMask } from "./lib/image.js";
import { INTENTS, applyIntentToPrompt } from "./lib/intents.js";
import { addStudioTools, askThenRetry, FREE, PAID } from "./lib/studio-tools.js";
import { check } from "../skills/creative-studio/scripts/lib/spend.mjs";
import { noteAiFile } from "../skills/creative-studio/scripts/lib/ai-use.mjs";
import { readTag, WHOLLY_AI, withTag } from "../skills/creative-studio/scripts/lib/image-tags.mjs";

const INTENT_NAMES = Object.keys(INTENTS);
const VERSION = "3.0.0";
const SIZE_ENUM = z.enum(["512", "1K", "2K", "4K", "8K"]);
const THINKING = z
  .enum(["minimal", "medium", "high"])
  .optional()
  .describe("Thinking depth. 'high' for dense text/layouts, layer splits and crowded scenes; 'minimal' for fast simple images. Thinking tokens are billed.");

/** Verify a transparency request actually produced transparent pixels. */
function checkAlpha(buffer, warnings) {
  const stats = pngAlphaStats(buffer);
  if (!stats) {
    warnings.push(`Transparency was requested but the model returned ${sniffMime(buffer) || "a non-PNG"}; no alpha channel.`);
    return null;
  }
  if (!stats.hasAlphaChannel) warnings.push("Transparency was requested but the PNG has no alpha channel.");
  else if (stats.minAlpha === 255) warnings.push("PNG has an alpha channel but every pixel is opaque (minAlpha 255) — not actually transparent.");
  return stats;
}

/** Save a file. `ai` (the model) also notes it in the job's ai-use.json. */
function saveBuffer(absPath, buffer, ai) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, ai && !readTag(buffer).ai ? withTag(buffer, WHOLLY_AI) : buffer);
  if (ai) noteAiFile(absPath, { kind: "image", tool: "nano-banana", model: ai });
}

function formatSingleImageResponse({
  savedPath,
  bytes,
  modelId,
  apiUsed,
  mimeType,
  ratio,
  size,
  intent,
  raw,
  extracted,
  showThinking,
  warnings,
  alpha,
  usd,
  leftUsd,
}) {
  const payload = {
    savedPath,
    sizeKb: Math.round(bytes / 1024),
    model: modelId,
    apiUsed,
    mimeType,
    aspectRatio: ratio || "auto",
    imageSize: size,
    intent: intent || null,
    interactionId: extracted.interactionId,
    costUsd: usd,
    leftOfApprovalUsd: leftUsd,
    alpha: alpha || undefined,
    tokenUsage: raw?.usage || undefined,
    text: extracted.text || undefined,
    warnings: warnings.length ? warnings : undefined,
  };

  if (showThinking) {
    const thoughts = extractThoughts(raw);
    if (thoughts) payload.thinking = thoughts;
  }

  const grounding = extractGrounding(raw);
  if (grounding.citations.length) payload.citations = grounding.citations;
  if (grounding.searchSuggestions) payload.searchSuggestions = grounding.searchSuggestions;

  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

const server = new McpServer({
  name: "nano-banana-mcp",
  version: VERSION,
});

// Every tool is registered with hints about what it does to files and money. Paid ones ask the user for a yes when no
// approval covers the call yet, and refuse if they can't.
const COST = z.number().positive().optional().describe("Refuse if this call would cost more than this many dollars.");
const JOB = z.string().optional().describe("Job name (the creative/<job>/ folder). Worked out from outputPath when left out.");
const tool = (name, title, hints, description, inputSchema, handler) => server.registerTool(name,
  { title, description, inputSchema: hints === PAID ? { ...inputSchema, job: JOB, maxCostUsd: COST } : inputSchema, annotations: { title, ...hints } },
  hints === PAID ? askThenRetry(server, handler) : handler);

// ---------------------------------------------------------------------------
// Tool 1: nano_banana_status
// ---------------------------------------------------------------------------
tool(
  "nano_banana_status", "Setup and spending", FREE,
  "Free. Is a Gemini key set, which models are available, where files go, and what has been spent so far.",
  {},
  async () => {
    const hasKey = Boolean(resolveApiKey());

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              server: "nano-banana-mcp",
              version: VERSION,
              apiKeyConfigured: hasKey,
              models: MODELS,
              supportedRatios: RATIOS,
              supportedSizes: SIZES,
              maxReferenceImages: MAX_REFERENCE_IMAGES,
              outputDefaultDir: defaultOut(""),
              intents: INTENT_NAMES,
              envFileLocation: teamKeysPath(),
              usage: readUsageSummary(),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool 2: nano_banana_list_intents
// ---------------------------------------------------------------------------
tool(
  "nano_banana_list_intents", "Image styles", FREE,
  "List all built-in Nano Banana 3 production intents (presets for product heroes, architecture diagrams, transparent cutouts, precision masks, icons, patterns, etc.).",
  {},
  async () => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          Object.values(INTENTS).map((i) => ({
            name: i.name,
            description: i.description,
            defaultRatio: i.defaultRatio || "auto",
            defaultSize: i.defaultSize,
            transparentBackground: i.transparentBackground,
          })),
          null,
          2
        ),
      },
    ],
  })
);

// ---------------------------------------------------------------------------
// Tool 3: nano_banana_generate
// ---------------------------------------------------------------------------
tool(
  "nano_banana_generate", "Make an image", PAID,
  "Generate an image with Nano Banana 3 (gemini-nano-banana-3) or another Gemini image tier. Supports 10 production intents, up to 14 reference images, native RGBA transparency, HEX/font lock, Google Search grounding, and 14 aspect ratios.",
  {
    prompt: z.string().min(1).describe("Detailed production brief describing subject, setting, lighting, composition, and any required text."),
    intent: z
      .enum(INTENT_NAMES)
      .optional()
      .describe("Optional production intent preset (e.g. product-hero, architecture-diagram, transparent-cutout, brand-poster, ui-asset, seamless-pattern)."),
    outputPath: z
      .string()
      .optional()
      .describe("Output file path. Defaults to assets/<slug>-<timestamp>.png."),
    model: z
      .string()
      .optional()
      .default("nb3")
      .describe("Model tier ('nb3', 'pro', 'flash', 'lite', 'nano') or exact Gemini model ID. Defaults to 'nb3' (gemini-nano-banana-3)."),
    aspectRatio: z
      .string()
      .optional()
      .describe("Aspect ratio (e.g. 1:1, 4:5, 16:9, 9:16, 21:9, 1:4, 8:1). Unsupported ratios snap to the closest valid one."),
    imageSize: SIZE_ENUM
      .optional()
      .describe("Resolution tier: 512, 1K, 2K, 4K or 8K (defaults to intent default or 2K). 8K costs ~7x 2K; prefer generating at 2K and calling nano_banana_upscale."),
    transparentBackground: z
      .boolean()
      .optional()
      .describe("Request native RGBA transparent background (defaults to true for transparent-cutout and icon-set intents)."),
    referenceImages: z
      .array(z.string())
      .optional()
      .describe("Up to 14 local reference image paths for brand/character/style consistency."),
    hexColors: z
      .array(z.string())
      .optional()
      .describe("Optional exact HEX color codes to lock (e.g. ['#0F172A', '#F59E0B'])."),
    fontFamily: z
      .string()
      .optional()
      .describe("Optional named font style for rendered text (e.g. 'Inter Bold', 'JetBrains Mono')."),
    noText: z
      .boolean()
      .optional()
      .default(false)
      .describe("Explicitly instruct the model to render no text or watermarks."),
    useSearch: z
      .boolean()
      .optional()
      .default(false)
      .describe("Ground generation with live Google Web Search."),
    useImageSearch: z
      .boolean()
      .optional()
      .default(false)
      .describe("Also include Google Image Search as visual reference context."),
    showThinking: z
      .boolean()
      .optional()
      .default(false)
      .describe("Include model thought summaries if returned."),
    thinkingLevel: THINKING,
  },
  async (args) => {
    const warnings = [];
    const modelId = resolveModel(args.model);
    const { finalPrompt, preset } = applyIntentToPrompt({
      prompt: args.prompt,
      intent: args.intent,
      hexColors: args.hexColors,
      fontFamily: args.fontFamily,
      noText: args.noText,
    });

    const ratio = mapRatio(args.aspectRatio || preset?.defaultRatio);
    const size = normalizeSize(args.imageSize || preset?.defaultSize || "2K");
    const transparent =
      args.transparentBackground !== undefined
        ? args.transparentBackground
        : Boolean(preset?.transparentBackground);

    let refs = args.referenceImages || [];
    if (refs.length > MAX_REFERENCE_IMAGES) {
      warnings.push(
        `${refs.length} reference images supplied; using the first ${MAX_REFERENCE_IMAGES}.`
      );
      refs = refs.slice(0, MAX_REFERENCE_IMAGES);
    }

    const { raw, apiUsed, usd, leftUsd } = await runImageInteraction({
      job: args.job, tool: "nano_banana_generate", store: true, maxUsd: args.maxCostUsd,
      modelId,
      prompt: finalPrompt,
      imagePaths: refs,
      aspectRatio: ratio,
      imageSize: size,
      transparentBackground: transparent,
      useSearch: args.useSearch,
      useImageSearch: args.useImageSearch,
      thinkingLevel: args.thinkingLevel || preset?.defaultThinking,
      warnings,
    });

    const extracted = extractLastImage(raw);
    if (!extracted) {
      throw new Error(`Model ${modelId} (${apiUsed}) returned no image data.`);
    }

    const absOut = resolveOutputPath(args.outputPath, args.intent || args.prompt, extracted.mimeType, warnings);
    saveBuffer(absOut, extracted.buffer, modelId);
    const alpha = transparent ? checkAlpha(extracted.buffer, warnings) : undefined;

    return formatSingleImageResponse({
      savedPath: absOut,
      bytes: extracted.buffer.length,
      modelId,
      apiUsed,
      mimeType: extracted.mimeType,
      ratio,
      size,
      intent: args.intent,
      raw,
      extracted,
      showThinking: args.showThinking,
      warnings,
      alpha,
      usd,
      leftUsd,
    });
  }
);

// ---------------------------------------------------------------------------
// Tool 4: nano_banana_edit
// ---------------------------------------------------------------------------
tool(
  "nano_banana_edit", "Edit an image", PAID,
  "Edit an existing image, apply a hard binary-mask edit (base_image + mask roles), restore a photo, cut an object out of a scene, or iterate multi-turn via previousInteractionId.",
  {
    prompt: z.string().min(1).describe("Editing instructions describing what to change."),
    preserve: z
      .string()
      .optional()
      .describe("Explicit description of what must stay 100% unchanged (e.g. 'face identity, lighting, logo placement')."),
    inputImagePath: z
      .string()
      .optional()
      .describe("Primary source image to edit (required unless previousInteractionId or referenceImages is given)."),
    maskImagePath: z
      .string()
      .optional()
      .describe("Binary PNG mask (white = edit, black = keep) with the EXACT pixel size of inputImagePath. Requires inputImagePath. Base must be opaque, 512px–2K."),
    referenceImages: z
      .array(z.string())
      .optional()
      .describe("Additional reference images (total images capped at 14)."),
    previousInteractionId: z
      .string()
      .optional()
      .describe("Continue an earlier generation/edit conversationally via its interactionId."),
    intent: z
      .enum(["precision-mask", "photo-restore", "product-hero", "brand-poster", "transparent-cutout", "dense-perception"])
      .optional()
      .describe("Optional edit intent preset (auto-selects 'precision-mask' when maskImagePath is provided)."),
    outputPath: z.string().optional().describe("Output file path."),
    model: z.string().optional().default("nb3").describe("Model tier or exact Gemini model ID."),
    aspectRatio: z
      .string()
      .optional()
      .describe("Optional aspect ratio (omit to preserve source image proportions)."),
    imageSize: SIZE_ENUM.optional().default("2K"),
    transparentBackground: z
      .boolean()
      .optional()
      .default(false)
      .describe("Return an RGBA PNG. Use for object cutouts: say in the prompt which object to keep and whether it stays at its original position or is centered."),
    hexColors: z.array(z.string()).optional(),
    fontFamily: z.string().optional(),
    useSearch: z.boolean().optional().default(false),
    showThinking: z.boolean().optional().default(false),
    thinkingLevel: THINKING,
  },
  async (args) => {
    const warnings = [];
    const allImages = [];

    if (args.maskImagePath) {
      if (!args.inputImagePath) throw new Error("maskImagePath requires inputImagePath (the base image the mask applies to).");
      const base = imageDimensions(fs.readFileSync(inWork(args.inputImagePath)));
      const maskBuf = fs.readFileSync(inWork(args.maskImagePath));
      const mask = imageDimensions(maskBuf);
      if (sniffMime(maskBuf) !== "image/png") throw new Error("Mask must be a lossless PNG (white = edit, black = keep).");
      if (base && mask && (base.width !== mask.width || base.height !== mask.height)) {
        throw new Error(`Mask is ${mask.width}x${mask.height} but base image is ${base.width}x${base.height}; they must match exactly.`);
      }
      if (base && (Math.min(base.width, base.height) < 512 || Math.max(base.width, base.height) > 2048)) {
        warnings.push(`Base image is ${base.width}x${base.height}; masked edits expect 512px–2K. Resize first, upscale afterwards.`);
      }
      allImages.push({ path: args.inputImagePath, role: "base_image" }, { path: args.maskImagePath, role: "mask" });
    } else if (args.inputImagePath) {
      allImages.push(args.inputImagePath);
    }
    if (args.referenceImages?.length) allImages.push(...args.referenceImages);

    if (allImages.length === 0 && !args.previousInteractionId) {
      throw new Error(
        "Provide at least one of inputImagePath, referenceImages, or previousInteractionId."
      );
    }

    const cappedImages = allImages.slice(0, MAX_REFERENCE_IMAGES);
    if (allImages.length > MAX_REFERENCE_IMAGES) {
      warnings.push(`Capped total images to ${MAX_REFERENCE_IMAGES}.`);
    }

    const effectiveIntent = args.intent || (args.maskImagePath ? "precision-mask" : undefined);
    const { finalPrompt } = applyIntentToPrompt({
      prompt: args.prompt,
      intent: effectiveIntent,
      hexColors: args.hexColors,
      fontFamily: args.fontFamily,
      preserve: args.preserve,
    });

    const modelId = resolveModel(args.model);
    const ratio = mapRatio(args.aspectRatio);
    const size = normalizeSize(args.imageSize || "2K");

    const { raw, apiUsed, usd, leftUsd } = await runImageInteraction({
      job: args.job, tool: "nano_banana_edit", store: true, maxUsd: args.maxCostUsd,
      modelId,
      prompt: finalPrompt,
      imagePaths: cappedImages,
      previousInteractionId: args.previousInteractionId,
      aspectRatio: ratio,
      imageSize: size,
      transparentBackground: args.transparentBackground,
      useSearch: args.useSearch,
      thinkingLevel: args.thinkingLevel || INTENTS[effectiveIntent]?.defaultThinking,
      mimeType: effectiveIntent === "dense-perception" || args.maskImagePath ? "image/png" : undefined,
      warnings,
    });

    const extracted = extractLastImage(raw);
    if (!extracted) {
      throw new Error(`Model ${modelId} (${apiUsed}) returned no edited image data.`);
    }

    const absOut = resolveOutputPath(args.outputPath, "edited", extracted.mimeType, warnings);
    saveBuffer(absOut, extracted.buffer, modelId);
    const alpha = args.transparentBackground ? checkAlpha(extracted.buffer, warnings) : undefined;

    return formatSingleImageResponse({
      savedPath: absOut,
      bytes: extracted.buffer.length,
      modelId,
      apiUsed,
      mimeType: extracted.mimeType,
      ratio,
      size,
      intent: effectiveIntent,
      raw,
      extracted,
      showThinking: args.showThinking,
      warnings,
      alpha,
      usd,
      leftUsd,
    });
  }
);

// ---------------------------------------------------------------------------
// Tool 5: nano_banana_icon_set (chained style-consistent generation)
// ---------------------------------------------------------------------------
tool(
  "nano_banana_icon_set", "Make an icon set", PAID,
  "Generate a set of style-consistent icons or UI badges by chaining Nano Banana 3 interactions via previous_interaction_id.",
  {
    prompts: z
      .array(z.string().min(1))
      .min(1)
      .max(12)
      .describe("List of icon descriptions (e.g. ['cloud sync icon', 'shield security icon', 'lightning deploy icon'])."),
    styleGuide: z
      .string()
      .optional()
      .describe("Shared visual style applied to the entire set (e.g. 'frosted dark glass 3D icon with cyan accent rim')."),
    outputDir: z
      .string()
      .optional()
      .describe("Directory to save icons. Defaults to assets/icons-<timestamp>."),
    model: z.string().optional().default("nb3"),
    imageSize: z.enum(["512", "1K", "2K"]).optional().default("1K"),
    transparentBackground: z.boolean().optional().default(true),
    hexColors: z.array(z.string()).optional(),
  },
  async (args) => {
    const modelId = resolveModel(args.model);
    const size = normalizeSize(args.imageSize || "1K");
    const outDir = args.outputDir
      ? inWork(args.outputDir)
      : defaultOut(`icons-${Date.now()}`);
    fs.mkdirSync(outDir, { recursive: true });

    // The whole set must be covered before the first icon is made, so it never stops half-way.
    check(args.job, args.prompts.map(() => ({ kind: "image", model: modelId, tier: size, count: 1 })));
    const results = [];
    let prevId = undefined, total = 0;

    for (let i = 0; i < args.prompts.length; i++) {
      const itemPrompt = args.prompts[i];
      const chainedInstruction =
        i === 0
          ? `${args.styleGuide ? `Shared icon set style: ${args.styleGuide}.\n` : ""}Create the first icon in this set: ${itemPrompt}`
          : `Keep the EXACT same visual style, line weight, lighting angle, material finish, and color palette as the previous icon. Now generate the next icon in the set: ${itemPrompt}`;

      const { finalPrompt } = applyIntentToPrompt({
        prompt: chainedInstruction,
        intent: "icon-set",
        hexColors: args.hexColors,
      });

      const warnings = [];
      const { raw, usd } = await runImageInteraction({
        job: args.job, tool: "nano_banana_icon_set", store: true, maxUsd: args.maxCostUsd,
        modelId,
        prompt: finalPrompt,
        previousInteractionId: prevId,
        aspectRatio: "1:1",
        imageSize: size,
        transparentBackground: args.transparentBackground,
        warnings,
      });

      const extracted = extractLastImage(raw);
      if (!extracted) {
        throw new Error(`Icon #${i + 1} ("${itemPrompt}") returned no image data.`);
      }

      total += usd;
      if (extracted.interactionId) prevId = extracted.interactionId;
      const ext = extForMime(extracted.mimeType);
      const filePath = path.join(outDir, `icon-${String(i + 1).padStart(2, "0")}-${slugify(itemPrompt, "item")}${ext}`);
      saveBuffer(filePath, extracted.buffer, modelId);

      results.push({
        index: i + 1,
        prompt: itemPrompt,
        savedPath: filePath,
        interactionId: extracted.interactionId,
      });
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              model: modelId,
              outputDir: outDir,
              count: results.length,
              costUsd: Number(total.toFixed(4)),
              lastInteractionId: prevId,
              icons: results,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool 6: nano_banana_story (interleaved storyboard / visual explainer)
// ---------------------------------------------------------------------------
tool(
  "nano_banana_story", "Make a storyboard", PAID,
  "Generate an interleaved sequence of captioned images (storyboard, tutorial, comic, or visual explainer) from a single prompt.",
  {
    prompt: z.string().min(1).describe("Story/sequence brief (e.g. 'A 4-panel storyboard showing how OAuth PKCE works, with concise captions interleaved between panels')."),
    outputDir: z
      .string()
      .optional()
      .describe("Directory for numbered frames and story.md. Defaults to assets/story-<timestamp>."),
    basename: z.string().optional().default("panel"),
    maxPanels: z.number().int().min(1).max(12).optional().default(6).describe("The most pictures to expect. The money for this many must be approved; only the ones that arrive are charged."),
    model: z.string().optional().default("nb3"),
    aspectRatio: z.string().optional(),
    imageSize: z.enum(["512", "1K", "2K"]).optional(),
  },
  async (args) => {
    const modelId = resolveModel(args.model);
    const outDir = args.outputDir
      ? inWork(args.outputDir)
      : defaultOut(`story-${Date.now()}`);
    fs.mkdirSync(outDir, { recursive: true });

    const { finalPrompt } = applyIntentToPrompt({
      prompt: `${args.prompt}\n\nMake at most ${args.maxPanels} pictures.`,
      intent: "storyboard",
    });

    const warnings = [];
    const { raw, apiUsed, usd, leftUsd } = await runImageInteraction({
      job: args.job, tool: "nano_banana_story", count: args.maxPanels, maxUsd: args.maxCostUsd,
      modelId,
      prompt: finalPrompt,
      aspectRatio: mapRatio(args.aspectRatio),
      imageSize: args.imageSize ? normalizeSize(args.imageSize) : undefined,
      interleaved: true,
      warnings,
    });

    const parts = extractInterleaved(raw);
    const savedFrames = [];
    const mdLines = [`# Visual Story`, ""];
    let frameNum = 0;

    for (const part of parts) {
      if (part.type === "text" && part.text.trim()) {
        mdLines.push(part.text.trim(), "");
      } else if (part.type === "image" && part.data) {
        frameNum += 1;
        const buf = Buffer.from(part.data, "base64");
        const mime = sniffMime(buf) || part.mimeType || "image/png";
        const fileName = `${slugify(args.basename, "panel")}-${String(frameNum).padStart(2, "0")}${extForMime(mime)}`;
        const absPath = path.join(outDir, fileName);
        saveBuffer(absPath, buf, modelId);
        savedFrames.push(absPath);
        mdLines.push(`![Frame ${frameNum}](./${fileName})`, "");
      }
    }

    // Fallback if model returned single output_image instead of interleaved steps
    if (savedFrames.length === 0) {
      const single = extractLastImage(raw);
      if (single) {
        const fileName = `${slugify(args.basename, "panel")}-01${extForMime(single.mimeType)}`;
        const absPath = path.join(outDir, fileName);
        saveBuffer(absPath, single.buffer, modelId);
        savedFrames.push(absPath);
        mdLines.push(`![Frame 1](./${fileName})`, "");
      }
    }

    const storyMdPath = path.join(outDir, "story.md");
    fs.writeFileSync(storyMdPath, mdLines.join("\n"));

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              model: modelId,
              apiUsed,
              outputDir: outDir,
              storyMarkdown: storyMdPath,
              costUsd: usd,
              frameCount: savedFrames.length,
              frames: savedFrames,
              interactionId: raw?.id || null,
              warnings: warnings.length ? warnings : undefined,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool 6b: nano_banana_make_mask (local, free — no API call)
// ---------------------------------------------------------------------------
tool(
  "nano_banana_make_mask", "Make an edit mask", FREE,
  "Create a binary edit mask PNG (white = edit, black = keep) at the exact pixel size of a base image, from one or more rectangles. Free, local. Feed the result to nano_banana_edit as maskImagePath.",
  {
    baseImagePath: z.string().describe("The image the mask will be applied to; its pixel size is copied."),
    regions: z
      .array(z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }))
      .min(1)
      .describe("Editable rectangles, in pixels — or in 0–1 fractions of the image when every value is <= 1 (e.g. {x:0.1,y:0.1,width:0.3,height:0.3})."),
    outputPath: z.string().optional().describe("Defaults to <base>-mask.png next to the base image."),
  },
  async (args) => {
    const base = inWork(args.baseImagePath);
    const dims = imageDimensions(fs.readFileSync(base));
    if (!dims) throw new Error("Could not read base image dimensions (PNG or JPEG required).");
    const png = makeRectMask(dims.width, dims.height, args.regions);
    const out = args.outputPath
      ? inWork(args.outputPath).replace(/\.[a-z]+$/i, "") + ".png"
      : path.join(path.dirname(base), `${path.basename(base, path.extname(base))}-mask.png`);
    saveBuffer(out, png);
    return {
      content: [{ type: "text", text: JSON.stringify({ maskPath: out, width: dims.width, height: dims.height, regions: args.regions.length }, null, 2) }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool 7: nano_banana_upscale (task: "upscale")
// ---------------------------------------------------------------------------
tool(
  "nano_banana_upscale", "Enlarge images", PAID,
  "Upscale 1–14 existing images to 2K, 4K or 8K without changing their content (NB3 task 'upscale'). No prompt: the API rejects text and aspect ratio on upscale. For 8K, start from ~2K inputs.",
  {
    inputImagePaths: z.array(z.string()).min(1).max(14).describe("Images to upscale; one output per input, in order."),
    targetSize: z.enum(["2K", "4K", "8K"]).optional().default("2K"),
    outputDir: z.string().optional().describe("Directory for outputs. Defaults to the source image's folder."),
    model: z.string().optional().default("nb3"),
  },
  async (args) => {
    const modelId = resolveModel(args.model);
    const warnings = [];
    const { raw, apiUsed, usd, leftUsd } = await runImageInteraction({
      job: args.job, tool: "nano_banana_upscale", count: args.inputImagePaths.length, maxUsd: args.maxCostUsd,
      modelId,
      prompt: "",
      imagePaths: args.inputImagePaths,
      imageSize: args.targetSize,
      task: "upscale",
      warnings,
    });
    const images = extractAllImages(raw);
    if (images.length === 0) throw new Error(`Model ${modelId} (${apiUsed}) returned no upscaled images.`);
    if (images.length !== args.inputImagePaths.length) {
      warnings.push(`Sent ${args.inputImagePaths.length} images but received ${images.length}; outputs are matched by order.`);
    }
    const saved = images.map((img, i) => {
      const src = inWork(args.inputImagePaths[Math.min(i, args.inputImagePaths.length - 1)]);
      const dir = args.outputDir ? inWork(args.outputDir) : path.dirname(src);
      const stem = path.basename(src, path.extname(src));
      const out = path.join(dir, `${stem}-${args.targetSize.toLowerCase()}${extForMime(img.mimeType)}`);
      saveBuffer(out, img.buffer, modelId);
      return { savedPath: out, dimensions: imageDimensions(img.buffer), sizeKb: Math.round(img.buffer.length / 1024) };
    });
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          model: modelId, apiUsed, task: "upscale", targetSize: args.targetSize,
          costUsd: usd,
          interactionId: raw?.id || null, outputs: saved,
          tokenUsage: raw?.usage || undefined,
          warnings: warnings.length ? warnings : undefined,
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool 8: nano_banana_svg (task: "svg_layering")
// ---------------------------------------------------------------------------
tool(
  "nano_banana_svg", "Make an editable graphic", PAID,
  "Generate an editable layered SVG (live text, named groups) plus a PNG preview via NB3 task 'svg_layering'. Best for diagrams, posters, and any design whose copy must stay editable. Single turn, no search tools.",
  {
    prompt: z.string().min(1).describe("The design and the EXACT copy in quotes, e.g. 'A launch poster with the title \"Ship Week\" in bold sans-serif…'."),
    outputPath: z.string().optional().describe("Path for the .svg (preview saved alongside). Defaults to assets/<slug>-<time>.svg."),
    aspectRatio: z.string().optional(),
    imageSize: z.enum(["512", "1K", "2K"]).optional().default("1K"),
    thinkingLevel: THINKING,
    model: z.string().optional().default("nb3"),
  },
  async (args) => {
    const modelId = resolveModel(args.model);
    const warnings = [];
    const ratio = mapRatio(args.aspectRatio);
    const { raw, apiUsed, usd, leftUsd } = await runImageInteraction({
      job: args.job, tool: "nano_banana_svg", maxUsd: args.maxCostUsd,
      modelId,
      prompt: args.prompt,
      aspectRatio: ratio,
      imageSize: args.imageSize,
      task: "svg_layering",
      thinkingLevel: args.thinkingLevel || "high",
      warnings,
    });
    const svg = extractSvg(raw);
    const rasters = extractAllImages(raw).filter((i) => i.mimeType !== "image/svg+xml");
    if (!svg && rasters.length === 0) throw new Error(`Model ${modelId} (${apiUsed}) returned neither SVG nor preview.`);
    const svgPath = resolveOutputPath(args.outputPath, args.prompt, "image/svg+xml", warnings);
    let groups;
    if (svg) {
      saveBuffer(svgPath, Buffer.from(svg, "utf8"), modelId);
      groups = [...svg.matchAll(/<g[^>]*\bid="([^"]+)"/g)].map((m) => m[1]).slice(0, 40);
    } else {
      warnings.push("No SVG markup found in the response; only the raster preview was saved.");
    }
    const previewPath = rasters[0]
      ? svgPath.replace(/\.svg$/i, `-preview${extForMime(rasters[0].mimeType)}`)
      : null;
    if (previewPath) saveBuffer(previewPath, rasters[0].buffer);
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          model: modelId, apiUsed, task: "svg_layering",
          svgPath: svg ? svgPath : null, previewPath,
          svgBytes: svg ? Buffer.byteLength(svg) : 0,
          textElements: svg ? (svg.match(/<text\b/g) || []).length : 0,
          groupIds: groups,
          costUsd: usd,
          interactionId: raw?.id || null,
          tokenUsage: raw?.usage || undefined,
          warnings: warnings.length ? warnings : undefined,
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool 9: nano_banana_decompose (prompt-driven layer decomposition)
// ---------------------------------------------------------------------------
tool(
  "nano_banana_decompose", "Split an image into layers", PAID,
  "Split a flat image into 3–6 full-canvas PNG layers (layer 0 = regenerated background, 1..N = transparent foregrounds at original position/scale). Name each layer you want.",
  {
    inputImagePath: z.string().describe("The flat image to decompose."),
    layers: z.array(z.string().min(1)).min(1).max(5).describe("Foreground layers to extract, by name (e.g. ['the sofa', 'the floor lamp', 'the title lettering']). The background layer is added automatically."),
    outputDir: z.string().optional().describe("Directory for layer PNGs. Defaults to assets/layers-<time>."),
    model: z.string().optional().default("nb3"),
    imageSize: z.enum(["1K", "2K"]).optional().default("1K"),
  },
  async (args) => {
    const modelId = resolveModel(args.model);
    const warnings = [];
    const src = inWork(args.inputImagePath);
    const dims = imageDimensions(fs.readFileSync(src));
    const ratio = dims ? mapRatio(`${dims.width}:${dims.height}`) : undefined;
    const prompt =
      `Decompose this image into separate layers: the background, ${args.layers.join(", ")}. ` +
      "Return each as its own full-canvas PNG layer. Keep every foreground layer at its original position and scale; do not re-centre, enlarge or crop.";
    const { raw, apiUsed, usd, leftUsd } = await runImageInteraction({
      job: args.job, tool: "nano_banana_decompose", count: args.layers.length + 1, maxUsd: args.maxCostUsd,
      modelId,
      prompt,
      imagePaths: [src],
      aspectRatio: ratio,
      imageSize: args.imageSize,
      mimeType: "image/png",
      thinkingLevel: "high",
      warnings,
    });
    const images = extractAllImages(raw);
    if (images.length === 0) throw new Error(`Model ${modelId} (${apiUsed}) returned no layers.`);
    const outDir = args.outputDir ? inWork(args.outputDir) : defaultOut(`layers-${Date.now()}`);
    // The model does NOT return layers in the order they were named (verified live:
    // a faint shadow pass arrived before the object). Never label by position —
    // report measurable stats and let the caller identify layers by looking.
    const saved = images.map((img, i) => {
      const out = path.join(outDir, `layer-${i}${extForMime(img.mimeType)}`);
      saveBuffer(out, img.buffer, modelId);
      const alpha = pngAlphaStats(img.buffer);
      let kind = "unknown";
      if (alpha && !alpha.hasAlphaChannel) kind = "opaque (background)";
      else if (alpha?.maxAlpha < 240) kind = "soft pass (shadow / glow / refraction)";
      else if (alpha) kind = "object";
      return { index: i, kind, savedPath: out, alpha };
    });
    warnings.push(
      `Requested layers: background, ${args.layers.join(", ")}. Order is not guaranteed — view each file to match names.`
    );
    if (images.length !== args.layers.length + 1) {
      warnings.push(`Asked for ${args.layers.length + 1} layers, received ${images.length}.`);
    }
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          model: modelId, apiUsed, aspectRatio: ratio, outputDir: outDir, layers: saved,
          costUsd: usd,
          interactionId: raw?.id || null,
          tokenUsage: raw?.usage || undefined,
          warnings: warnings.length ? warnings : undefined,
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// MCP Prompts (First-class reusable intents for MCP clients)
// ---------------------------------------------------------------------------
server.prompt(
  "nb3-architecture-diagram",
  "Turn a system description or codebase into a clean technical whiteboard architecture diagram using Nano Banana 3.",
  {
    system: z.string().describe("System or codebase module to visualize"),
    layers: z.string().optional().describe("Key architectural layers or components to highlight"),
  },
  ({ system, layers }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Use nano_banana_generate with intent="architecture-diagram", aspectRatio="16:9", imageSize="2K" to create a clean technical architecture diagram for: ${system}.${
            layers ? ` Include these layers/components: ${layers}.` : ""
          } Use concise monospace labels, clear directional data-flow arrows, and generous whitespace.`,
        },
      },
    ],
  })
);

server.prompt(
  "nb3-product-hero",
  "Create a studio-lit commercial product hero image with optional brand HEX colors.",
  {
    product: z.string().describe("Product subject and materials"),
    brandHex: z.string().optional().describe("Comma-separated brand HEX colors"),
  },
  ({ product, brandHex }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Use nano_banana_generate with intent="product-hero", aspectRatio="4:5", imageSize="2K"${
            brandHex ? `, hexColors=${JSON.stringify(brandHex.split(",").map((s) => s.trim()))}` : ""
          } to create a commercial studio hero shot of: ${product}. Leave clean negative space for headline copy.`,
        },
      },
    ],
  })
);

server.prompt(
  "nb3-brand-asset",
  "Generate a transparent RGBA cutout asset (sticker, icon, mascot, or UI badge) using Nano Banana 3.",
  {
    subject: z.string().describe("Icon, mascot, badge, or sticker subject"),
    style: z.string().optional().describe("Visual finish (e.g. isometric 3D clay, frosted glass, flat vector)"),
  },
  ({ subject, style }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Use nano_banana_generate with intent="transparent-cutout", transparentBackground=true, aspectRatio="1:1", imageSize="2K" to generate: ${subject}${
            style ? ` in a ${style} style` : ""
          }. Describe only the subject — never mention a background, checkerboard, or "transparent" in the prompt; the parameter handles it. Check the returned alpha stats.`,
        },
      },
    ],
  })
);

addStudioTools(tool, server);

const transport = new StdioServerTransport();
await server.connect(transport);
