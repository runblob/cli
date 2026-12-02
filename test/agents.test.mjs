import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/runblob.mjs", import.meta.url));
const KEY = "sk-" + "a".repeat(64);
let HOME;

function run(args, env = {}) {
  return execFileSync(process.execPath, [BIN, ...args], {
    env: { ...process.env, RUNBLOB_TEST_HOME: HOME, RUNBLOB_TEST_PLATFORM: "darwin", RUNBLOB_API_KEY: "", XDG_CONFIG_HOME: "", ...env },
    encoding: "utf8",
  });
}

const p = (...parts) => join(HOME, ...parts);
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const vscode = () => p("Library", "Application Support", "Code", "User", "mcp.json");
const desktop = () => p("Library", "Application Support", "Claude", "claude_desktop_config.json");

beforeEach(() => {
  HOME = mkdtempSync(join(tmpdir(), "runblob-cli-"));
  // existing configs with other servers that must survive
  mkdirSync(p(".cursor"));
  writeFileSync(p(".cursor", "mcp.json"), JSON.stringify({ mcpServers: { other: { url: "https://other.example/mcp" } } }));
  mkdirSync(p(".codex"));
  writeFileSync(p(".codex", "config.toml"), 'model = "gpt-5"\n\n[mcp_servers.other]\nurl = "https://other.example"\n');
  mkdirSync(join(vscode(), ".."), { recursive: true });
  writeFileSync(vscode(), '{\n    "servers": { "other": { "type": "http", "url": "https://o.example" } }\n}\n');
  mkdirSync(join(desktop(), ".."), { recursive: true });
  writeFileSync(desktop(), JSON.stringify({ mcpServers: { fs: { command: "npx", args: ["fs"] } }, globalShortcut: "x" }));
  mkdirSync(p(".gemini"));
  mkdirSync(p(".codeium", "windsurf"), { recursive: true });
  mkdirSync(p(".config", "opencode"), { recursive: true });
  mkdirSync(p(".claude"));
});

test("install with sign-in writes every detected agent and keeps other servers", () => {
  const outText = run(["mcp", "install"]);
  assert.match(outText, /Cursor\s+connected/);
  assert.match(outText, /Windsurf\s+skipped/); // no sign-in there and no key saved

  assert.deepEqual(json(p(".cursor", "mcp.json")).mcpServers, {
    other: { url: "https://other.example/mcp" }, runblob: { url: "https://mcp.runblob.io" } });

  const vs = json(vscode()).servers;
  assert.deepEqual(vs.runblob, { type: "http", url: "https://mcp.runblob.io" });
  assert.equal(vs.other.url, "https://o.example");
  assert.match(readFileSync(vscode(), "utf8"), /\n {4}"servers"/, "keeps the file's 4-space indentation");

  const d = json(desktop());
  assert.equal(d.globalShortcut, "x");
  assert.deepEqual(d.mcpServers.runblob, { command: "npx", args: ["-y", "mcp-remote@latest", "https://mcp.runblob.io"] });
  assert.ok(d.mcpServers.fs);

  assert.deepEqual(json(p(".gemini", "settings.json")).mcpServers.runblob, { httpUrl: "https://mcp.runblob.io" });
  assert.deepEqual(json(p(".config", "opencode", "opencode.json")).mcp.runblob,
    { type: "remote", url: "https://mcp.runblob.io", enabled: true });
  assert.deepEqual(json(p(".claude.json")).mcpServers.runblob, { type: "http", url: "https://mcp.runblob.io" });

  const toml = readFileSync(p(".codex", "config.toml"), "utf8");
  assert.match(toml, /model = "gpt-5"/);
  assert.match(toml, /\[mcp_servers\.other\]\nurl = "https:\/\/other\.example"/);
  assert.match(toml, /\[mcp_servers\.runblob\]\nurl = "https:\/\/mcp\.runblob\.io"\n/);

  assert.ok(existsSync(p(".cursor", "mcp.json.runblob-backup")));
  assert.ok(existsSync(vscode() + ".runblob-backup"));
});


test("--key uses the saved key everywhere, including Windsurf; files become 0600", () => {
  mkdirSync(p(".config", "runblob"), { recursive: true });
  writeFileSync(p(".config", "runblob", "config.json"), JSON.stringify({ api_key: KEY }));
  run(["mcp", "install"]);
  run(["mcp", "install", "--key"]);
  run(["mcp", "install", "--key"]); // twice: still one entry
  const c = json(p(".cursor", "mcp.json")).mcpServers;
  assert.deepEqual(c.runblob, { url: "https://mcp.runblob.io", headers: { Authorization: `Bearer ${KEY}` } });
  if (process.platform !== "win32") assert.equal(statSync(p(".cursor", "mcp.json")).mode & 0o777, 0o600);
  assert.deepEqual(json(p(".codeium", "windsurf", "mcp_config.json")).mcpServers.runblob,
    { serverUrl: "https://mcp.runblob.io", headers: { Authorization: `Bearer ${KEY}` } });
  const toml = readFileSync(p(".codex", "config.toml"), "utf8");
  assert.equal(toml.match(/\[mcp_servers\.runblob\]/g).length, 1);
  assert.match(toml, /http_headers = \{ "Authorization" = "Bearer sk-a+" \}/);
  const desk = json(desktop()).mcpServers.runblob;
  assert.ok(!desk.args.join(" ").includes(KEY), "key is not on the command line");
  assert.equal(desk.env.RUNBLOB_AUTH, `Bearer ${KEY}`);
  const oc = json(p(".config", "opencode", "opencode.json")).mcp.runblob;
  assert.equal(oc.oauth, false);
});

test("status and uninstall leave other servers alone", () => {
  run(["mcp", "install"]);
  assert.match(run(["mcp", "status"]), /Cursor\s+● connected/);
  run(["mcp", "uninstall"]);
  assert.deepEqual(json(p(".cursor", "mcp.json")).mcpServers, { other: { url: "https://other.example/mcp" } });
  assert.deepEqual(Object.keys(json(vscode()).servers), ["other"]);
  const toml = readFileSync(p(".codex", "config.toml"), "utf8");
  assert.ok(!toml.includes("mcp_servers.runblob"));
  assert.match(toml, /\[mcp_servers\.other\]/);
  assert.match(run(["mcp", "status"]), /Cursor\s+○ not connected/);
});

test("--agents limits the install", () => {
  run(["mcp", "install", "--agents", "cursor"]);
  assert.ok(json(p(".cursor", "mcp.json")).mcpServers.runblob);
  assert.ok(!existsSync(p(".gemini", "settings.json")));
  assert.throws(() => run(["mcp", "install", "--agents", "nope"]), /Unknown agent/);
});

test("nothing detected → a clear error", () => {
  HOME = mkdtempSync(join(tmpdir(), "runblob-empty-"));
  assert.throws(() => run(["mcp", "install"]), /No supported agents found/);
});


test("a config with comments is never rewritten: the user gets the snippet instead", () => {
  const text = '{\n  // my servers\n  "servers": { "other": { "type": "http", "url": "https://o.example" }, },\n}\n';
  writeFileSync(vscode(), text);
  const outText = run(["mcp", "install", "--agents", "vscode"]);
  assert.match(outText, /VS Code\s+by hand/);
  assert.match(outText, /"runblob"/);
  assert.equal(readFileSync(vscode(), "utf8"), text, "file untouched");
});

test("a broken config is left alone", () => {
  writeFileSync(p(".cursor", "mcp.json"), "{ not json");
  const outText = run(["mcp", "install", "--agents", "cursor"]);
  assert.match(outText, /Cursor\s+failed/);
  assert.equal(readFileSync(p(".cursor", "mcp.json"), "utf8"), "{ not json");
});
