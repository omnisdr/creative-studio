# 00 · Setup

Get someone from nothing to their first result. Most people need one thing at most: a Google key. Nobody needs a key for brand
kits, pages, drawings, or ads made from their own photos, so never hold those up for setup.

## Intake

Run `node <skill>/scripts/doctor.mjs` first and ask only about what this job is missing.

**Only if they want new pictures, voice, music or AI video, and there is no key** · header `Google key`
> "To make new pictures I use Google's image maker. You pay Google directly, usually a few cents a picture. Shall we set that up?"
> - **Yes, walk me through it (Recommended)**: "About three minutes"
> - **I already have a key**: "I'll show you where to put it"
> - **Not now**: "I'll work with your own photos, for nothing"

**Only for captioned shorts or motion graphics (workflow 06 or 07)** · header `Video kit`
> "Cutting a recording works already; finding the ums needs it turned into text first, under half a cent a minute. Captions and motion graphics need a bigger kit, about 1.2 GB. Install it?"
> - **Not now (Recommended)**: "Just clean cuts"
> - **Install it**: "I'll do it and check it works"

## Decide

- **Never take a key in the chat.** If they paste one anyway, don't use it or repeat it. Tell them to delete it at Google and make a new one, because it is now in the conversation.
- Where the key goes depends on how they run this:

| They use | The key goes |
|---|---|
| Claude Code or Claude desktop, installed as a plugin | The plugin's settings: `/plugin` → Creative Studio → configure. It is stored safely by the app |
| Claude Code on the web | The environment's settings, as a network secret for `generativelanguage.googleapis.com`, header name `x-goog-api-key`. Also set a plain variable `GEMINI_API_KEY` to `added-by-network`, so the tools know there is one |
| Anything else | One line, `GEMINI_API_KEY=…`, in `~/.creative-studio/keys.env`. Create the empty file for them and open it; they paste and save |

- A `.env` in the project still works for keys, and only keys: a spending limit there is ignored, because a project can
  come from someone else. Prefer the places above.

## Steps

1. **Get a key.** aistudio.google.com/apikey → **Create API key** → copy. New pictures need **billing** turned on for that project (Google shows a
   "Set up billing" link beside the key). A Gemini app subscription doesn't cover this.
2. **Put it in its place** (table above). Restart the app, or reconnect the image server with `/mcp`.
3. **Test it, free:** `node <skill>/scripts/doctor.mjs --test-key`. It says in one sentence whether Google accepts it.
4. **Offer a spending limit.** "Want me to work up to an amount without asking, say $5 a month? You can change it whenever." Yes →
   `node <skill>/scripts/spend.mjs budget --month 5 --words "<what they said>"`. No → you'll ask each time.
5. **Pages and ad sizes** need Chrome and a small helper: `node <skill>/scripts/doctor.mjs --install browser`. Free, a few megabytes, in its own folder.
6. **Video** needs ffmpeg. Give the one line doctor prints for their computer.
7. **Another video service** (Kling, Seedance and others through Higgsfield or fal): only if they ask. Same places, `HF_KEY` as `id:secret`, or `FAL_KEY`.

### Without the plugin

The image server is one file with nothing to install: `node <skill>/mcp/server.mjs`. In Claude Code:
`claude mcp add --scope user nano-banana -- node <absolute path to skill>/mcp/server.mjs`. Other apps: the same command and argument in their MCP
settings, or the repository's installer with `--with-mcp`.

### The full video kit

`git clone https://github.com/nateherkai/herk-edit-kit <dir>`, then `cd <dir> && npm ci && npm run setup`, then set `HERK_EDIT_KIT=<dir>`. It needs about 2 GB free, or
1.2 GB after deleting its demo media (`video-projects/`, `examples/showcase/`). Clone all of it: a partial copy fails its own checks.
Check it with `npm test`. `HYPERFRAMES_BROWSER_PATH=<Chrome>` saves another browser download.

## Verify

- [ ] `doctor.mjs` lists what this job needs under "Ready now"
- [ ] `--test-key` says the key works
- [ ] No key appears in the chat, in a project file, or in `git status`

## Outputs

A working key in the right place, a spending limit if they wanted one, and straight on to the job they came for.

## When something is off

| What they see | What it is |
|---|---|
| The image tools aren't there | Restart the app. Still missing: `/mcp` shows whether `nano-banana` started |
| "No Google Gemini key yet" | It isn't where the tools look. Run doctor: it says where it looked |
| "Google says this key isn't valid" | Part of it is missing, or it was deleted. Copy it again |
| Refused, or "limit: 0" on the first picture | No billing on the key's project |
| "Nothing covers this yet" | No approval. Show the estimate and ask |
| Model not found | Their account doesn't have the newest model. Pass `model: "pro"` or `"flash"`; the price differs, so estimate again |
