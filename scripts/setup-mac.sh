#!/usr/bin/env bash
# Creative Studio: guided Mac setup for a builder. No admin password needed.
#   Hands-free (run by the builder's Antigravity agent):  bash scripts/setup-mac.sh --auto
#   From an unzipped copy:  bash ~/Downloads/creative-studio/scripts/setup-mac.sh
#   Options: --auto (no questions; needs the starter keys file)  --agent antigravity|gemini|both  --keys <file>
# Starter keys file (made by the reviewer with scripts/make-builder-kit.mjs): creative-studio-keys.env holding
# GEMINI_API_KEY, BUILDER_NAME and REVIEWER_NAME. Setup looks next to this kit, then in Downloads and Desktop, moves the
# key into ~/.creative-studio/keys.env (private) and deletes the starter file.
#   From GitHub:            curl -fsSL https://raw.githubusercontent.com/omnisdr/creative-studio/main/scripts/setup-mac.sh | bash
# Safe to run again: it updates the kit, keeps your work in ~/creative-studio/creative, and skips what is done.
# Node comes from nvm (https://github.com/nvm-sh/nvm, official install script) when missing, so nothing needs an admin password.
set -Eeuo pipefail

AUTO=""; AGENT=""; STARTER=""
while [ $# -gt 0 ]; do
  case "$1" in
    --auto) AUTO=1 ;;
    --agent) AGENT="${2:-}"; shift ;;
    --keys) STARTER="${2:-}"; shift ;;
  esac; shift
done
AGENT="${AGENT:-gemini}"
case "$AGENT" in antigravity|gemini|both) ;; *) echo "--agent must be antigravity, gemini or both"; exit 2 ;; esac
WANT_CLI=""; [ "$AGENT" != antigravity ] && WANT_CLI=1

REPO="${CREATIVE_STUDIO_REPO:-https://github.com/omnisdr/creative-studio}"
HOME_DIR="${CREATIVE_STUDIO_HOME:-$HOME/creative-studio}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." 2>/dev/null && pwd || true)"
LOCAL_COPY=""; [ -n "$HERE" ] && [ -d "$HERE/skills/creative-studio" ] && LOCAL_COPY="$HERE"
CS_DIR="$HOME/.creative-studio"; KEYS="$CS_DIR/keys.env"; TEAM="$CS_DIR/team.json"; LOG="$CS_DIR/setup.log"
NVM_VERSION="v0.40.3"
TTY="${CREATIVE_STUDIO_TTY:-/dev/tty}"  # where answers are read from (overridable for tests)
TTY_OUT="${CREATIVE_STUDIO_TTY_OUT:-$TTY}"  # where questions are shown
mkdir -p "$CS_DIR"; chmod 700 "$CS_DIR"; : > "$LOG"

b=$'\033[1m'; d=$'\033[2m'; g=$'\033[38;5;179m'; ok=$'\033[38;5;114m'; bad=$'\033[38;5;174m'; r=$'\033[0m'
step() { printf "\n${g}◆${r} ${b}%s${r}\n" "$1"; }
done_() { printf "  ${ok}✓${r} %s\n" "$1"; }
note() { printf "  ${d}%s${r}\n" "$1"; }
ask() { [ -n "$AUTO" ] && return 0; local a; printf "  %s " "$1" > "$TTY_OUT"; IFS= read -r a < "$TTY" || true; printf "%s" "$a"; }
oops() {
  printf "\n  ${bad}✗ Something went wrong in that step.${r}\n"
  note "Nothing is broken; just run the same command again. If it happens twice,"
  note "send your reviewer this file: $LOG"
  printf "\n"
}
trap oops ERR
quiet() { "$@" >>"$LOG" 2>&1; }

[ -n "$AUTO" ] || clear 2>/dev/null || true
printf "\n${g}  ✦  Creative Studio${r}\n${d}  premium sites, demos and creative, built by talking to Gemini${r}\n"
printf "${d}  About 5 minutes. You can stop and run it again any time.${r}\n"

# Starter keys file from the reviewer: first match wins.
if [ -z "$STARTER" ]; then
  for f in "${LOCAL_COPY:-/nonexistent}"/creative-studio-keys*.env "${LOCAL_COPY:-/nonexistent}"/creative-studio-keys*.txt \
           "$HOME"/Downloads/creative-studio-keys*.env "$HOME"/Downloads/creative-studio-keys*.txt \
           "$HOME"/Desktop/creative-studio-keys*.env "$HOME"/Desktop/creative-studio-keys*.txt; do
    [ -f "$f" ] && { STARTER="$f"; break; }
  done
fi
starter_val() { [ -n "$STARTER" ] && sed -n "s/^$1=//p" "$STARTER" | tr -d '\r' | head -1 | sed "s/^[\"']//; s/[\"']$//"; }

step "1 of 6 · About you"
NAME=""; REVIEWER=""
if [ -n "$STARTER" ]; then NAME="$(starter_val BUILDER_NAME)"; REVIEWER="$(starter_val REVIEWER_NAME)"; fi
if [ -z "$NAME" ] && [ -f "$TEAM" ]; then
  NAME="$(sed -n 's/.*"builder": *"\([^"]*\)".*/\1/p' "$TEAM")"; REVIEWER="$(sed -n 's/.*"reviewer": *"\([^"]*\)".*/\1/p' "$TEAM")"
fi
[ -n "$NAME" ] || NAME="$(ask "Your first name:")"
[ -n "$REVIEWER" ] || REVIEWER="$(ask "Who reviews your demos before they go live (first name):")"
NAME="${NAME:-friend}"; REVIEWER="${REVIEWER:-your reviewer}"
# Letters, spaces, dots and hyphens only: the name is written into ~/.zshrc and JSON.
NAME="$(printf %s "$NAME" | tr -cd "A-Za-z .'-" | cut -c1-30)"; REVIEWER="$(printf %s "$REVIEWER" | tr -cd "A-Za-z .'-" | cut -c1-30)"
NAME="${NAME:-friend}"; REVIEWER="${REVIEWER:-your reviewer}"
printf '{ "builder": "%s", "reviewer": "%s" }\n' "$NAME" "$REVIEWER" > "$TEAM"
done_ "Hi $NAME. Demos go to $REVIEWER for review before anything is live."

step "2 of 6 · Apple developer tools"
if xcode-select -p >/dev/null 2>&1; then done_ "Ready"
elif [ -n "$LOCAL_COPY" ]; then done_ "Not needed for this install"
else
  note "A macOS window will ask to install the command line tools."
  note "Click Install, wait for it to finish (a few minutes), then run this same command again."
  xcode-select --install >/dev/null 2>&1 || true; trap - ERR; exit 0
fi

step "3 of 6 · Node.js"
export NVM_DIR="$HOME/.nvm"
load_nvm() { set +eu; . "$NVM_DIR/nvm.sh" >/dev/null 2>&1; set -eu; }  # nvm.sh is not safe under set -eu
[ -s "$NVM_DIR/nvm.sh" ] && load_nvm
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [ "$(node_major)" -ge 22 ]; then done_ "Node $(node -v) ready"
else
  note "Installing Node 22 just for your user…"
  [ -s "$NVM_DIR/nvm.sh" ] || quiet bash -c "curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/$NVM_VERSION/install.sh | PROFILE=/dev/null bash"
  load_nvm; set +eu; nvm install 22 >>"$LOG" 2>&1; nvm alias default 22 >>"$LOG" 2>&1; set -eu
  [ "$(node_major)" -ge 22 ] || { oops; exit 1; }
  done_ "Node $(node -v) installed"
fi

step "4 of 6 · Gemini CLI"
NPM_GLOBAL=""
if [ -z "$WANT_CLI" ]; then done_ "Not needed: you're using Antigravity"
elif command -v gemini >/dev/null 2>&1; then done_ "Ready"
else
  note "Installing Google's Gemini CLI…"
  if ! quiet npm install -g @google/gemini-cli; then
    # npm's global folder needs admin on some Macs; use one in your home folder instead.
    NPM_GLOBAL="$HOME/.npm-global"; mkdir -p "$NPM_GLOBAL"
    quiet npm install -g --prefix "$NPM_GLOBAL" @google/gemini-cli
    export PATH="$NPM_GLOBAL/bin:$PATH"
  fi
  done_ "Installed"
fi

step "5 of 6 · Your key"
STARTER_KEY="$(starter_val GEMINI_API_KEY || true)"
if [ -n "$STARTER_KEY" ]; then
  ( umask 077; printf 'GEMINI_API_KEY=%s\nNANO_BANANA_JOB_CAP_USD=1\n' "$STARTER_KEY" > "$KEYS" ); unset STARTER_KEY
  rm -f "$STARTER"; done_ "Key saved privately (and the file you were sent is cleaned up)"
elif [ -f "$KEYS" ] && grep -q '^GEMINI_API_KEY=.' "$KEYS"; then done_ "Already saved (to replace it, delete $KEYS and run this again)"
elif [ -n "$AUTO" ]; then
  printf "\n  ${bad}✗ I need your keys file to finish.${r}\n"
  note "Ask $REVIEWER for creative-studio-keys.env, save it in Downloads, then say \"set me up\" again."
  trap - ERR; exit 3
else
  note "Paste the Gemini key $REVIEWER sent you, then press Return."
  note "It stays hidden as you paste, and it only lives on this Mac."
  printf "  key: "; IFS= read -rs KEY < "$TTY" || true; printf "\n"
  if [ -z "${KEY:-}" ]; then note "No key entered. Run this again when you have it."; trap - ERR; exit 1; fi
  ( umask 077; printf 'GEMINI_API_KEY=%s\nNANO_BANANA_JOB_CAP_USD=1\n' "$KEY" > "$KEYS" ); unset KEY
  done_ "Saved privately"
fi

step "6 of 6 · Creative Studio"
if [ -n "$LOCAL_COPY" ] && [ "$LOCAL_COPY" != "$HOME_DIR" ]; then
  mkdir -p "$HOME_DIR"
  # Update the kit in place; your projects in creative/ are never touched.
  quiet rsync -a --delete --exclude "/creative/" --exclude "node_modules/" --exclude ".git/" "$LOCAL_COPY/" "$HOME_DIR/"
  done_ "Installed to $HOME_DIR"
elif [ -n "$LOCAL_COPY" ]; then done_ "Using $HOME_DIR"
elif [ -d "$HOME_DIR/.git" ]; then quiet git -C "$HOME_DIR" pull --ff-only; done_ "Updated to the latest version"
else quiet git clone "$REPO" "$HOME_DIR"; done_ "Downloaded to $HOME_DIR"; fi
mkdir -p "$HOME_DIR/creative"
note "Connecting the image tools to Gemini…"
case "$AGENT" in antigravity) AGENTS=antigravity ;; gemini) AGENTS=gemini ;; both) AGENTS=antigravity,gemini ;; esac
CREATIVE_STUDIO_KEYS="$KEYS" CREATIVE_STUDIO_ABS_NODE=1 quiet node "$HOME_DIR/scripts/install.mjs" --agent "$AGENTS" --scope global --with-mcp --with-pitch
done_ "Skills and image tools connected"

if [ -n "$WANT_CLI" ]; then
# Fewer "Allow?" prompts: auto-allow only the kit's own scripts, the image server (spend-capped by the keys file)
# and file writes inside your projects folder. Everything else still asks. Policy engine:
# https://geminicli.com/docs/reference/policy-engine.md (user tier; the workspace tier is not active yet)
mkdir -p "$HOME/.gemini/policies"
cat > "$HOME/.gemini/policies/creative-studio.toml" <<EOF
# Written by Creative Studio setup-mac.sh; rewritten on every run.
[[rule]]
toolName = "run_shell_command"
commandPrefix = ["node skills/creative-studio/scripts/", "node $HOME_DIR/skills/creative-studio/scripts/", "node $HOME/.gemini/skills/creative-studio/scripts/", "node ~/.gemini/skills/creative-studio/scripts/", "node skills/pitch-studio/scripts/", "node $HOME_DIR/skills/pitch-studio/scripts/", "node $HOME/.gemini/skills/pitch-studio/scripts/", "node ~/.gemini/skills/pitch-studio/scripts/", "node serve-check.mjs", "open http://localhost", "open -R $HOME_DIR/creative/"]
decision = "allow"
priority = 100

[[rule]]
mcpName = "nano-banana"
toolName = "*"
decision = "allow"
priority = 100

[[rule]]
toolName = "write_file"
argsPattern = '"file_path":\s*"$HOME_DIR/creative/'
decision = "allow"
priority = 100

[[rule]]
toolName = "replace"
argsPattern = '"file_path":\s*"$HOME_DIR/creative/'
decision = "allow"
priority = 100
EOF
# Gemini CLI 0.73 rejects an mcpName rule without toolName (verified live), hence toolName = "*" above.
# Trust the studio folder up front so the image tools are on from the first launch (one less question).
CS_HOME="$HOME_DIR" node -e '
  const fs = require("fs"), p = require("os").homedir() + "/.gemini/trustedFolders.json";
  let t = {}; try { t = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
  t[process.env.CS_HOME] = "TRUST_FOLDER"; fs.writeFileSync(p, JSON.stringify(t, null, 2) + "\n");'
done_ "Gemini will only ask before things outside your projects"
fi

# Shell setup for every install: Node (nvm) and the keys path for any terminal, including the agent's own.
STUDIO_FN=""
if [ -n "$WANT_CLI" ]; then
  # Gemini itself signs in with the builder's own Google account; the API key in the keys file is for images only.
  STUDIO_FN="studio() {
  cd \"$HOME_DIR\" || return
  [ -d .git ] && git pull -q --ff-only 2>/dev/null
  if [ \$# -eq 0 ]; then gemini -i \"Hi, I'm $NAME. Welcome me to Creative Studio and show me what I can make.\"
  else gemini \"\$@\"; fi
}"
fi
RC="$HOME/.zshrc"; touch "$RC"
# Rewrite our block each run so updates to the launcher land.
if grep -q "# >>> creative-studio" "$RC"; then
  sed -i '' '/# >>> creative-studio/,/# <<< creative-studio/d' "$RC"
fi
cat >> "$RC" <<EOF
# >>> creative-studio
export CREATIVE_STUDIO_KEYS="$KEYS"
export NVM_DIR="\$HOME/.nvm"; [ -s "\$NVM_DIR/nvm.sh" ] && . "\$NVM_DIR/nvm.sh"
${NPM_GLOBAL:+export PATH="$NPM_GLOBAL/bin:\$PATH"}
$STUDIO_FN
# <<< creative-studio
EOF

trap - ERR
GUIDE="$HOME_DIR/skills/pitch-studio/docs/start-here.html"
# Personalised: the page reads ?name=, ?reviewer= and ?app= (names are already letters, spaces, dots and hyphens only).
enc() { printf %s "$1" | sed "s/ /%20/g; s/'/%27/g"; }
APP="$([ "$AGENT" = gemini ] && echo cli || echo antigravity)"
GUIDE_URL="file://$GUIDE?name=$(enc "$NAME")&reviewer=$(enc "$REVIEWER")&app=$APP"

if [ "$APP" = antigravity ]; then
  printf "\n${g}  ✦  You're all set, $NAME.${r}\n\n"
  printf "  Antigravity is opening your studio folder (~/creative-studio). Say hi there to start.\n"
  printf "  From now on, just open Antigravity: it remembers the folder.\n"
  printf "  You can delete the creative-studio folder and zip in Downloads; your studio lives in ~/creative-studio now.\n\n"
  [ -f "$GUIDE" ] && command -v open >/dev/null 2>&1 && open "$GUIDE_URL" || true
  # A new window on the installed copy, so the agent picks up the new skills and image tools.
  command -v open >/dev/null 2>&1 && { open -a Antigravity "$HOME_DIR" 2>/dev/null || true; }
  echo "SETUP_DONE app=antigravity folder=$HOME_DIR"
  exit 0
fi
printf "\n${g}  ✦  You're all set, $NAME.${r}\n\n"
printf "  Open a ${b}new${r} Terminal window (⌘N), type ${b}studio${r} and press Return.\n"
printf "  Then just say what you want, for example:\n\n"
printf "  ${d}›${r} make an omni demo for Bella's Nails in Culver City\n"
printf "  ${d}›${r} show me the demo\n"
printf "  ${d}›${r} send it to $REVIEWER for review\n\n"
printf "  ${d}The first time, Gemini asks you to sign in: choose \"Sign in with Google\" and use your own account.${r}\n"
printf "  ${d}Your guide is opening in your browser now.${r}\n\n"
[ -f "$GUIDE" ] && command -v open >/dev/null 2>&1 && open "$GUIDE_URL" || true
