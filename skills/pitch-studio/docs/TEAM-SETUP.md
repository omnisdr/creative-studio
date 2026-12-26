# Team setup: reps and builders

## Reps: the pitch assistant in the Gemini app (recommended, nothing installed)

A rep researches a prospect in their own Gemini app, and the build runs on the reviewer's machine. The rep holds
no keys, installs nothing, and their side bills nothing (it is ordinary Gemini app use on their own plan).

1. **Reviewer, once per rep:** `node scripts/make-gemini-skill.mjs --rep <name> [--reviewer <you>] [--agency <team>]`.
   It writes `omni-pitch-<rep>.zip` (a Gemini app skill: `SKILL.md`, brief guide, example and schema) and
   `pitch-assistant-<rep>.html` (their one-page guide, names filled in) to your Desktop.
2. On gemini.google.com (or the Gemini Mac app): **Customize > Skills > Upload**, pick the zip. Then open the skill's
   menu, **Share**, add the rep's Google account as **Viewer**. They get an email and click **Add skill**. Sharing is
   web-only for now. Gems leave personal accounts on 2026-12-17; skills replace them.
3. Send the rep the guide. They say "new pitch for <business>" in any Gemini chat, answer a few numbered questions,
   and email you the brief with the photos.
4. **Reviewer:** save the email and run [the pitch pack workflow](../workflows/02-pitch-pack.md):
   `omni-brief.mjs import <email.txt> --photos ~/Downloads --slot <worker>@<host>`, approve the one quote, build,
   review, deploy, then send the rep `HANDOFF.md` and the files. They paste the demo link into Gemini for talking
   points and a practice call.

A brief that fails the check prints plain sentences: send them back as-is, and the rep's assistant fixes the brief.

## Builders: Creative Studio with Gemini CLI (Mac or Colab)

This is for a teammate who builds omni demos and creative work with the team's keys, with spend capped
and live deploys gated behind the approver's signature. It takes about 15 minutes.

The Gemini app runs skills as instructions only (no local scripts or image tools), so building runs in **Gemini CLI**.
Gemini CLI signs in with a Google account and comes preinstalled in the Colab terminal. On a shared family plan,
check first whether its usage draws on the same pool as Antigravity.

### What you get
- New pictures, priced and agreed before they are made, and never past `NANO_BANANA_JOB_CAP_USD` for a job ($1 in the keys file).
- Omni demos (a client site, the voice receptionist and the lite CMS) previewed on **localhost for free**.
- Live links are deployed by your reviewer, not you. You send one package file; they preview it locally,
  approve it and deploy it with the team's keys. You never hold Cloudflare or voice keys.

### Option A: your Mac
Your reviewer runs `node scripts/make-builder-kit.mjs --name <you>` and sends you two files:
`creative-studio.zip` and `creative-studio-keys.env` (your key, sent separately).
1. Save both in Downloads and double-click the zip.
2. Open Terminal (⌘ Space, type Terminal, Return), paste this line and press Return:
   ```bash
   bash ~/Downloads/creative-studio/scripts/setup-mac.sh
   ```
   No questions: it reads your name and key from the keys file, moves the key somewhere private, deletes the file,
   installs everything for your user only (no admin password) and opens your welcome guide.
   (If the folder got another name, like `creative-studio 2`, type `bash ` with a space, drag `setup-mac.sh`
   from its `scripts` folder into Terminal, and press Return.)
3. Open a new Terminal window and type `studio`, sign in with Google once, and Gemini does the rest.

The first time you type `studio`, choose "Sign in with Google" with your own account. The key in your keys file is
for images only; Gemini itself never uses it. Run the same line again any time: it updates the kit and never touches your
projects in `~/creative-studio/creative`. Teammates with their own Antigravity can use `--agent antigravity`.

### Option B: Colab (nothing installed on your Mac)
Open a Colab notebook, then open its terminal. Colab sessions are wiped when they end, so keep your work in Drive.
```bash
cd /content && git clone https://github.com/omnisdr/creative-studio && cd creative-studio
node scripts/install.mjs --agent gemini --scope global --with-mcp --with-pitch
export CREATIVE_STUDIO_KEYS=/content/drive/MyDrive/.creative-studio/keys.env   # mount Drive first
gemini
```
Do not paste keys into notebook cells or chat; keep them only in the keys file.

### Sending a demo for review
```bash
node skills/pitch-studio/scripts/omni-demo-deploy.mjs local   --site creative/<slug>/site   # free preview
node skills/pitch-studio/scripts/omni-demo-deploy.mjs package --site creative/<slug>/site --budget 3 --requester <your name>
```
`package` checks the site and writes `creative/<slug>/<slug>-<id>.omnidemo.tgz`. Send that one file to your
reviewer. Don't edit the site while you wait; if you change anything, package it again and resend.

### For the reviewer
Once, make your signing key (keep the private key on your machine; commit `docs/approver.pub.pem`):
```bash
node skills/pitch-studio/scripts/omni-demo-approve.mjs keygen --key ~/.creative-studio/approver.pem --pub docs/approver.pub.pem
```
For each package:
```bash
# 1. unpack, prove the files match the request, lint, and preview on localhost (nothing deployed)
node skills/pitch-studio/scripts/omni-demo-deploy.mjs review --package <file>.omnidemo.tgz
# 2. approve: the budget you sign is the live site's spend cap for paid voice
node skills/pitch-studio/scripts/omni-demo-approve.mjs sign --request creative/<slug>/site/deploy-request.json \
  --key ~/.creative-studio/approver.pem --budget 3 --days 3 --out creative/<slug>/site/approval.json
# 3. deploy with your own Cloudflare keys (CREATIVE_STUDIO_KEYS or your credential wrapper)
node skills/pitch-studio/scripts/omni-demo-deploy.mjs deploy --site creative/<slug>/site \
  --approval creative/<slug>/site/approval.json --pubkey docs/approver.pub.pem
```
**If you deploy through your own deploy lane** (one registered Worker per builder), skip steps 2 and 3:
`review --package <file> --into creative/<builder>-demo/site --slot <builder>-demo@<host>` moves the demo onto that
fixed Worker and host and sets its budget; then run your lane. Each approved demo replaces the last one in the slot.

Any edit after signing voids the approval. When the site reaches its budget, paid voice stops and the demo
falls back to free browser voice, so it keeps working at $0.
