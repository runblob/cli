<p align="center">
  <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/banner.svg" alt="runblob CLI — images and video from your terminal, runblob MCP in every AI agent" width="100%">
</p>

<h1 align="center">runblob CLI — AI image and video generation in your terminal</h1>

<p align="center">
  Generate with <b>Nano Banana</b>, <b>ChatGPT Image</b>, <b>Kling</b>, <b>Veo</b> and <b>Seedance</b> at your runblob prices.
  Run hundreds of prompts from a CSV, browse your jobs and spending, and connect the runblob MCP server to
  Claude Code, Cursor, VS Code, Codex and Gemini CLI in one command.
</p>

<p align="center">
  <a href="#quick-start"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-start.svg" alt="Get started" height="36"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-agents.svg" alt="All agents" height="36"></a>
  <a href="#all-commands"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-commands.svg" alt="All commands" height="36"></a>
  <a href="https://github.com/runblob/agent-skills"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-skills.svg" alt="Agent skills" height="36"></a>
  <a href="https://runblob.io"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-site.svg" alt="runblob.io" height="36"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/runblob"><img src="https://img.shields.io/npm/v/runblob?style=flat-square&color=7C3AED&labelColor=1E1B2E&logo=npm&logoColor=white" alt="npm"></a>
  <a href="https://github.com/runblob/cli/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/runblob/cli/ci.yml?branch=main&style=flat-square&color=7C3AED&labelColor=1E1B2E&logo=githubactions&logoColor=white&label=tests" alt="Tests"></a>
  <img src="https://img.shields.io/badge/macOS_·_Linux_·_Windows-7C3AED?style=flat-square&labelColor=1E1B2E" alt="macOS, Linux, Windows">
  <img src="https://img.shields.io/badge/node-%E2%89%A518-7C3AED?style=flat-square&labelColor=1E1B2E&logo=nodedotjs&logoColor=white" alt="Node 18+">
  <img src="https://img.shields.io/badge/dependencies-0-7C3AED?style=flat-square&labelColor=1E1B2E" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/license-MIT-7C3AED?style=flat-square&labelColor=1E1B2E" alt="MIT">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/demo.gif" alt="runblob CLI: the home screen, a Nano Banana Pro image with live status, and a batch of four images with a live progress board" width="100%">
  <br><sub>A real session: one Nano Banana Pro image, then a batch of four. The waits are sped up and marked.</sub>
</p>

## Quick start

```bash
npx runblob
```

That opens the home screen: your account, your balance and a menu with everything the CLI does. Move with
the arrow keys, press Enter. You don't need to remember any commands.

First time? Run the guided setup. It saves your API key and connects runblob to the AI agents on your computer:

```bash
npx runblob init
```

To have `runblob` on your PATH:

```bash
npm install -g runblob
```

Get an API key at [runblob.io](https://runblob.io). Node.js 18 or newer, on macOS, Linux or Windows.
No other dependencies.

## Generate images and video

```bash
runblob image "a glass fox in neon Tokyo rain, cinematic" -m nano-banana/pro -q 2k -r 16:9
runblob image "the sneaker on a marble pedestal" --ref https://example.com/sneaker.jpg -o sneaker.png
runblob video "the camera slowly orbits the car" -m kling-video/kling_4 -d 5 -q 1080
```

You can leave anything out. `runblob image` on its own asks for the model, quality, aspect ratio and prompt,
and each option shows its price at your rates. Type to filter long lists.

While a generation runs, the line shows the model, the price, the status and the elapsed time. Then the file
downloads with a progress bar:

```text
✔ nano-banana/pro · 2k · $0.0495   ● done   00:38
✔ Saved runblob-16016bdf.png · 3.8 MB
```

Ctrl+C stops waiting, not the generation. The CLI prints the command that picks it up later:
`runblob job <job> --wait`. When you choose from the menus, videos and anything over $0.50 ask before they start.
Failed generations are refunded automatically.

## Batch: many generations from CSV or JSON

```csv
prompt,model,quality,ratio,refs,out
"a ceramic astronaut figurine on a pastel desk",nano-banana/pro,2k,1:1,,astronaut.png
"isometric coffee shop at night, warm windows",nano-banana/v2,,16:9,,
"the same sneaker on white sand",nano-banana/pro,4k,4:5,https://example.com/a.jpg|https://example.com/b.jpg,
```

```bash
runblob batch shots.csv --dry-run          # plan and total price, nothing starts
runblob batch shots.csv --concurrency 8 -o shots
```

Before anything starts, you see a summary with the models, the estimated total and whether your balance covers
it. During the run, a live board shows progress, successes, failures, money spent and time left. Every result is
written to `shots/batch-results.json`.

- **Columns:** `prompt` (required), `model`, `quality`, `ratio`, `duration`, `refs` (separated by `|`), `out`.
  Empty cells fall back to `-m`, `-q`, `-r` and `-d`.
- **JSON / JSONL:** an array of objects, or one object per line, with the same fields. `refs` can be an array.
- **Concurrency:** 4 by default, up to 32.
- **Ctrl+C:** no new tasks start. The ones already running finish on runblob and show up in `runblob jobs`.

## Prices, jobs and usage

```bash
runblob estimate -m kling-video/kling_4 -q 1080 -d 10 -n 20   # 20 runs at your price, against your balance
runblob estimate shots.csv                                     # a whole batch file
runblob jobs                                                   # recent generations and their status
runblob jobs --pick                                            # choose one and download it
runblob usage --days 7                                         # balance, runs and success rate by model
runblob models --type video                                    # every model with your prices
```

`jobs` combines what this computer started with the Nano Banana and ChatGPT Image history of your account.
`usage` shows runs, successes and failures per model from runblob, plus what the CLI spent.

## Connect MCP to every agent

```bash
npx runblob mcp install
```

One command adds the runblob MCP server to every AI agent it finds. The first time an agent connects, you sign
in with your runblob account in the browser. No key to copy.

| Agent | What it writes | Then |
|---|---|---|
| <img src="https://cdn.simpleicons.org/claude/D97757" width="16"> **Claude Code** | `claude mcp add -s user` | `/mcp` → runblob → **Authenticate** |
| <img src="https://cdn.simpleicons.org/claude/D97757" width="16"> **Claude Desktop** | `claude_desktop_config.json` | restart, sign in in the browser |
| <img src="https://cdn.simpleicons.org/cursor/8B85A8" width="16"> **Cursor** | `~/.cursor/mcp.json` | Settings → MCP → runblob → **Connect** |
| <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/icon-vscode.svg" width="16"> **VS Code** / Insiders | user `mcp.json` | **MCP: List Servers** → runblob → Start |
| <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/icon-openai.svg" width="16"> **Codex** | `~/.codex/config.toml` | `codex mcp login runblob` |
| <img src="https://cdn.simpleicons.org/googlegemini/8E75B2" width="16"> **Gemini CLI** | `~/.gemini/settings.json` | `/mcp auth runblob` |
| <img src="https://cdn.simpleicons.org/opencode/8B85A8" width="16"> **opencode** | `~/.config/opencode/opencode.json` | `opencode mcp auth runblob` |
| <img src="https://cdn.simpleicons.org/windsurf/8B85A8" width="16"> **Windsurf** | `~/.codeium/windsurf/mcp_config.json` | API key: `runblob mcp install --key` |

```bash
runblob mcp install --key                  # use your saved API key instead of browser sign-in
runblob mcp install --agents cursor,codex  # only these agents
runblob mcp status                         # where runblob is connected
runblob mcp uninstall                      # remove it everywhere
```

## Built to be safe

- **No double charges.** A create request is sent again only when it surely never reached runblob: connection
  refused, DNS failure, HTTP 429 or 503. After a timeout or a 5xx the CLI stops and tells you to check
  `runblob jobs`. It never starts a second paid generation on its own. Nano Banana requests carry an
  `Idempotency-Key`, so their retries are always safe. Rerunning the same batch file reuses the same keys.
- **Your MCP configs stay intact.** Only the `runblob` entry changes. Other servers, settings and indentation stay
  as they are. Each file is backed up as `<file>.runblob-backup` and written atomically. A config with comments
  is never rewritten: the CLI prints the snippet to paste by hand. A broken config is left alone.
- **Your key is stored securely.** It goes into the macOS Keychain or the Linux Secret Service when one is available.
  Otherwise it goes into a file only you can read: `~/.config/runblob/config.json`, or `%APPDATA%\runblob` on
  Windows. It is never passed on a command line. A config file that gets the key for an agent becomes readable
  only by you.

## All commands

| Command | What it does |
|---|---|
| `runblob` | Home screen with a menu for everything |
| `init` | Guided setup: API key, then MCP for your agents |
| `image "<prompt>"` | `-m` model · `-q` quality · `-r` ratio · `--ref <url>` (repeat) · `-o` file |
| `video "<prompt>"` | `-m` model · `-d` seconds · `-q` quality · `--ref <url>` · `--no-wait` |
| `batch <file>` | CSV, JSON or JSONL · `-c` concurrency · `-o` folder · `--dry-run` · `-y` |
| `estimate` | `-m` · `-q` · `-d` · `-n` count, or a batch file |
| `jobs` | Recent generations · `--limit 20` · `--pick` to download |
| `job <job>` | Status of one job · `--wait` to wait and download · `-o` file |
| `usage` | Balance, runs and success by model · `--days 1..7` |
| `models` | Every model with your prices · `--type image\|video` |
| `balance` · `login` · `logout` | Your balance; save or forget the API key |
| `mcp install` · `status` · `uninstall` | runblob MCP in your AI agents |
| `check "<prompt>"` | Free: is the model likely to decline the prompt? |
| `doctor` | What went wrong in your integration recently, with fixes · `--hours 24` |

### In scripts and CI

- `--json` prints machine-readable output. Colors, spinners and menus turn off by themselves when
  the output is not a terminal, in CI, or with `NO_COLOR`.
- `--key sk-…` or `RUNBLOB_API_KEY` sets the key without saving it. `--yes` skips confirmations.
- Exit codes: `0` ok · `1` error · `2` missing or invalid key · `3` a task may have started, so check `runblob jobs`
  before retrying · `130` interrupted.

## Models

Nano Banana (Standard, 2, 2.1, 2 Lite, Pro), ChatGPT Image (2.5, 2.6, 2.6 GIF), Kling Image (4, O1, O3),
Kling Video (4.0, 4.0 Omni, 3.0, 2.6, 2.5 Turbo, 2.1, 1.6, O1, O3, Motion), Veo 3 and Seedance 2.0 / 2.5.
`runblob models` lists every model with your prices. New models appear there without a CLI update.

---

<p align="center">
  <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/logo-3d-small.png" width="48" alt="runblob"><br>
  <sub><a href="https://runblob.io">runblob.io</a> · <a href="https://github.com/runblob/agent-skills">agent skills</a> · <a href="CHANGELOG.md">changelog</a> · MCP: <code>https://mcp.runblob.io</code></sub>
</p>
