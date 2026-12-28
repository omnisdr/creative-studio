// Finding what's missing and installing it, only after a yes. Free, and it never installs anything on this computer.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "setup" }), { t, TMP } = h, DOCTOR = path.join(CORE, "scripts/doctor.mjs");
const { howTo } = await h.imp("scripts/lib/setup.mjs"), D = await h.imp("scripts/doctor.mjs"), H = await h.imp("scripts/lib/http.mjs");
const WIN = { os: "windows", winget: true }, MAC = { os: "mac", arch: "arm64", brew: "/opt/homebrew/bin/brew" }, APT = { os: "linux", arch: "x64", packages: "apt-get", root: false, sudo: false };

console.log("# the right command for each computer");
await t("Windows and a Mac with Homebrew: the assistant can do it after a yes", () => {
  for (const s of [WIN, MAC]) for (const id of ["node", "ffmpeg", "chrome"]) { const r = howTo(id, s); assert.equal(r.by, "assistant"); assert.match(r.command, /^(winget install --id \S+ -e|\/opt\/homebrew\/bin\/brew install)/); }
});
await t("a command that may want a password is for the person to paste, and root needs no sudo", () => {
  for (const id of ["node", "ffmpeg", "chrome"]) { assert.equal(howTo(id, APT).by, "person"); assert.match(howTo(id, APT).command, /sudo/); const r = howTo(id, { ...APT, root: true, sudo: true }); assert.equal(r.by, "assistant"); assert.ok(!/sudo/.test(r.command), r.command); }
});
await t("a computer we have no command for gets a download page, never a wrong command", () => {
  for (const s of [{ os: "windows", winget: false }, { os: "linux", packages: null }, { os: "freebsd" }]) for (const id of ["node", "ffmpeg", "chrome"]) { const r = howTo(id, s); assert.equal(r.command, null); assert.equal(r.by, "person"); assert.match(r.link, /^https:/); }
  assert.equal(howTo("ffmpeg", { os: "linux", packages: "dnf", fedora: false }).command, null);
});
await t("Node commands in the setup guide are the ones the code gives", () => {
  const g = h.read("workflows/00-setup.md").replace(/\\\|/g, "|"); for (const s of [WIN, APT]) assert.ok(g.includes(howTo("node", s).command), howTo("node", s).command);
});

console.log("\n# nothing without a yes");
const fakeRow = (id, s, name) => ({ level: "video", name, ok: false, fix: howTo(id, s).command, gives: "video", install: howTo(id, s) });
await t("the plan separates what the assistant installs from what the person pastes", () => {
  const p = D.planText([fakeRow("chrome", MAC, "Chrome"), fakeRow("ffmpeg", APT, "ffmpeg")]); assert.ok(p.indexOf("after a yes") < p.indexOf("Chrome")); assert.ok(p.indexOf("Chrome") < p.indexOf("their own terminal")); assert.ok(p.indexOf("their own terminal") < p.indexOf("apt-get"));
});
await t("an unknown tool is refused by name", () => { const r = h.node([DOCTOR, "--install", "banana", "--yes"]); assert.equal(r.status, 1); assert.match(r.stderr, /banana/); });
await t("Homebrew's standard ffmpeg, which has no webp, counts as ready", () => assert.ok(!/libwebp/.test(fs.readFileSync(DOCTOR, "utf8"))));

// A pretend Linux computer: its apt-get "installs" a pretend ffmpeg, and writes down that it was called.
if (process.platform === "linux") await t("without --yes it only shows the plan; with it, it installs and looks again", () => {
  const bin = path.join(TMP, "bin"), log = path.join(TMP, "apt.log"); fs.mkdirSync(bin); const put = (n, s) => fs.writeFileSync(path.join(bin, n), `#!/bin/sh\n${s}\n`, { mode: 0o755 });
  put("sudo", 'case "$1" in -n) shift;; esac; [ "$1" = true ] || "$@"');
  put("apt-get", `echo "$@" >> "${log}"; [ "$1" = install ] || exit 0; for n in ffmpeg ffprobe; do printf '#!/bin/sh\\necho libx264 xfade zoompan psnr\\n' > "${bin}/$n"; /bin/chmod +x "${bin}/$n"; done`);
  const go = (...a) => h.node([DOCTOR, "--install", "ffmpeg", ...a], { env: { HOME: TMP, PATH: bin, CREATIVE_STUDIO_DATA: path.join(TMP, "none") } });
  let r = go(); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Nothing has been installed/); assert.match(r.stdout, /apt-get install -y ffmpeg/); assert.ok(!fs.existsSync(log), "apt-get ran without a yes");
  r = go("--yes"); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /ffmpeg: installed and found/); assert.match(fs.readFileSync(log, "utf8"), /install -y ffmpeg/);
  put("apt-get", "exit 1"); fs.rmSync(path.join(bin, "ffmpeg")); r = go("--yes"); assert.equal(r.status, 1); assert.match(r.stdout, /didn't work/); assert.ok(!/installed and found/.test(r.stdout));
});

if (process.platform === "darwin") await t("an app opened from the Dock still finds what Homebrew installed", async () => {
  const brew = path.join(TMP, "brew"), { ffmpegBin } = await h.imp("scripts/lib/media.mjs"), keep = { PATH: process.env.PATH, HOMEBREW_PREFIX: process.env.HOMEBREW_PREFIX }; fs.mkdirSync(path.join(brew, "bin"), { recursive: true }); fs.writeFileSync(path.join(brew, "bin/ffmpeg"), "");
  try { process.env.PATH = "/usr/bin:/bin"; process.env.HOMEBREW_PREFIX = brew; assert.equal(ffmpegBin(), path.join(brew, "bin/ffmpeg")); }
  finally { for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

console.log("\n# newer Node versions");
await t("special connections are built from Node's real pool, not the look-alike Node 26 leaves in the old place", async () => {
  const p = await H.wayOut("https://api.example.com/x", true); assert.ok(p, "no pool"); assert.ok(!/wrapper/i.test(p.constructor.name), p.constructor.name); assert.equal(typeof p.dispatch, "function");
});
h.done();
