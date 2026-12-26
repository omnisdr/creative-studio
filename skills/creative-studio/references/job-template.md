# Job Ledger — `<slug>`

> Saved at `creative/<slug>/job.md`. Read by Step 0 so any later session can resume mid-loop ("continue my <slug>").

- **Goal / Workflow:** `<02-product-shots | 03-layers | 04-scroll-site | 05-ad-creatives | 06-video-edit | 07-promo-video | 08-web-ui>`
- **Status:** `<discover | define | create | revising | complete>`
- **Money:** `node scripts/spend.mjs receipt <slug>` is the only record. Don't keep a second one here
- **Brand / System:** `<BRAND.md / DESIGN.md path or none>`

## Brief
- **Audience & outcome:** `<one line>`
- **Real assets / inputs:** `<paths>`
- **Hard rules / must keep:** `<constraints>`

## Revision Ledger (Edit-First · Round-3 Convergence Stop)
| Round | User Ask | Targeted Edit (Never Blind Re-Roll) | Cost | Verdict |
| :-: | :--- | :--- | :-: | :--- |
| 1 | Initial build | `<tool / script / files>` | `$0.00` | `<keep / revise>` |

> **Round-3 Stop Rule:** If Round 3 still has not converged, stop generating, show the diff of asks across Rounds 1–3, and re-intake the brief before spending another dollar.

## Decisions (overturn any one of them)
- DECISION: `<picture / layout / words / music: what we chose, and why>`

## Keepers & Handoff
- **Approved finals:** `node scripts/finish.mjs approve <job folder> <files> --words "…"` (a changed file needs a new yes)
- **Learned:** `node scripts/notes.mjs asks <this file>` lists what the user changed. Offer each as a rule; save only what they agree to
- **Next-deliverable offer:** `<e.g., upscale keepers to 4K, build layered hero (03), multi-ratio ads (05), or promo reel (07)>`
