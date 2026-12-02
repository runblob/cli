#!/usr/bin/env node
// runblob CLI — images and video from the terminal, runblob MCP in every AI agent.

import { VERSION, CliError } from "../lib/api.mjs";
import * as cmd from "../lib/commands.mjs";
import * as ui from "../lib/ui.mjs";

const ALIASES = { m: "model", q: "quality", r: "ratio", d: "duration", o: "out", n: "count", h: "help", v: "version", y: "yes", c: "concurrency" };
const FLAGS = new Set(["json", "wait", "no-wait", "help", "version", "yes", "pick", "dry-run", "no-download"]);

export function parseArgs(argv) {
  const pos = [];
  const opt = { ref: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { pos.push(...argv.slice(i + 1)); break; }
    if (a.startsWith("-") && a.length > 1 && !/^-\d/.test(a)) {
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

const COMMANDS = {
  init: cmd.init, login: cmd.login, logout: cmd.logout, balance: cmd.balance, models: cmd.models,
  estimate: cmd.estimate, usage: cmd.usage, jobs: cmd.jobs, job: cmd.job, batch: cmd.batch,
  check: cmd.check, doctor: cmd.doctor,
  image: (a) => cmd.generate("image", a), video: (a) => cmd.generate("video", a),
};

async function run([name, ...rest], opt) {
  if (name === "mcp") {
    const sub = rest[0];
    if (sub === "install" || sub === "add") return cmd.mcpInstall({ pos: rest.slice(1), opt });
    if (sub === "status" || sub === "list" || !sub) return cmd.mcpStatus({ pos: [], opt });
    if (sub === "uninstall" || sub === "remove") return cmd.mcpUninstall({ pos: [], opt });
    throw new CliError(`Unknown: runblob mcp ${sub}`, { hint: "runblob mcp install | status | uninstall" });
  }
  const fn = COMMANDS[name];
  if (!fn) throw new CliError(`Unknown command "${name}".`, { hint: "runblob --help" });
  return fn({ pos: rest, opt });
}

// `runblob models | head` closes the pipe early: that is not an error.
for (const stream of [process.stdout, process.stderr]) stream.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); throw e; });

async function main(argv) {
  const { pos, opt } = parseArgs(argv);
  if (opt.version) return console.log(VERSION);
  if (opt.help || pos[0] === "help") return console.log(`${ui.gradient("runblob")} ${ui.dim(`v${VERSION}`)}\n\n${cmd.HELP}`);
  if (!pos.length) return cmd.home(opt, (choice, o) => run(choice, o));
  return run(pos, opt);
}

main(process.argv.slice(2)).catch((e) => {
  if (e instanceof CliError) ui.fail(e.message, e.hint);
  else {
    ui.fail(`Unexpected error: ${e?.message || e}`, "Run again with RUNBLOB_DEBUG=1 for details, and tell us at https://t.me/runblob");
    if (process.env.RUNBLOB_DEBUG) console.error(e);
  }
  process.exit(e?.exitCode || 1);
});
