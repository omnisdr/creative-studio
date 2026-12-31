<h1 align="center">Creative Studio</h1>

<p align="center"><b>Photos, ads, videos and web pages for your business, made by talking to your AI assistant.</b><br>
You see the price before anything costs money.</p>

<p align="center">
  <a href="#start-in-two-minutes">Start</a> ·
  <a href="#what-you-can-make">What you can make</a> ·
  <a href="#what-it-costs">What it costs</a> ·
  <a href="#questions">Questions</a> ·
  <a href="docs/DEVELOPERS.md">For developers</a>
</p>

<p align="center">
  <a href="https://github.com/omnisdr/creative-studio/actions/workflows/ci.yml"><img src="https://github.com/omnisdr/creative-studio/actions/workflows/ci.yml/badge.svg" alt="Test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-C4231B?style=flat-square" alt="License: MIT"></a>
</p>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/hero-still.webp">
  <img src="docs/media/hero.webp" width="100%" alt="Someone types: I run paper folding classes, help me fill Friday. A price appears, six cents for one picture, and they say yes. A red paper crane becomes ads in four sizes, a booking page on a computer and a phone, and a short film in the video editor.">
</picture>

<p align="center"><sub>One picture became four ads, a web page and a film, all real files. Fold House is an invented business.</sub></p>

Creative Studio is a free add-on for AI assistants such as Claude Code. Tell it what your business needs. It asks a few short questions, shows you
something to choose from, does the work, and checks it before handing it over. You don't need to write code or prompts.

## Start in two minutes

In [Claude Code](https://code.claude.com/docs), type these two lines, one at a time:

```text
/plugin marketplace add omnisdr/creative-studio
/plugin install creative-studio@creative-studio
```

Then say what you need, in your own words:

> Make a brand kit from my website, then ads for my spring sale in every size.

**You don't need a key to begin.** Brand kits, web pages, sound effects and ads from your own photos work straight away and cost nothing. When you want
new pictures, voice, music or AI video, it walks you through getting a Google key.

Say **"check my setup"** and it looks at your computer, tells you what's missing, and offers to install it. You say yes, or it gives you one line to paste. It uses
[Node.js](https://nodejs.org/en/download) 22 or newer for everything, Google Chrome for ads and page checks, and ffmpeg for video. All free. Using a different app? See [Other apps](#other-apps).

## What you can make

Say the words under any picture to get started.

<table>
<tr>
<td width="50%" valign="top"><img src="docs/media/tile-brand.webp" alt="A brand sheet: large headline type, a red paper crane, and three named colours"><br><b>Your brand on one page</b><br><sub>"Make me a brand kit from my website"</sub></td>
<td width="50%" valign="top"><img src="docs/media/tile-edit.webp" alt="The same glass banana twice. In the second picture a glowing moon has been added and nothing else has changed"><br><b>Pictures, and exact changes to them</b><br><sub>"Add a moon. Leave everything else alone"</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/media/tile-ads.webp" alt="One advert in four shapes: story, wide, square and portrait. The words never cover the crane"><br><b>Ads in every size</b><br><sub>"Make ads for my Friday class"</sub></td>
<td width="50%" valign="top"><img src="docs/media/tile-page.webp" alt="A web page for a paper folding class, on a computer and on a phone"><br><b>A web page</b><br><sub>"Build a page for my new class"</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/media/tile-video.webp" alt="Drawing of a transcript with the ums crossed out, above a sound wave with the same parts marked to cut"><br><b>A cleaner video</b><br><sub>"Take the ums and pauses out of this video"</sub></td>
<td width="50%" valign="top"><img src="docs/media/tile-film.webp" alt="The video editor, with a short film of the paper crane open on its timeline"><br><b>A promo or AI video</b><br><sub>"Turn this into a short film I can post"</sub></td>
</tr>
</table>

It also turns phone photos into studio shots, builds pages that move as you scroll, and makes a film in the style of one you like.
**The photos you approve go into the page, the ads and the film, so you pay for a picture once.**

## How it works with you

### You choose from pictures, not descriptions

For anything people will look at, you see two or three sketches first. Pick one, change its words right there, or point at what's wrong.

<img src="docs/media/choose.webp" alt="A page asking which opening feels most like Fold House, with three different web page sketches side by side and a button under each" width="100%">

### You say yes before it spends

Every paid step is priced first. Say yes to one job, or set a monthly budget. The tools refuse to start anything that could go past it, and you get a receipt.

```text
What         How many   Each  Expected  At most
images (2K)         6  $0.06     $0.37    $0.98  up to 2 tries
Total                            $0.37    $0.98

Nothing has been spent.
```

<details>
<summary>Where those two numbers come from</summary><br>

"Expected" comes from what real pictures cost us. "At most" is if every picture needs a second try and a lot of thinking, which Google charges for and
doesn't let anyone cap. If one ever went past what was set aside, it would show on your receipt and count against what is left.

</details>

### It checks its own work

- **Pages** are opened at computer and phone size and checked as people see them.
- **Films** are watched by a second assistant that wasn't told what they are meant to show.
- **Ads** are checked so every claim has something behind it, the offer reads the way you gave it, and AI-made people and voices are disclosed where US
  states ask for it. This is a careful checklist, not legal advice.
- **It won't invent** reviews, results or customers. If something couldn't be checked, it says so.

Corrections you make can become rules for next time, if you say yes to them.

## What it costs

Creative Studio is free. Your assistant app has its own plan. For new pictures, sound and video you pay Google directly:

| | About |
|---|---|
| Extra ad sizes, layouts, web pages, cutting video, checks | **Free** |
| A picture | $0.04 small, $0.06 standard, $0.12 large |
| A diagram, or a picture split into layers | $0.10 to $0.20 |
| 30 seconds of music | $0.04 |
| A 40-second voice-over | 1 to 2 cents |
| 8 seconds of AI video | $0.19 for a draft, $0.56 finished |
| Turning a recording into text, which finding the ums needs | Under half a cent a minute |

Prices were checked on 25 December 2026, and pictures, voice, music and video against real bills a day later. The tool warns you when its price list gets old.

## Questions

<details>
<summary><b>Do I need to know how to code?</b></summary><br>

No. You type the two lines above once, then talk to it normally. It runs everything else.

</details>
<details>
<summary><b>Where do my files and my key go?</b></summary><br>

Your work stays on your computer, in a `creative` folder in your project. What you ask to be made is sent to the service that makes it, and nowhere
else. There is no tracking. Your key goes in the app's settings. Creative Studio never asks for it in the chat and never prints it.

</details>
<details>
<summary><b>Will my pictures say they were made with AI?</b></summary><br>

Nothing is ever printed on the picture. It carries a hidden tag, because some shops and platforms require one. If an ad needs a disclosure line, it goes in
the ad's text.

</details>
<details>
<summary><b>Will my product still look like my product?</b></summary><br>

That is the rule it works by: same shape, label, colour and size as the real thing. It works from your own photos and looks at every result. AI can still
get a detail wrong, so look closely before you approve.

</details>
<details>
<summary><b>Can I use video services other than Google?</b></summary><br>

Yes. Higgsfield and fal plug in if you have an account, and any other service can be added with a small file. We haven't made paid clips through those two
ourselves yet. If you do, [tell us how it went](https://github.com/omnisdr/creative-studio/issues).

</details>
<details>
<summary><b>Can it make real things, on a 3D printer?</b></summary><br>

Yes, with a separate add-on called **Print Studio**. Describe a part, or send a photo and a few measurements. It looks up real sizes, designs the part, and opens it in a
3D view where you can turn it, cut it open, measure it, change its sizes and point at what's wrong. Then it checks the part for your printer.

<img src="docs/media/print-workbench.webp" alt="A box and its lid in the 3D view, with boxes beside them for changing each size" width="100%">

```text
/plugin install print-studio@creative-studio
```

It designs and checks parts for any printer once you add that printer's limits. With a Bambu Lab A1 or A1 mini it can also start the print and look through the camera, and it asks
you before every single print. Printing from the chat hasn't been tried on a real printer by us yet, so stay next to it the first time. [See how it works](skills/print-studio/SKILL.md)

</details>
<details>
<summary><b>I sell websites to local businesses. Is there something for me?</b></summary><br>

Yes, a separate add-on called **Pitch Studio**. It builds a working demo for a real prospect: their site with online booking, a receptionist they can call
and talk to, and the owner's own view behind it. Then it writes the ads and talking points to go with it.

```text
/plugin install pitch-studio@creative-studio
```

[See how it works](skills/pitch-studio/SKILL.md)

</details>

## Other apps

| App | Install |
|---|---|
| **Claude Code** | [The two lines above](#start-in-two-minutes). On the web, see [setup](skills/creative-studio/workflows/00-setup.md) for where the key goes |
| **Cursor, VS Code, Codex, OpenCode, Windsurf** | `npx skills add omnisdr/creative-studio --skill creative-studio nano-banana-3 nano-banana-diagrams`, then [add the server](docs/DEVELOPERS.md#the-server-on-its-own) |
| **Gemini CLI** | `gemini extensions install https://github.com/omnisdr/creative-studio` |
| **Google Antigravity** | `agy plugin install https://github.com/omnisdr/creative-studio` |
| **Several at once, from a clone** | `node scripts/install.mjs --agent all --scope global --with-mcp`. Add `--with-pitch` for Pitch Studio or `--with-print` for Print Studio |
| **A browser only** (Claude.ai, Google AI Studio) | Paste [this prompt](docs/AI-STUDIO-SYSTEM-PROMPT.md) into the project or system instructions |

We've installed it from GitHub with Claude Code and with `npx skills add`. The Gemini CLI and Antigravity lines haven't been tried on a clean computer yet.

## For developers

Agent skills, one MCP server with 18 tools, and small Node scripts. No build step, and nothing to `npm install` for the plugin. Only the 3D printing add-on uses Python, which it fetches by itself.

- **Spending needs an approval.** A paid tool with no approval behind it returns the price and stops. The server and the scripts share one record, so two running at once can't both spend the last dollar.
- **Fixes come with tests.** Text over the product, static at the end of speech, clicks between cuts: [each came from a real job](docs/DEVELOPERS.md#problems-it-already-ran-into).
- **The tests are free,** and run on Linux, Windows and macOS for every change:

```bash
git clone https://github.com/omnisdr/creative-studio && cd creative-studio
node skills/creative-studio/tests/validate-skill.mjs            # free, no key
node skills/creative-studio/tests/validate-skill.mjs --render   # also draws ads, pages, films
(cd nano-banana-mcp && npm ci && npm test)                      # the server
(cd studio-editor && npm ci && npm test)                        # the video editor
```

**[Read the developer guide](docs/DEVELOPERS.md)** for how it fits together, every tool and every workflow.

## Help make it better

Made something with it, or got stuck? [Open an issue](https://github.com/omnisdr/creative-studio/issues). Clearer words, fixes on other systems, new
workflows and connections to more video services are all welcome: see [Contributing](CONTRIBUTING.md). If it saved you some work, a star helps other people find it.

[What changed](CHANGELOG.md) · [Moving from version 2](CHANGELOG.md#moving-from-version-2) · [Security](SECURITY.md)

## Thanks

Included, with their licences: [scroll-craft](https://github.com/nateherkai/scroll-craft) and [herk-edit-kit](https://github.com/nateherkai/herk-edit-kit) (both MIT). The editor
runs on [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0).

Learned from: [Hallmark](https://github.com/Nutlope/hallmark), [Impeccable](https://github.com/pbakaus/impeccable), [taste-skill](https://github.com/Leonxlnx/taste-skill),
[marketingskills](https://github.com/coreyhaines31/marketingskills), [caveman](https://github.com/JuliusBrussee/caveman), [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill),
[visual-skills](https://github.com/smixs/visual-skills), [petrkindlmann/nano-banana-mcp](https://github.com/petrkindlmann/nano-banana-mcp),
[nanobanana for Gemini CLI](https://github.com/gemini-cli-extensions/nanobanana), [blueprint-mcp](https://github.com/ArcadeAI/blueprint-mcp) and
[awesome-nano-banana-3-prompts](https://github.com/nexu-io/awesome-nano-banana-3-prompts). Full list: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE). Use it, change it, ship it. Not affiliated with Google or Anthropic.
