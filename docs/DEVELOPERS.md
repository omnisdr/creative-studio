# For developers

Creative Studio is a set of agent skills, one image and media server, and small Node scripts. No Python, no build step, and nothing to `npm install` for the
plugin. It needs Node.js 22 or newer. ffmpeg is needed for video, and Chrome for ad rendering and page checks. `node skills/creative-studio/scripts/doctor.mjs` tells you what's ready.

[How it fits together](#how-it-fits-together) · [The server on its own](#the-server-on-its-own) · [The 18 tools](#the-18-tools) · [The workflows](#the-workflows) · [Problems it already ran into](#problems-it-already-ran-into) · [What's in the repository](#whats-in-the-repository)

## How it fits together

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

## The server on its own

It works in any app that speaks MCP. Copy the shape from [`.mcp.json.example`](../.mcp.json.example):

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

Each has the same five parts: Intake, Decide, Steps, Verify, Outputs. The router is [`SKILL.md`](../skills/creative-studio/SKILL.md).

| | |
|---|---|
| [00 Setup](../skills/creative-studio/workflows/00-setup.md) | [05 Ads](../skills/creative-studio/workflows/05-ad-creatives.md) |
| [01 Brand kit](../skills/creative-studio/workflows/01-brand-kit.md) | [06 Video clean-up](../skills/creative-studio/workflows/06-video-edit.md) |
| [02 Product photos](../skills/creative-studio/workflows/02-product-shots.md) | [07 Promo video](../skills/creative-studio/workflows/07-promo-video.md) |
| [03 Layers](../skills/creative-studio/workflows/03-layers.md) | [08 Web pages and apps](../skills/creative-studio/workflows/08-web-ui.md) |
| [04 Scroll site](../skills/creative-studio/workflows/04-scroll-site.md) | [09 AI video](../skills/creative-studio/workflows/09-ai-video.md) |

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

## What's in the repository

```text
skills/creative-studio/        the router, ten workflows, scripts, templates, tests, and the packed server (mcp/server.mjs)
skills/nano-banana-3/          using the picture tools directly
skills/nano-banana-diagrams/   diagrams of real code
skills/pitch-studio/           the agency add-on
skills/print-studio/           the 3D printing add-on: part builder, checker, 3D workbench, printer gate
nano-banana-mcp/               source of the server; `npm run build` packs it
studio-editor/                 a local video editor you and the assistant share
hooks/                         the spending guard for Claude Code
docs/                          browser prompt, team setup, releasing
```

Changing something here? Start with [AGENTS.md](../AGENTS.md) and [CONTRIBUTING.md](../CONTRIBUTING.md).
