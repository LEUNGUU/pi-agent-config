# pi-agent-config (repo-local override)

`setup.sh` symlinks `AGENTS.md` and `agents/*.md` into `~/.pi/agent/` and
installs this repo as a Pi package (extensions, skills, prompts, themes).

This file exists because the global AGENTS.md is a symlink to `./AGENTS.md` —
without an override, working inside this repo would load the same guidelines
twice (global layer + project layer). Global guidelines still apply.

Repo-specific rules:

- `settings.json` and `models.json` are templates. `setup.sh` copies them into
  `~/.pi/agent/`; each machine keeps its own settings. Commit only changes to
  the shared templates, not runtime edits. Never commit real gateway addresses
  or keys; the repo is public.
- Extensions are loaded at pi startup; changes here need a new session to
  take effect. Syntax-check with `bun build --no-bundle <file>`.
- `extensions/walkthrough.ts` (`/reading`) depends on `prompts/walkthrough.md`
  via `expandPromptTemplates` — keep the two in sync if renaming either.
- Record changes that affect behavior or prompt size in `CHANGELOG.md` under
  `[Unreleased]`, in the same commit.
