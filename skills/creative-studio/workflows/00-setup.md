# 00 · Setup

Get someone from nothing to their first result. Most people need one thing at most: a Google key. Nobody needs a key for brand
kits, pages, drawings, or ads made from their own photos, so never hold those up for setup.

## Intake

Run `node <skill>/scripts/doctor.mjs` first and ask only about what this job is missing. If `node` isn't found, go to [No Node.js yet](#no-nodejs-yet).

**Only when this job needs a tool that isn't there** · header `Install`
> "To <cut your video> I need <ffmpeg, a free video tool>. It's free and comes from its official source. Shall I install it?"
> - **Yes, install it (Recommended)**: "I'll do it and check it works"
> - **Show me the command**: "You paste one line yourself"
> - **Not now**: "I'll do the parts that work without it"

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
5. **Pages and ad sizes** need Chrome and a small helper. **Video** needs ffmpeg. See [Missing tools](#missing-tools).
6. **Check again** after any install: run doctor once more and go straight on with the job.
7. **Another video service** (Kling, Seedance and others through Higgsfield or fal): only if they ask. Same places, `HF_KEY` as `id:secret`, or `FAL_KEY`.

### Missing tools

1. **See the plan, which installs nothing:** `node <skill>/scripts/doctor.mjs --install all`. Or name only what this job needs: `--install ffmpeg`, `--install chrome,browser`.
2. **Ask once,** for everything this job needs: what it is, what it's for, that it's free. Use the app's question card if it has one, otherwise ask in the chat
   and wait. "Yes", "go ahead" or "do it" is a yes; silence isn't. If the app then shows its own prompt for the command, tell them it's the same install.
3. **Install:** the same command with `--yes`. Allow ten minutes, because downloads can be big. Windows may ask "Do you want to allow this app to make changes?": they click Yes.
   It looks again afterwards and says "installed and found" only when that's true.
4. **When doctor says they do it themselves,** the command may ask for the computer's password. Never ask for that password. Show the exact command from the plan in its own
   code block and say where it goes: Mac: Cmd+Space, type Terminal, press Enter. Windows: Start, type PowerShell, press Enter. Linux: the Terminal app. Then
   "paste it, press Enter, and tell me when it's done". The password doesn't show while they type.
5. **Didn't work?** Offer the download page doctor names. After ffmpeg on Windows, restart the app once.

### No Node.js yet

The scripts and the image server need [Node.js](https://nodejs.org/en/download) 22 or newer, and doctor can't run without it. Check with `node --version`. Missing or older: ask
with the `Install` card above, then:

| Computer | Command |
|---|---|
| Windows | `winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements` |
| Mac with Homebrew (`brew --version` answers) | `brew install node` |
| Mac without it, or if a command fails | The installer from nodejs.org/en/download: big green button, open the file, click through |
| Ubuntu or Debian (they paste it: it asks for the password) | `curl -fsSL https://deb.nodesource.com/setup_lts.x \| sudo -E bash - && sudo apt-get install -y nodejs` |

Then they **close and reopen the app**, so it finds Node, and say "check my setup". Can't install anything here? [standalone-mode](../references/standalone-mode.md) still works.

### Without the plugin

The image server is one file with nothing to install: `node <skill>/mcp/server.mjs`. In Claude Code:
`claude mcp add --scope user nano-banana -- node <absolute path to skill>/mcp/server.mjs`. Other apps: the same command and argument in their MCP
settings, or the repository's installer with `--with-mcp`.

### The full video kit

`git clone https://github.com/nateherkai/herk-edit-kit <dir>`, then `cd <dir> && npm ci && npm run setup`, then set `HERK_EDIT_KIT=<dir>`. It needs about 2 GB free, or
1.2 GB after deleting its demo media (`video-projects/`, `examples/showcase/`). Clone all of it: a partial copy fails its own checks.
Check it with `npm test`. `HYPERFRAMES_BROWSER_PATH=<Chrome>` saves another browser download.

## Verify

- [ ] `doctor.mjs`, run again after any install, lists what this job needs under "Ready now"
- [ ] Nothing was installed without a yes, and nobody typed a computer password into the chat
- [ ] `--test-key` says the key works
- [ ] No key appears in the chat, in a project file, or in `git status`

## Outputs

A working key in the right place, a spending limit if they wanted one, and straight on to the job they came for.

## When something is off

| What they see | What it is |
|---|---|
| The image tools aren't there | Check `node --version` first: no Node, no server. Then restart the app. Still missing: `/mcp` shows whether `nano-banana` started |
| "No Google Gemini key yet" | It isn't where the tools look. Run doctor: it says where it looked |
| "Google says this key isn't valid" | Part of it is missing, or it was deleted. Copy it again |
| Refused, or "limit: 0" on the first picture | No billing on the key's project |
| "Nothing covers this yet" | No approval. Show the estimate and ask |
| Model not found | Their account doesn't have the newest model. Pass `model: "pro"` or `"flash"`; the price differs, so estimate again |
