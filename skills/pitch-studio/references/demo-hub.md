# Demo hub: a brief from the rep's Gemini → live demo on one click

The automatic route of [the pitch pack](../workflows/02-pitch-pack.md), with the rep driving. The rep's Gemini app (a Gemini
custom app pointed at the hub) builds the demo from their brief; this machine builds it, then the design agent
art-directs that first version for the business (`firstDesign`: Sonnet studying hallmark, impeccable, scroll-craft,
creative-studio, nano-banana-3, the premium-app shadcn kit and the Pulse teardown, retrying with render feedback until it passes, then one self-review against its own
screenshots), and puts it at a private preview only that rep can open (`/draft/<id>/`), usually within a few minutes. The rep looks on their phone and tells Gemini
what to change (`edit_demo`). Facts and words go into the brief; anything about the look goes to the design agent
(`scripts/lib/hub-design.mjs`), which edits that demo's own `design/` folder (site markup, `design.css`, font links) with
the design-layer rules, and keeps the change only if it passes `checkDesign` (no scripts or outside URLs, booking hooks
kept) and `omni-demo-shots.mjs` (no script errors, no sideways scroll, every Book button opens booking). Booking, the
call demo and Omni-App stay the kit's. Previous looks are kept in `design/history/` so "undo that" works. The preview
updates. When the rep is
happy they send it (`send_for_approval`) and only then does it reach the reviewer, who reads the plan, previews it and
presses **Approve and publish**, **Edit** or **Deny**. It goes live next to every other live demo at
`https://<host>/<demo>/`.
Email still works as the fallback. Script: `scripts/pitch-hub.mjs`.

```
rep's Gemini ─check_brief / submit_brief (MCP, OAuth)─▶ hub /mcp ─WebSocket "new"─▶ pitch-hub listen (this machine)
   ▲  my_demos                                         photos from the phone ─▶ /add/<id>   │ build · plan (claude -p)
   └──── status: building · needs a fix · waiting · live · not going out ◀── review page: Approve / Edit / Deny (you)
```

The email route, still there for a rep whose Gemini isn't connected:

```
rep's Gemini skill ─email─▶ Gmail ─Apps Script─▶ Drive "Pitch Inbox" ─sync─▶ pitch-hub intake (every 5 min)
   ▲                                                                              │ import · photos · scaffold · reel
   └──── reply in thread ◀── Apps Script ◀── result.json ◀── approve page (you) ◀─┘ ─▶ publish: one Worker, all demos
```

## Pieces

| Piece | Where | What it does |
|---|---|---|
| Limits | `hub-agent.mjs` `limitOf` / `creativeLimitMessage`; `inbox.js` `mcpHandler` | Claude's usage limit reaches the rep as a **creative usage limit** with its reset time; the hub's 30-a-minute limit answers as an **MCP connection limit**. the Gemini skill tells them apart |
| Design agent | `scripts/lib/hub-design.mjs` + `scripts/omni-demo-shots.mjs` | The rep's visual changes: per-demo `design/` folder spliced into the kit page by `omni-demo-scaffold.mjs --design`; `hub.json` `agent.designModel` picks the model (default the agent model, sonnet) |
| Gemini intake | `templates/omni-hub/src/inbox.js` (tools: `check_brief`, `design_sheet`, `submit_brief`, `get_draft`, `edit_demo`, `send_for_approval`, `my_demos`, `log_contact`, `follow_up_draft`, `do_not_contact`) + `src/vendor/mcp-oauth.js` (workers-oauth-provider, MCP SDK; MIT, vendored by `scripts/lib/vendor-mcp-oauth.mjs`) | Remote MCP server at `/mcp`: `check_brief` and `my_demos` (read-only), `submit_brief` (a write: Gemini asks the rep first). OAuth 2.1 with Dynamic Client Registration; only Gemini's redirect host (`oauth-redirect.googleusercontent.com`) may register; consent sits behind the rep's own passkey/password sign-in. The Inbox Durable Object holds submissions, photos (`/add/<id>`, shrunk on the phone) and the OAuth records. Revoking a rep also cuts off their Gemini |
| Listener | `pitch-hub.mjs listen` (at logon, hidden; the 5-minute task restarts it) | One WebSocket to `/_ops/listen`, a 60 s poll as backup. Every `/_ops` call is signed with this machine's Ed25519 key (`ops-signing-key.pem` in the hub folder; the hub has only the public half). Fetches the brief and photos, builds, plans, sends the status back (queued in `outbox.json` if the hub is unreachable) |
| Agent | `scripts/lib/hub-agent.mjs` | `claude -p` (Sonnet, no tools, structured output) on this machine's subscription: a plan per brief (summary, what to lead with, what to look at, risks, ready or fix first) and, on **Edit**, the whole brief rewritten to the instruction, then checked again. No CLI: a plain plan from the brief's own checks |
| Mailroom | `templates/omni-hub/apps-script.gs` (paste into script.google.com) | Saves briefs from listed reps into Drive; turns each `result.json` into a short reply to that rep only, with links on the hub host only |
| Intake | `pitch-hub.mjs intake` (scheduled, hidden) | Brief check (plain-sentence problems go back to the rep), import, photo crops, wordmark/plate fallbacks, scaffold, reel, talk track |
| Review | `pitch-hub.mjs approve` ("Approve demos" on the Desktop) | Local page: the plan, the rep's note, phone preview, warnings, reel, **Approve and publish** / **Edit…** (what to change; the agent redoes it and the card comes back) / **Deny…** (the rep sees why). Opens only from a real terminal |
| Publish | `pitch-hub.mjs publish` | Rebuilds `site/` from every approved snapshot and runs the deploy command in `hub.json` |
| Hub Worker | `templates/omni-hub/src/worker.js` + the kit's `src/site.js` | One path per demo, kit files stored once, per-demo and monthly pool spend meters, "preview has ended" after expiry; each rep's page at `/` behind their sign-in |
| Rep sign-in | `templates/omni-hub/src/access.js` + `public/_auth/` (SimpleWebAuthn, MIT, vendored) | Passkey (Face ID, fingerprint, Touch ID, Windows Hello, device PIN) and/or password, any mix on any device. `pitch-hub invite <rep>` prints a one-time set-up link (7 days); `revoke <rep>` signs them out everywhere. Passwords: PBKDF2-SHA256 100k, 10 misses lock 15 min. 90-day sessions, renewed on use. Browser test: `tests/hub-signin-browser.mjs --playwright <dir>` |

| Customer try-out | `scripts/demo-check.mjs`, run on every build before it reaches you | What a customer would hit (double taps, a small phone, no connection, a keyboard) shows on the review card. `"demoCheck": false` in `hub.json` turns it off |
| Visits | `templates/omni-hub/public/seen.js` → `/<demo>/api/seen` | Counts opens, how far down, tried booking, tried the call. Only after a real tap or scroll; no cookies, names or addresses kept. Signed-in reps and any browser that opened the demo once with `#team` don't count. The demo's footer says visits are counted |
| Do not contact, follow-ups | `scripts/lib/contact-rules.mjs` (same file on the hub and here); `pitch-hub.mjs dnc` | [prospects.md](prospects.md) has the rules |

## Rules it keeps

- **$0 per build.** No Nano Banana calls: the hero is the rep's photo (or the website's share image, or a brand-colour
  plate), the logo is theirs (light backdrop keyed out) or a wordmark. Paid extras the brief asks for (ads, product
  shots, music) are listed as a note and stay in workflow 10 behind its quote.
- **People stay off the page.** Photos marked `people: true` are never placed automatically.
- **Nothing is live before you approve.** Approval snapshots the build; later rebuilds of the same demo wait as an
  update and never ship until approved. Send back keeps a live demo as it was.
- **The script never sends.** It sets a status on the hub (the rep reads it) or writes `result.json` (the mailroom
  replies with a fixed template, to the rep only). Status links must be on the hub's own host.
- **Gemini can't publish.** Its tools check, send for review and read status; nothing reaches a client before you
  approve, and a brief with problems is never accepted.
- **Live voice is capped twice:** each demo at its `budgetUsd` (3) and all demos together at `poolUsd` per month (20).
  Past either, pages fall back to the free browser voice and rules engine.
- **Links expire** after `days` (30). Re-sending the same business from the same rep updates the same link and
  restarts the clock. `retire <demo>` takes one down at once.

## Capacity (Cloudflare limits, checked 2026-12-14)

The limit is files per Worker version: **20,000 on Workers Free, 100,000 on Paid** (25 MiB per file). A demo adds
about 8 to 20 files (its page, data, brand CSS, photos; kit JS and CSS are shared), so one hub holds roughly
**1,000 to 2,500 live demos on Free and 5,000 to 12,000 on Paid**. `pitch-hub.mjs status` prints the live number.
What runs out first in practice is shared usage, not hosting: Workers Free allows 100,000 requests a day (about 3,000
demo visits) and 10,000 Workers AI neurons a day across every demo's live voice; past that the voice falls back to
free until midnight UTC. Workers Paid ($5/month) removes the request cap and bills voice past the free neurons
(both capped by the meters above).

## Setup (once)

1. `node scripts/pitch-hub.mjs init --host <host> --inbox "<synced Drive folder>/Pitch Inbox" --rep "Name:rep@mail"
   --agency <name> --reviewer <name> --postal-address "<street, city, state zip>" --deploy "<your deploy command>" [--plan paid] [--playwright <dir>]`
2. Mailroom: paste `apps-script.gs` into script.google.com in the inbox account, set `REPS`, `HOST`,
   `REVIEWER_EMAIL`, run `setup`, allow access.
3. Drive for Desktop syncs "My Drive/Pitch Inbox" to this machine (the `--inbox` path).
4. `node scripts/pitch-hub.mjs install` (from your own terminal): makes this machine's signing key and publishes so
   the hub knows it, then the listener (at logon) and 5-minute intake tasks, hidden, and the "Approve demos" shortcut.
5. Rebuild the rep's Gemini skill with `--intake <inbox address> --hub <host>`.
6. The rep connects Gemini once: gemini.google.com → Settings → Connected apps → Add a custom app →
   `https://<host>/mcp`, signs in, Allow (personal Google account, 18+, US, English, per Google's custom-app rules).
7. Deploy lane: the deploy command must ship `creative/hub/site` (wrangler config there) to the hub host. One
   Worker, one custom domain; the routes need no DNS beyond that host.

## Troubleshooting

| Symptom | Fix |
|---|---|
| A Gemini brief doesn't show up | `status` → "Listener: connected"? If not, the 5-minute task restarts it; `listen.log` in the hub folder says why |
| Gemini says it can't connect | The rep signs in at the hub first; a revoked rep needs a new invite, then connects again |
| Rep hears nothing | `status` → is the submission there? No: check the mailroom's executions and the sender is in `REPS` |
| "needs a fix" loops | The rep's skill pastes the email into "fix the brief"; same subject updates the same demo |
| Publish failed | The review page shows the deploy output; fix (often an expired deploy approval) and run `publish` |
| Reel missing | Needs Chrome, `playwright-core` (`--playwright <dir>`) and ffmpeg; the demo is fine without it |