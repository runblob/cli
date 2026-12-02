// Where every supported agent keeps its MCP servers and how runblob is written there.
// Each agent: detect() — is it installed; read/write the server entry; never touches other entries.
// Every file is backed up once per run before the first change (<file>.runblob-backup).

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, chmodSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir, platform } from "node:os";
import { execFileSync } from "node:child_process";

export const SERVER_NAME = "runblob";
export const MCP_URL = "https://mcp.runblob.io";

const home = () => process.env.RUNBLOB_TEST_HOME || homedir();
const os = () => process.env.RUNBLOB_TEST_PLATFORM || platform();

function appSupport(...parts) {
  if (os() === "darwin") return join(home(), "Library", "Application Support", ...parts);
  if (os() === "win32") return join(process.env.APPDATA || join(home(), "AppData", "Roaming"), ...parts);
  return join(process.env.XDG_CONFIG_HOME || join(home(), ".config"), ...parts);
}

// ── JSON / JSONC files ────────────────────────────────────────────────────────────────────────

/** Strip // and /* *\/ comments and trailing commas (VS Code, opencode and Zed allow them). */
export function parseJsonc(text) {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (inString) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === '"') inString = false;
      i++;
      continue;
    }
    if (c === '"') { inString = true; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i += 2; continue; }
    out += c;
    i++;
  }
  out = out.replace(/,(\s*[}\]])/g, "$1");
  return out.trim() ? JSON.parse(out) : {};
}

const backedUp = new Set();

export function backup(file) {
  if (backedUp.has(file) || !existsSync(file)) return;
  copyFileSync(file, `${file}.runblob-backup`);
  backedUp.add(file);
}

function readJson(file) {
  if (!existsSync(file)) return {};
  return parseJsonc(readFileSync(file, "utf8"));
}

function writeJson(file, data, { secret = false } = {}) {
  backup(file);
  mkdirSync(dirname(file), { recursive: true });
  const mode = existsSync(file) ? statSync(file).mode & 0o777 : 0o644;
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { mode });
  if (secret) chmodSync(file, 0o600); // the file now holds an API key
}

/** Generic agent stored as JSON: `container` is the key path to the servers object. */
function jsonAgent({ id, name, file, container, entry, matches, oauth, detectDirs }) {
  const getBox = (data, create) => {
    let box = data;
    for (const key of container) {
      if (typeof box[key] !== "object" || box[key] === null) {
        if (!create) return null;
        box[key] = {};
      }
      box = box[key];
    }
    return box;
  };
  return {
    id, name, oauth,
    file: () => file(),
    detect: () => existsSync(file()) || detectDirs().some((d) => existsSync(d)),
    status: () => {
      const box = getBox(readJson(file()), false);
      const cur = box && box[SERVER_NAME];
      return cur ? (matches(cur) ? "installed" : "other") : "absent";
    },
    install: (auth) => {
      const data = readJson(file());
      getBox(data, true)[SERVER_NAME] = entry(auth);
      writeJson(file(), data, { secret: Boolean(auth.key) });
    },
    uninstall: () => {
      if (!existsSync(file())) return false;
      const data = readJson(file());
      const box = getBox(data, false);
      if (!box || !(SERVER_NAME in box)) return false;
      delete box[SERVER_NAME];
      writeJson(file(), data);
      return true;
    },
  };
}

const bearer = (auth) => (auth.key ? { Authorization: `Bearer ${auth.key}` } : undefined);
const withHeaders = (obj, auth) => (auth.key ? { ...obj, headers: bearer(auth) } : obj);
const urlIs = (field) => (cur) => typeof cur?.[field] === "string" && cur[field].startsWith(MCP_URL);

// ── Codex (TOML) ──────────────────────────────────────────────────────────────────────────────

const CODEX_HEADER = `[mcp_servers.${SERVER_NAME}]`;

export function codexBlock(auth) {
  const lines = [CODEX_HEADER, `url = "${MCP_URL}"`];
  if (auth.key) lines.push(`http_headers = { "Authorization" = "Bearer ${auth.key}" }`);
  return lines.join("\n") + "\n";
}

/** Remove our table (header up to the next table header) from a TOML text. */
export function codexStrip(text) {
  const lines = text.split("\n");
  const out = [];
  let skipping = false;
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith("[")) skipping = t === CODEX_HEADER || t.startsWith(`[mcp_servers.${SERVER_NAME}.`);
    if (!skipping) out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

const codex = {
  id: "codex", name: "Codex", oauth: true,
  file: () => join(process.env.CODEX_HOME || join(home(), ".codex"), "config.toml"),
  detect() { return existsSync(dirname(this.file())); },
  status() {
    if (!existsSync(this.file())) return "absent";
    const text = readFileSync(this.file(), "utf8");
    if (!text.split("\n").some((l) => l.trim() === CODEX_HEADER)) return "absent";
    return text.includes(`url = "${MCP_URL}`) ? "installed" : "other";
  },
  install(auth) {
    const f = this.file();
    const text = existsSync(f) ? readFileSync(f, "utf8") : "";
    backup(f);
    mkdirSync(dirname(f), { recursive: true });
    const base = codexStrip(text).replace(/\s*$/, "");
    writeFileSync(f, (base ? base + "\n\n" : "") + codexBlock(auth), { mode: auth.key ? 0o600 : 0o644 });
  },
  uninstall() {
    const f = this.file();
    if (this.status() === "absent") return false;
    backup(f);
    writeFileSync(f, codexStrip(readFileSync(f, "utf8")).replace(/\s*$/, "") + "\n");
    return true;
  },
};

// ── Claude Code: its own CLI when available (handles scopes and OAuth), else ~/.claude.json ──

function claudeCli() {
  if (process.env.RUNBLOB_TEST_HOME) return null; // tests never call real binaries
  try {
    execFileSync("claude", ["--version"], { stdio: "ignore" });
    return "claude";
  } catch {
    return null;
  }
}

const claudeCodeJson = jsonAgent({
  id: "claude-code", name: "Claude Code", oauth: true,
  file: () => join(home(), ".claude.json"),
  container: ["mcpServers"],
  entry: (auth) => withHeaders({ type: "http", url: MCP_URL }, auth),
  matches: urlIs("url"),
  detectDirs: () => [join(home(), ".claude")],
});

const claudeCode = {
  ...claudeCodeJson,
  install(auth) {
    const bin = claudeCli();
    if (!bin) return claudeCodeJson.install(auth);
    try { execFileSync(bin, ["mcp", "remove", SERVER_NAME, "-s", "user"], { stdio: "ignore" }); } catch { /* not there */ }
    const args = ["mcp", "add", "--transport", "http", "-s", "user", SERVER_NAME, MCP_URL];
    if (auth.key) args.push("--header", `Authorization: Bearer ${auth.key}`);
    execFileSync(bin, args, { stdio: "ignore" });
  },
  uninstall() {
    const bin = claudeCli();
    if (!bin) return claudeCodeJson.uninstall();
    try {
      execFileSync(bin, ["mcp", "remove", SERVER_NAME, "-s", "user"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  },
};

// ── the list ──────────────────────────────────────────────────────────────────────────────────

export const AGENTS = [
  claudeCode,
  jsonAgent({
    id: "claude-desktop", name: "Claude Desktop", oauth: true,
    // Claude Desktop config only runs local (stdio) servers: mcp-remote bridges to our HTTP server and runs
    // the browser sign-in itself. (Claude Desktop → Settings → Connectors also works without this.)
    file: () => appSupport("Claude", "claude_desktop_config.json"),
    container: ["mcpServers"],
    entry: (auth) => ({
      command: "npx",
      args: ["-y", "mcp-remote@latest", MCP_URL, ...(auth.key ? ["--header", "Authorization:${RUNBLOB_AUTH}"] : [])],
      ...(auth.key ? { env: { RUNBLOB_AUTH: `Bearer ${auth.key}` } } : {}),
    }),
    matches: (cur) => Array.isArray(cur?.args) && cur.args.includes(MCP_URL),
    detectDirs: () => [appSupport("Claude")],
  }),
  jsonAgent({
    id: "cursor", name: "Cursor", oauth: true,
    file: () => join(home(), ".cursor", "mcp.json"),
    container: ["mcpServers"],
    entry: (auth) => withHeaders({ url: MCP_URL }, auth),
    matches: urlIs("url"),
    detectDirs: () => [join(home(), ".cursor")],
  }),
  ...[["vscode", "VS Code", "Code"], ["vscode-insiders", "VS Code Insiders", "Code - Insiders"]].map(([id, name, dir]) =>
    jsonAgent({
      id, name, oauth: true,
      file: () => appSupport(dir, "User", "mcp.json"),
      container: ["servers"],
      entry: (auth) => withHeaders({ type: "http", url: MCP_URL }, auth),
      matches: urlIs("url"),
      detectDirs: () => [appSupport(dir, "User")],
    })),
  jsonAgent({
    id: "windsurf", name: "Windsurf", oauth: false,
    file: () => join(home(), ".codeium", "windsurf", "mcp_config.json"),
    container: ["mcpServers"],
    entry: (auth) => withHeaders({ serverUrl: MCP_URL }, auth),
    matches: urlIs("serverUrl"),
    detectDirs: () => [join(home(), ".codeium", "windsurf")],
  }),
  jsonAgent({
    id: "gemini", name: "Gemini CLI", oauth: true,
    file: () => join(home(), ".gemini", "settings.json"),
    container: ["mcpServers"],
    entry: (auth) => withHeaders({ httpUrl: MCP_URL }, auth),
    matches: urlIs("httpUrl"),
    detectDirs: () => [join(home(), ".gemini")],
  }),
  codex,
  jsonAgent({
    id: "opencode", name: "opencode", oauth: true,
    file: () => join(process.env.XDG_CONFIG_HOME || join(home(), ".config"), "opencode", "opencode.json"),
    container: ["mcp"],
    entry: (auth) => (auth.key
      ? { type: "remote", url: MCP_URL, enabled: true, oauth: false, headers: bearer(auth) }
      : { type: "remote", url: MCP_URL, enabled: true }),
    matches: urlIs("url"),
    detectDirs: () => [join(process.env.XDG_CONFIG_HOME || join(home(), ".config"), "opencode")],
  }),
];

export const agentById = (id) => AGENTS.find((a) => a.id === id);
