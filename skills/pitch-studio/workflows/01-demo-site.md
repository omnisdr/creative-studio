# 01 · Demo site: a prospect's own site, with booking and the owner's view behind one switch

`<skill>` is the pitch-studio folder; `<creative-studio>` is the creative-studio folder beside it.

> **Standalone:** the demo kit, scaffold and local hosting need no key. Without image tools it uses the business's own photos and SVG; fill every fact from the business's pages or mark it not confirmed (`<creative-studio>/references/standalone-mode.md`).

Builds a pitch demo for one real local business (salon, studio, clinic, shop with bookable time). There are two
faces behind one switch at the bottom of the page:
- **Client site.** The business's own premium site, rebuilt from its real facts, with an online booking funnel.
- **Omni-App.** The owner's side: today's numbers, a resource calendar, a call log and a voice receptionist demo.

Bookings made on the site land in the calendar live (shared `localStorage`), so a prospect sees both sides in one
minute. Everything renders from one `business.json` through the kit in
[templates/omni-demo/](../templates/omni-demo/README.md); no business fact lives in code.

Chain: [brand kit](../../creative-studio/workflows/01-brand-kit.md) → NB3 hero plates → scaffold → [web UI](../../creative-studio/workflows/08-web-ui.md) craft floor → voice Worker → link-preview card → deploy.

## Intake

Inventory first: `creative/<slug>/job.md`, `creative/<slug>/business.json`, `BRAND.md`, the target's URL, photos the user
attached. Ask only what is missing.

**Builder installs** (`~/.creative-studio/team.json` exists): ask Q1 and Q2 only. Q3 is **Yes** (the live demo gets the
AI voice once the reviewer deploys it; the local preview uses the free browser voice, which is fine to try) and Q4 is
**local now, then send for review**. Don't mention hosting, Workers or keys to them.

**Q1** · header `Source`
> "Where do the business facts come from?"
> - **Their website (Recommended)** — "I read their pages and copy only checked facts, paraphrased"
> - **Their Google / Yelp listing** — "Hours, address, phone and services from the listing"
> - **You'll paste them** — "You give me the menu, hours and staff"

**Q2** · header `Photos`
> "Which photos can the demo use?"
> - **Their own photos (Recommended)** — "Instagram posts and site photos; they sign off before anyone else sees it"
> - **NB3 plates only** — "Generated hero art from their real space, no people"
> - **Mix** — "NB3 hero plates plus their real gallery and team photos"

**Q3** · header `Voice`
> "Include the live voice receptionist?"
> - **Yes, AI voice (Recommended)** — "A real conversation, on Cloudflare's built-in AI; costs cents per demo call, with a cap"
> - **Rules only** — "Free scripted receptionist in the browser, no Worker secret"

**Q4** · header `Host`
> "Where should the demo live?"
> - **Preview subdomain (Recommended)** — "A Cloudflare Worker on a preview subdomain, noindex"
> - **Local only** — "Serve it on this machine for a screen-share"

## Decide

- **Facts are real or absent.** Every service, price, hour, staff name and address comes from the source, paraphrased.
  If two sources disagree (two hour blocks, say), pick the one that agrees with a second source, note it in `job.md`
  and flag it for the owner. A missing fact (no contact form, no email) stays missing; never invent one.
- **The menu is sample pricing.** The footer says "Sample menu and prices, not the live site", and the kit keeps it.
- **Photos of people** (owner, team, clients) need the owner's sign-off before the link goes past the user.
  Record that in `job.md` under "Not checked" until it is done.
- **Category split:** one menu tab per thing a client books separately (lashes and brows apart, not "Lashes &
  brows"). At most four categories: the calendar has four tones. Retail or drinks go in `extras` as their own tab.
- **`resources`** are what gets booked (chairs, rooms, bays); `categories[].uses` says which resource type serves it.
- **Brand** comes from their logo and site (run the brand-kit workflow if there is no `BRAND.md`): warm ground, near-black ink, one
  accent, a display face plus Geist. The kit's look is the floor; a brand changes values, not structure.
- **Cost gate.** Two NB3 images at 2K (desktop plate, then 9:16 mobile recompose) (`spend.mjs estimate <job> --images 2@2K`). Show it and get a yes
  before the first call. The voice demo bills per call on the Cloudflare account, up to the demo's budget; say so when Q3 is yes.

## Steps

0. **Worth it?** For a business nobody has spoken to yet, do the three checks in
   [prospects.md](../references/prospects.md) first: not on the do-not-contact list, still open, and what is wrong with
   their site today.
1. **Ledger.** Create `creative/<slug>/job.md` from [job-template.md](../../creative-studio/references/job-template.md). Log sources, spend and
   every round there.
2. **Facts.** Copy [business.example.json](../templates/omni-demo/business.example.json) to `creative/<slug>/business.json`.
   Fill it from the source, then run the check (exits 1 and names each problem):
   ```
   node <skill>/scripts/omni-demo-scaffold.mjs --biz creative/<slug>/business.json --check
   ```
3. **Images** into `creative/<slug>/img/`: `logo.png` (transparent, used as a CSS mask, so any colour works), gallery
   posts, team and space photos at their real sizes. Keep the source photos; never upscale someone's portrait.
4. **Hero plates** (after the cost yes). Desktop: `nano_banana_generate` · `intent: "product-hero"` ·
   `referenceImages: [their space photos, the owner photo if approved]` · `aspectRatio: "16:9"` · `imageSize: "2K"`,
   prompt from the **Style preamble template** plus the **Scene template**: their real room, the owner blended in on
   the right third, the left third quiet for the logo and headline. Then mobile: the same call with the approved desktop
   plate first in `referenceImages`, `aspectRatio: "9:16"`, "recompose, same room, same person". Save
   `hero.jpg` (≈2200 wide) and `hero-mobile.jpg` (1080×1920). Open both before going on.
5. **Link-preview card.** Crop the desktop plate to `og.jpg` at 1200×630 (under 300 KB):
   `ffmpeg -i hero.jpg -vf "scale=1200:-2,crop=1200:630" -q:v 3 og.jpg`. No ffmpeg (a Mac out of the box)? macOS ships `sips`:
   `sips --resampleWidth 1200 hero.jpg --out og.jpg && sips --cropToHeightWidth 630 1200 -s formatOptions 75 og.jpg`.
6. **Scaffold.**
   ```
   node <skill>/scripts/omni-demo-scaffold.mjs --biz creative/<slug>/business.json --img creative/<slug>/img --out creative/<slug>/site
   ```
   Exit 3 lists missing images or unfilled tokens; fix and re-run with `--force`. Optional sections switch on by
   data: `gallery` (2+ posts → 3D carousel beside the menu), `place` (4-photo mosaic), `about`, `team`.
7. **Serve and look.** `node serve-check.mjs 4173` in `site/`, then check 1280 wide and 390×844 (step 9 gates).
8. **Polish pass** with the [web UI](../../creative-studio/workflows/08-web-ui.md) craft floor. Change `brand.css` values, copy in `business.json`, and
   layout in the kit only when the fix belongs to every future demo (then fix the template, not the copy).
9. **Lint.** `node <creative-studio>/scripts/craft-lint.mjs creative/<slug>/site/public/index.html --render --out creative/<slug>/qa`.
   If `--render` can't start (no `playwright-core` or Chrome), run it without `--render` and check the page yourself at
   1280 wide and phone size in the local preview.
10. **Try it like a customer.** Free, about half a minute:
   ```
   node <skill>/scripts/demo-check.mjs creative/<slug>/site --biz creative/<slug>/business.json --shots creative/<slug>/qa
   node <skill>/scripts/call-rehearsal.mjs creative/<slug>/site --out creative/<slug>/qa/calls.md
   ```
   Fix every FAIL and run it again. Decide each "look" yourself, from the screenshots. Report every "unknown" to the user
   as not checked. Read `calls.md` for tone: the script only checks that what was said is true.
11. **Voice (Q3 yes).** The Worker is `site/src/worker.js`; its rules come from `src/business.js`. It answers with
   Cloudflare's own model, so no other key is needed. To use Claude instead, put that key in as a Worker secret with
   `site/scripts/put-claude-secret.mjs`, run through your credential wrapper. Never put a key in a file. Once it is
   published, run the rehearsal again with `--url https://<host>/` so the AI itself is tried, not only the backup rules.
12. **Ship.** Who deploys depends on the keys file:
   - **Builder (no `CLOUDFLARE_API_TOKEN`): never deploy, never ask for Cloudflare keys.** When they say "send it",
     "ship it" or "send it for review", run `node <skill>/scripts/omni-demo-deploy.mjs package --site creative/<slug>/site
     --budget 3 --requester "<their name>"` yourself, then tell them in one line which file to send and that the site is
     frozen until it is approved (any change: package again). Don't show them the command.
   - **Reviewer (has deploy keys):** `review --package <file>` (unpacks, checks the hash, lints, serves on localhost),
     then `omni-demo-approve.mjs sign` with the budget, then `deploy --approval … --pubkey docs/approver.pub.pem`.
     With a registered deploy slot instead: `review --package <file> --into creative/<slot>/site --slot <worker>@<host>`,
     then the user's deploy lane. DNS stays a human step. If a private `references/omni-demo.local.md` exists, follow its lane.
   - "Show me the demo" means `omni-demo-deploy.mjs local --site creative/<slug>/site`, then give the localhost link.

### Standards this workflow keeps (from approved rounds)

- Logo above the headline, masked in the accent gradient; owner or real space in the hero plate, never stock.
- Mobile gets its own 9:16 plate through `<picture>` at ≤860px; desktop never downloads it.
- Gallery is a 3D Instagram-style carousel with no card borders; menu categories are separate tabs.
- "Call now" sits beside every Book button (header pill, hero, visit) and opens the call demo; the voice receptionist
  pitch (what it does, numbers) lives in the Omni-App tab, not on the client's site. `callButtons: false` hides them.
- Booking is a centred native `<dialog>`: four steps, direction-aware transitions, closed days disabled, drawn check.
- Visit: map in the left column above "Reserve your …", the facts list (`dl`) beside it.
- `noindex` everywhere, robots allow only link-preview bots, Open Graph card present, footer names the agency.

## Verify

- [ ] `--check` passes and every value is traceable to the source (spot-check hours, address, three prices)
- [ ] `craft-lint.mjs` exits 0; 1280 and 390×844 show no horizontal overflow, Omni-App included (all four tabs)
- [ ] `demo-check.mjs` and `call-rehearsal.mjs` exit 0, or what they couldn't check is on the "not checked" list
- [ ] Booking end to end: pick service, day, time, details, confirm; the slot is gone on a re-open and appears in the
      Omni-App calendar; a closed day shows "Closed" and cannot be picked
- [ ] Call demo: typed "what are your hours" answers with `hours.spoken`; a booking request books a real free slot;
      "can I talk to <owner>" takes a message that shows in the call log
- [ ] Switch flips both ways; Reset demo data restores the seed; nothing from the example business remains (`grep` its name)
- [ ] After deploy: `curl -A facebookexternalhit/1.1 https://<host>/` returns 200 with `og:image`, and the image URL
      returns 200. A 403 means bot protection on the zone is blocking Meta; fix that at the zone, not in robots.txt.
      Meta caches the first scrape: re-scrape in its Sharing Debugger or share `?v=2`
- [ ] `job.md` lists what is not checked (real-mic phone test, owner's photo sign-off, Instagram app card)

## Outputs

`creative/<slug>/site/` (deployable Worker root), `business.json`, `img/`, `qa/`, `job.md` with spend. Report the URL
or local command, spend, and the not-checked list. Offer 3-option revision: **(a) Facts or copy** (edit `business.json`,
re-scaffold, $0), **(b) Visual** (hero plate edit with a Keep Clause, or a carousel/menu tweak), **(c) Ship** (deploy and
send the preview link for the user to send). When the owner says yes, go to [go-live.md](../references/go-live.md). Round-3 stop rule applies.
