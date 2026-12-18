# Changelog

Changes to this pi config that affect behavior or prompt size. History before
2026-10-11 is in `git log`. Token figures are first-request input tokens in
print mode (`pi --mode json --no-session "reply ok"`), measured on Bedrock.

## [Unreleased]

First request: 19,539 -> 9,756 tokens.

### Added

- `npm:@aliou/pi-processes` (also in the settings template): a `process`
  tool for dev servers, watchers, and builds that keep running while the
  conversation continues, and are stopped when pi exits.
  `extensions/processes.json` makes the tool codemode-only and blocks shell
  background patterns (`&`, `nohup`, `disown`, `setsid`) in bash calls.
  `setup.sh` copies extension settings to `~/.pi/agent/extensions/` when
  missing and converts old links to repo templates into local copies.
  Existing local settings and backups stay untouched.

- `/xreview <task> [diff scope]` gives one task to Claude Code, Codex, and
  Kiro on Claude Opus 5.5 and on GPT-5.6 Sol, one Otty tab each, through
  `otty/xreview.mjs`. Every agent gets the same task read-only, plus the diff
  when a scope is given (a scope alone means a bug-focused code review;
  `--uncommitted` and `--base` include untracked files, minus secret-like or
  large ones). The main session merges the answers, shows where the agents
  disagree, and checks each claim. All four run interactively, so the user can
  keep asking questions in their tabs, and none stops for approval: Claude runs
  in `dontAsk` mode with only its read and search tools, user settings only (no
  repository `.claude/` settings or hooks) and no MCP servers; Codex in its
  read-only sandbox with `-a never`; and Kiro as a read-only `xreview` agent (`~/.kiro/agents/xreview.json`,
  rewritten each run) with no shell or write tools and no access to home
  dotfiles. Kiro runs in the run folder, so a reviewed repository's `.kiro/`
  never loads; a hook there reports Kiro's state to Otty. Run files live in the
  per-user temp folder and are readable by the user only. Prompt cost only when used.

- `extensions/codex-otty-pid.ts` keeps Codex sessions visible in Otty with
  toolbox Codex, whose process chain hides the agent from Otty's pane matching.
  On every session start it adds a copy of each Otty Codex hook that reports the
  outermost `codex` process, and rebuilds the copies after an Otty update
  rewrites `~/.codex/hooks.json`. Otty's own entries are never edited. No prompt
  cost.

- `extensions/bedrock-gpt-summary.ts` requests readable reasoning summaries for
  Bedrock OpenAI GPT models with thinking enabled. Keeps existing effort and
  summary settings; leaves Claude and GPT-OSS unchanged. No prompt cost.
  Also strips readable reasoning from GPT assistant history: Bedrock rejects
  `reasoningContent.reasoningText` on replay (encrypted blocks are kept).
- `pi-handoff` package (`/handoff`: write a handoff doc and continue in a new
  session). Command only, no tools, so no prompt cost. Unpinned: tracks the
  author's `main` on `pi update`.

### Changed

- `settings.json` is a seed template like `models.json`: `setup.sh` copies it
  once and each machine keeps its own `~/.pi/agent/settings.json` (machines
  use different models). An existing symlink becomes a local file. If the
  copy fails, setup stops and leaves the old link in place. `AGENTS.override.md`
  now documents the template and local settings split.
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

- Reviewer subagent `critic-deepseek` is now `critic` on Bedrock
  `global.openai.gpt-6.1-terra:high`. DeepSeek is no longer allowed: removed the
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
- Subagents: replaced `npm:@tintinweb/pi-subagents` with pi's own example
  extension, copied to `extensions/subagent/` (tool `subagent`, foreground
  only: no background, resume or steer). Saves about 2.1k tokens.
- Subagents are read-only. Only `Explore` (now Bedrock Haiku 5.5, was
  `kiro/claude-haiku-4.5`) and `critic-deepseek` remain;
  `/review` runs the one critic and verifies its findings in the main context.
- ADHD rules shortened (7,201 -> 3,799 chars) and written to their own
  `adhd_mode` section; a ~55-token reminder is appended after each user
  message.
- hindsight recall/retain/reflect are codemode-only (no direct tools);
  recall defaults to `max_tokens: 1024` and `world`/`observation` types, and
  results are trimmed to type, date and text (~20.4k -> ~1.1k per recall).
- `AGENTS.md` Web Access routing moved to the "Web routing" section of
  `skills/tavily-search/SKILL.md` (-570 tokens).
- Compaction summarizer chain: Bedrock Haiku 5.5, then `kiro/glm-5` (was
  `kiro/claude-sonnet-5.5`, then `kiro/glm-5`); summaries are always written
  in English (a mixed-language summary pulled replies off the user's language).
- ponytail package loads only `ponytail-review` and `ponytail-audit` skills.
- `AGENTS.md` cut to five short sections (Conversation, Git & Secrets,
  Python, Web Access, Subagents). Dropped: no-emoji rule, Workflow ceremony
  rules (ponytail covers them), model tiers and the Fable rule, Python version
  list.
- `AGENTS.override.md`: changes that affect behavior or prompt size are
  logged here in the same commit.

### Removed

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
- Agents: builder, builder-frontier, critic-agnes, critic-glm, critic-minimax,
  general-purpose, plan; the Prewalk rule in `AGENTS.md`.
- `extensions/permission-gate.ts` Fable check: it gated the old `Agent` tool;
  the `subagent` tool takes no model argument, so subagents cannot pick Fable.
- `npm:@juicesharp/rpiv-ask-user-question` (~1.5k tokens). Re-add the package
  line in `settings.json` to restore.
- `subagents.json` and `agent-tool-description.md` (pi-subagents config).
- From the skills list (`disable-model-invocation: true`, still usable via
  `/skill:name`): brave-search, web-access, youtube-transcript, agnes-media,
  baoyu-imagine, baoyu-article-illustrator, gemini-imagegen, onboarding, otty,
  python-dev-guidelines, shell-script-guidelines, and `~/.agents/skills/agent-reach`
  (outside this repo; a reinstall may undo it).
- `pi-transcribe` package (Pi Voice: dictation and the `transcribe_file`
  tool), from the settings template too. On a machine that still has it, run
  `pi remove https://github.com/earendil-works/pi-transcribe`.

### Fixed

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
- `extensions/subagent/index.ts` (local changes, marked `Local change`):
  signal-killed children were reported as success; SIGKILL escalation after
  abort never fired; multibyte characters split across stdout chunks turned
  into U+FFFD.

### Upgrading pi

`extensions/subagent/` is a copy of pi 1.1.0
`examples/extensions/subagent/`, so pi updates never overwrite it and never
bring upstream fixes either. After updating pi, diff it against
`~/.n/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/subagent/`
and merge, keeping the `Local change` lines.
