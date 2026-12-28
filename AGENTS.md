# Global Guidelines

## Conversation

- A question gets an answer; read-only lookups are fine, but don't modify anything unless asked.
- When responding to feedback or an analysis, say explicitly whether you agree or disagree, and why.

## Git & Secrets

- Keep real secrets out of code and config — reference them via environment variables (e.g. `$AGNES_API_KEY`) or a `!cat ~/path` indirection, never inline literals.

## Python Environment

Use **uv** (`/usr/local/bin/uv`) for Python versions and venvs. Do NOT use system pip, pyenv, or conda.

## Web Access

Before any web task, read the "Web routing" section of the loaded `tinyfish-web` skill. Use TinyFish by default. Use Brave only when the user explicitly requests it.

Do not read or import browser cookies, start sign-in, or install platform tools without explicit approval. Use only user-authorized browser sessions for login-required content.
