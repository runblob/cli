// Where every supported agent keeps its MCP servers and how runblob is written there.
// Each agent: detect() — is it installed; read/write the server entry; never touches other entries.
// Every file is backed up once per run before the first change (<file>.runblob-backup).

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, chmodSync, statSync, renameSync } from "node:fs";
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

/** True when the text has comments or trailing commas: rewriting it would lose them. */
export function hasJsoncExtras(text) {
  try { JSON.parse(text); return false; } catch { /* not strict JSON */ }
  try { parseJsonc(text); return true; } catch { return false; }
}

export class ManualStep extends Error {
  constructor(file, snippet) {
    super(`${file} has comments; add this entry by hand so they are kept`);
    this.file = file;
    this.snippet = snippet;
  }
}

function readJson(file) {
  if (!existsSync(file)) return {};
  const text = readFileSync(file, "utf8");
  if (!text.trim()) return {};
  return parseJsonc(text); // throws on a broken file: then it is left untouched
}

function indentOf(text) {
  const m = /\n([ \t]+)"/.exec(text || "");
  return m ? (m[1].includes("\t") ? "\t" : m[1].length) : 2;
}

/** Atomic write (temp file + rename) keeping the file's indentation and permissions. */
export function writeFileAtomic(file, text, mode) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.runblob-tmp`;
  writeFileSync(tmp, text, { mode });
  renameSync(tmp, file);
}

function writeJson(file, data, { secret = false } = {}) {
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  backup(file);
  const mode = existsSync(file) ? statSync(file).mode & 0o777 : 0o644;
  writeFileAtomic(file, JSON.stringify(data, null, indentOf(before)) + "\n", mode);
  if (secret) { try { chmodSync(file, 0o600); } catch { /* Windows */ } } // the file now holds an API key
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
      const f = file();
      if (existsSync(f) && hasJsoncExtras(readFileSync(f, "utf8"))) {
        const snippet = JSON.stringify({ [container.join(".")]: { [SERVER_NAME]: entry(auth) } }, null, 2);
        throw new ManualStep(f, snippet);
      }
      const data = readJson(f);
      getBox(data, true)[SERVER_NAME] = entry(auth);
      writeJson(f, data, { secret: Boolean(auth.key) });
    },
    uninstall: () => {
      if (!existsSync(file())) return false;
      if (hasJsoncExtras(readFileSync(file(), "utf8"))) throw new ManualStep(file(), `remove "${SERVER_NAME}" from ${container.join(".")}`);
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
    writeFileAtomic(f, (base ? base + "\n\n" : "") + codexBlock(auth), auth.key ? 0o600 : existsSync(f) ? statSync(f).mode & 0o777 : 0o644);
  },
  uninstall() {
    const f = this.file();
    if (this.status() === "absent") return false;
    backup(f);
    writeFileAtomic(f, codexStrip(readFileSync(f, "utf8")).replace(/\s*$/, "") + "\n", statSync(f).mode & 0o777);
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

/** VS Code edits its own mcp.json (comments kept) via `code --add-mcp`; the file edit is the fallback. */
function withEditorCli(bin, agent) {
  return {
    ...agent,
    install(auth) {
      // Not on Windows: `code` is a .cmd there and cmd.exe mangles the JSON argument.
      if (!process.env.RUNBLOB_TEST_HOME && os() !== "win32" && agent.status() === "absent") {
        try {
          const spec = { name: SERVER_NAME, type: "http", url: MCP_URL, ...(auth.key ? { headers: bearer(auth) } : {}) };
          execFileSync(bin, ["--add-mcp", JSON.stringify(spec)], { stdio: "ignore", timeout: 20_000 });
          if (agent.status() === "installed") return;
        } catch { /* no CLI on PATH: edit the file */ }
      }
      agent.install(auth);
    },
  };
}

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
      // Windows needs a shell to run npx (a .cmd file).
      ...(os() === "win32" ? { command: "cmd", args: ["/c", "npx", "-y", "mcp-remote@latest", MCP_URL,
        ...(auth.key ? ["--header", "Authorization:${RUNBLOB_AUTH}"] : [])] } : {
        command: "npx",
        args: ["-y", "mcp-remote@latest", MCP_URL, ...(auth.key ? ["--header", "Authorization:${RUNBLOB_AUTH}"] : [])] }),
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
  ...[["vscode", "VS Code", "Code", "code"], ["vscode-insiders", "VS Code Insiders", "Code - Insiders", "code-insiders"]].map(([id, name, dir, bin]) =>
    withEditorCli(bin, jsonAgent({
      id, name, oauth: true,
      file: () => appSupport(dir, "User", "mcp.json"),
      container: ["servers"],
      entry: (auth) => withHeaders({ type: "http", url: MCP_URL }, auth),
      matches: urlIs("url"),
      detectDirs: () => [appSupport(dir, "User")],
    }))),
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
