#!/usr/bin/env node
// runblob CLI — generate images and video, and connect runblob MCP to every AI agent on this machine.

import { createInterface } from "node:readline";
import { extname } from "node:path";
import {
  API_BASE, VERSION, CliError, api, buildBody, catalog, decodeJob, download, encodeJob, findModel, forgetKey,
  maskKey, pollPath, readStatus, resolveKey, saveKey, savedKey, taskId, waitFor,
} from "../lib/api.mjs";
import { AGENTS, MCP_URL, agentById } from "../lib/agents.mjs";

const HELP = `runblob ${VERSION} — images and video from the terminal, MCP for every agent

Connect MCP to your agents
  runblob mcp install            add runblob to every agent found (sign in with your runblob account)
  runblob mcp install --key      use your saved API key instead of signing in
  runblob mcp install --agents cursor,codex
  runblob mcp status             where runblob is connected
  runblob mcp uninstall          remove it everywhere it was added

Account
  runblob login [--key sk-...]   save an API key (https://runblob.io)   runblob logout
  runblob balance                runblob models [--type image|video]

Generate
  runblob image "a red fox in snow" [-m nano-banana/pro] [-q 2k] [-r 1:1] [--ref https://...] [-o fox.png]
  runblob video "the camera orbits the car" -m kling-video/kling_4 [-d 5] [--ref https://...] [--wait]
  runblob job <job id> [--wait] [-o file]

Check
  runblob check "prompt"         free: will the model likely decline it?
  runblob doctor [--hours 24]    what went wrong in your integration recently

Options: --key sk-... (or RUNBLOB_API_KEY), --json for machine-readable output.
Agents: ${AGENTS.map((a) => a.id).join(", ")}`;

// ── args ─────────────────────────────────────────────────────────────────────────────────────

const ALIASES = { m: "model", q: "quality", r: "ratio", d: "duration", o: "out", h: "help" };
const FLAGS = new Set(["json", "wait", "help", "all", "version", "yes"]);

export function parseArgs(argv) {
  const pos = [];
  const opt = { ref: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { pos.push(...argv.slice(i + 1)); break; }
    if (a.startsWith("-") && a.length > 1) {
      let [name, val] = a.replace(/^--?/, "").split(/=(.*)/s, 2);
      name = ALIASES[name] || name;
      if (name === "key" && val === undefined && !(argv[i + 1] || "").startsWith("sk-")) { opt.useSavedKey = true; continue; }
      if (FLAGS.has(name)) { opt[name] = true; continue; }
      if (val === undefined) val = argv[++i];
      if (val === undefined) throw new CliError(`--${name} needs a value`);
      if (name === "ref") opt.ref.push(val); else opt[name] = val;
    } else pos.push(a);
  }
  return { pos, opt };
}

const out = (opt, human, data) => (opt.json ? console.log(JSON.stringify(data, null, 2)) : console.log(human));
const tick = (opt) => (status, sec) => { if (!opt.json) process.stderr.write(`\r  ${status}… ${sec}s   `); };
const clearTick = (opt) => { if (!opt.json) process.stderr.write("\r\x1b[K"); };

async function ask(question, { hidden = false } = {}) {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) process.stderr.write(s); };
  const answer = await new Promise((res) => rl.question(question, res));
  rl.close();
  if (hidden) process.stderr.write("\n");
  return answer.trim();
}

// ── MCP ──────────────────────────────────────────────────────────────────────────────────────

const NEXT_STEP = {
  "claude-code": "in Claude Code run /mcp → runblob → Authenticate",
  "claude-desktop": "restart Claude Desktop; a browser window asks you to sign in",
  cursor: "Cursor → Settings → MCP → runblob → Connect",
  vscode: "VS Code: Command Palette → MCP: List Servers → runblob → Start (sign in when asked)",
  "vscode-insiders": "VS Code Insiders: MCP: List Servers → runblob → Start",
  gemini: "in Gemini CLI run /mcp auth runblob",
  codex: "run: codex mcp login runblob",
  opencode: "run: opencode mcp auth runblob",
};

function pickAgents(opt) {
  if (opt.agents) {
    return opt.agents.split(",").map((id) => {
      const a = agentById(id.trim());
      if (!a) throw new CliError(`Unknown agent "${id}". Known: ${AGENTS.map((x) => x.id).join(", ")}`);
      return a;
    });
  }
  return AGENTS.filter((a) => a.detect());
}

async function mcpInstall(opt) {
  let key = null;
  if (opt.useSavedKey || opt.key) key = resolveKey(opt.key);
  const agents = pickAgents(opt);
  if (!agents.length) throw new CliError("No supported agents found. Use --agents to choose explicitly.");
  const rows = [];
  for (const a of agents) {
    const auth = { key };
    if (!key && !a.oauth) {
      const k = opt.key || process.env.RUNBLOB_API_KEY || savedKey();
      if (!k) { rows.push([a.name, "skipped", "this app has no sign-in: run `runblob login`, then `runblob mcp install --key`"]); continue; }
      auth.key = k;
    }
    try {
      a.install(auth);
      rows.push([a.name, "connected", auth.key ? `with key ${maskKey(auth.key)}` : (NEXT_STEP[a.id] || "sign in when the app asks")]);
    } catch (e) {
      rows.push([a.name, "failed", e.message.split("\n")[0]]);
    }
  }
  out(opt, `runblob MCP (${MCP_URL})\n\n${table(rows)}\n\nBackups: <config>.runblob-backup next to each changed file.`,
    rows.map(([agent, status, note]) => ({ agent, status, note })));
}

function mcpStatus(opt) {
  const rows = AGENTS.map((a) => [a.name, a.detect() ? a.status() : "not found", a.detect() ? a.file() : ""]);
  out(opt, table(rows), rows.map(([agent, status, file]) => ({ agent, status, file })));
}

function mcpUninstall(opt) {
  const rows = pickAgents(opt.agents ? opt : { agents: AGENTS.map((a) => a.id).join(",") })
    .filter((a) => a.detect())
    .map((a) => { try { return [a.name, a.uninstall() ? "removed" : "was not there"]; } catch (e) { return [a.name, `failed: ${e.message}`]; } });
  out(opt, table(rows), rows.map(([agent, status]) => ({ agent, status })));
}

function table(rows) {
  const w = rows.reduce((acc, r) => r.map((c, i) => Math.max(acc[i] || 0, String(c).length)), []);
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c) : String(c).padEnd(w[i]))).join("  ")).join("\n");
}

// ── generation ───────────────────────────────────────────────────────────────────────────────

async function generate(kind, pos, opt) {
  const key = resolveKey(opt.key);
  const prompt = pos.join(" ") || opt.prompt;
  const models = await catalog(key);
  const m = findModel(models, opt.model || (kind === "image" ? "nano-banana/pro" : "kling-video/kling_4"));
  if (m.kind !== kind && !(kind === "video" && m.kind === "motion")) throw new CliError(`${m.id} is a ${m.kind} model.`);
  const body = buildBody(m, { prompt, ratio: opt.ratio, quality: opt.quality, duration: opt.duration, refs: opt.ref,
    firstFrame: opt["first-frame"], lastFrame: opt["last-frame"] });
  const created = await api("POST", m.endpoint, key, body);
  const id = taskId(created);
  if (!id) throw new CliError("The API did not return a task id.");
  const job = encodeJob(m, id);
  const wait = kind === "image" ? opt.wait !== false : Boolean(opt.wait);
  if (!wait) return out(opt, `Started ${m.id}. Job: ${job}\nCheck: runblob job ${job} --wait`, { job, status: "running" });
  return finish(key, m, id, job, opt);
}

async function finish(key, m, id, job, opt) {
  const st = await waitFor(key, m, id, { timeoutSec: Number(opt.timeout || (m.kind === "image" ? 360 : 2700)), onTick: tick(opt) });
  clearTick(opt);
  if (st.status === "timeout") return out(opt, `Still running. Check later: runblob job ${job} --wait`, { job, status: "running" });
  if (st.status === "failed") throw new CliError(`Failed: ${st.error} (failed generations are refunded)`);
  const files = [];
  for (const [i, url] of st.urls.entries()) {
    const ext = extname(new URL(url).pathname) || (m.kind === "video" ? ".mp4" : ".png");
    const base = opt.out ? opt.out.replace(/(\.[a-z0-9]+)?$/i, st.urls.length > 1 ? `-${i + 1}$1` : "$1") : `runblob-${id.slice(0, 8)}${st.urls.length > 1 ? `-${i + 1}` : ""}${ext}`;
    files.push(await download(url, base.match(/\.[a-z0-9]+$/i) ? base : base + ext));
  }
  out(opt, files.map((f, i) => `Saved ${f}\n  ${st.urls[i]}`).join("\n"), { job, status: "completed", urls: st.urls, files });
}

async function jobCmd(pos, opt) {
  const key = resolveKey(opt.key);
  const [modelId, id] = decodeJob(pos[0] || "");
  const m = findModel(await catalog(key), modelId);
  if (opt.wait) return finish(key, m, id, pos[0], opt);
  const st = readStatus(await api("GET", pollPath(m, id), key), m.kind);
  out(opt, st.status === "completed" ? `completed\n${st.urls.join("\n")}` : st.status === "failed" ? `failed: ${st.error}` : st.status, st);
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────

async function main(argv) {
  const { pos, opt } = parseArgs(argv);
  const [cmd, sub, ...rest] = pos;
  if (opt.version) return console.log(VERSION);
  if (!cmd || opt.help || cmd === "help") return console.log(HELP);

  switch (cmd) {
    case "mcp":
      if (sub === "install" || sub === "add") return mcpInstall(opt);
      if (sub === "status" || sub === "list") return mcpStatus(opt);
      if (sub === "uninstall" || sub === "remove") return mcpUninstall(opt);
      throw new CliError("Usage: runblob mcp install | status | uninstall");
    case "login": {
      const key = opt.key || (await ask("runblob API key (sk-...): ", { hidden: true }));
      const balance = await api("GET", "/v1/data/api-balance", resolveKey(key));
      saveKey(key);
      return out(opt, `Saved key ${maskKey(key)}. Balance: $${balance.balance}`, { saved: true, balance: balance.balance });
    }
    case "logout":
      forgetKey();
      return out(opt, "Key removed from this computer.", { removed: true });
    case "balance": {
      const b = await api("GET", "/v1/data/api-balance", resolveKey(opt.key));
      return out(opt, `$${b.balance}`, b);
    }
    case "models": {
      let key = null;
      try { key = resolveKey(opt.key); } catch { /* no key: public prices */ }
      const models = (await catalog(key)).filter((m) => !opt.type || m.kind === opt.type);
      const price = (m) => (m.prices || []).map((p) => `${p.resolution || p.duration || p.label || p.id}: $${p.amount}`).join(", ");
      return out(opt, table(models.map((m) => [m.id, m.kind, price(m)])), models.map((m) => ({ id: m.id, kind: m.kind,
        resolutions: m.resolutions, ratios: m.ratios, durations: m.durations, max_prompt: m.maxPrompt,
        max_reference_images: m.maxImages, prices: m.prices })));
    }
    case "image": return generate("image", [sub, ...rest].filter(Boolean), opt);
    case "video": return generate("video", [sub, ...rest].filter(Boolean), opt);
    case "job": return jobCmd([sub], opt);
    case "check": {
      const r = await api("POST", "/v1/gemini/prompt-check", resolveKey(opt.key), { prompt: [sub, ...rest].join(" "), images: opt.ref });
      return out(opt, `risk: ${r.risk}${(r.flags || []).length ? `\n${r.flags.map((f) => `  ${f.input}: ${f.category}`).join("\n")}` : ""}`, r);
    }
    case "doctor": {
      const r = await api("GET", `/v1/data/diagnostics?hours=${Number(opt.hours || 24)}`, resolveKey(opt.key));
      const lines = [r.summary, ...(r.findings || []).map((f) => `- [${f.severity}] ${f.title}: ${f.advice}`)];
      return out(opt, lines.join("\n"), r);
    }
    default:
      throw new CliError(`Unknown command "${cmd}". Run runblob --help`);
  }
}

if (!process.env.RUNBLOB_NO_MAIN) {
  main(process.argv.slice(2)).catch((e) => {
    process.stderr.write(`runblob: ${e.message}\n`);
    if (!(e instanceof CliError) && process.env.RUNBLOB_DEBUG) console.error(e);
    process.exit(e.exitCode || 1);
  });
}

export { main, API_BASE };
