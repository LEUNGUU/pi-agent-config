# Changelog

Changes to this pi config that affect behavior or prompt size. History before
2026-10-11 is in `git log`. Token figures are first-request input tokens in
print mode (`pi --mode json --no-session "reply ok"`), measured on Bedrock.

## [Unreleased]

First request: 19,539 -> 9,756 tokens.

### Added

- `setup.sh` links `AGENTS.md` and `skills/` into `~/.config/pi/`, so Pi Roam
  uses the same guidelines and skills. No prompt cost in command-line pi.

- `npm:@aliou/pi-processes` (also in the settings template): a `process`
  tool for dev servers, watchers, and builds that keep running while the
  conversation continues, and are stopped when pi exits.
  `extensions/processes.json` makes the tool codemode-only and blocks shell
  background patterns (`&`, `nohup`, `disown`, `setsid`) in bash calls.
  `setup.sh` copies extension settings to `~/.pi/agent/extensions/` when
  missing and converts old links to repo templates into local copies.
  Existing local settings and backups stay untouched.

- `extensions/bedrock-gpt-summary.ts` requests readable reasoning summaries for
  Bedrock OpenAI GPT models with thinking enabled. Keeps existing effort and
  summary settings; leaves Claude and GPT-OSS unchanged. No prompt cost.
  Also strips readable reasoning from GPT assistant history: Bedrock rejects
  `reasoningContent.reasoningText` on replay (encrypted blocks are kept).

- `extensions/codex.ts`: provider `codex` sends GPT requests through the
  installed `codex` CLI (`codex app-server`), so pi never sees Codex's
  credentials. pi keeps the history and runs all tools; Codex's own tools,
  MCP servers and instructions are off. Each new Codex thread misses the prompt
  cache, so anything that rewrites history costs a full cache write. pi-memory's
  default injection does this on every user message. Optional: without the
  `codex` command it adds no models. Setup is in `README.md`. No prompt cost.

- Skill `agent-cast`, copied from
  `https://github.com/KKKKhazix/khazix-skills/tree/main/agent-cast` (MIT): asks
  other coding agents installed on the machine for a plan, a review, or work.
  Costs one skill description in the prompt.

### Changed

- `settings.json` is a seed template like `models.json`: `setup.sh` copies it
  once and each machine keeps its own `~/.pi/agent/settings.json` (machines
  use different models). An existing symlink becomes a local file. If the
  copy fails, setup stops and leaves the old link in place. `AGENTS.override.md`
  now documents the template and local settings split.
- Skills `tinyfish-websearch` and `tinyfish-web` now match upstream exactly (`pi/skills/` in
  `https://github.com/tinyfish-io/tinyfish-web-agent-integrations`, commit
  b83f2f2, newer than npm 0.3.1). Adds rate-limit rules and sends many-entity
  tables to datasets. Deep research now uses `run_deep_research_async`, the name
  the server exposes. `tinyfish-web` now sends requested page interactions
  straight to paid automation and drops the "reads are free" rule, so
  `AGENTS.md` now requires asking, with a cost estimate, before any paid tool.
- The five hidden TinyFish skills (authenticated, automation, browser, datasets,
  monitor) match the same upstream commit, plus `disable-model-invocation: true`.
  Profile sign-in now uses the setup page, which saves the session itself.
- explain-better restores three rules that were only in an uncommitted god-gpu
  copy: a mode's risk line goes before the next step, a list of stock AI
  phrases to avoid, and plain sentence habits (no human verbs for things,
  subject next to its verb, no three-noun stacks).

- TinyFish is the default for web search, page reading, and browser work.
  `AGENTS.md` refers to the loaded skill by name, not an install path. Tavily,
  Exa, and Brave no longer run as automatic fallbacks. Platform and sign-in
  rules still apply.

- explain-better also bans abbreviations (write "pull request", not "PR") and
  labels such as "item 3" or "option B", and keeps the language the user asked
  for (for example Chinese) until the user explicitly asks to switch. The
  hidden per-prompt reminder repeats both. About 90 more system-prompt tokens.

- DeepSeek is no longer allowed: removed the
  `deepseek` provider from `models.json` and `deepseek/*` from `enabledModels`.
- Web search fallback is Exa direct HTTPS API via the dependency-free
  `tavily-search/scripts/exa-search.mjs` helper (auto mode, five results), not
  mcporter or Brave. Credentials go through curl stdin, not process arguments.
  Platform access uses existing tools directly. The GitHub research-token rule
  now lives in global `AGENTS.md` after removing Agent Reach.
- Tavily CLI 0.1.8 -> 0.2.1 via uv. Merged the upstream core web workflow into
  `tavily-search`, preserving local Web routing, fast/basic-first searches, and
  read-only subagents. Added setup, map, and crawl references; kept the existing
  `tavily-cli` and `tavily-extract` entry points. Batch searches check each query
  for errors. No task skills installed; did not run `tvly init` or `tvly set-default`.
- tavily-cli 0.1.4 -> 0.1.8 (`tvly init`, `tvly update`, `login --no-browser`).
  Tavily skills follow upstream: `-o` saves JSON, extract checks
  `failed_results`, search verifies identity-sensitive facts at the primary
  source, Web routing gains a crawl/map row. `tavily-cli` is hidden from the
  skills list (`/skill:tavily-cli` still works).
- Default model is Bedrock `global.anthropic.claude-opus-5-5` (was kiro
  `claude-opus-5`). Also enabled on Bedrock: Sonnet 5.5, Opus 4.8, Haiku 5.5,
  Fable 5.1, Fable 5; `models.json` gives each a display name ("internal
  Claude Code, Bedrock"). No guard on Fable in the main session.
- Subagents: no `subagent` tool any more (first `npm:@tintinweb/pi-subagents`,
  then a copy of pi's example extension).
- ADHD rules shortened (7,201 -> 3,799 chars) and written to their own
  `adhd_mode` section; a ~55-token reminder is appended after each user
  message.
- hindsight recall/retain/reflect are codemode-only (no direct tools);
  recall defaults to `max_tokens: 1024` and `world`/`observation` types, and
  results are trimmed to type, date and text (~20.4k -> ~1.1k per recall).
- `AGENTS.md` Web Access routing moved to the "Web routing" section of
  `skills/tavily-search/SKILL.md` (-570 tokens).
- Compaction summarizer chain: Bedrock Haiku 5.5, then Bedrock GPT-6 Luna (was
  `kiro/claude-sonnet-5.5`, then `kiro/glm-5`, which is no longer configured);
  summaries are always written
  in English (a mixed-language summary pulled replies off the user's language).
- ponytail package loads only `ponytail-review` and `ponytail-audit` skills.
- `AGENTS.md` cut to five short sections (Conversation, Git & Secrets,
  Python, Web Access, Subagents). Dropped: no-emoji rule, Workflow ceremony
  rules (ponytail covers them), model tiers and the Fable rule, Python version
  list.
- `AGENTS.override.md`: changes that affect behavior or prompt size are
  logged here in the same commit.

### Removed

- Otty support: the `otty/` config and theme, the `otty` skill, and the Otty step
  in `setup.sh` with its tests. Rex is the terminal now. `setup.sh` no longer
  touches `~/.config/otty/`; delete that folder by hand if you uninstall Otty.
- `extensions/otty-custom-states.ts` (extra Otty status reports), the disabled
  `extensions/adhd.ts.off` with its `adhd.md`, and `critic-evals/`, which scored
  critic agents that no longer exist. No prompt cost change.
- The "Web routing" section in `tinyfish-web`. `AGENTS.md` now names the skill to
  use directly, so a plain search no longer loads `tinyfish-web` first (about
  12 KB). The GitHub, YouTube, Bilibili, and feed rules are gone.
- The Explore section in `AGENTS.md`. Its `pi -p` command needed the
  `pi-claude-code` package, which is not installed. Simple searches use bash.
  Its prompt `agents/explore.md` and the `agents/` step in `setup.sh` are gone
  too. On other machines, delete the dead link `~/.pi/agent/agents/explore.md`.
- Skills `git-commit`, `git-commit-push-pr`, `git-clean-gone-branches`, and
  `pi-skill-developer`. The model already handles routine git work, and Pi's own
  `docs/skills.md` covers skill authoring.
- Skill `explain-better`. The model can already draw diagrams and write HTML
  pages. `extensions/explain-better.ts` stays and no longer points to the skill.
- Skills `tavily-cli`, `tavily-extract`, `tavily-search` (with its Exa helper
  and test), and `web-access`. TinyFish covers web work; Brave stays as the
  explicit-use alternative.
- The dedicated GitHub research credential rule. This setup is for personal
  development. General secret-handling and browser sign-in rules still apply.
- Hindsight memory extension (`extensions/hindsight-mcp`) and its test.
  `npm:pi-total-recall` replaces it with local session search and memory.
- Agent Reach CLI and skill. GitHub research credentials and browser-login
  boundaries moved to `AGENTS.md`; platform routes use existing standalone
  tools. Kept the private data directory and an archived skill backup.
- Agnes from the model configuration and GPT-5.5 from the live Bedrock model
  configuration; both are removed from the scoped model list.
- kiro models (unused): claude-opus-4.7, claude-opus-5, claude-sonnet-4.6,
  claude-sonnet-5, claude-haiku-4.5, minimax-m2.1, minimax-m2.5, deepseek-3.2.
- The `critic` agent and the `/review` prompt that ran it.
- The other prompt templates (`/feedback`, `/self-review`, `/walkthrough`) and
  `extensions/walkthrough.ts` (`/reading`), which needed `/walkthrough`. The
  `prompts/` folder is gone.
- Agents: builder, builder-frontier, critic-agnes, critic-glm, critic-minimax,
  general-purpose, plan; the Prewalk rule in `AGENTS.md`.
- `extensions/permission-gate.ts`: `rm -r` commands now run without a
  confirmation prompt. The `otty:awaiting` hook in
  `extensions/otty-custom-states.ts` went with it; nothing else used it.
- `npm:@juicesharp/rpiv-ask-user-question` (~1.5k tokens). Re-add the package
  line in `settings.json` to restore.
- `subagents.json` and `agent-tool-description.md` (pi-subagents config).
- From the skills list (`disable-model-invocation: true`, still usable via
  `/skill:name`): brave-search, youtube-transcript, agnes-media,
  baoyu-imagine, baoyu-article-illustrator, gemini-imagegen, onboarding, otty,
  python-dev-guidelines, shell-script-guidelines, tinyfish-automation,
  tinyfish-authenticated, tinyfish-browser, tinyfish-datasets, tinyfish-monitor
  (`tinyfish-web` still links to these five), and `~/.agents/skills/agent-reach`
  (outside this repo; a reinstall may undo it).
- `pi-handoff` (`/handoff` command) and `pi-transcribe` (`transcribe_file`
  tool) packages, from the settings template too. On a machine that still has
  them, run `pi remove <source>` for each.

### Fixed

- `compaction-model` can now use models from extension providers through
  `PI_COMPACTION_MODEL`; before, only pi's built-in APIs worked. The default
  models are unchanged. Needs pi 0.86.0 or newer. Setup is in `README.md`.
  No prompt cost.

- `commit-guard` missed secrets in files added by the same command
  (`git add . && git commit`): it scanned before the add ran. It now repeats
  the add on a copy of the index and scans that. It also scans
  `git commit <paths>`, and blocks commits it can't read (inside `sh -c`, a
  repo path with variables). The code is shared with the Pi Roam plugin
  (`lib/commit-guard/`). No prompt cost.

- Hindsight capture saves once per user run, at `agent_settled`, instead of at
  each `agent_end`. Retries no longer split a turn into a bare question and a
  bare answer, follow-ups queued during a run keep their own answers, and
  failed or aborted replies are not saved as answers. The failure warning no
  longer reads a stale `ctx` after `/new` or `/reload`, and it resets after a
  successful save. Found by `/xreview`; no prompt cost.

- `setup.sh` detects the running Otty GUI from executable paths instead of
  `pgrep`, which missed it on this Mac. Skips config and theme copies while
  Otty runs; stops before either copy if process listing fails. Added isolated
  setup tests; no prompt cost.
- `models.json` seed held the real kiro gateway address; now a placeholder
  (`YOUR-KIRO-GATEWAY`) in every commit on `main`: history rewritten and
  force-pushed on 2026-10-12, so older hashes changed. GitHub's read-only
  `refs/pull/13/head` still holds the old commits.
- `extensions/adhd.ts` replaced the whole system prompt, dropping later
  sections (ponytail, mcp_servers).
