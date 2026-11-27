---
name: tavily-extract
description: |
  Extract clean page content via the Tavily CLI. Use only when the user explicitly asks for Tavily or tvly.
allowed-tools: Bash(tvly *)
disable-model-invocation: true
---

# tavily extract

Extract clean markdown or text content from one or more URLs.

## Before running a web task

Use [TinyFish](../tinyfish-websearch/SKILL.md) for normal page reading. For an explicit Tavily request, read the [Tavily search skill](../tavily-search/SKILL.md).
Extract supports keyless mode with rate limits; use the provided `TAVILY_API_KEY` when configured.
Do not force login before extracting a page or print credential values.
If setup is needed, follow [setup](../tavily-search/references/setup.md).

## When to use

- You have a specific URL and want its content
- You need text from JavaScript-rendered pages
- Step 2 in the [workflow](../tavily-cli/SKILL.md): search → **extract** → map → crawl → research

## Quick start

```bash
# Single URL
tvly extract "https://example.com/article" --json

# Multiple URLs
tvly extract "https://example.com/page1" "https://example.com/page2" --json

# Query-focused extraction (returns relevant chunks only)
tvly extract "https://example.com/docs" --query "authentication API" --chunks-per-source 3 --json

# JS-heavy pages
tvly extract "https://app.example.com" --extract-depth advanced --json

# Save to file
tvly extract "https://example.com/article" -o article.json
```

## Options

| Option | Description |
|--------|-------------|
| `--query` | Rerank chunks by relevance to this query |
| `--chunks-per-source` | Chunks per URL (1-5, requires `--query`) |
| `--extract-depth` | `basic` (default) or `advanced` (for JS pages) |
| `--format` | `markdown` (default) or `text` |
| `--include-images` | Include image URLs |
| `--timeout` | Max wait time (1-60 seconds) |
| `-o, --output` | Save the JSON response to a file |
| `--json` | Structured JSON output |

## Extract depth

| Depth | When to use |
|-------|-------------|
| `basic` | Simple pages, fast — try this first |
| `advanced` | JS-rendered SPAs, dynamic content, tables |

## Tips

- **Max 20 URLs per request** — batch larger lists into multiple calls.
- **Use `--query` + `--chunks-per-source`** to get only relevant content instead of full pages.
- **Try `basic` first**, fall back to `advanced` if content is missing.
- **Set `--timeout`** for slow pages (up to 60s).
- If search results already contain the content you need (via `--include-raw-content`), skip the extract step.
- **Inspect `failed_results` even on exit code 0.** A successful request can still return no page for some URLs; retry those with `--extract-depth advanced` or report the per-URL failure.

## See also

- [tavily-search](../tavily-search/SKILL.md) — find pages when you don't have a URL
- [Crawl reference](../tavily-search/references/crawl.md) — extract content from many pages on a site
