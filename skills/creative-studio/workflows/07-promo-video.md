# 07 · Promo video — launch, product, website-to-video

Three routes, from lightest to heaviest. All reuse what 01–06 produced (BRAND.md, shots, hero, ads, cleaned
footage). Sources: herk-edit-kit `make-a-video` (one-question-at-a-time interview, gated build),
`website-to-hyperframes`, `motion-showreel`; the installed `video-shotcraft` skill (Remotion, real page captures).

## Intake

Inventory: `creative/shots/`, `creative/hero/`, a built site from 04, `creative/video/edited-clean.mp4` from 06.

**Q1** · header `Promo type`
> "What kind of video?"
> - **Product teaser (Recommended)** — "10–20 s: product shots with motion, headline, end card — fastest"
> - **Like a film I admire** — "Same craft, your own story. Or a close remake, if the film is yours"
> - **Website / brand promo** — "Live site tour (video-shotcraft / HyperFrames) or beat-synced brand showreel"
> - **Talking-head promo** — "Your cleaned footage + B-roll and captions (via the edit kit)"

**Q2** · header `Format`
> "Which format first?"
> - **Vertical 9:16 (Recommended)** — "Reels, Shorts, TikTok, Stories"
> - **Square 1:1** — "Feed posts"
> - **Wide 16:9** — "YouTube, website, presentations"

**Q3** · header `Length`
> "How long?"
> - **15–20 s (Recommended)** — "Teaser"
> - **6–10 s** — "Bumper / ad"
> - **30–60 s** — "Explainer / tour"

**Q4** · header `Audio`
> "Sound?"
> - **Music only (Recommended)** — "Royalty-free track you supply, or silent for captions-on feeds"
> - **Generated music bed** — "Made for this film with your Gemini key; a few cents, and I'll show the price first"
> - **Voiceover** — "Needs a VO script and a TTS key or your recording"
> - **Silent** — "Text carries it"

## Decide

Idea first: [concept](../references/concept.md). The three ideas differ in the picture, and each says what carries across scenes. Show each as one still and let the user [choose](../references/show-and-ask.md).
Cutting to music: `node scripts/beats.mjs music.mp3` gives the beats in seconds and frames, or says there is no steady beat. After the render, `--film <film>` lists cuts that miss.

| Q1 | Route | Needs |
|---|---|---|
| Product teaser | **A · ffmpeg teaser** (below) — free, local | ffmpeg full build, ≥ 3 stills |
| A film "like this one", that isn't theirs | **[Own film, same craft](../references/own-film.md)** — keep how it works, tell another story | `scripts/recipe.mjs`, then A, B, C or [09](09-ai-video.md) to build |
| Reference ad remake (their own film, or they have the rights) | **E · reference-ad remake** (below) — shot-for-shot or smooth v3 cut | `scripts/tts-gemini.mjs`, `scripts/remake-vo.mjs`, `scripts/remake-timeline.mjs`, `scripts/remake-render.mjs`, `scripts/lyria-music.mjs`, playwright-core |
| Website / brand promo | **B · `video-shotcraft` skill** (Remotion) or herk `website-to-hyperframes` / **C · `motion-showreel`** | live site or URL (+ Chrome) / full kit (`HERK_EDIT_KIT`) + music track (or a made bed from [lyria-music](../scripts/lyria-music.mjs)) |
| Talking-head promo | **D · herk `short-form-edit`** after [06](06-video-edit.md) | full kit + transcript |
| 2.5D parallax reel (1 flat image) | **F · `scripts/parallax-reel.mjs`** — 3–6 RGBA layers from [03](03-layers.md) → seamless-loop 3D MP4 | playwright-core + ffmpeg |

Music: only tracks the user owns or that are licensed for this use — ask for the file; never pull from the web.
A generated bed is the alternative: `node <skill>/scripts/lyria-music.mjs --out <abs>/assets/audio/take-0.mp3 --prompt
"Instrumental only, no vocals. <genre/mood>, <N> BPM, 4/4, <key>, starts instantly on the beat, riser into a drop at
0:<s>, ends on a clean final hit."` (`spend.mjs` shows the price and needs a yes; `--model lyria-3.5` = full song). Output is MP3
with a SynthID watermark. Confirm commercial usage rights under Google's current Gemini/Lyria terms for your region
before paid ad spend; keep the prompt and generated take file with the project. Measured: asked 128 BPM → 127.3; asked 120 → 119.2; ~28–30 s.

## Steps — A · ffmpeg teaser (free)

1. Pick 3–6 stills (02 shots, 03 planes/hero frames, 05 ad visuals). For 9:16 from 4:5 sources, crop around the
   product (`crop=ih*9/16:ih:<x>:0`); do not stretch.
2. End card: render with [ad-compose](../scripts/ad-compose.mjs) at the video size (e.g. `--sizes 1080x1920`,
   headline = the promise, `--cta` = the site's action label).
3. Each still → a 3 s clip (30 fps) with a slow move, then crossfade. Tested recipe (3 stills + end card → 10.8 s, 324 frames):
   ```
   FF=<full ffmpeg>; COVER="scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840"   # 9:16 at 2× (4:5 → 2160:2700, s=1080x1350)
   # push in
   $FF -y -i shot1.png -vf "$COVER,zoompan=z='min(zoom+0.0009,1.08)':d=90:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30,format=yuv420p" -c:v libx264 -crf 18 c1.mp4
   # pull out
   $FF -y -i shot2.png -vf "$COVER,zoompan=z='if(eq(on,0),1.08,max(zoom-0.0009,1))':d=90:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30,format=yuv420p" -c:v libx264 -crf 18 c2.mp4
   # pan left → right
   $FF -y -i shot3.png -vf "$COVER,zoompan=z=1.06:d=90:x='(iw-iw/zoom)*on/89':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30,format=yuv420p" -c:v libx264 -crf 18 c3.mp4
   # end card (still, no move)
   $FF -y -loop 1 -framerate 30 -t 3 -i end.png -vf "scale=1080:1920,format=yuv420p" -c:v libx264 -crf 18 end.mp4
   $FF -y -i c1.mp4 -i c2.mp4 -i c3.mp4 -i end.mp4 -filter_complex      "[0][1]xfade=transition=fade:duration=0.4:offset=2.6[a];[a][2]xfade=transition=fade:duration=0.4:offset=5.2[b];[b][3]xfade=transition=fade:duration=0.4:offset=7.8,format=yuv420p"      -c:v libx264 -crf 18 -movflags +faststart teaser.mp4
   ```
   Traps (all hit in testing):
   - **Never `-loop 1` into zoompan.** zoompan emits `d` frames *per input frame*, so `-loop 1 -t 3` gives 75 × 90 frames
     (≈ 225 s). Feed the single image; `d=90` makes exactly 3 s.
   - **Crop before zoompan** (`$COVER`): zoompan's `s=` stretches; a square still squashes into 9:16.
   - **Flatten transparent cutouts first** — yuv420p drops alpha and shows whatever RGB sits under it:
     `$FF -y -f lavfi -i color=c=<bg hex>:s=2160x3840 -i cut.png -filter_complex "[1]scale=2160:3840:force_original_aspect_ratio=decrease[f];[0][f]overlay=(W-w)/2:(H-h)/2" -frames:v 1 flat.png`
   - `drawtext` crashes on Windows builds without `fontfile=` — put titles on the ad-compose end card instead.
   - offset_n = (clip length − fade) × n. Music: `-i track.mp3 -shortest -c:a aac -b:a 192k` with
     `afade=t=out:st=<dur-1>:d=1`.
4. Hold the end card ≥ 2 s (herk rule: hold the outro).
5. Sound effects, if they help: `sfx.mjs add teaser.mp4 --events events.json` (free; see [film check](../references/film-check.md)).

## Steps — B · website promo

1. Serve the 04 build: `node <skill>/vendor/scroll-craft/scripts/serve.mjs --root <build> --port 4517`.
2. Load the `video-shotcraft` skill and answer its mode question up front (it asks otherwise): *autonomous free
   creation* (default), *guided co-creation*, or *Ink Press template*. Let it capture the real page, and paste
   BRAND.md's palette, type and voice into its design spec — it does not read BRAND.md on its own.
3. Its own gates still apply: the clean-context final review before delivery, then the Motion Workbench it opens.
4. Alternative (full herk kit): *"Use website-to-hyperframes on http://localhost:4517"* — 7 gated steps: capture →
   DESIGN.md → SCRIPT.md → STORYBOARD.md → voice-over + transcribe (skip for music-only) → build → `npx hyperframes
   lint`, `check` (hyperframes 0.7.109 deprecates `validate`; `check` = lint + runtime + contrast in one gate),
   `snapshot`.
5. Captures for the shotcraft route come from `video-shotcraft/assets/scripts/capture-template.mjs` (copy it, edit
   only CONFIG: BASE, PAGES, selectors). It imports full `puppeteer` (downloads its own Chrome, ~170 MB). On a
   tight disk, swap to `puppeteer-core` and launch with `executablePath: process.env.CHROME_PATH` — tested on the
   5-act scroll site: 2× full page, empty plate, 3 transparent card cutouts and `live-layout.json` in one pass.
   A 2× full-page grab of a long scroll site is large (11 191 px tall → 21 MB PNG); capture the routes you will
   actually show.

Either way, the site's real visuals are the footage — no generated fake UI.

## Steps — C / D · herk kit

Open the kit folder (`HERK_EDIT_KIT`) and hand off in its own words. Use **absolute** paths: the kit's cwd is not
the project.

- **C:** *"Use motion-showreel to make a 15-second showreel for <brand> (1920×1080). Pick one motif (<from
  BRAND.md>) that transforms through every chapter, cut on the music's beat grid, and end on the logo. Show me the
  storyboard and beat sheet before building, and confirm before any paid music or asset generation."*
  motion-showreel is 16:9 only (its HUD template hardcodes 1920×1080). For 9:16, use route A or D.
  Free local pieces (tested on a 128 BPM click track): `music-grid.mjs <track> --bpm N --beats` finds beats;
  `beatgrid.mjs --period <s> --length <s> --chapters "01 Hook:8, 02 Proof:12, 03 CTA:rest"` prints frame ranges
  **at 60 fps** (set the composition to 60 fps or convert); `mix.mjs --bed <wav> --events events.json --out
  master.wav` normalises to −14 LUFS (measured −14.2); then remux master.wav onto the render (`-c:v copy -c:a aac`).
  Only the music generator costs money.
  **Always re-measure after `splice-music.mjs`** — run `music-grid.mjs` on the spliced bed; the kick phase must be
  ≈ 0. On a real Lyria track music-grid reported kick phase 0.405 s at low contrast (3.2); splicing with it put every
  kick 0.13 s late (a quarter beat, visible against cuts). One-step fix: `new phase = (old phase + measured phase)
  mod period` → (0.405 + 0.129) mod 0.4712 = 0.063; re-spliced bed measured 0.002 s. Re-measure on a ≥ 15 s splice —
  a 4 s clip is too short to read reliably.
- **D:** *"Use short-form-edit to turn my recording at <abs path>/creative/video/edited-clean.mp4 into a 9:16
  reel"* (see 06). It scaffolds `video-projects/<slug>/` (`npm run new-video -- <slug>`), wants a word-level
  transcript, builds 3 rough openings plus an animatic, then runs `npm run validate:short-form` and
  `validate:footage`.

Their gates and VERIFY.md apply.

## Machine notes (all tested 2026-12-09, Windows 11 ARM64, 15.6 GB RAM, Node 26)

| Route | What worked | Measured |
|---|---|---|
| HyperFrames (B-alt, C, D) | `npm run new-video -- <slug>` → edit `index.html` → `npx hyperframes lint` → `check` → `render --workers 2 -o renders/<name>.mp4` | 4 s 1080p30 (120 frames) rendered in 15 s, 1.9 MB; lint 0/0, contrast 12/12 AA |
| Remotion / video-shotcraft (B) | x64 Node under emulation (below) + `--browser-executable` | 90-frame 1080p30 segment in 15 s; still in < 10 s |
| short-form validators (D) | `npm run validate:short-form -- examples/short-form`, `validate:footage -- …` | both `ok: true` |

- **No browser download needed.** HyperFrames' doctor says Chrome Headless Shell is required; it is not.
  `export HYPERFRAMES_BROWSER_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe"` (or Edge) renders
  fine, and the render trace still reports frame-exact beginframe capture. Saves ~150 MB.
- **Low memory:** each render worker is a separate Chrome (~256 MB). Doctor flagged 0.6 GB free; `--workers 2`
  rendered cleanly. Use `auto` only when doctor shows several GB free.
- **Remotion on Windows ARM64 fails natively** — `Error: Unsupported architecture on Windows: arm64` (4.0.484 ships
  no win32-arm64 compositor). Fix: download the portable **x64** Node 22 zip from nodejs.org, check its SHA-256
  against `SHASUMS256.txt`, unzip to a temp folder, then run `npm ci` **and** the render with that `node.exe`, so
  npm installs `@remotion/compositor-win32-x64-msvc`:
  `PATH="<x64 node dir>:$PATH" <x64 node dir>/node.exe node_modules/@remotion/cli/remotion-cli.js render src/index.ts
  <Comp> out/x.mp4 --concurrency=2 --browser-executable="<chrome.exe>"`. macOS, Linux and x64 Windows need none of this.
- Installs: herk kit `node_modules` 374 MB, shotcraft template 175 MB, x64 Node ~90 MB, puppeteer-core 32 MB.
  Delete `node_modules` when done if the disk is tight. Watch free space; stop below ~800 MB.

## Verify

- [ ] [Film check](../references/film-check.md) passed: `film-check.mjs <film> --job creative/<job> --size … --seconds …`, every flagged moment looked at, one independent second look
- [ ] Only made-up names, numbers and addresses on any screen shown. No real customer, email, key or private web address
- [ ] Contact strip across every transition (`ffmpeg -i teaser.mp4 -vf "fps=2,scale=270:-2,tile=8x1" strip.png`) — view it: no black frames, no stretched product, end card readable
- [ ] **Dramaturgy & retention gate:** first 3 s show the hook/product (not a logo sting); every shot changes emotion, advances action, or raises stakes; each shot has a concrete detail + sound/visual motif; final frame shifts state from frame 1 (non-progressive test); music/VO arc resolves cleanly on the peak-end
- [ ] **If it is an advert:** the ad check from [05](05-ad-creatives.md) step 6 says "Ready to run". An AI voice counts: the disclosure is said in the first seconds, twice if the film is over a minute
- [ ] Product shown authentically (same guard as 02); music licensed; Routes B–D report their own skill verification

## Outputs

`creative/promo/teaser-<ratio>.mp4` (+ strip.png), `creative/<slug>/job.md`, or route project folder. Offer 3-option revision: **(a) Swap 1 shot/caption**, **(b) Re-pace VO or audio mix**, or **(c) Approve & ship** (`+faststart` MP4 + spend receipt). Round-3 stop rule applies.

## Steps — E · Remake a reference ad (shot-for-shot or smooth)

Proven on a 39 s reference-ad remake (39.25 s tight / 45.5 s smooth cut, 24–25 cuts, about a dollar in all). Pure Node.js (`scripts/`); optional: if `/last30days` is installed, pull current ad hooks first.

**Smoothness defaults (tested v3 — use unless user requests frame-exact tight cut):**
- Every cut word-anchored (±0.2 s); shots ≥ 1.0 s (zero sub-second flash shots); single morphing caption box; captions gated **off** for the whole badge/logo shot.
- 0.2 s eased dissolves; layout slides ≥ 0.4 s (0.42 s eased, no overshoot); constant-speed Ken Burns.
- Crossfaded VO joins (12 ms equal-power + 100 ms tail), TTS tempo ≈ 0.95, breath gaps 0.38 s (`.?!`) / 0.20 s (`,`) / 0.06 s; unwrap Gemini TTS WAV C2PA chunk before concat (`tts-gemini.mjs` does this); encode with `aac_mf` on Windows (not native `aac`).
- Loudnorm VO at −15 LUFS, music bed at −29 LUFS, limiter → −14 LUFS.

1. **Break down reference.** `yt-dlp` → cuts via `select='gt(scene,0.25)',showinfo` → words via `scripts/transcribe.mjs --provider groq`. Write `shots.json` & `script.json`.
2. **Generate VO sequentially** (parallel hits 429): `node scripts/tts-gemini.mjs --out audio/seg/<ID>.wav --text "…" --style "fast, energetic, confident"` (never put direction in `--text`).
3. **Assemble clickless VO** with `scripts/remake-vo.mjs`:
   - Smooth: `node scripts/remake-vo.mjs --script script.json --seg-dir audio/seg --out audio/vo-fit.wav --mode smooth --tempo 0.95 --max-pause 0.20 --hold 1.9`
   - Tight: `--mode tight --max-pause 0.07 --max-tempo 1.31`
   Re-transcribe `audio/vo-fit.wav` → `audio/words.json`.
4. **Build frame-snapped timeline** with `scripts/remake-timeline.mjs`: `node scripts/remake-timeline.mjs --shots shots.json --words audio/words.json --ref-words audio/words_v1.json --placed audio/placed.json --min-shot 1.0 --drop flash --out build/timeline.json`.
5. **Stills & bed.** NB3 2K stills (real screenshots for UI) + Lyria bed via `scripts/lyria-music.mjs`. Mix to −14 LUFS.
6. **Verify midpoints then render** with `scripts/remake-render.mjs` (`build/comp.html` exposes `initComp(timeline)` & `renderAt(t)`):
   - Midpoints (free, ~2 s): `node scripts/remake-render.mjs --comp build/comp.html --timeline build/timeline.json --out build/stills --midpoints --contact-sheet build/contact.jpg` (view before full render).
   - Full render + MP4: `node scripts/remake-render.mjs --comp build/comp.html --timeline build/timeline.json --out build/frames --encode final.mp4 --audio audio/mix.wav`.
7. Film check with `--reference <their ad>` and `--captions build/timeline.json`. Then clean `build/frames` and `build/stills` once `final.mp4` passes `ffprobe`, click scan, and visual review.

## Steps — F · 2.5D parallax reel from 1 flat image

1. **Crop & split:** `node scripts/parallax-reel.mjs --crop-border --in <raw.png> --out clean.png`, then split into 3–6 RGBA layers (`L1.png` opaque, `L2..LN.png` transparent) per [03](03-layers.md).
2. **Verify alpha & halos (free):** `node scripts/parallax-reel.mjs --verify-only --layers-dir layers --out qa --clean-rgba` — inspect `qa/qa_layers_composite.png` for painter's order / cutout notches before rendering.
3. **Render seamless-loop MP4:** Write `scene_config.json` (`width`, `height`, `fps`, `duration`, `camera: { amp_x, amp_y, dolly_z, yaw_deg, pitch_deg }`, `fx: { type: "embers"|"fairy_motes"|"stars"|"rain"|"none" }`, `layers: [{ file, z, blur_sigma, motion }]`) and run `node scripts/parallax-reel.mjs --config scene_config.json`. Inspect `qa/qa_video_keyframes.png`.
