// Curated Nano Banana 3 production intents synthesized from:
// - nexu-io/awesome-nano-banana-3-prompts (10 native NB3 capabilities)
// - gemini-cli-extensions/nanobanana (icon, pattern, diagram, restore, story)
// - ArcadeAI/blueprint-mcp (technical architecture learning cards & diagrams)
// - shinpr/mcp-image & feiskyer/codex-settings (production brief framing)

export const INTENTS = {
  "product-hero": {
    name: "product-hero",
    description: "Studio or lifestyle commercial product photography with clean lighting and negative space.",
    defaultRatio: "4:5",
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "Commercial studio product photography. Crisp macro material fidelity, controlled softbox lighting with clean rim highlights, physically grounded shadows, zero clutter, razor-sharp focus.",
  },
  "architecture-diagram": {
    name: "architecture-diagram",
    description: "Technical architecture, system flow, or codebase learning-card diagram with crisp legible typography.",
    defaultRatio: "16:9",
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "Clean technical whiteboard system architecture diagram. Distinct layered boxes, directional arrows with concise labels, muted modern palette (slate, blue, teal, amber), crisp geometric sans-serif headings and monospace code identifiers, balanced whitespace, printable clarity. Render every quoted label exactly as written, and include no other text.",
    defaultThinking: "high",
  },
  "transparent-cutout": {
    name: "transparent-cutout",
    description: "Isolated sticker, mascot, game prop, or UI badge with native RGBA alpha transparency.",
    defaultRatio: "1:1",
    defaultSize: "2K",
    transparentBackground: true,
    prefix:
      // Describe ONLY the subject: transparency comes from the background parameter.
      // Background words ("transparent/white/checkerboard background") cause edge fringes
      // or painted checkerboards.
      "A single isolated subject, centered with even margins and generous breathing room. Razor-clean silhouette edges, production-ready cutout asset.",
  },
  "precision-mask": {
    name: "precision-mask",
    description: "Pixel-locked regional edit inside a binary mask while preserving 100% of surrounding pixels.",
    defaultRatio: undefined,
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "Apply precision mask editing strictly inside the masked region. Match perspective, grain, and specular lighting seamlessly while hard-locking 100% of unmasked pixels with zero drift.",
  },
  "brand-poster": {
    name: "brand-poster",
    description: "High-impact poster, hero banner, or campaign key visual with strict typography and brand color lock.",
    defaultRatio: "4:5",
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "Editorial brand campaign poster with strong visual hierarchy, clean grid alignment, legible display typography, deliberate negative space, and print-ready finish.",
    defaultThinking: "high",
  },
  "ui-asset": {
    name: "ui-asset",
    description: "SaaS hero graphic, isometric feature visual, or glassmorphic 3D web illustration.",
    defaultRatio: "16:9",
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "Modern SaaS web hero visual. Crisp anti-aliased geometry, subtle depth and tactile shading, balanced composition with clean margin space for UI overlay.",
  },
  "icon-set": {
    name: "icon-set",
    description: "Style-consistent app icon, favicon, or UI icon asset.",
    defaultRatio: "1:1",
    defaultSize: "1K",
    transparentBackground: true,
    prefix:
      "Minimalist modern app icon design, centered bold silhouette legible even at 32px, consistent stroke weight and lighting angle, clean edges.",
  },
  "seamless-pattern": {
    name: "seamless-pattern",
    description: "Edge-to-edge tileable seamless background texture or geometric pattern.",
    defaultRatio: "1:1",
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "True edge-to-edge seamless repeating tileable pattern. Even lighting with zero vignette, balanced motif density, continuous wrap across all four borders.",
  },
  "photo-restore": {
    name: "photo-restore",
    description: "Restore old, scratched, faded, or blurry photographs while preserving subject identity.",
    defaultRatio: undefined,
    defaultSize: "2K",
    transparentBackground: false,
    prefix:
      "Faithful photographic restoration. Repair scratches, creases, dust, and color cast while strictly preserving the original facial identity, clothing details, and authentic period film character without plastic oversmoothing.",
  },
  "dense-perception": {
    name: "dense-perception",
    description: "From an input image, produce a perception map: metric depth, surface normals, or instance segmentation (prompt-steered; use with nano_banana_edit, PNG at 2K).",
    defaultRatio: undefined,
    defaultSize: "2K",
    transparentBackground: false,
    defaultThinking: "high",
    prefix:
      "Produce a dense perception map of the attached image at the exact same framing and pixel alignment. Do not restyle, recompose or add anything.",
  },
  storyboard: {
    name: "storyboard",
    description: "Interleaved sequential frames with consistent character/world continuity for explainers or comics.",
    defaultRatio: "16:9",
    defaultSize: "1K",
    transparentBackground: false,
    prefix:
      "Consistent visual storyboard sequence. Maintain identical character design, wardrobe, color palette, and lighting language across every panel.",
  },
};

export function applyIntentToPrompt({
  prompt,
  intent,
  hexColors,
  fontFamily,
  preserve,
  noText,
}) {
  const parts = [];
  const preset = intent ? INTENTS[intent] : null;
  if (preset?.prefix) parts.push(preset.prefix);
  parts.push(prompt.trim());

  if (Array.isArray(hexColors) && hexColors.length > 0) {
    parts.push(`Strict brand HEX color palette lock: ${hexColors.join(", ")}.`);
  }
  if (fontFamily) {
    parts.push(`Render all visible typography in the style of "${fontFamily}".`);
  }
  if (preserve) {
    parts.push(`Strictly preserve unchanged: ${preserve}.`);
  }
  if (noText) {
    parts.push("The image is purely visual: free of any lettering, numbers, logos, or watermarks.");
  }

  return {
    finalPrompt: parts.join("\n\n"),
    preset,
  };
}
