# Pi Coding Agent Config

Personal configuration and pi package for [pi-coding-agent](https://github.com/badlogic/pi-mono).

## Install as Pi Package

```bash
pi install git:git@github.com:LEUNGUU/pi-agent-config
```

This loads extensions, skills, and themes automatically.

## Full Personal Setup

```bash
git clone git@github.com:LEUNGUU/pi-agent-config.git ~/pi-agent-config
cd ~/pi-agent-config
./setup.sh
```

What `setup.sh` does:

- **Symlinks** `AGENTS.md` into `~/.pi/agent/`.
  A pre-existing real file is backed up as `*.bak` before being replaced.
- **Symlinks** `AGENTS.md` and `skills/` into `~/.config/pi/` for Pi Roam, which
  does not read `~/.pi/agent/`.
- **Seeds** extension settings such as `processes.json` in
  `~/.pi/agent/extensions/`. Existing local files and backups stay untouched.
  Old links to repository templates become local copies. If the entire folder
  points to the repo, make it a separate directory before running setup.
- **Seeds** `settings.json` and `models.json` (copy, once — never symlinked):
  machines use different models (`enabledModels`, kiro gateway `baseUrl`) and
  this repo is public. Existing files are left untouched; an old
  `settings.json` symlink is turned into a local file with the same content.
  Shared changes (for example a new package) go into the repo template by hand.
- Installs the repo as a local pi package (extensions, skills, themes).
- Installs [pi-diff-review](https://github.com/badlogic/pi-diff-review) (native
  `/diff-review` window via Glimpse + Monaco), patching its broken `prepare`
  script so the install completes.

> pi-diff-review builds a native host during install. Ensure the platform toolchain is present first: **macOS** Xcode Command Line Tools (`swiftc`), **Linux** Rust + GTK4/WebKit dev packages, **Windows** .NET 8 SDK + WebView2. The review window also loads Monaco/Tailwind from CDNs, so it needs internet at open time.

### New machine checklist

1. Install pi (needs Node.js):
   ```bash
   npm install -g --ignore-scripts @earendil-works/pi-coding-agent
   ```
2. Clone this repo and run `./setup.sh` (see above).
3. Create `~/.pi/agent/auth.json` — credentials are never in this repo:
   ```json
   {
     "anthropic": { "type": "api_key", "key": "sk-ant-..." }
   }
   ```
4. Edit `~/.pi/agent/models.json` — replace the seeded placeholders with this
   machine's real endpoints and keys (kiro gateway `baseUrl`, API keys), and
   `~/.pi/agent/settings.json` for this machine's models (`enabledModels`).
5. Start `pi` anywhere and sanity-check: `/model` lists the custom providers,
   and a `read` of any file renders normally.
6. Optional: web skills setup below.

## Structure

```
├── package.json       # Pi package manifest
├── setup.sh           # Personal config setup script (symlinks + package install)
├── AGENTS.md          # Global context/guidelines (symlinked as ~/.pi/agent/AGENTS.md)
├── AGENTS.override.md # Repo-local override so guidelines aren't loaded twice here
├── settings.json      # Pi settings (seed copy; live file is machine-specific)
├── models.json        # Custom model providers (seed copy; live file is machine-specific)
├── extensions/        # Custom extensions
├── themes/            # Custom themes
└── skills/            # Skills
```

## Web Skills Setup

[TinyFish](skills/tinyfish-web/SKILL.md) is the default for search, page reading, and web tasks.

- **TinyFish**: Use the configured server or TinyFish command line. Load `TINYFISH_API_KEY` from a private credential source before starting Pi.
- **Optional provider**: Brave is explicit-use only.
