// All runblob commands. Each reads parsed args ({ pos, opt }) and prints through lib/ui.mjs.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import {
  CliError, OutcomeUnknown, LISTINGS, VERSION, api, buildBody, catalog, checkTask, createTask, decodeJob, defaultDuration,
  defaultResolution, download, findModel, isVideo, priceOf, resolveKey, waitTask,
} from "./api.mjs";
import { forgetKey, keyFileTooOpen, maskKey, readHistory, recordJob, saveKey, storedKey } from "./config.mjs";
import { AGENTS, MCP_URL, ManualStep, agentById } from "./agents.mjs";
import * as ui from "./ui.mjs";

const { c, dim, bold, sym } = ui;
const json = (data) => console.log(JSON.stringify(data, null, 2));
const short = (s, n = 48) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const ago = (ms) => {
  if (!ms) return "—";
  const s = (Date.now() - ms) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};
const size = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

async function balanceOf(key) {
  try { return Number((await api("GET", "/v1/data/api-balance", key)).balance); } catch { return null; }
}

// ── home ────────────────────────────────────────────────────────────────────────────────────────

const MENU = [
  { label: "Generate an image", value: ["image"], hint: "runblob image" },
  { label: "Generate a video", value: ["video"], hint: "runblob video" },
  { label: "Batch from CSV / JSON", value: ["batch"], hint: "runblob batch file.csv" },
  { label: "Recent jobs", value: ["jobs"], hint: "runblob jobs" },
  { label: "Usage and balance", value: ["usage"], hint: "runblob usage" },
  { label: "Estimate a price", value: ["estimate"], hint: "runblob estimate" },
  { label: "Connect MCP to your agents", value: ["mcp", "install"], hint: "runblob mcp install" },
  { label: "Set up / change API key", value: ["init"], hint: "runblob init" },
  { label: "Quit", value: null },
];

export async function home(opt, run) {
  const stored = storedKey();
  const key = stored?.key;
  const bal = key ? await ui.spin(dim("connecting…"), () => balanceOf(key)) : null;
  const account = key
    ? `${sym.ok} ${dim("key")} ${maskKey(key)}  ${dim("balance")} ${c.white(ui.money(bal))}`
    : `${sym.warn} ${dim("not set up yet —")} ${c.lilac("runblob init")}`;
  ui.say("");
  ui.say(ui.banner(VERSION, [
    dim("Images & video from your terminal"),
    dim("Nano Banana · ChatGPT Image · Kling · Veo · Seedance"),
    "",
    account,
  ]));
  ui.say("");
  if (!ui.isTTY) return ui.say(HELP);
  const choice = await ui.select("What would you like to do?", key ? MENU : [MENU[7], ...MENU.filter((m) => m !== MENU[7])]);
  if (choice) await run(choice, { ...opt, interactive: true });
}

const HELP_ROWS = [
  ["Start"],
  ["init", "", "Sign in and connect MCP to your agents"],
  ["mcp", "install | status | uninstall", "runblob MCP in Claude Code, Cursor, VS Code, Codex…"],
  ["Generate"],
  ["image", '"prompt" -m -q -r --ref -o', "One image, saved to the current folder"],
  ["video", '"prompt" -m -d -q --ref --no-wait', "A video with live status"],
  ["batch", "file.csv|json -c 4 -o dir --dry-run", "Many at once, with a live board"],
  ["estimate", "-m -q -d -n | file.csv", "Price at your rates before you run"],
  ["Jobs and account"],
  ["jobs", "--limit 20 --pick", "Recent generations; download results"],
  ["job", "<job> --wait -o file", "Status of one job, or wait and save it"],
  ["usage", "--days 7", "Balance, runs and success by model"],
  ["models", "--type image|video", "Every model with your prices"],
  ["balance", "", "Your balance"],
  ["login", "--key sk-…", "Save your API key in the system keychain"],
  ["logout", "", "Forget the saved key"],
  ["check", '"prompt"', "Free: is the prompt likely to be declined?"],
  ["doctor", "--hours 24", "What went wrong recently, with fixes"],
];
export const HELP = [
  `${bold("Usage")}  runblob ${c.lilac("<command>")} ${dim("[options]")}   ${dim("· no command opens the menu")}`,
  ...HELP_ROWS.map(([name, args, about]) => (args === undefined ? `\n${bold(name)}`
    : `  ${c.lilac(name.padEnd(9))}${dim(args.padEnd(37))}${about}`.trimEnd())),
  "",
  dim("Options  --key sk-… (or RUNBLOB_API_KEY) · --json · --yes · --help · --version"),
  dim("Leave out a prompt or a model to choose it from a menu."),
].join("\n");

// ── account ─────────────────────────────────────────────────────────────────────────────────────

async function verifyAndSave(key) {
  const bal = await ui.spin("Checking the key…", () => api("GET", "/v1/data/api-balance", key));
  const where = saveKey(key);
  return { balance: Number(bal.balance), where };
}

export async function login({ opt }) {
  const key = opt.key || await ui.ask("Paste your runblob API key", {
    secret: true, validate: (v) => (/^sk-[A-Za-z0-9_-]{16,200}$/.test(v) ? null : "Keys look like sk-…  (https://runblob.io)"),
  });
  if (!key) throw new CliError("No key given.", { hint: "runblob login --key sk-…" });
  const { balance, where } = await verifyAndSave(resolveKey(key));
  if (opt.json) return json({ saved: true, balance, storage: where });
  ui.ok(`Signed in ${dim("·")} balance ${c.white(ui.money(balance))} ${dim("· key stored in")} ${where}`);
}

export async function logout({ opt }) {
  forgetKey();
  if (opt.json) return json({ removed: true });
  ui.ok("API key removed from this computer.");
  if (process.env.RUNBLOB_API_KEY) ui.warn("RUNBLOB_API_KEY is still set in this shell.");
}

export async function balance({ opt }) {
  const b = await ui.spin("Balance…", () => api("GET", "/v1/data/api-balance", resolveKey(opt.key)));
  if (opt.json) return json(b);
  ui.say(`${sym.info} ${dim("Balance")} ${ui.strong("white", ui.money(b.balance))}`);
}

export async function init({ opt }) {
  ui.say("");
  ui.say(ui.banner(VERSION, [dim("Let's get you set up."), dim("Takes under a minute.")]));
  ui.say("");
  // 1. key
  let key = null;
  const stored = storedKey();
  if (stored && await ui.confirm(`Use the saved key ${maskKey(stored.key)}?`)) key = stored.key;
  if (!key) {
    ui.say(dim("  Get a key at https://runblob.io → API keys."));
    key = await ui.ask("Paste your runblob API key", {
      secret: true, validate: (v) => (/^sk-[A-Za-z0-9_-]{16,200}$/.test(v) ? null : "Keys look like sk-…"),
    });
  }
  const { balance: bal, where } = await verifyAndSave(resolveKey(key));
  ui.ok(`Key works ${dim("·")} balance ${c.white(ui.money(bal))} ${dim(`· stored in ${where}`)}`);
  // 2. MCP
  const found = AGENTS.filter((a) => a.detect());
  if (found.length) {
    const how = await ui.select(`Connect runblob MCP to ${found.length} agent${found.length > 1 ? "s" : ""} found here?`, [
      { label: "Yes — sign in with runblob when the agent connects", value: "oauth", hint: "recommended" },
      { label: "Yes — use this API key", value: "key" },
      { label: "Not now", value: null },
    ]);
    if (how) await mcpInstall({ opt: { ...opt, key: how === "key" ? key : undefined, useSavedKey: how === "key", quietHeader: true } });
  }
  ui.say("");
  ui.say(ui.box([
    `${c.lilac("runblob image")} ${dim('"a red fox in snow, watercolor"')}`,
    `${c.lilac("runblob video")} ${dim("— pick a model from the menu")}`,
    `${c.lilac("runblob usage")} ${dim("— balance and your recent runs")}`,
  ], { title: ui.gradient("You're all set") }));
}

// ── models and prices ───────────────────────────────────────────────────────────────────────────

function priceText(m) {
  const parts = [];
  for (const p of m.prices || []) {
    if (p.videoReference) continue;
    const tag = p.resolution ? (/^\d+$/.test(p.resolution) ? `${p.resolution}p` : p.resolution) : p.duration ? `${p.duration}s` : "";
    parts.push(`${tag ? dim(tag + " ") : ""}${ui.money(p.amount)}${p.unit === "second" ? dim("/s") : ""}`);
  }
  return parts.join(dim("  "));
}

export async function models({ opt }) {
  const key = resolveKey(opt.key, { required: false });
  const list = (await ui.spin("Loading models…", () => catalog(key))).filter((m) => !opt.type || (opt.type === "video" ? isVideo(m) : m.kind === opt.type));
  if (opt.json) return json(list.map((m) => ({ id: m.id, kind: m.kind, resolutions: m.resolutions, ratios: m.ratios,
    durations: m.durations, max_prompt: m.maxPrompt, max_reference_images: m.maxImages, prices: m.prices })));
  // grouped by family: a heading, then one line per model with its prices
  const short = (m) => m.id.slice(m.slug.length + 1);
  let family = null;
  let idWidth = 0;
  for (const m of list) {
    if (m.family !== family) {
      family = m.family;
      idWidth = Math.max(...list.filter((x) => x.family === family).map((x) => short(x).length));
      ui.say(`\n  ${ui.strong("white", family)}  ${dim(`${m.kind} · ${m.slug}/`)}`);
    }
    ui.say(ui.fit(`    ${c.lilac(short(m).padEnd(idWidth))}   ${priceText(m)}`, process.stdout.isTTY ? process.stdout.columns - 1 : Infinity));
  }
  ui.say(dim(key ? "\n  Your prices. Use the full id: runblob image -m nano-banana/pro" : "\n  List prices. Your own prices appear after `runblob init`."));
}

/** Interactive pickers used by image/video/estimate when options are missing. */
async function pickModel(list, kind, preferred) {
  const pool = list.filter((m) => (kind === "video" ? isVideo(m) : m.kind === kind));
  const idx = Math.max(0, pool.findIndex((m) => m.id === preferred));
  return ui.select(`${kind === "video" ? "Video" : "Image"} model`, pool.map((m) => ({
    label: m.id, value: m, hint: `${m.family} ${dim("·")} ${priceText(m)}` })), { initial: idx });
}

async function pickParams(m, opt) {
  const p = { quality: opt.quality, ratio: opt.ratio, duration: opt.duration };
  if (!p.quality && m.resolutions?.length > 1) {
    p.quality = await ui.select("Quality", m.resolutions.map((r) => ({ label: r, value: r, hint: ui.money(priceOf(m, { quality: r, duration: p.duration })?.amount) })),
      { initial: Math.max(0, m.resolutions.indexOf(defaultResolution(m))) });
  }
  if (!p.duration && m.durations?.length > 1) {
    const opts = m.durations.length > 8 ? [3, 5, 8, 10, 15, 20, 30].filter((d) => m.durations.includes(d)) : m.durations;
    p.duration = await ui.select("Length", opts.map((d) => ({ label: `${d} s`, value: d, hint: ui.money(priceOf(m, { quality: p.quality, duration: d })?.amount) })),
      { initial: Math.max(0, opts.indexOf(defaultDuration(m))) });
  }
  if (!p.ratio && m.ratios?.length > 1) {
    const order = ["16:9", "1:1", "9:16", "4:3", "3:4", "auto"];
    const ratios = [...m.ratios].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
    p.ratio = await ui.select("Aspect ratio", ratios.map((r) => ({ label: r, value: r })));
  }
  return p;
}

export async function estimate({ pos, opt }) {
  const key = resolveKey(opt.key, { required: false });
  const list = await ui.spin("Loading your prices…", () => catalog(key));
  if (pos[0] && existsSync(pos[0])) {
    const rows = readRows(pos[0]).map((r, i) => normaliseRow(r, i, opt, list));
    const total = rows.reduce((s, r) => s + (r.cost ?? 0), 0);
    if (opt.json) return json({ rows: rows.length, total, unknown: rows.filter((r) => r.cost == null).length });
    return ui.say(ui.box([`${rows.length} generations ${dim("·")} ${ui.strong("white", ui.money(total))}`], { title: c.lilac("Estimate") }));
  }
  const m = opt.model ? findModel(list, opt.model) : await pickModel(list, opt.type === "video" ? "video" : await ui.select("Price an image or a video?", [
    { label: "Image", value: "image" }, { label: "Video", value: "video" }]));
  const p = await pickParams(m, { ...opt, ratio: "x" });
  const n = Math.max(1, Number(opt.n || opt.count || 1));
  const price = priceOf(m, { quality: p.quality, duration: p.duration });
  const total = price?.amount != null ? price.amount * n : null;
  const bal = key ? await balanceOf(key) : null;
  if (opt.json) return json({ model: m.id, quality: p.quality, duration: p.duration, count: n, each: price?.amount, total, balance: bal });
  const lines = [
    `${dim("model")}     ${c.lilac(m.id)}`,
    ...(p.quality ? [`${dim("quality")}   ${p.quality}`] : []),
    ...(p.duration ? [`${dim("length")}    ${p.duration} s`] : []),
    `${dim("each")}      ${ui.money(price?.amount)}${price?.perSecond ? dim(`  (${ui.money(price.perSecond)}/s)`) : ""}`,
    `${dim("× count")}   ${n}`,
    `${dim("total")}     ${ui.strong("white", ui.money(total))}`,
    ...(bal != null ? [`${dim("balance")}   ${ui.money(bal)} ${total != null && total > bal ? c.red("· not enough") : dim(`· ${Math.floor(bal / (price?.amount || Infinity))} runs`)}`] : []),
  ];
  ui.say(ui.box(lines, { title: c.lilac(key ? "Your price" : "List price") }));
}

// ── generate ────────────────────────────────────────────────────────────────────────────────────

function outName(opt, id, url, index, count, video) {
  const ext = extname(new URL(url).pathname) || (video ? ".mp4" : ".png");
  const base = opt.out || `runblob-${id.slice(0, 8)}${ext}`;
  const withExt = extname(base) ? base : base + ext;
  return count > 1 ? withExt.replace(/(\.[^.]+)$/, `-${index + 1}$1`) : withExt;
}

/** Wait for a task with a live status line, then download. Ctrl-C leaves the task running and says how to resume. */
async function follow(key, m, task, opt, meta) {
  const started = Date.now();
  let state = "queued";
  const head = `${c.lilac(m.id)}${meta.quality ? dim(` · ${meta.quality}`) : ""}${meta.duration ? dim(` · ${meta.duration}s`) : ""}${dim(" · ")}${ui.money(meta.cost)}`;
  const line = opt.json ? null : ui.live((frame, t) => `${frame || sym.ok} ${head}   ${ui.status(state)}   ${dim(ui.clock(t))}`);
  const onInt = () => {
    line?.stop();
    ui.say(`\n${sym.info} Still running on runblob. Pick it up with ${c.lilac(`runblob job ${task.job} --wait`)}`);
    process.exit(130);
  };
  process.once("SIGINT", onInt);
  const st = await waitTask(key, m, task.id, { timeoutSec: Number(opt.timeout || (isVideo(m) ? 2700 : 600)), onStatus: (s) => { state = s; } })
    .finally(() => process.off("SIGINT", onInt));
  const took = (Date.now() - started) / 1000;
  recordJob({ job: task.job, status: st.status, urls: st.urls, finished: Date.now() });
  if (st.status === "timeout") {
    line?.stop(`${sym.warn} Still running after ${ui.clock(took)} ${dim("·")} ${c.lilac(`runblob job ${task.job} --wait`)}`);
    return opt.json ? json({ job: task.job, status: "running" }) : null;
  }
  if (st.status === "failed") {
    line?.stop();
    throw new CliError(`Generation failed: ${st.error}`, { hint: "Failed generations are refunded automatically." });
  }
  line?.stop(`${sym.ok} ${head}   ${ui.status("completed")}   ${dim(ui.clock(took))}`);
  if (opt.download === false || opt["no-download"]) {
    return opt.json ? json({ job: task.job, status: "completed", urls: st.urls }) : st.urls.forEach((u) => ui.say(`  ${c.cyan(u)}`));
  }
  const files = [];
  for (const [i, url] of st.urls.entries()) {
    const file = outName(opt, task.id, url, i, st.urls.length, isVideo(m));
    let got = 0;
    let total = 0;
    const bar = opt.json ? null : ui.live((frame) => `${frame || " "} ${dim("downloading")} ${ui.bar(got, total || 1)} ${dim(total ? size(got) + " / " + size(total) : size(got))}`);
    const { bytes } = await download(url, file, (d, t) => { got = d; total = t; });
    bar?.stop(`${sym.ok} ${bold("Saved")} ${c.white(file)} ${dim(`· ${size(bytes)}`)}`);
    files.push(resolve(file));
  }
  recordJob({ job: task.job, file: files[0] });
  if (opt.json) return json({ job: task.job, status: "completed", urls: st.urls, files, cost: meta.cost, seconds: Math.round(took) });
  st.urls.forEach((u) => ui.say(`  ${dim(u)}`));
}

export async function generate(kind, { pos, opt }) {
  const key = resolveKey(opt.key);
  const list = await ui.spin("Loading models…", () => catalog(key));
  let prompt = pos.join(" ").trim() || opt.prompt || "";
  const interactive = ui.isTTY && !opt.json && (!prompt || !opt.model);
  const m = opt.model ? findModel(list, opt.model)
    : interactive ? await pickModel(list, kind, kind === "image" ? "nano-banana/pro" : "kling-video/kling_4")
      : findModel(list, kind === "image" ? "nano-banana/pro" : "kling-video/kling_4");
  if ((kind === "video") !== isVideo(m)) throw new CliError(`${m.id} is ${isVideo(m) ? "a video" : "an image"} model.`);
  const p = interactive ? await pickParams(m, opt) : { quality: opt.quality, ratio: opt.ratio, duration: opt.duration };
  if (!prompt) prompt = await ui.ask(kind === "video" ? "Describe the video" : "Describe the image", { validate: (v) => (v.trim() ? null : "A prompt is required") });
  const meta = { quality: p.quality ?? defaultResolution(m), duration: isVideo(m) ? (p.duration ?? defaultDuration(m)) : undefined };
  const body = buildBody(m, { prompt, ratio: p.ratio, quality: p.quality, duration: p.duration, refs: opt.ref,
    firstFrame: opt["first-frame"], lastFrame: opt["last-frame"] });
  const est = priceOf(m, { quality: meta.quality, duration: meta.duration })?.amount ?? null;
  if (interactive && !opt.yes && (isVideo(m) || (est ?? 0) >= 0.5)) {
    if (!await ui.confirm(`Start for ${ui.money(est)}?`)) return ui.say(dim("  Cancelled — nothing was charged."));
  }
  const task = await createTask(key, m, body);
  meta.cost = task.cost ?? est;
  recordJob({ job: task.job, model: m.id, kind: isVideo(m) ? "video" : "image", prompt: short(prompt, 200), cost: meta.cost,
    created: Date.now(), status: "queued" });
  const wait = isVideo(m) ? !opt["no-wait"] && (opt.wait || interactive || ui.isTTY) : !opt["no-wait"];
  if (!wait) {
    if (opt.json) return json({ job: task.job, status: "queued", cost: meta.cost });
    return ui.say(`${sym.ok} Started ${c.lilac(m.id)} ${dim(`· ${ui.money(meta.cost)}`)}\n  ${dim("job")} ${task.job}\n  ${dim("check")} ${c.lilac(`runblob job ${task.job} --wait`)}`);
  }
  return follow(key, m, task, opt, meta);
}

export async function job({ pos, opt }) {
  const key = resolveKey(opt.key);
  if (!pos[0]) throw new CliError("Which job?", { hint: "runblob jobs   — then: runblob job <job> --wait" });
  const [modelId, id] = decodeJob(pos[0]);
  const m = findModel(await catalog(key), modelId);
  const local = readHistory().find((h) => h.job === pos[0]);
  if (opt.wait || opt.out) return follow(key, m, { id, job: pos[0] }, opt, { cost: local?.cost });
  const st = await ui.spin("Checking…", () => checkTask(key, m, id));
  if (opt.json) return json({ job: pos[0], ...st });
  ui.say(`${ui.status(st.status)}  ${c.lilac(m.id)}`);
  if (st.status === "completed") st.urls.forEach((u) => ui.say(`  ${c.cyan(u)}`));
  if (st.status === "failed") ui.say(`  ${dim(st.error)} ${dim("· refunded")}`);
  if (st.status !== "completed" && st.status !== "failed") ui.say(dim(`  runblob job ${pos[0]} --wait`));
}

// ── jobs and usage ──────────────────────────────────────────────────────────────────────────────

async function serverJobs(key, limit) {
  const out = [];
  await Promise.all(LISTINGS.map(async (l) => {
    try {
      for (const g of await api("GET", `${l.path}?limit=${Math.min(limit, 100)}`, key)) {
        out.push({ id: g.task_uuid, family: l.slug, status: String(g.status).toLowerCase(), prompt: g.prompt,
          urls: g.result_image_url ? [g.result_image_url] : [], error: g.message });
      }
    } catch { /* a listing being down should not hide the rest */ }
  }));
  return out;
}

export async function jobs({ opt }) {
  const key = resolveKey(opt.key);
  const limit = Math.max(1, Number(opt.limit || 20));
  const local = readHistory();
  const remote = await ui.spin("Loading your jobs…", () => serverJobs(key, limit));
  const byId = new Map(local.map((h) => [h.job.slice(h.job.lastIndexOf(":") + 1), h]));
  const rows = local.slice(0, limit).map((h) => ({ ...h, source: "cli" }));
  for (const r of remote) {
    const mine = byId.get(r.id);
    if (mine) { Object.assign(rows.find((x) => x.job === mine.job) || {}, { status: r.status === "pending" ? mine.status : r.status, urls: r.urls.length ? r.urls : mine.urls }); continue; }
    if (rows.length < limit * 2) rows.push({ job: `${r.family}:${r.id}`, model: r.family, status: r.status, prompt: r.prompt, urls: r.urls, source: "api" });
  }
  if (opt.json) return json(rows);
  // The job id names the model and is what `runblob job` takes, so it is shown in full; the prompt gets what is left.
  const shown = rows.slice(0, limit);
  const jobWidth = Math.max(3, ...shown.map((r) => r.job.length));
  const promptWidth = Math.max(16, Math.min(48, (process.stdout.columns || 140) - jobWidth - 44));
  ui.say(ui.table(shown.map((r) => ({
    when: dim(ago(r.created)), status: ui.status(r.status || "unknown"),
    cost: r.cost != null ? ui.money(r.cost) : dim("—"), prompt: short(r.prompt, promptWidth), job: c.lilac(r.job),
  })), [{ key: "when", label: "when" }, { key: "status", label: "status" }, { key: "cost", label: "cost", align: "right" },
    { key: "prompt", label: "prompt" }, { key: "job", label: "job" }]));
  ui.say(dim("\n  Nano Banana and ChatGPT Image come from your account; Kling runs are listed when started from this CLI."));
  const ready = rows.filter((r) => r.status === "completed" && r.urls?.length);
  if (opt.pick && ui.isTTY && ready.length) {
    const r = await ui.select("Download a result", [...ready.slice(0, 30).map((x) => ({ label: `${x.model} · ${short(x.prompt, 50)}`, value: x })), { label: "Done", value: null }]);
    if (r) {
      for (const [i, url] of r.urls.entries()) {
        const file = outName(opt, r.job.slice(r.job.lastIndexOf(":") + 1), url, i, r.urls.length, /\.mp4|video/.test(url));
        const { bytes } = await ui.spin(`Downloading ${file}…`, () => download(url, file));
        ui.ok(`Saved ${c.white(file)} ${dim(`· ${size(bytes)}`)}`);
      }
    }
  } else if (ready.length) ui.say(dim(`  Download one: runblob jobs --pick   or   runblob job <job> -o file`));
}

export async function usage({ opt }) {
  const key = resolveKey(opt.key);
  const days = Math.min(7, Math.max(1, Number(opt.days || 7)));
  const [bal, diag] = await ui.spin("Loading usage…", () => Promise.all([
    balanceOf(key), api("GET", `/v1/data/diagnostics?hours=${days * 24}`, key).catch(() => null)]));
  const since = Date.now() - days * 86400_000;
  const mine = readHistory().filter((h) => (h.created || 0) >= since);
  const spentByModel = {};
  for (const h of mine) if (h.status !== "failed") spentByModel[h.model] = (spentByModel[h.model] || 0) + (h.cost || 0);
  const spent = Object.values(spentByModel).reduce((a, b) => a + b, 0);
  if (opt.json) return json({ balance: bal, days, models: diag ? diag.models || [] : null, cli_spend: spentByModel, cli_spend_total: spent });
  const models = diag?.models || [];
  const tasks = models.reduce((s, m) => s + (m.tasks || 0), 0);
  const done = models.reduce((s, m) => s + (m.completed || 0), 0);
  ui.say("");
  ui.say(ui.box([
    `${dim("balance")}        ${ui.strong("white", ui.money(bal))}`,
    `${dim(`last ${days} days`)}    ${diag ? `${c.white(tasks)} ${dim("generations ·")} ${c.white(tasks ? Math.round((done / tasks) * 100) + "%" : "—")} ${dim("successful")}` : dim("stats are unavailable right now")}`,
    `${dim("from this CLI")}  ${c.white(ui.money(spent))} ${dim(`· ${mine.length} runs`)}`,
  ], { title: ui.gradient("Usage") }));
  if (models.length) {
    const top = Math.max(...models.map((m) => m.tasks || 0), 1);
    ui.say("");
    ui.say(ui.table(models.map((m) => ({
      model: c.lilac(m.model), runs: String(m.tasks), bar: ui.bar(m.tasks, top, 18),
      ok: (m.success_rate ?? 0) >= 0.9 ? c.green(`${Math.round((m.success_rate ?? 0) * 100)}%`) : c.amber(`${Math.round((m.success_rate ?? 0) * 100)}%`),
    })), [{ key: "model", label: "model" }, { key: "runs", label: "runs", align: "right" }, { key: "bar", label: "" }, { key: "ok", label: "success", align: "right" }]));
  } else if (diag) ui.say(dim(`\n  No generations in the last ${days} days.`));
  ui.say(dim("\n  Generation counts cover all your integrations; spend in money is tracked for runs started here."));
}

// ── checks ──────────────────────────────────────────────────────────────────────────────────────

export async function check({ pos, opt }) {
  const r = await ui.spin("Checking the prompt…", () => api("POST", "/v1/gemini/prompt-check", resolveKey(opt.key), { prompt: pos.join(" "), images: opt.ref }));
  if (opt.json) return json(r);
  const color = r.risk === "low" ? "green" : r.risk === "medium" ? "amber" : "red";
  ui.say(`${ui.strong(color, "●")} ${bold(`${r.risk} risk`)} ${dim("of a content refusal · free check")}`);
  for (const f of r.flags || []) ui.say(`  ${dim(f.input)} ${c[color](f.category)}`);
}

export async function doctor({ opt }) {
  const r = await ui.spin("Looking at your recent tasks…", () => api("GET", `/v1/data/diagnostics?hours=${Number(opt.hours || 24)}`, resolveKey(opt.key)));
  if (opt.json) return json(r);
  ui.say(`${(r.findings || []).length ? sym.warn : sym.ok} ${bold(r.summary)}`);
  for (const f of r.findings || []) ui.say(`  ${f.severity === "critical" ? c.red("●") : c.amber("●")} ${bold(f.title)}\n    ${dim(f.advice)}`);
}

// ── MCP ─────────────────────────────────────────────────────────────────────────────────────────

const NEXT_STEP = {
  "claude-code": "in Claude Code: /mcp → runblob → Authenticate",
  "claude-desktop": "restart Claude Desktop, sign in in the browser",
  cursor: "Cursor → Settings → MCP → runblob → Connect",
  vscode: "MCP: List Servers → runblob → Start",
  "vscode-insiders": "MCP: List Servers → runblob → Start",
  gemini: "in Gemini CLI: /mcp auth runblob",
  codex: "codex mcp login runblob",
  opencode: "opencode mcp auth runblob",
};

function pickAgents(opt) {
  if (opt.agents) {
    return String(opt.agents).split(",").map((id) => {
      const a = agentById(id.trim());
      if (!a) throw new CliError(`Unknown agent "${id}".`, { hint: `Known: ${AGENTS.map((x) => x.id).join(", ")}` });
      return a;
    });
  }
  return AGENTS.filter((a) => a.detect());
}

export async function mcpInstall({ opt }) {
  let key = null;
  if (opt.useSavedKey || opt.key) key = resolveKey(opt.key);
  const agents = pickAgents(opt);
  if (!agents.length) throw new CliError("No supported agents found on this computer.", { hint: "Choose explicitly: runblob mcp install --agents cursor,codex" });
  const rows = [];
  const manual = [];
  for (const a of agents) {
    const auth = { key };
    if (!key && !a.oauth) {
      const saved = storedKey()?.key;
      if (!saved) { rows.push({ agent: a.name, state: c.amber("skipped"), note: dim("no sign-in here — runblob login, then mcp install --key") }); continue; }
      auth.key = saved;
    }
    try {
      a.install(auth);
      rows.push({ agent: bold(a.name), state: c.green("connected"), note: dim(auth.key ? `with key ${maskKey(auth.key)}` : NEXT_STEP[a.id] || "sign in when asked") });
    } catch (e) {
      if (e instanceof ManualStep) { rows.push({ agent: a.name, state: c.amber("by hand"), note: dim("config has comments — see below") }); manual.push(e); }
      else rows.push({ agent: a.name, state: c.red("failed"), note: dim(e.message.split("\n")[0]) });
    }
  }
  if (opt.json) return json(rows.map((r) => ({ agent: ui.visible(r.agent), status: ui.visible(r.state), note: ui.visible(r.note) })));
  if (!opt.quietHeader) ui.say(`${sym.info} ${bold("runblob MCP")} ${dim(MCP_URL)}\n`);
  ui.say(ui.table(rows, [{ key: "agent", label: "agent" }, { key: "state", label: "status" }, { key: "note", label: "next" }]));
  for (const m of manual) ui.say(`\n${sym.warn} ${m.file}\n${dim(m.snippet)}`);
  ui.say(dim("\n  Only the runblob entry was touched. Backups: <config>.runblob-backup"));
}

export async function mcpStatus({ opt }) {
  const rows = AGENTS.map((a) => {
    const here = a.detect();
    const st = here ? a.status() : "not found";
    return { agent: here ? bold(a.name) : dim(a.name), state: st === "installed" ? c.green("● connected") : st === "absent" ? c.gray("○ not connected") : st === "other" ? c.amber("● other config") : dim("—"), file: dim(here ? a.file() : "") };
  });
  if (opt.json) return json(rows.map((r) => ({ agent: ui.visible(r.agent), status: ui.visible(r.state), file: ui.visible(r.file) })));
  ui.say(ui.table(rows, [{ key: "agent", label: "agent" }, { key: "state", label: "runblob" }, { key: "file", label: "config" }]));
}

export async function mcpUninstall({ opt }) {
  const rows = pickAgents(opt.agents ? opt : { agents: AGENTS.map((a) => a.id).join(",") }).filter((a) => a.detect()).map((a) => {
    try { return { agent: a.name, state: a.uninstall() ? c.green("removed") : dim("was not there") }; } catch (e) { return { agent: a.name, state: c.amber(e.message) }; }
  });
  if (opt.json) return json(rows.map((r) => ({ agent: r.agent, status: ui.visible(r.state) })));
  ui.say(ui.table(rows, [{ key: "agent", label: "agent" }, { key: "state", label: "status" }]));
}

// ── batch ───────────────────────────────────────────────────────────────────────────────────────

/** RFC 4180 CSV (quotes, escaped quotes, newlines inside quotes) → array of objects by header. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') quoted = false; else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  const [head = [], ...body] = rows;
  const keys = head.map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export function readRows(file) {
  const text = readFileSync(file, "utf8").replace(/^﻿/, "");
  if (/\.jsonl$/i.test(file)) return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  if (/\.json$/i.test(file)) {
    const data = JSON.parse(text);
    return Array.isArray(data) ? data : data.rows || data.jobs || [];
  }
  return parseCsv(text);
}

/** One input row → validated request (model, body, price). Throws with the row number on a bad row. */
export function normaliseRow(raw, index, opt, list) {
  const r = typeof raw === "string" ? { prompt: raw } : raw;
  try {
    const m = findModel(list, r.model || opt.model || "nano-banana/pro");
    const refs = Array.isArray(r.refs) ? r.refs : String(r.refs || r.ref || r.images || "").split(/[|;\s]+/).filter(Boolean);
    const quality = r.quality || r.resolution || opt.quality;
    const duration = r.duration || opt.duration;
    const body = buildBody(m, { prompt: r.prompt, ratio: r.ratio || r.aspect_ratio || opt.ratio, quality, duration, refs });
    const cost = priceOf(m, { quality: quality ?? defaultResolution(m), duration: isVideo(m) ? (duration ?? defaultDuration(m)) : undefined })?.amount ?? null;
    // Stable per row and file: re-running the same batch never creates a second Nano Banana task for a row.
    const idem = createHash("sha256").update(JSON.stringify([opt.batchId, index, m.id, body])).digest("hex").slice(0, 40);
    return { index, m, body, cost, out: r.out || r.file || null, prompt: r.prompt, idem };
  } catch (e) {
    throw new CliError(`Row ${index + 1}: ${e.message}`, { hint: e.hint });
  }
}

export async function batch({ pos, opt }) {
  const file = pos[0];
  if (!file || !existsSync(file)) throw new CliError("Give a CSV, JSON or JSONL file.", { hint: "Columns: prompt, model, quality, ratio, duration, refs (| separated), out" });
  const key = resolveKey(opt.key);
  const list = await ui.spin("Loading models and your prices…", () => catalog(key));
  const batchId = createHash("sha256").update(resolve(file) + readFileSync(file)).digest("hex").slice(0, 16);
  const rows = readRows(file).map((r, i) => normaliseRow(r, i, { ...opt, batchId }, list));
  if (!rows.length) throw new CliError("The file has no rows.");
  const concurrency = Math.min(32, Math.max(1, Number(opt.concurrency || 4)));
  const dir = opt.out || `runblob-batch-${new Date().toISOString().slice(0, 10)}`;
  const total = rows.reduce((s, r) => s + (r.cost ?? 0), 0);
  const bal = await balanceOf(key);
  const byModel = {};
  for (const r of rows) byModel[r.m.id] = (byModel[r.m.id] || 0) + 1;
  if (!opt.json) {
    ui.say(ui.box([
      `${dim("file")}         ${basename(file)} ${dim(`· ${rows.length} generations`)}`,
      ...Object.entries(byModel).map(([id, n]) => `${dim("model")}        ${c.lilac(id)} ${dim(`× ${n}`)}`),
      `${dim("estimated")}    ${ui.strong("white", ui.money(total))}${bal == null ? "" : total > bal ? c.red(`  · balance ${ui.money(bal)} is not enough`) : dim("  · covered by your balance")}`,
      `${dim("parallel")}     ${concurrency}   ${dim("output")} ${dir}/`,
    ], { title: ui.gradient("Batch") }));
  }
  if (bal != null && total > bal) throw new CliError("The batch costs more than your balance.", { hint: "Top up at https://runblob.io or split the file." });
  if (opt["dry-run"]) return opt.json ? json({ rows: rows.length, estimated: total }) : ui.say(dim("  Dry run — nothing started."));
  if (ui.isTTY && !opt.yes && !opt.json && !await ui.confirm(`Start ${rows.length} generations for about ${ui.money(total)}?`)) {
    return ui.say(dim("  Cancelled — nothing was charged."));
  }

  const results = [];
  const s = { done: 0, failed: 0, unknown: 0, running: 0, spent: 0 };
  const started = Date.now();
  const board = opt.json ? null : ui.live((frame, t) => {
    const finished = s.done + s.failed + s.unknown;
    // throughput so far (all slots together) over what is still waiting; tasks already running count half
    const left = rows.length - finished - s.running + s.running / 2;
    const eta = finished && left > 0 ? left / (finished / t) : null;
    return `${frame || sym.ok} ${ui.bar(finished, rows.length, 28)} ${bold(`${finished}/${rows.length}`)}   ${c.green(`✔ ${s.done}`)}  ${c.red(`✖ ${s.failed}`)}  ${c.cyan(`⟳ ${s.running}`)}   ${c.white(ui.money(s.spent))}   ${dim(ui.clock(t))}${eta ? dim(` · ~${ui.clock(eta)} left`) : ""}`;
  });
  let next = 0;
  let stopping = false;
  const onInt = () => { stopping = true; board?.log(`${sym.warn} Stopping: no new tasks; running ones keep going on runblob.`); };
  process.once("SIGINT", onInt);
  const worker = async () => {
    while (!stopping && next < rows.length) {
      const r = rows[next++];
      s.running++;
      const res = { row: r.index + 1, model: r.m.id, prompt: r.prompt };
      try {
        const task = await createTask(key, r.m, r.body, r.idem);
        res.job = task.job;
        recordJob({ job: task.job, model: r.m.id, kind: isVideo(r.m) ? "video" : "image", prompt: short(r.prompt, 200), cost: task.cost ?? r.cost, created: Date.now(), status: "queued", batch: basename(file) });
        const st = await waitTask(key, r.m, task.id, { timeoutSec: isVideo(r.m) ? 2700 : 600 });
        recordJob({ job: task.job, status: st.status, urls: st.urls, finished: Date.now() });
        if (st.status !== "completed") throw new CliError(st.status === "timeout" ? "still running — check runblob jobs" : st.error);
        res.urls = st.urls;
        res.files = [];
        for (const [i, url] of st.urls.entries()) {
          const name = r.out ? (st.urls.length > 1 ? r.out.replace(/(\.[^.]+)?$/, `-${i + 1}$1`) : r.out) : `${String(r.index + 1).padStart(3, "0")}-${task.id.slice(0, 8)}${extname(new URL(url).pathname) || ".png"}`;
          const target = join(dir, extname(name) ? name : name + (extname(new URL(url).pathname) || ".png"));
          await download(url, target);
          res.files.push(target);
        }
        res.status = "completed";
        s.done++;
        s.spent += task.cost ?? r.cost ?? 0;
        board?.log(`${sym.ok} ${dim(`#${res.row}`)} ${c.lilac(r.m.id)} ${short(r.prompt, 46)} ${dim("→")} ${res.files[0]}`);
      } catch (e) {
        res.status = e instanceof OutcomeUnknown ? "unknown" : "failed";
        res.error = e.message;
        if (e instanceof OutcomeUnknown) s.unknown++; else s.failed++;
        board?.log(`${e instanceof OutcomeUnknown ? sym.warn : sym.fail} ${dim(`#${res.row}`)} ${short(r.prompt, 46)} ${dim("—")} ${c.red(e.message)}`);
      } finally {
        s.running--;
        results.push(res);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, worker));
  process.off("SIGINT", onInt);
  const took = (Date.now() - started) / 1000;
  results.sort((a, b) => a.row - b.row);
  writeFileSync(join(existsSync(dir) ? dir : ".", "batch-results.json"), JSON.stringify(results, null, 2) + "\n");
  board?.stop();
  if (opt.json) return json({ ...s, seconds: Math.round(took), results });
  ui.say(ui.box([
    `${c.green(`✔ ${s.done} done`)}   ${s.failed ? c.red(`✖ ${s.failed} failed`) : dim("✖ 0 failed")}${s.unknown ? `   ${c.amber(`▲ ${s.unknown} unknown`)}` : ""}`,
    `${dim("spent")}   ${c.white(ui.money(s.spent))}   ${dim("time")} ${ui.clock(took)}`,
    `${dim("files")}   ${dir}/   ${dim("report")} ${join(existsSync(dir) ? dir : ".", "batch-results.json")}`,
    ...(s.failed ? [dim("Failed generations are refunded automatically.")] : []),
    ...(s.unknown ? [dim("“unknown”: no answer on create — check `runblob jobs` before re-running those rows.")] : []),
  ], { title: ui.gradient("Batch finished") }));
}

