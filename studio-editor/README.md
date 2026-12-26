# Creative Studio editor

A live video editor of our own. You see the composition, cut and arrange clips, drop in media, and agents edit the same timeline while you watch, or propose edits you accept. Everything is one command protocol, so a person, an agent and a host app all make changes the same way. Export renders MP4, WebM, MOV or GIF from the editor.

```
 person ─ editor UI (ui/) ─┐
 agent ── MCP (mcp.mjs) ───┼─ POST /api/cmd  EditOp[] ─► server.mjs ─► index.html on disk
 host app ─ ui/client.js ──┘                               │  (validate all, apply as 1 undo step)
                                                           └─ SSE /api/events ─► every view refreshes timeline + preview
 hand edits to index.html or compositions/*.html ─ file watch ┘
```

## What is ours and what is borrowed
| Piece | Source |
|---|---|
| Editor UI: timeline with snapping, zoom, move across tracks, trim both edges, split, ripple delete; media bin with upload and drag to timeline; audio waveforms and volume; scene tabs; inspector and JSON tab; activity feed; agent proposals; comments you pin on a frame, with before and after pictures; beat marks to snap to; export dialog with pre-export checks and progress toast | ours, `ui/` |
| Command router, persistence, live sync, file watch, review mode, split, scenes, asset upload and waveform peaks (ffmpeg), pre-export checks, export jobs, path and CORS guards | ours, `server.mjs` |
| MCP bridge for Claude Code, Codex, any MCP client | ours, `mcp.mjs` |
| Composition editing engine (EditOps, undo/redo, stable `data-hf-id`, serialize) | `@hyperframes/sdk` 0.10.72, Apache-2.0, used as a library |
| Preview web component | `@hyperframes/player` 0.10.72, Apache-2.0 |
| Renderer (frames in headless Chrome, encode with FFmpeg) | `@hyperframes/producer` 0.10.72, Apache-2.0, run with your system Chrome |
| HTML parsing for split | `linkedom`, ISC |

Interaction design follows the patterns that the best-reviewed editors share (CapCut, Descript, DaVinci Resolve, Premiere, Final Cut, Canva, Runway, Kapwing): see [docs/design-research.md](docs/design-research.md).

We do not use HyperFrames Studio, its dashboard, desktop app or any paid HeyGen model. Both packages are Apache-2.0, so if upstream ever goes away we can vendor the source under `vendor/` with its LICENSE, as we did for scroll-craft and herk-edit-kit.

## Run
```bash
cd studio-editor && npm install
node server.mjs [projectDir] [port]     # default projects/sample, port 4317
# open http://127.0.0.1:4317
```
A project is a folder with an `index.html` HyperFrames composition: a root with `data-composition-id`, clips with `data-start`, `data-duration` and `data-track-index`, and a paused GSAP timeline in `window.__timelines`. Pad the timeline to the full length (`tl.set({}, {}, 6)`), or the player reports the GSAP length as the duration.

Scenes are sub-compositions in `compositions/<name>.html` (a `<template>` holding a root with its own timeline), placed on the master with `data-composition-src`. Media lives in `assets/`; `renders/` holds exports.

Export needs Chrome (found automatically, or set `PRODUCER_HEADLESS_SHELL_PATH`) and `ffmpeg`/`ffprobe` on PATH. Fonts the composition names but does not bundle are substituted in the render, so ship the fonts you need in `assets/` with `@font-face`. A render that runs longer than `STUDIO_EDITOR_MAX_RENDER_MS` (default 15 min) fails with a message and a Retry button instead of hanging; renders are CPU-bound and slow down sharply on a busy machine.

Agents: `claude mcp add studio-editor -- node <abs path>/studio-editor/mcp.mjs`. Tools: `editor_files`, `editor_state`, `editor_apply` (ops plus an optional note shown in the activity feed), `editor_split`, `editor_new_scene`, `editor_assets`, `editor_comments`, `editor_comment_reply`, `editor_beats`, `editor_check`, `editor_export`, `editor_export_status`, `editor_undo`, `editor_redo`. Each takes an optional `file` for scene compositions.

## Review mode
Turn on **Review agent edits** in the top bar (or `POST /api/settings {"reviewMode":true}`). Agent commands (source starting with `agent`) are then validated and held as proposals (HTTP 202): the editor shows each one with its ops, outlines the clips it touches, and applies it only when a person clicks Accept. Your own edits and undo/redo are never held.

## Keys
Space/K play-pause · J back 1 s · L play (again for 2×) · ←/→ one frame (Shift 1 s) · S split · Del delete · Shift+Del ripple delete · N snapping · +/− zoom · Shift+Z fit · Ctrl+wheel zoom at pointer · Ctrl+Z / Ctrl+Shift+Z undo/redo · Alt while dragging skips snapping · ? shows all.

## Edit ops (`EditOp`, validated before anything changes)
`setText` · `setStyle` · `setAttribute` · `setTiming {start,duration,trackIndex}` · `moveElement {x,y}` · `removeElement` · `addElement {parent,index,html}` (no `<script>`). Send `{ op }`, `{ ops: [...] }` (one undo step) or `{ action: "undo" | "redo" }`.

## Say what to change by pointing at it
Press **Comment** (or C), click on the frame, and write what you'd change. The comment keeps the moment, the spot and the element, and the editor takes a picture. An agent reads it with `editor_comments`, takes it, makes the change, and marks it done with one sentence on what changed. You see before and after side by side, and only you can press **Yes, that's right**. **Not yet** sends it back with your reason.

Comments live in the project's `comments.jsonl`, one line per event, never rewritten. It is the same format the choose-and-point page for pictures and websites uses (`skills/creative-studio/scripts/review.mjs`).

**Beats** marks where the beats fall in the music on the timeline, and clips snap to them. If the sound has no steady beat it says so and marks nothing.

The editor answers only to its own page, the apps in `STUDIO_EDITOR_ORIGINS`, and tools on this computer. A request from any other website is refused, so a page you have open elsewhere can't change your video. Editing works offline. Exporting may fetch a web font from Google the first time.

## Verify ($0)
```bash
npm test          # router, batch undo, no partial writes, file watch, path escape, CORS, MCP, client.js, scenes, media bin, review mode, split, checks
STUDIO_EDITOR_RENDER=1 npm test   # adds a real MP4 render (~20 s on an idle machine, Chrome + ffmpeg)
node qa/render-check.mjs [workers] # render the sample once, outside the server, to tell a render problem from an editor one
npm run test:e2e  # Chrome e2e on a temp copy: agent edit live, drag + snap, inspector, undo, proposals, upload + place audio, split, ripple delete, zoom, scenes, comments with before and after, beats, export checks
```

## Embedding in another app
The editor is framework-free. Run the server with `STUDIO_EDITOR_ORIGINS=<your app origin>` (comma-separated allowlist; no other origin gets CORS). In your app, import `ui/client.js` (`createEditorClient(url)`), render `<hyperframes-player src={ed.compositionUrl(rev)}>`, and redraw on `ed.subscribe`. `ui/editor.js` is the reference implementation. `@hyperframes/sdk` also runs in the browser, so a host app can open compositions client-side with its own storage and keep the same EditOp protocol for agents.

Not built yet (next from the research list): multi-select, audio ducking, magnetic main track, locking clips a person set by hand against agent edits.
