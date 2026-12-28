// How to add each missing tool on this computer: one command to copy, and who should run it. Looks only; installs nothing.
//   by "assistant": the assistant can run it after a yes (Windows or macOS may still show its own "allow this?" window)
//   by "person": it asks for the computer's password, which never goes through the chat, so the person pastes it themselves
// Sources: winget-pkgs (Gyan.FFmpeg, Google.Chrome, OpenJS.NodeJS.LTS), brew.sh, rpmfusion.org, github.com/nodesource/distributions,
// google.com/chrome. Checked 28 December 2026.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const onPath = (name, env = process.env) => (env.PATH || env.Path || "").split(path.delimiter).map((d) => d && path.join(d, name)).find((f) => f && fs.existsSync(f)) || null;

/** What this computer has to install things with. */
export function look(env = process.env) {
  if (process.platform === "win32") return { os: "windows", winget: spawnSync("winget", ["--version"], { stdio: "ignore" }).status === 0 };
  if (process.platform === "darwin") return { os: "mac", arch: process.arch, brew: onPath("brew", env) || ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].find((f) => fs.existsSync(f)) || null };
  const root = process.getuid?.() === 0;
  return { os: "linux", arch: process.arch, packages: ["apt-get", "dnf", "pacman"].find((n) => onPath(n, env)) || null, fedora: fs.existsSync("/etc/fedora-release"),
    root, sudo: root || spawnSync("sudo", ["-n", "true"], { stdio: "ignore" }).status === 0 };
}

const NAMES = { node: "Node.js", ffmpeg: "ffmpeg", chrome: "Google Chrome" };
const LINKS = { node: "https://nodejs.org/en/download", ffmpeg: "https://ffmpeg.org/download.html", chrome: "https://www.google.com/chrome/" };
const WINGET = { node: "OpenJS.NodeJS.LTS", ffmpeg: "Gyan.FFmpeg", chrome: "Google.Chrome" };
const BREW = { node: "node", ffmpeg: "ffmpeg", chrome: "--cask google-chrome" };
const LINUX = {
  "apt-get": {
    node: () => "curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash - && sudo apt-get install -y nodejs",
    ffmpeg: () => "sudo apt-get update && sudo apt-get install -y ffmpeg",
    chrome: (s) => (s.arch === "x64" ? "curl -fsSLo /tmp/google-chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && sudo apt-get update && sudo apt-get install -y /tmp/google-chrome.deb" : "sudo apt-get update && sudo apt-get install -y chromium"),
  },
  dnf: {
    node: () => "sudo dnf install -y nodejs npm",
    // Fedora's own ffmpeg-free can't write H.264, which every video here uses.
    ffmpeg: (s) => (s.fedora ? "sudo dnf install -y https://mirrors.rpmfusion.org/free/fedora/rpmfusion-free-release-$(rpm -E %fedora).noarch.rpm && sudo dnf install -y ffmpeg --allowerasing" : null),
    chrome: (s) => (s.arch === "x64" ? "sudo dnf install -y https://dl.google.com/linux/direct/google-chrome-stable_current_x86_64.rpm" : "sudo dnf install -y chromium"),
  },
  pacman: {
    node: () => "sudo pacman -S --needed --noconfirm nodejs npm",
    ffmpeg: () => "sudo pacman -S --needed --noconfirm ffmpeg",
    chrome: () => "sudo pacman -S --needed --noconfirm chromium",
  },
};

/** One tool on one kind of computer. No command means there's only a download page to offer. */
export function howTo(id, s = look()) {
  const out = { id, name: NAMES[id], command: null, by: "person", link: LINKS[id] };
  if (s.os === "windows" && s.winget) return { ...out, by: "assistant", command: `winget install --id ${WINGET[id]} -e --source winget --accept-package-agreements --accept-source-agreements` };
  if (s.os === "mac") {
    if (s.brew) return { ...out, by: "assistant", command: `${s.brew} install ${BREW[id]}` };
    // Only ffmpeg is worth adding Homebrew for: Chrome and Node have ordinary installers.
    if (id === "ffmpeg") return { ...out, command: `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" && ${s.arch === "arm64" ? "/opt/homebrew" : "/usr/local"}/bin/brew install ffmpeg` };
  }
  if (s.os === "linux") {
    const command = LINUX[s.packages]?.[id]?.(s) || null;
    return { ...out, command: command && s.root ? command.replace(/\bsudo (-E )?/g, "") : command, by: command && s.sudo ? "assistant" : "person" };
  }
  return out;
}
/** The same thing as one line for the report. */
export const fixLine = (h) => h.command || `Download it from ${h.link} and run the installer.`;
