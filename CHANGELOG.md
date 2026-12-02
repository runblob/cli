# Changelog

All notable changes to the `runblob` CLI. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.0] — 2026-12-02

### Added

- **Home screen.** `runblob` with no arguments opens a branded screen with your account status and an
  arrow-key menu for every command.
- **`runblob init`.** A guided setup: paste your API key, then connect MCP to the agents found on your computer,
  with browser sign-in or with the key.
- **Interactive generation.** Leave out the model, quality, length, aspect ratio or prompt, and `image` / `video`
  ask for them in menus. Each option shows its price at your rates. Type to filter long model lists.
- **Live status.** While a generation runs you see the model, the price, the status and the elapsed time.
  Downloads show a progress bar. Ctrl+C stops waiting, not the generation, and prints the command to resume.
- **`runblob batch`.** Run many generations from CSV, JSON or JSONL with `--concurrency` (1–32). A live board shows
  progress, successes, failures, money spent and time left. `--dry-run` shows the plan and the price without
  starting anything. The run writes `batch-results.json` next to the files.
- **`runblob estimate`.** The price of a run, of `-n` runs, or of a whole batch file, at your personal prices,
  checked against your balance.
- **`runblob jobs`.** Recent generations from this computer and from your account (Nano Banana, ChatGPT Image).
  `--pick` downloads a result from a menu.
- **`runblob usage`.** Balance, runs and success rate by model for the last days, plus what the CLI spent.
- Veo and Seedance models work wherever the catalog lists them.
- GitHub Actions: tests on macOS, Linux and Windows with Node 18, 22 and 24. Publishing to npm from a GitHub
  release, with provenance.

### Changed

- **API keys are stored in the system keychain** (macOS Keychain, Linux Secret Service) when one is available.
  The fallback is a file readable only by you (`~/.config/runblob/config.json`, `%APPDATA%\runblob` on Windows).
  The key is never passed on a command line.
- `models` groups models by family and shows your prices.
- Errors explain what to do next (top up, check the key, wait for a rate limit) instead of showing raw API codes.
- Output is plain text when piped, with `NO_COLOR`, in CI and with `--json`.

### Fixed

- **No double charges on network errors.** A create request is sent again only when it surely did not reach
  runblob (connection refused, DNS failure, HTTP 429 or 503). After a timeout or a 5xx the CLI stops and tells you
  to check `runblob jobs` instead of starting a second paid generation. Nano Banana requests carry an
  `Idempotency-Key`, so their retries are always safe. Batch rows keep the same key when you rerun the file.
- **MCP configs are never damaged.** A config with comments or trailing commas is left as it is, and the CLI
  prints the snippet to add by hand. A config that is not valid JSON is left alone. Files are written atomically
  and keep their indentation. VS Code is set up through `code --add-mcp` when available.
- Claude Desktop on Windows starts `mcp-remote` through `cmd /c`.
- `runblob models | head` no longer prints an EPIPE error.

## [0.1.0] — 2026-12-02

- First release: `mcp install | status | uninstall` for Claude Code, Claude Desktop, Cursor, VS Code, Windsurf,
  Gemini CLI, Codex and opencode; `login`, `balance`, `models`, `image`, `video`, `job`, `check`, `doctor`.

[0.2.0]: https://github.com/runblob/cli/releases/tag/v0.2.0
[0.1.0]: https://github.com/runblob/cli/releases/tag/v0.1.0
