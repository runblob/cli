// Terminal UI without dependencies: brand colors, spinners, progress bars, arrow-key menus, tables.
// Degrades to plain text when stdout is not a TTY, NO_COLOR is set or --json is used.

import { emitKeypressEvents } from "node:readline";

const out = process.stdout;
const err = process.stderr;
const env = process.env;

export const isTTY = Boolean(out.isTTY && process.stdin.isTTY) && env.TERM !== "dumb" && !env.CI;
// Colors only on a terminal (or FORCE_COLOR); truecolor where the terminal says it supports it.
const colorLevel = env.NO_COLOR || env.FORCE_COLOR === "0" ? 0
  : !(out.isTTY || err.isTTY || env.FORCE_COLOR) ? 0
    : env.FORCE_COLOR === "3" || /truecolor|24bit/i.test(env.COLORTERM || "") || env.WT_SESSION || env.TERM_PROGRAM === "iTerm.app" ? 3 : 1;

// ── colors ──────────────────────────────────────────────────────────────────────────────────────

export const BRAND = { violet: [124, 58, 237], lilac: [167, 139, 250], mist: [196, 181, 253], cyan: [34, 211, 238],
  green: [52, 211, 153], red: [248, 113, 113], amber: [251, 191, 36], gray: [139, 133, 168], white: [245, 243, 255] };
const BASIC = { violet: 35, lilac: 35, mist: 35, cyan: 36, green: 32, red: 31, amber: 33, gray: 90, white: 97 };

function paint(name, s, bold = false) {
  if (!colorLevel) return String(s);
  const b = bold ? "\x1b[1m" : "";
  if (colorLevel === 3) { const [r, g, bl] = BRAND[name]; return `${b}\x1b[38;2;${r};${g};${bl}m${s}\x1b[0m`; }
  return `${b}\x1b[${BASIC[name]}m${s}\x1b[0m`;
}

export const c = Object.fromEntries(Object.keys(BRAND).map((k) => [k, (s) => paint(k, s)]));
export const bold = (s) => (colorLevel ? `\x1b[1m${s}\x1b[0m` : String(s));
export const dim = (s) => (colorLevel ? `\x1b[2m${s}\x1b[0m` : String(s));
export const strong = (name, s) => paint(name, s, true);

/** Violet → cyan gradient across the characters (brand wordmark). */
export function gradient(text, from = BRAND.violet, to = BRAND.cyan) {
  if (colorLevel < 3) return paint("lilac", text, true);
  const chars = [...text];
  return chars.map((ch, i) => {
    const t = chars.length > 1 ? i / (chars.length - 1) : 0;
    const [r, g, b] = from.map((v, k) => Math.round(v + (to[k] - v) * t));
    return `\x1b[1;38;2;${r};${g};${b}m${ch}`;
  }).join("") + "\x1b[0m";
}

const ANSI = /\x1b\[[0-9;]*m/g;
export const visible = (s) => String(s).replace(ANSI, "");
export const width = (s) => [...visible(s)].length;
const pad = (s, n) => s + " ".repeat(Math.max(0, n - width(s)));
const termWidth = (stream) => (stream.isTTY ? stream.columns || 100 : Infinity);

/** Cut a (colored) line to the terminal width so redraws never wrap. */
export function fit(line, max = termWidth(err) - 1) {
  if (width(line) <= max) return line;
  let seen = 0;
  let res = "";
  for (const part of String(line).split(/(\x1b\[[0-9;]*m)/)) {
    if (part.startsWith("\x1b[")) { res += part; continue; }
    for (const ch of part) {
      if (seen >= max - 1) return res + "…" + (colorLevel ? "\x1b[0m" : "");
      res += ch; seen++;
    }
  }
  return res;
}

// ── symbols and one-line messages ───────────────────────────────────────────────────────────────

export const sym = { ok: c.green("✔"), fail: c.red("✖"), warn: c.amber("▲"), info: c.lilac("◆"), arrow: c.violet("›"),
  dot: c.gray("·") };

export const say = (msg = "") => out.write(msg + "\n");
export const ok = (msg) => say(`${sym.ok} ${msg}`);
export const warn = (msg) => err.write(`${sym.warn} ${msg}\n`);
export const info = (msg) => say(`${sym.info} ${msg}`);

export function fail(msg, hint) {
  err.write(`${sym.fail} ${c.red(msg)}\n`);
  if (hint) err.write(`  ${dim(hint)}\n`);
}

export const money = (v) => (v == null || Number.isNaN(Number(v)) ? "—" : `$${Number(v).toFixed(Number(v) < 1 ? 4 : 2)}`);

export function clock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// ── layout ──────────────────────────────────────────────────────────────────────────────────────

/** Rounded box around lines (brand frame). */
export function box(lines, { title, color = "violet" } = {}) {
  const inner = Math.max(...lines.map(width), title ? width(title) + 2 : 0) + 2;
  const edge = (s) => paint(color, s);
  const top = title ? `${edge("╭─ ")}${title} ${edge("─".repeat(Math.max(0, inner - width(title) - 3)) + "╮")}` : edge(`╭${"─".repeat(inner)}╮`);
  return [top, ...lines.map((l) => `${edge("│")} ${pad(l, inner - 2)} ${edge("│")}`), edge(`╰${"─".repeat(inner)}╯`)].join("\n");
}

/** Aligned table; `cols` = [{ key, label, align }]. */
export function table(rows, cols) {
  if (!rows.length) return dim("  nothing here yet");
  const w = cols.map((col) => Math.max(width(col.label), ...rows.map((r) => width(r[col.key] ?? ""))));
  const last = cols.length - 1;
  const cell = (v, i) => (cols[i].align === "right" ? " ".repeat(Math.max(0, w[i] - width(v))) + v : i === last ? String(v ?? "") : pad(String(v ?? ""), w[i]));
  const line = (cells) => fit("  " + cells.join("   ").trimEnd(), termWidth(out) - 1);
  return [line(cols.map((col, i) => dim(cell(col.label.toUpperCase(), i)))), ...rows.map((r) => line(cols.map((col, i) => cell(r[col.key] ?? "", i))))].join("\n");
}

export function bar(done, total, size = 24) {
  const ratio = total ? Math.min(1, done / total) : 0;
  const full = Math.round(ratio * size);
  return paint("violet", "━".repeat(full)) + paint("gray", "━".repeat(size - full));
}

export function status(s) {
  const map = { completed: c.green("● done"), failed: c.red("● failed"), running: c.cyan("● running"),
    processing: c.cyan("● running"), pending: c.lilac("● queued"), queued: c.lilac("● queued") };
  return map[String(s).toLowerCase()] || c.gray(`● ${s}`);
}

// ── live line: spinner + elapsed time, redrawn in place ─────────────────────────────────────────

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** live(render) redraws `render(frame, elapsedSec)` (one or more lines) ~12×/s until stop(). */
export function live(render) {
  const started = Date.now();
  let lines = 0;
  let i = 0;
  const draw = (final) => {
    const text = render(final ? null : paint("violet", FRAMES[i++ % FRAMES.length]), (Date.now() - started) / 1000);
    if (!isTTY) return;
    if (lines) err.write(`\x1b[${lines}F\x1b[J`);
    err.write(text.split("\n").map((l) => fit(l)).join("\n") + "\n");
    lines = text.split("\n").length;
  };
  if (isTTY) err.write("\x1b[?25l");
  draw(false);
  const timer = isTTY ? setInterval(() => draw(false), 80) : null;
  const restore = () => { if (isTTY) err.write("\x1b[?25h"); };
  process.once("exit", restore);
  return {
    elapsed: () => (Date.now() - started) / 1000,
    /** Replace the live block with a final line (or nothing). */
    stop(finalText) {
      clearInterval(timer);
      if (isTTY && lines) err.write(`\x1b[${lines}F\x1b[J`);
      lines = 0;
      restore();
      if (finalText) say(finalText);
    },
    /** Print a permanent line above the live block. */
    log(line) {
      if (isTTY && lines) { err.write(`\x1b[${lines}F\x1b[J`); lines = 0; }
      say(line);
      draw(false);
    },
  };
}

/** Run an async task with a spinner and a label. */
export async function spin(label, task) {
  const l = live((f) => `${f || " "} ${label}`);
  try { return await task(); } finally { l.stop(); }
}

// ── prompts ─────────────────────────────────────────────────────────────────────────────────────

function keys(handler) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    emitKeypressEvents(input);
    input.setRawMode?.(true);
    input.resume();
    const done = (fn) => (v) => { input.off("keypress", on); input.setRawMode?.(false); input.pause(); fn(v); };
    const on = (str, key = {}) => {
      if (key.ctrl && key.name === "c") { err.write("\x1b[?25h\n"); process.exit(130); }
      handler(str, key, done(resolve), done(reject));
    };
    input.on("keypress", on);
  });
}

/**
 * Arrow-key menu. choices: [{ label, value, hint }]. Typing filters the list (handy for long model lists).
 * Without a TTY the default (or first) choice is returned.
 */
export async function select(question, choices, { initial = 0, pageSize = 10 } = {}) {
  if (!isTTY) return (choices[initial] || choices[0])?.value;
  let filter = "";
  let index = initial;
  let drawn = 0;
  const view = () => choices.filter((ch) => !filter || visible(ch.label).toLowerCase().includes(filter));
  const labelWidth = Math.max(...choices.map((ch) => width(ch.label)));
  const render = () => {
    const list = view();
    index = Math.min(index, Math.max(0, list.length - 1));
    const start = Math.max(0, Math.min(index - Math.floor(pageSize / 2), list.length - pageSize));
    const shown = list.slice(start, start + pageSize);
    const lines = [`${c.violet("?")} ${bold(question)} ${filter ? c.cyan(filter) : dim("↑↓ to move · type to filter · ⏎ to pick")}`];
    shown.forEach((ch, k) => {
      const active = start + k === index;
      const label = active ? strong("white", visible(ch.label)) : ch.label;
      lines.push(`${active ? c.violet("❯") : " "} ${ch.hint ? pad(label, labelWidth) + "  " + dim(ch.hint) : label}`);
    });
    if (!list.length) lines.push(dim("  no match"));
    if (list.length > pageSize) lines.push(dim(`  ${index + 1}/${list.length}`));
    if (drawn) err.write(`\x1b[${drawn}F\x1b[J`);
    err.write(lines.map((l) => fit(l)).join("\n") + "\n");
    drawn = lines.length;
  };
  err.write("\x1b[?25l");
  render();
  const picked = await keys((str, key, resolve) => {
    const list = view();
    if (key.name === "up" || (key.ctrl && key.name === "p")) index = (index - 1 + list.length) % Math.max(1, list.length);
    else if (key.name === "down" || key.name === "tab" || (key.ctrl && key.name === "n")) index = (index + 1) % Math.max(1, list.length);
    else if (key.name === "return") { if (list[index]) return resolve(list[index]); filter = ""; } // no match: start over
    else if (key.name === "backspace") filter = filter.slice(0, -1);
    else if (key.name === "escape") filter = "";
    else if (str && str.length === 1 && str >= " ") { filter += str.toLowerCase(); index = 0; }
    render();
  });
  err.write(`\x1b[${drawn}F\x1b[J\x1b[?25h`);
  say(`${sym.ok} ${dim(question)} ${c.lilac(visible(picked.label))}`);
  return picked.value;
}

/** Text input; `secret` masks the value. Returns the default on empty input. */
export async function ask(question, { secret = false, initial = "", validate } = {}) {
  if (!isTTY) return initial;
  for (;;) {
    let value = "";
    const prompt = () => `\r\x1b[K${c.violet("?")} ${bold(question)} ${secret ? c.gray("•".repeat(value.length)) : value || dim(initial)}`;
    err.write(prompt());
    const answer = await keys((str, key, resolve) => {
      if (key.name === "return") return resolve(value || initial);
      if (key.name === "backspace") value = value.slice(0, -1);
      else if (str && !key.ctrl && !key.meta && str >= " ") value += str;
      err.write(prompt());
    });
    const problem = validate ? validate(answer) : null;
    err.write(`\r\x1b[K`);
    if (!problem) {
      say(`${sym.ok} ${dim(question)} ${c.lilac(secret ? "•".repeat(Math.min(12, answer.length)) : answer)}`);
      return answer;
    }
    err.write(`${sym.fail} ${c.red(problem)}\n`);
  }
}

export async function confirm(question, initial = true) {
  return select(question, [{ label: "Yes", value: true }, { label: "No", value: false }], { initial: initial ? 0 : 1 });
}

// ── brand screen ────────────────────────────────────────────────────────────────────────────────

// The runblob 3D logo: 18×20 truecolor pixels (hex, "------" = transparent), two pixels per character.
const LOGO = [
  "------------------------------------c79ef5b274f9884df5------------------------------------------------------",
  "------------------------------d2b1f6dd9fffa85ffb8749f96f38f4------------------------------------------------",
  "------------------------------d2a2f9b56af99853f78043f36f3af05828d2------------------------------------------",
  "------------------------------c284fea960f7904ef67b41f16d3aeb5d2cd7------------------------------------------",
  "------------------------------8c50e8a55eff8748f5773ff06e3aeb6531e6------------------------------------------",
  "------------------------------------7a3eef8547f9743ef06d39ea6632e7632edf------------------------------------",
  "------------------------------------------7f43fc763ff26c39e96633e3622fe16733e0743ee6733bea------------------",
  "------------------------------------------834bf0733cf26b37e86532e4632fe25f2ce15e2be0642eea5d29de------------",
  "------------------------------------------9660fb6d36f06a36e8602ce24a1cc04317b64d1ec65926d95c28e25524cf------",
  "------------c892fa9959f6------------ad7df97e45f86e39ee6430e74c1ec2------------------4c1cc75825da5c27e1------",
  "------dea2ffb169fd9c57ff9350ff9557ff7f44fa723cf06d37ef5b29d3------------------------------5b26e05725d95828ce",
  "ac74f3ae65ff944ff78949f78043f8783ef9733df16e39ec6933ef5b2ad1------------------------------6532e25220d45828cf",
  "6d36df8c4cff8346fa7841f7703af46834ec6a35ed6834e66430e65f2cd9------------------------------6735e4511ed45829cb",
  "------5827d56732ed5a29db4218b6------4418b6612ee3622fe1622ee56933e3------------------7c4fe44f1cd25824da------",
  "------------------------------------------5b28d76531e75c29db612ce4632fdc6b37df6b38e1511fd15521d95323c8------",
  "------------------------------------------8655ec622de65c29da5927d75624d55421d84f1dd0521fd64e1ec7------------",
  "------------------------------------b18bf3814ef75925db5926d75522d8491bc14518bb4316b94216b5------------------",
  "------------------------------------814dee5e29e35927d85522d7491abf------------------------------------------",
  "------------------------------------5624d35b27e15520da4c1dc3------------------------------------------------",
  "------------------------------------------4216b94015b4------------------------------------------------------",
];
// A plain silhouette for terminals without truecolor.
const MARK = [
  "     ▄█▄▄      ",
  "    █████      ",
  "     ▀████▄▄   ",
  "  ▄  ▄███▀▀███ ",
  "▄███████    ███",
  " ▀▀▀▀▀███▄▄▄██ ",
  "     ▄████▀▀▀  ",
  "     ▀█▀       ",
];

function logo() {
  if (colorLevel < 3) return MARK.map((row) => paint("violet", row));
  const px = (row, x) => row?.slice(x * 6, x * 6 + 6);
  const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(";");
  const lines = [];
  for (let y = 0; y < LOGO.length; y += 2) {
    let line = "";
    for (let x = 0; x < LOGO[y].length / 6; x++) {
      const t = px(LOGO[y], x), b = px(LOGO[y + 1], x);
      if (t === "------" && b === "------") line += " ";
      else if (t === "------") line += `[38;2;${rgb(b)}m▄[0m`;
      else if (b === "------") line += `[38;2;${rgb(t)}m▀[0m`;
      else line += `[38;2;${rgb(t)};48;2;${rgb(b)}m▀[0m`;
    }
    lines.push(line);
  }
  return lines;
}

export function banner(version, rightLines = []) {
  const mark = logo();
  const right = [gradient("runblob", BRAND.lilac, BRAND.cyan) + "  " + dim(`v${version}`), ...rightLines];
  const top = Math.max(0, Math.floor((mark.length - right.length) / 2));
  return mark.map((m, i) => fit(`  ${m}    ${right[i - top] || ""}`.trimEnd(), termWidth(out) - 1)).join("\n");
}
