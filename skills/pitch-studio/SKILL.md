---
name: pitch-studio
description: >
  Add-on to Creative Studio for agencies and freelancers who pitch local businesses. Builds a working demo website for a
  real prospect (their facts, their photos, online booking, an AI phone receptionist, and the owner's dashboard) from one
  business.json, and turns a sales rep's pitch brief into a full pack: demo site, ads, a short walkthrough video and talking
  points. Can host many demos on one Cloudflare Worker with an approve button, sign-in for reps, and expiry dates. Use when
  someone says "demo site for a prospect", "pitch demo", "omni demo", "pitch brief", "pitch pack", "demo hub", "is this
  business worth pitching", "the owner said yes, make it live", or hands over an omni-brief/1 file. Not for a business's own website, ads or videos: use
  creative-studio for those.
license: MIT
metadata:
  version: "3.0.0"
---

# Pitch Studio

Sales demos for agencies, built on the **creative-studio** skill next door. It needs that skill installed: the image
tools, the design rules and the lint live there. Below, `<skill>` is this folder and `<creative-studio>` is that one.

| Someone wants | Workflow | Main tools |
|---|---|---|
| A demo site for one prospect, with booking and an owner's view | [01-demo-site](workflows/01-demo-site.md) | `scripts/omni-demo-scaffold.mjs` + `templates/omni-demo/` |
| Everything a rep needs from one pitch brief: site, ads, reel, talking points | [02-pitch-pack](workflows/02-pitch-pack.md) | `scripts/omni-brief.mjs`, `scripts/omni-demo-reel.mjs` |
| "Is this business worth pitching?" | [references/prospects.md](references/prospects.md) | `scripts/prospect-check.mjs` |
| Try a demo the way customers will, before anyone sees it | [01-demo-site](workflows/01-demo-site.md), step 10 | `scripts/demo-check.mjs`, `scripts/call-rehearsal.mjs` |
| The owner said yes: make it their real site | [references/go-live.md](references/go-live.md) | `scripts/omni-golive.mjs` |
| Follow up, or stop contacting someone | [references/prospects.md](references/prospects.md) | `scripts/pitch-hub.mjs status`, `dnc` |
| Many demos live at once: emailed briefs, one-click approval, rep sign-in | [references/demo-hub.md](references/demo-hub.md) | `scripts/pitch-hub.mjs` |

## Rules

1. **Creative Studio's shared rules apply here too**, above all: say what something will cost and get a yes before spending.
2. **A demo is a demo.** It says "sample" where a visitor would otherwise be misled, stays out of search engines, and never
   claims to be the business's real site.
3. **Real facts only.** Every hour, price, name and address comes from the business's own pages or listing. Missing stays missing.
4. **People's photos need the owner's yes** before the link leaves your team.
5. **Nothing goes live without a person approving it.** No script here can approve its own work.
6. **Nothing here sends a message.** It drafts; a person reads, changes and sends. Three contacts at most, and none at all to a
   business that asked you to stop.
7. **"Unknown" is an answer.** A check that couldn't run is reported as unknown, never as fine.
