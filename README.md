<p align="center">
  <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/banner.svg" alt="runblob CLI — images and video from your terminal, runblob MCP in every AI agent" width="100%">
</p>

<p align="center">
  <a href="#install"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-start.svg" alt="Get started" height="36"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-agents.svg" alt="All agents" height="36"></a>
  <a href="#all-commands"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-commands.svg" alt="All commands" height="36"></a>
  <a href="https://github.com/runblob/agent-skills"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-skills.svg" alt="Agent skills" height="36"></a>
  <a href="https://runblob.io"><img src="https://raw.githubusercontent.com/runblob/cli/main/assets/btn-site.svg" alt="runblob.io" height="36"></a>
</p>

<p align="center">
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/Claude_Code-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=claude&logoColor=white" alt="Claude Code"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/Claude_Desktop-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=claude&logoColor=white" alt="Claude Desktop"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/Cursor-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=cursor&logoColor=white" alt="Cursor"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/VS_Code-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJ3aGl0ZSIgc3Ryb2tlLXdpZHRoPSIyLjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI%2BPHBhdGggZD0ibTE4IDE2IDQtNC00LTQiLz48cGF0aCBkPSJtNiA4LTQgNCA0IDQiLz48cGF0aCBkPSJtMTQuNSA0LTUgMTYiLz48L3N2Zz4%3D&logoColor=white" alt="VS Code"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/Codex-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyBmaWxsPSJ3aGl0ZSIgcm9sZT0iaW1nIiB2aWV3Qm94PSIwIDAgMjQgMjQiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI%2BPHRpdGxlPk9wZW5BSTwvdGl0bGU%2BPHBhdGggZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D&logoColor=white" alt="Codex"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/Gemini_CLI-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=googlegemini&logoColor=white" alt="Gemini CLI"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/opencode-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=opencode&logoColor=white" alt="opencode"></a>
  <a href="#connect-mcp-to-every-agent"><img src="https://img.shields.io/badge/Windsurf-ready-7C3AED?style=flat-square&labelColor=1E1B2E&logo=windsurf&logoColor=white" alt="Windsurf"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/runblob"><img src="https://img.shields.io/npm/v/runblob?style=flat-square&color=7C3AED&labelColor=1E1B2E&logo=npm&logoColor=white" alt="npm"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-7C3AED?style=flat-square&labelColor=1E1B2E&logo=nodedotjs&logoColor=white" alt="Node 18+">
  <img src="https://img.shields.io/badge/dependencies-0-7C3AED?style=flat-square&labelColor=1E1B2E" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/license-MIT-7C3AED?style=flat-square&labelColor=1E1B2E" alt="MIT">
</p>

---

## Install

```bash
npx runblob mcp install
```

One command adds the runblob MCP server to every AI agent on your computer. The first time an agent connects,
you sign in with your runblob account in the browser. No key to copy, nothing else to install.

## Connect MCP to every agent

| Agent | What it writes | Then |
|---|---|---|
| <img src="https://cdn.simpleicons.org/claude/D97757" width="16"> **Claude Code** | `claude mcp add -s user` | `/mcp` → runblob → **Authenticate** |
| <img src="https://cdn.simpleicons.org/claude/D97757" width="16"> **Claude Desktop** | `claude_desktop_config.json` | restart, sign in in the browser |
| <img src="https://cdn.simpleicons.org/cursor/FFFFFF" width="16"> **Cursor** | `~/.cursor/mcp.json` | Settings → MCP → runblob → **Connect** |
| 🧩 **VS Code** / Insiders | user `mcp.json` | **MCP: List Servers** → runblob → Start |
| 🟢 **Codex** | `~/.codex/config.toml` | `codex mcp login runblob` |
| <img src="https://cdn.simpleicons.org/googlegemini/8E75B2" width="16"> **Gemini CLI** | `~/.gemini/settings.json` | `/mcp auth runblob` |
| <img src="https://cdn.simpleicons.org/opencode/FFFFFF" width="16"> **opencode** | `~/.config/opencode/opencode.json` | `opencode mcp auth runblob` |
| <img src="https://cdn.simpleicons.org/windsurf/FFFFFF" width="16"> **Windsurf** | `~/.codeium/windsurf/mcp_config.json` | API key: `runblob mcp install --key` |

```bash
npx runblob mcp install --key                  # use your saved API key instead of signing in
npx runblob mcp install --agents cursor,codex  # only these
npx runblob mcp status                         # where runblob is connected
npx runblob mcp uninstall                      # remove it everywhere
```

> **Safe by design.** Only the `runblob` entry is touched — your other servers and settings stay as they are.
> Every changed file is backed up next to itself as `<file>.runblob-backup`. A file that receives an API key
> becomes readable by you only.

## Generate from the terminal

```bash
npx runblob login                              # save your API key (https://runblob.io)

npx runblob image "a red fox in snow, watercolor" -m nano-banana/pro -q 2k -r 1:1 -o fox.png
npx runblob image "the sneaker on a marble pedestal" --ref https://example.com/sneaker.jpg
npx runblob video "the camera slowly orbits the car" -m kling-video/kling_4 -d 5 --wait
```

Images wait for the result and save the file. Videos return a job id right away — add `--wait`, or pick it up
later with `runblob job <id> --wait`. Failed generations are refunded automatically.

## All commands

| Command | What it does |
|---|---|
| `mcp install` · `status` · `uninstall` | Connect runblob MCP to your agents, see where it is, remove it |
| `login` · `logout` | Save or forget your API key (`~/.config/runblob/config.json`, mode 0600) |
| `balance` | Your balance |
| `models [--type image\|video]` | Every model with your prices (public prices without a key) |
| `image "<prompt>"` | `-m` model · `-q` quality · `-r` ratio · `--ref <url>` (repeat) · `-o` file |
| `video "<prompt>"` | `-m` model · `-d` seconds · `-q` quality · `--ref <url>` · `--wait` |
| `job <id>` | Status of a job · `--wait` to download the result |
| `check "<prompt>"` | Free: is the model likely to decline it? |
| `doctor [--hours 24]` | What went wrong in your integration recently, with fixes |

Every command takes `--json` for scripts and `--key sk-...` (or `RUNBLOB_API_KEY`).

## Models

Nano Banana (Standard, 2, 2.1, 2 Lite, Pro), ChatGPT Image (2.5, 2.6, 2.6 GIF), Kling Image (4, O1, O3) and
Kling Video (4.0, 4.0 Omni, 3.0, 2.6, 2.5 Turbo, 2.1, 1.6, O1, O3). Run `npx runblob models` for the full list
with prices — new models show up there without updating the CLI.

---

<p align="center">
  <img src="https://raw.githubusercontent.com/runblob/cli/main/assets/logo-3d-small.png" width="48" alt="runblob"><br>
  <sub><a href="https://runblob.io">runblob.io</a> · <a href="https://github.com/runblob/agent-skills">agent skills</a> · MCP: <code>https://mcp.runblob.io</code></sub>
</p>
