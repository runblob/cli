// API key storage and the local job history.
//
// Key lookup order: --key flag → RUNBLOB_API_KEY → OS keychain (macOS Keychain, Linux Secret Service) →
// config file (~/.config/runblob/config.json, %APPDATA%\runblob on Windows; 0600, directory 0700).
// The key is never passed on a command line: the keychain tools read it from stdin.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";

const SERVICE = "runblob-cli";
const ACCOUNT = "api-key";
export const KEY_RE = /^sk-[A-Za-z0-9_-]{16,200}$/;

export function configDir() {
  if (process.env.RUNBLOB_TEST_HOME) return join(process.env.RUNBLOB_TEST_HOME, ".config", "runblob");
  if (platform() === "win32") return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "runblob");
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "runblob");
}

const configFile = () => join(configDir(), "config.json");
const historyFile = () => join(configDir(), "history.jsonl");

function ensureDir() {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  try { chmodSync(configDir(), 0o700); } catch { /* Windows */ }
}

function readConfig() {
  try { return JSON.parse(readFileSync(configFile(), "utf8")); } catch { return {}; }
}

function writeConfig(data) {
  ensureDir();
  const tmp = configFile() + ".tmp";
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, configFile()); // atomic: a crash never leaves half a file
  try { chmodSync(configFile(), 0o600); } catch { /* Windows */ }
}

// ── keychain ────────────────────────────────────────────────────────────────────────────────────

function keychainKind() {
  if (process.env.RUNBLOB_TEST_HOME || process.env.RUNBLOB_NO_KEYCHAIN) return null;
  try {
    if (platform() === "darwin") { execFileSync("security", ["help"], { stdio: "ignore" }); return "macos"; }
    if (platform() === "linux") { execFileSync("secret-tool", ["--version"], { stdio: "ignore" }); return "secret-tool"; }
  } catch { /* not available */ }
  return null;
}

function keychainGet() {
  const kind = keychainKind();
  try {
    if (kind === "macos") {
      return execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
    }
    if (kind === "secret-tool") {
      return execFileSync("secret-tool", ["lookup", "service", SERVICE, "account", ACCOUNT],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim() || null;
    }
  } catch { /* not stored */ }
  return null;
}

function keychainSet(key) {
  const kind = keychainKind();
  try {
    if (kind === "macos") {
      // `security -i` reads the command from stdin, so the key never shows up in the process list.
      execFileSync("security", ["-i"], {
        input: `add-generic-password -U -s ${SERVICE} -a ${ACCOUNT} -l "runblob API key" -w ${key}\n`, stdio: ["pipe", "ignore", "ignore"],
      });
      return keychainGet() === key ? "macOS Keychain" : null;
    }
    if (kind === "secret-tool") {
      execFileSync("secret-tool", ["store", "--label=runblob API key", "service", SERVICE, "account", ACCOUNT],
        { input: key, stdio: ["pipe", "ignore", "ignore"], timeout: 5000 });
      return keychainGet() === key ? "system keyring" : null;
    }
  } catch { /* fall back to the file */ }
  return null;
}

function keychainDelete() {
  const kind = keychainKind();
  try {
    if (kind === "macos") execFileSync("security", ["delete-generic-password", "-s", SERVICE, "-a", ACCOUNT], { stdio: "ignore" });
    if (kind === "secret-tool") execFileSync("secret-tool", ["clear", "service", SERVICE, "account", ACCOUNT], { stdio: "ignore" });
  } catch { /* nothing stored */ }
}

// ── key API ─────────────────────────────────────────────────────────────────────────────────────

/** Where a stored key lives: returns { key, source } or null. */
export function storedKey() {
  if (process.env.RUNBLOB_API_KEY) return { key: process.env.RUNBLOB_API_KEY.trim(), source: "RUNBLOB_API_KEY" };
  const fromKeychain = keychainGet();
  if (fromKeychain) return { key: fromKeychain, source: platform() === "darwin" ? "macOS Keychain" : "system keyring" };
  const fromFile = readConfig().api_key;
  return fromFile ? { key: fromFile, source: configFile() } : null;
}

/** Save the key: keychain when available, otherwise the 0600 file. Returns where it went. */
export function saveKey(key) {
  if (!KEY_RE.test(key)) throw new Error("That does not look like a runblob API key (sk-…).");
  const where = keychainSet(key);
  const cfg = readConfig();
  if (where) {
    if (cfg.api_key) { delete cfg.api_key; writeConfig(cfg); }
    return where;
  }
  writeConfig({ ...cfg, api_key: key });
  return configFile();
}

export function forgetKey() {
  keychainDelete();
  const cfg = readConfig();
  if (cfg.api_key) { delete cfg.api_key; writeConfig(cfg); }
}

/** Warn when the key file can be read by others (copied around, wrong umask). */
export function keyFileTooOpen() {
  if (platform() === "win32" || !existsSync(configFile())) return false;
  try { return (statSync(configFile()).mode & 0o077) !== 0; } catch { return false; }
}

export const maskKey = (key) => (key ? `${key.slice(0, 5)}…${key.slice(-4)}` : "");

// ── local history of jobs started from this CLI ─────────────────────────────────────────────────
// One JSON object per line: { job, model, kind, prompt, cost, created, status, urls, file }.
// The API has no listing for every product, so this is how `jobs` and `usage` know about Kling runs.

export function recordJob(entry) {
  try {
    ensureDir();
    appendFileSync(historyFile(), JSON.stringify(entry) + "\n", { mode: 0o600 });
  } catch { /* history is a convenience */ }
}

export function readHistory() {
  try {
    const latest = new Map();
    for (const line of readFileSync(historyFile(), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try { const e = JSON.parse(line); latest.set(e.job, { ...latest.get(e.job), ...e }); } catch { /* skip */ }
    }
    return [...latest.values()].sort((a, b) => (b.created || 0) - (a.created || 0));
  } catch { return []; }
}

export function clearHistory() {
  rmSync(historyFile(), { force: true });
}

export { configFile, historyFile, dirname };
