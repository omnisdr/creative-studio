// The model behind each job. One place to change when Google renames one. An environment variable overrides each.
const env = process.env;
export const IMAGE_MODELS = {
  nb3: env.NANO_BANANA_MODEL_NB3 || env.NANO_BANANA_MODEL || "gemini-nano-banana-3",
  pro: env.NANO_BANANA_MODEL_PRO || "gemini-3-pro-image",
  flash: env.NANO_BANANA_MODEL_FLASH || "gemini-3.1-flash-image",
  lite: env.NANO_BANANA_MODEL_LITE || "gemini-3.1-flash-lite-image",
  nb2: env.NANO_BANANA_MODEL_NB2 || "gemini-nano-banana-2.1",
  nano: env.NANO_BANANA_MODEL_NANO || "gemini-2.5-flash-image",
};
export const VOICE_MODEL = env.CREATIVE_STUDIO_VOICE_MODEL || "gemini-3.8-flash-tts";
export const MUSIC_MODELS = { clip: "lyria-3-clip-preview", song: env.CREATIVE_STUDIO_MUSIC_MODEL || "lyria-4" };
export const VIDEO_MODEL = env.CREATIVE_STUDIO_VIDEO_MODEL || "gemini-omni-1.2-flash";
export const TRANSCRIBE_MODELS = { gemini: "gemini-transcribe-1", groq: "whisper-large-v3-turbo", openai: "whisper-1", elevenlabs: "scribe_v3" };
export const imageModel = (tierOrId) => (tierOrId ? IMAGE_MODELS[tierOrId] || tierOrId : IMAGE_MODELS.nb3);
export const musicModel = (nameOrId) => (nameOrId ? MUSIC_MODELS[nameOrId] || nameOrId : MUSIC_MODELS.clip);

/** Spoken length of a script. About 15 characters, or two and a half words, a second. */
export const speechSeconds = (text) => Math.max(1, Math.ceil(String(text).replace(/\[[^\]]*\]/g, "").trim().length / 15));
