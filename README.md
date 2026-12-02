# runblob CLI

Generate images and video with [runblob](https://runblob.io) (Nano Banana, ChatGPT Image, Kling) from the
terminal, and connect the runblob MCP server to every AI agent on your machine with one command.

No dependencies, Node 18+.

## Connect MCP to your agents

```bash
npx runblob mcp install
```

Finds the agents installed on this computer and adds runblob to each of them. You sign in with your runblob
account when the agent first connects, no key to copy.

| Agent | Config it writes | How you sign in afterwards |
|---|---|---|
| Claude Code | `claude mcp add -s user` (or `~/.claude.json`) | `/mcp` → runblob → Authenticate |
| Claude Desktop | `claude_desktop_config.json` (via `mcp-remote`) | browser opens on restart |
| Cursor | `~/.cursor/mcp.json` | Settings → MCP → runblob → Connect |
| VS Code / Insiders | user `mcp.json` | MCP: List Servers → runblob → Start |
| Codex | `~/.codex/config.toml` | `codex mcp login runblob` |
| Gemini CLI | `~/.gemini/settings.json` | `/mcp auth runblob` |
| opencode | `~/.config/opencode/opencode.json` | `opencode mcp auth runblob` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | API key only (`--key`) |

```bash
npx runblob mcp install --key              # use your saved API key instead of signing in
npx runblob mcp install --agents cursor,codex
npx runblob mcp status                     # where runblob is connected
npx runblob mcp uninstall                  # remove it again
```

Only the `runblob` entry is touched; other servers and settings stay as they are. Every changed file is backed up
next to itself as `<file>.runblob-backup`. Files that receive an API key are made readable by you only (0600).

## Generate

```bash
npx runblob login                          # saves your API key to ~/.config/runblob/config.json (0600)
npx runblob image "a red fox in snow, watercolor" -m nano-banana/pro -q 2k -r 1:1 -o fox.png
npx runblob image "put the sneaker on a marble pedestal" --ref https://example.com/sneaker.jpg
npx runblob video "the camera slowly orbits the car" -m kling-video/kling_4 -d 5 --wait
npx runblob job kling-video/kling_4:<id> --wait -o car.mp4
```

Images wait for the result and save the file; videos return a job id unless you add `--wait`.

## Everything else

```bash
npx runblob models [--type image|video]    # models and your prices (public prices without a key)
npx runblob balance
npx runblob check "prompt"                 # free: is the model likely to decline it?
npx runblob doctor --hours 24              # what went wrong in your integration recently
```

`--json` on any command prints machine-readable output. The key can also come from `RUNBLOB_API_KEY` or
`--key sk-...`.

Failed generations are refunded automatically.
