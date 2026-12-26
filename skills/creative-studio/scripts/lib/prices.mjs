// What each paid model costs, in US dollars. Every row names its source and the day it was checked.
// A model with no row is never guessed: it runs only if the user puts a cap on it by name.
// Add or override rows in ~/.creative-studio/prices.json, as { "rows": [ … ] } with the same fields.
//
// Google's picture models think before they draw, bill for it, and offer no way to cap it. `thinking` is [usual, most] tokens for
// one call, from real calls on 26 December 2026: plain pictures and edits used 212 to about 1,300, and "deep" ones (diagrams, layer
// splits, editable drawings) 4,889 to about 8,700. "Most" leaves roughly double the largest seen.
export default {
  staleAfterDays: 90,
  thinking: { usual: [1200, 4000], deep: [6500, 16000], none: [0, 0] },
  promptTokens: 1000,
  tokensPerInputImage: 1120,
  rows: [
    { model: "gemini-nano-banana-3", kind: "image", unit: "image", label: "Nano Banana 3", usd: { "1K": 0.0336, "2K": 0.0504, "4K": 0.113, "8K": 0.3402 }, tokensPerMillion: { input: 1.5, text: 7.5, image: 30 }, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-nano-banana-2.1", kind: "image", unit: "image", label: "Nano Banana 2.1", usd: { "1K": 0.0336, "2K": 0.0504, "4K": 0.113 }, tokensPerMillion: { input: 1.5, text: 7.5, image: 30 }, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3.1-flash-image", kind: "image", unit: "image", label: "Nano Banana 2 (3.1 Flash Image)", usd: { "512": 0.045, "1K": 0.067, "2K": 0.101, "4K": 0.151 }, tokensPerMillion: { input: 0.5, text: 3, image: 60 }, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3.1-flash-lite-image", kind: "image", unit: "image", label: "3.1 Flash Lite Image", usd: { "1K": 0.0336 }, tokensPerMillion: { input: 0.25, text: 1.5, image: 30 }, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3-pro-image", kind: "image", unit: "image", label: "Nano Banana Pro", usd: { "1K": 0.134, "2K": 0.134, "4K": 0.24 }, tokensPerMillion: { input: 2, text: 12, image: 120 }, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-2.5-flash-image", kind: "image", unit: "image", label: "Nano Banana (2.5 Flash Image)", usd: { "1K": 0.039 }, overhead: 0.002, retires: "2027-03-15", source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3.8-flash-tts", kind: "voice", unit: "second", label: "Gemini voice", usd: 0.000225, perThousandChars: 0.000125, validFrom: "2026-01-01", spread: 1.5, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3.8-flash-tts", kind: "voice", unit: "second", label: "Gemini voice", usd: 0.00045, perThousandChars: 0.00025, validFrom: "2027-01-01", spread: 1.5, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "lyria-4", kind: "music", unit: "song", label: "Lyria 4", usd: 0.1, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "lyria-3.5", kind: "music", unit: "song", label: "Lyria 3.5", usd: 0.08, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "lyria-3-pro-preview", kind: "music", unit: "song", label: "Lyria 3 Pro", usd: 0.08, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "lyria-3-clip-preview", kind: "music", unit: "song", label: "Lyria 3 clip (30 s)", usd: 0.04, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-transcribe-1", kind: "transcribe", unit: "minute", label: "Gemini transcription", usd: 0.0032, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-omni-1.2-flash", kind: "video", unit: "second", label: "Gemini Omni video", usd: { "360p": 0.023, "720p": 0.0696, "1080p": 0.104, "4k": 0.209 }, perInputImage: 0.002, overhead: 0.003, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3.8-flash-lite-tts", kind: "voice", unit: "second", label: "Gemini voice (lite)", usd: 0.00015, perThousandChars: 0.000125, validFrom: "2026-01-01", spread: 1.5, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "gemini-3.8-flash-lite-tts", kind: "voice", unit: "second", label: "Gemini voice (lite)", usd: 0.0003, perThousandChars: 0.00025, validFrom: "2027-01-01", spread: 1.5, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-25" },
    { model: "whisper-large-v3-turbo", kind: "transcribe", unit: "minute", label: "Groq Whisper", usd: 0.000667, minUnits: 0.1667, source: "https://console.groq.com/docs/speech-to-text", checked: "2026-12-25" },
    { model: "whisper-1", kind: "transcribe", unit: "minute", label: "OpenAI Whisper", usd: 0.006, retires: "2027-02-26", source: "https://developers.openai.com/api/docs/pricing", checked: "2026-12-25" },
    { model: "scribe_v3", kind: "transcribe", unit: "minute", label: "ElevenLabs Scribe", usd: 0.003334, source: "https://elevenlabs.io/pricing/api", checked: "2026-12-25" },
  ],
};
