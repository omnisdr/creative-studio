# Creative Studio

**Photos, ads, videos and web pages for your business, made by talking to your AI assistant.** Say what you want. It asks a few
short questions, shows you something to choose from, tells you the price before anything costs money, and checks its own work before
handing it over.

[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Verify](https://github.com/omnisdr/creative-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/omnisdr/creative-studio/actions/workflows/ci.yml)

<img src="docs/media/ads-every-size.webp" alt="One paper crane turned into four finished ads: square, portrait, story and wide banner. The words never cover the crane." width="100%">

*One cut-out picture, four finished ads, no cost for the extra sizes. Fold House is an invented business.*

## Start in two minutes

In [Claude Code](https://code.claude.com/docs), type these two lines, one at a time:

```text
/plugin marketplace add omnisdr/creative-studio
/plugin install creative-studio@creative-studio
```

Then say what you need, in your own words:

- "Make me a brand kit from my website"
- "Turn these phone photos into studio shots"
- "Make ads for my spring sale in every size"
- "Take the ums and pauses out of this video"
- "Build a page for my new class"

You don't need a key to begin. Brand kits, web pages, drawings, sound effects and ads from your own photos work straight away and cost
nothing. When you want **new** pictures, voice, music or AI video, it walks you through getting a Google key.

Using something else? See [Other apps](#other-apps).

**What you need**

- An app that runs assistants, such as Claude Code, with whatever plan it needs. Your chats use that plan.
- [Node.js](https://nodejs.org) 22 or newer.
- For ads and page checks: Google Chrome. For video: ffmpeg.

Say "check my setup" and it looks for you, then offers to add what's missing.

## What it makes

| You say | You get |
|---|---|
| **My brand** | Colours, fonts and tone of voice in one page, read off your website if you have one. Everything after it matches |
| **Product photos** | Studio shots, new angles and settings from pictures on your phone. The product stays yours: same shape, label and colour |
| **Ads and posts** | One idea in every size, with real text in your fonts, clear of the buttons that Instagram and TikTok put on top |
| **A cleaner video** | Ums, false starts and long pauses gone, at the loudness social feeds expect |
| **A promo** | Voice-over, music that lands on the cuts, your pictures in motion |
| **AI video** | Short clips or a small film, made by Google. Higgsfield, fal and others plug in if you have an account |
| **A web page** | A page for your business, a scrolling story, or a better version of the one you have |

<table><tr>
<td width="25%"><img src="docs/media/showcase-generate.webp" alt="A clear glass banana on a dark background" width="100%"><br><sub>Make a picture</sub></td>
<td width="25%"><img src="docs/media/showcase-mask.webp" alt="The same glass banana, with a glowing moon added beside it" width="100%"><br><sub>Add a moon, leave the rest alone</sub></td>
<td width="25%"><img src="docs/media/showcase-cutout.webp" alt="A red paper crane with a transparent background" width="100%"><br><sub>Cut something out cleanly</sub></td>
<td width="25%"><img src="docs/media/showcase-depth.webp" alt="A colour map of how near each part of the banana is" width="100%"><br><sub>Find its depth, for a 3D effect</sub></td>
</tr></table>

Each piece feeds the next. The photos you approve go into the page, the ads and the film, so you pay for a picture once.

## How it works with you

**You choose from pictures, not descriptions.** For anything people will look at, you see two or three sketches first. Pick one, change its
words right there, or point at what's wrong.

<img src="docs/media/choose.webp" alt="A page asking which opening feels most like Fold House, with three different web page sketches side by side and a button under each." width="100%">

**You see the price first.** Nothing is spent until you say yes. You can say yes once, up to an amount for the whole job, or to a monthly budget. The tools
refuse to start anything that could go past it, and you get a receipt.

```text
What         How many   Each  Expected  At most
images (2K)         6  $0.06     $0.37    $0.98  up to 2 tries
Total                            $0.37    $0.98

Nothing has been spent.
```

"Expected" comes from what real pictures cost us. "At most" is if every picture needs a second try and a lot of thinking, which Google charges for and
doesn't let anyone cap. If one ever went past what was set aside, it would show on your receipt and count against what is left.

**It keeps you out of trouble.** Before an ad is called ready, it checks that every claim has something behind it, that the offer reads the way you
gave it, and that AI-made people and voices are disclosed where US states ask for it. It won't invent reviews or results. This is a careful
checklist, not legal advice.

**It looks at its own work.** Pages are opened at computer and phone size and checked as people see them. Films are watched by a second assistant that
wasn't told what they are meant to show. If something couldn't be checked, it says so.

**It learns how you like things.** Corrections you make can become rules for next time, if you say yes to them.

## What it costs

Creative Studio is free. Your assistant app has its own plan. For new pictures, sound and video you pay Google directly:

| | About |
|---|---|
| A picture | $0.04 small, $0.06 standard, $0.12 large |
| A diagram, or a picture split into layers | $0.10 to $0.20 |
| 30 seconds of music | $0.04 |
| A 40-second voice-over | 1 to 2 cents |
| 8 seconds of AI video | $0.19 for a draft, $0.56 finished |
| Turning a recording into text | Under half a cent a minute |
| Extra ad sizes, layouts, cutting video, web pages, checks | Free. Finding the ums needs the recording turned into text first (above) |

Prices were checked on 25 December 2026, and pictures, voice, music and video against real bills a day later. The tool warns you when its price list gets old.

## Your key and your files

- Your key goes in the app's settings. Creative Studio never asks for it in the chat and never prints it.
- Your work stays on your computer, in a `creative` folder in your project.
- What you ask to be made is sent to the service that makes it, and nowhere else. There is no tracking.
- Pictures carry a hidden tag saying AI was used, because some shops and platforms require it. Nothing is ever printed on the picture.

## For agencies: the Pitch Studio add-on

For people who sell websites to local businesses. It builds a working demo for a real prospect: their site with online booking, a receptionist they
can call and talk to, and the owner's own view behind it. Then it writes the ads and talking points to go with it.

```text
/plugin install pitch-studio@creative-studio
```

In Claude Code it is a separate plugin, so nobody else sees it. From a clone, add `--with-pitch` to the installer. Start at [skills/pitch-studio](skills/pitch-studio/SKILL.md).

---

# For developers

Skills, one image and media server, and a set of small Node scripts. No Python and no build step, and the plugin has nothing to `npm install`. Needs Node.js 22 or newer.
ffmpeg is needed for video, and Chrome for ad rendering and page checks. `node skills/creative-studio/scripts/doctor.mjs` tells you what's ready.

```mermaid
flowchart LR
  you([You]) --> agent[Your assistant + SKILL.md]
  agent --> free[Free scripts: layout, video, checks]
  agent --> gate{Estimate and approval}
  gate --> server[Image server and paid scripts]
  server --> google[Google]
  server -.-> other[Higgsfield, fal, your own]
  free --> job[(creative/job)]
  server --> job
  server --> ledger[(One spending record)]
```

## Other apps

| App | Install |
|---|---|
| **Claude Code** | The two lines at the top. On the web, see [setup](skills/creative-studio/workflows/00-setup.md) for where the key goes |
| **Gemini CLI** | `gemini extensions install https://github.com/omnisdr/creative-studio` |
| **Google Antigravity** | `agy plugin install https://github.com/omnisdr/creative-studio` |
| **Cursor, VS Code, Codex, OpenCode, Windsurf** | `npx skills add omnisdr/creative-studio --skill creative-studio nano-banana-3 nano-banana-diagrams`, then add the server below |
| **Any mix, from a clone** | `node scripts/install.mjs --agent all --scope global --with-mcp` |
| **A browser only** (Claude.ai, Google AI Studio) | Paste [this prompt](docs/AI-STUDIO-SYSTEM-PROMPT.md) into the project or system instructions |

The server on its own, for any app that speaks MCP. Copy the shape from [`.mcp.json.example`](.mcp.json.example):

```json
{ "mcpServers": { "nano-banana": { "command": "node", "args": ["/absolute/path/skills/creative-studio/mcp/server.mjs"] } } }
```

Give it `GEMINI_API_KEY` in its environment, or put the line in `~/.creative-studio/keys.env`.

## The 18 tools

| Tools | For |
|---|---|
| `nano_banana_generate` · `_edit` · `_icon_set` · `_story` | New pictures (up to 14 references), edits that keep the rest, matching sets |
| `nano_banana_make_mask` · `_decompose` · `_upscale` · `_svg` | Change one exact area, split into layers, up to 8K, posters with live text |
| `nano_banana_status` · `_list_intents` | Key, models, presets |
| `studio_voice` · `studio_music` · `studio_transcribe` | Voice-over, instrumental music, word-timed transcripts |
| `studio_video` · `studio_video_collect` | AI video, and picking up a clip that was still being made |
| `studio_estimate` · `studio_approve_spend` · `studio_spending` | Price it, ask the person, see what was spent |

A paid tool with no approval behind it returns the price and stops. Approvals, budgets and receipts live in one append-only record that the server and the scripts share, so two of
them running at once can't both spend the last dollar. In Claude Code, a hook also makes the app itself ask you before an approval is recorded.

## The workflows

Each has the same five parts: Intake, Decide, Steps, Verify, Outputs. The router is [`SKILL.md`](skills/creative-studio/SKILL.md).

| | |
|---|---|
| [00 Setup](skills/creative-studio/workflows/00-setup.md) | [05 Ads](skills/creative-studio/workflows/05-ad-creatives.md) |
| [01 Brand kit](skills/creative-studio/workflows/01-brand-kit.md) | [06 Video clean-up](skills/creative-studio/workflows/06-video-edit.md) |
| [02 Product photos](skills/creative-studio/workflows/02-product-shots.md) | [07 Promo video](skills/creative-studio/workflows/07-promo-video.md) |
| [03 Layers](skills/creative-studio/workflows/03-layers.md) | [08 Web pages and apps](skills/creative-studio/workflows/08-web-ui.md) |
| [04 Scroll site](skills/creative-studio/workflows/04-scroll-site.md) | [09 AI video](skills/creative-studio/workflows/09-ai-video.md) |

## Problems it already ran into

These came from real jobs. Each has a fix in the code and a test.

| What went wrong | What happens now |
|---|---|
| Text over the product in wide ads, or a banner that cropped it out | A cut-out gets its own space in every shape. Photos are tried four ways and the clearest wins |
| Cream text on a bright photo at 3.5:1 contrast | Contrast is measured on the real pixels behind the words, and the colours swap if needed |
| Gemini speech ended with a burst of static | The file's hidden data block was being played as sound. It is taken off first |
| Seventeen clicks in one 40-second voice-over | Cuts are made inside silence, with 12 ms crossfades |
| Two tools each thought they had the last $0.50 | Money is reserved before a call and settled after it |
| A page that passed code checks but had text cut off on phones | Pages are drawn at both sizes and measured |

## Check it yourself, free

```bash
node skills/creative-studio/tests/validate-skill.mjs            # everything, no key, nothing spent
node skills/creative-studio/tests/validate-skill.mjs --render   # also draws real ads, pages and films
(cd nano-banana-mcp && npm ci && npm test)                      # the server
(cd studio-editor && npm ci && npm test)                        # the video editor
```

## What's in the repository

```text
skills/creative-studio/        the router, ten workflows, scripts, templates, tests, and the packed server (mcp/server.mjs)
skills/nano-banana-3/          using the picture tools directly
skills/nano-banana-diagrams/   diagrams of real code
skills/pitch-studio/           the agency add-on
nano-banana-mcp/               source of the server; `npm run build` packs it
studio-editor/                 a local video editor you and the assistant share
hooks/                         the spending guard for Claude Code
docs/                          browser prompt, team setup, releasing
```

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [What changed](CHANGELOG.md) · [Moving from version 2](CHANGELOG.md#moving-from-version-2)

## Thanks

Included, with their licences: [scroll-craft](https://github.com/nateherkai/scroll-craft) and [herk-edit-kit](https://github.com/nateherkai/herk-edit-kit) (both MIT). The editor
runs on [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0).

Learned from: [Hallmark](https://github.com/Nutlope/hallmark), [Impeccable](https://github.com/pbakaus/impeccable), [taste-skill](https://github.com/Leonxlnx/taste-skill),
[marketingskills](https://github.com/coreyhaines31/marketingskills), [caveman](https://github.com/JuliusBrussee/caveman), [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill),
[visual-skills](https://github.com/smixs/visual-skills), [petrkindlmann/nano-banana-mcp](https://github.com/petrkindlmann/nano-banana-mcp),
[nanobanana for Gemini CLI](https://github.com/gemini-cli-extensions/nanobanana), [blueprint-mcp](https://github.com/ArcadeAI/blueprint-mcp) and
[awesome-nano-banana-3-prompts](https://github.com/nexu-io/awesome-nano-banana-3-prompts). Full list: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE). Use it, change it, ship it. Not affiliated with Google or Anthropic.
