#!/usr/bin/env bash
set -euo pipefail

PI_DIR="$HOME/.pi/agent"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

mkdir -p "$PI_DIR"

# Symlink shared config into the repo so live edits and repo stay one file.
link() {
    local src="$1" dst="$2"
    if [[ -e "$dst" && ! -L "$dst" ]]; then
        mv "$dst" "$dst.bak"
        echo "Backed up $dst -> $dst.bak"
    fi
    ln -sfn "$src" "$dst"
    echo "Linked $(basename "$dst")"
}

link "$REPO_DIR/AGENTS.md" "$PI_DIR/AGENTS.md"

# Extensions can write their settings; keep the repo templates separate.
mkdir -p "$PI_DIR/extensions"
if [[ "$PI_DIR/extensions" -ef "$REPO_DIR/extensions" ]]; then
    echo "Use a separate $PI_DIR/extensions directory before running setup." >&2
    exit 1
fi
for f in "$REPO_DIR/extensions/"*.json; do
    [[ -f "$f" ]] || continue
    dst="$PI_DIR/extensions/$(basename "$f")"
    if [[ -L "$dst" && "$dst" -ef "$f" ]]; then
        tmp="$(mktemp "$dst.XXXXXX")"
        if ! cp "$dst" "$tmp" || ! mv -f "$tmp" "$dst"; then
            rm -f "$tmp"
            exit 1
        fi
        echo "Converted $(basename "$dst") from symlink to a local file"
    elif [[ ! -e "$dst" && ! -L "$dst" ]]; then
        cp "$f" "$dst"
        echo "Seeded $(basename "$dst")"
    fi
done

# Otty terminal config (https://otty.app). NOT symlinked: Otty writes its
# config via temp-file + rename, which replaces a symlink with a regular file,
# and it rewrites the whole file from its GUI state (clobbering repo values
# such as background/selection colours). So push the repo copy instead, and
# only while Otty is closed — a running Otty overwrites it on quit.
# Fonts and stock themes are not managed here (install fonts separately).
if [[ -d "$HOME/.config" ]]; then
    mkdir -p "$HOME/.config/otty"
    otty_dst="$HOME/.config/otty/config.toml"
    # pgrep misses the GUI process on macOS; stop if ps cannot list processes.
    running_processes="$(ps -ax -o comm=)"
    if grep -E '(^|/)[Oo]tty$' <<< "$running_processes" >/dev/null; then
        echo "Warning: Otty is running — skipped config.toml (quit Otty, then re-run)"
    else
        if [[ -e "$otty_dst" ]] && ! cmp -s "$REPO_DIR/otty/config.toml" "$otty_dst"; then
            cp -L "$otty_dst" "$otty_dst.bak" 2>/dev/null || true
            echo "Backed up $otty_dst -> $otty_dst.bak"
        fi
        rm -f "$otty_dst"
        cp "$REPO_DIR/otty/config.toml" "$otty_dst"
        echo "Copied config.toml"
        # Custom themes: config.toml's `theme = "paper-card"` resolves to a user
        # theme file, so it must be installed or Otty silently falls back.
        if [[ -d "$REPO_DIR/otty/themes" ]]; then
            mkdir -p "$HOME/.config/otty/themes"
            cp "$REPO_DIR/otty/themes/"*.ottytheme "$HOME/.config/otty/themes/"
            echo "Copied Otty themes"
        fi
    fi
fi

# Helper prompts (AGENTS.md passes them to `pi -p`)
mkdir -p "$PI_DIR/agents"
for f in "$REPO_DIR/agents/"*.md; do
    link "$f" "$PI_DIR/agents/$(basename "$f")"
done

# Pi Roam reads its own folder, not ~/.pi/agent. Keep this after the Otty block, which runs only if ~/.config exists.
ROAM_DIR="$HOME/.config/pi"
mkdir -p "$ROAM_DIR"
link "$REPO_DIR/AGENTS.md" "$ROAM_DIR/AGENTS.md"
link "$REPO_DIR/skills" "$ROAM_DIR/skills"

# settings.json and models.json are templates: machines differ in models
# (enabledModels, kiro gateway baseUrl) and this repo is public. Seed once,
# then each machine edits its own copy; never symlink them back into git.
for f in settings.json models.json; do
    if [[ -L "$PI_DIR/$f" ]]; then
        # Older setups symlinked settings.json; keep its content as a local file.
        cp "$PI_DIR/$f" "$PI_DIR/$f.tmp"
        mv -f "$PI_DIR/$f.tmp" "$PI_DIR/$f"
        echo "Converted $f from symlink to a local file"
    elif [[ ! -f "$PI_DIR/$f" ]]; then
        cp "$REPO_DIR/$f" "$PI_DIR/$f"
        echo "Seeded $f — edit $PI_DIR/$f for this machine"
    else
        echo "$f exists; left untouched (machine-specific)"
    fi
done

# Install as pi package for extensions, skills, and themes
if command -v pi >/dev/null 2>&1; then
    pi install "$REPO_DIR"
    echo "Installed as pi package"

    # pi-diff-review (badlogic): native diff-review window via Glimpse + Monaco.
    # It's listed in settings.json so pi would auto-install it, but its
    # package.json has a broken `prepare: husky` script that aborts the
    # `npm install --omit=dev` pi runs (husky is a devDep, not present).
    # Install it explicitly here and patch the prepare script so the install
    # (and glimpseui's native build) can complete on a fresh machine.
    DIFF_REVIEW_SRC="git:https://github.com/badlogic/pi-diff-review"
    DIFF_REVIEW_DIR="$PI_DIR/git/github.com/badlogic/pi-diff-review"
    if [[ ! -d "$DIFF_REVIEW_DIR/.git" ]]; then
        git clone "https://github.com/badlogic/pi-diff-review" "$DIFF_REVIEW_DIR"
    fi
    # Neutralize the broken husky prepare hook (safe: it's author-only tooling).
    if grep -q '"prepare": "husky"' "$DIFF_REVIEW_DIR/package.json" 2>/dev/null; then
        sed -i.bak 's/"prepare": "husky"/"prepare": "husky || true"/' "$DIFF_REVIEW_DIR/package.json"
        rm -f "$DIFF_REVIEW_DIR/package.json.bak"
    fi
    # Register with pi (adds to settings if missing) and materialize deps.
    pi install "$DIFF_REVIEW_SRC" || echo "Warning: pi-diff-review install had issues; check native build deps (macOS: Xcode CLT/swiftc; Linux: Rust + GTK4/WebKit; Windows: .NET 8 SDK)."
    echo "Installed pi-diff-review"
else
    echo "Warning: pi not found. Install pi and run: pi install $REPO_DIR"
fi

echo "Done. Config linked into $PI_DIR"
echo "Remaining manual steps on a new machine:"
echo "  - ~/.pi/agent/auth.json (credentials are never in this repo)"
echo "  - ~/.pi/agent/models.json endpoints (kiro gateway baseUrl)"
echo "  - ~/.pi/agent/settings.json for this machine (enabledModels, defaultProvider)"
command -v gitleaks >/dev/null 2>&1 \
    || echo "  - install gitleaks (brew install gitleaks): commit-guard blocks the agent's commits without it"
