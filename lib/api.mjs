// runblob public API: key handling, catalog-driven requests, polling, downloads. Node ≥ 18 (global fetch).

import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, createWriteStream } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const API_BASE = (process.env.RUNBLOB_API_BASE || "https://platform.runblob.io").replace(/\/$/, "");
export const VERSION = "0.1.0";

export class CliError extends Error {
  constructor(message, code = 1) { super(message); this.exitCode = code; }
}

// ── key storage ──────────────────────────────────────────────────────────────────────────────

export function configFile() {
  const base = process.env.RUNBLOB_TEST_HOME
    ? join(process.env.RUNBLOB_TEST_HOME, ".config")
    : process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "runblob", "config.json");
}

export function savedKey() {
  try { return JSON.parse(readFileSync(configFile(), "utf8")).api_key || null; } catch { return null; }
}

export function saveKey(key) {
  const f = configFile();
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  writeFileSync(f, JSON.stringify({ api_key: key }, null, 2) + "\n", { mode: 0o600 });
  chmodSync(f, 0o600);
}

export function forgetKey() {
  if (existsSync(configFile())) writeFileSync(configFile(), "{}\n", { mode: 0o600 });
}

export function resolveKey(flagKey) {
  const key = flagKey || process.env.RUNBLOB_API_KEY || savedKey();
  if (!key) throw new CliError("No API key. Run `runblob login` or set RUNBLOB_API_KEY (keys: https://runblob.io).", 2);
  if (!/^sk-[A-Za-z0-9]{16,200}$/.test(key)) throw new CliError("That does not look like a runblob key (sk-...).", 2);
  return key;
}

export const maskKey = (key) => (key ? `${key.slice(0, 6)}…${key.slice(-4)}` : "");

// ── HTTP ─────────────────────────────────────────────────────────────────────────────────────

export async function api(method, path, key, body) {
  let resp;
  try {
    resp = await fetch(API_BASE + path, {
      method,
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json",
        "User-Agent": `runblob-cli/${VERSION}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new CliError(`Network error: ${e.message}`);
  }
  const text = await resp.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { detail: text.slice(0, 200) }; }
  if (!resp.ok) {
    const detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail ?? data).slice(0, 300);
    if (resp.status === 401) throw new CliError("API key is invalid or revoked (401).", 2);
    if (resp.status === 402) throw new CliError("Not enough balance (402). Top up at https://runblob.io");
    throw new CliError(`HTTP ${resp.status}: ${detail}`);
  }
  return data;
}

// ── catalog ──────────────────────────────────────────────────────────────────────────────────

/** Flatten /v1/data/models/api into variants with a stable id "family/variant". */
export async function catalog(key) {
  // With a key: the caller's own prices. Without: the public catalog and list prices.
  const data = key ? await api("GET", "/v1/data/models/api", key) : await api("GET", "/v1/data/models", "");
  const out = [];
  for (const fam of data.models || []) {
    for (const v of fam.variants || []) {
      if (v.restricted || v.disabled) continue;
      out.push({ ...v, id: `${fam.slug}/${v.id}`, family: fam.name, kind: fam.category });
    }
  }
  return out;
}

export function findModel(models, id) {
  const m = models.find((x) => x.id === id) || models.filter((x) => x.id.endsWith(`/${id}`)).at(0);
  if (!m) throw new CliError(`Unknown model "${id}". See \`runblob models\`.`);
  return m;
}

export function buildBody(m, o) {
  const prompt = (o.prompt || "").trim();
  if (!prompt && !m.firstFrameField) throw new CliError("A prompt is required.");
  if (m.maxPrompt && prompt.length > m.maxPrompt) throw new CliError(`Prompt is too long for ${m.id} (max ${m.maxPrompt}).`);
  const body = { prompt };
  if (m.apiModel) body.model = m.apiModel;
  Object.assign(body, m.body || {});
  if (o.ratio) {
    if (m.ratios && !m.ratios.includes(o.ratio)) throw new CliError(`Aspect ratio for ${m.id}: ${m.ratios.join(", ")}`);
    if (!(o.ratio === "auto" && m.id.startsWith("chatgpt-image/"))) body.aspect_ratio = o.ratio;
  }
  if (o.quality) {
    if (!m.resolutionField || (m.resolutions && !m.resolutions.includes(o.quality))) {
      throw new CliError(`Quality for ${m.id}: ${(m.resolutions || []).join(", ") || "not supported"}`);
    }
    body[m.resolutionField] = /^\d+$/.test(o.quality) ? Number(o.quality) : o.quality;
  }
  if (o.duration) {
    const d = Number(o.duration);
    if (m.durations && !m.durations.includes(d)) throw new CliError(`Duration for ${m.id}: ${m.durations.join(", ")} s`);
    body.duration = m.durationAsString ? String(d) : d;
  }
  const refs = o.refs || [];
  for (const r of refs) if (!/^https:\/\//.test(r)) throw new CliError(`Reference must be a public https link: ${r}`);
  if (refs.length) {
    if (!m.imageField) throw new CliError(`${m.id} does not take reference images.`);
    if (m.maxImages && refs.length > m.maxImages) throw new CliError(`${m.id}: at most ${m.maxImages} reference images.`);
    body[m.imageField] = m.imageArray ? refs : refs[0];
  }
  if (o.firstFrame && m.firstFrameField) body[m.firstFrameField] = o.firstFrame;
  if (o.lastFrame && m.lastFrameField) body[m.lastFrameField] = o.lastFrame;
  return body;
}

export const taskId = (data) => data.task_uuid || data.generation_id || data.id;
export const pollPath = (m, id) => m.pollEndpoint.replace("{task_uuid}", id).replace("{generation_id}", id);
export const encodeJob = (m, id) => `${m.id}:${id}`;

export function decodeJob(job) {
  const i = job.lastIndexOf(":");
  if (i <= 0) throw new CliError("Job id looks like <model>:<task id>, as printed by `runblob image/video`.");
  return [job.slice(0, i), job.slice(i + 1)];
}

const DONE = new Set(["completed", "succeeded", "success"]);
const FAILED = new Set(["failed", "error", "cancelled", "canceled"]);

export function resultUrls(data, kind) {
  const keys = kind === "video" ? ["video_url", "video_urls"] : ["result_image_url", "image_url", "image_urls"];
  const urls = [];
  for (const k of keys) {
    const v = data[k];
    if (typeof v === "string" && v) urls.push(v);
    if (Array.isArray(v)) urls.push(...v.filter((x) => typeof x === "string"));
  }
  return [...new Set(urls)];
}

export function readStatus(data, kind) {
  const s = String(data.status || "").toLowerCase();
  if (DONE.has(s)) return { status: "completed", urls: resultUrls(data, kind) };
  if (FAILED.has(s)) return { status: "failed", error: data.message || data.error?.message || "generation failed" };
  return { status: s || "running" };
}

export async function waitFor(key, m, id, { timeoutSec, onTick }) {
  const started = Date.now();
  let delay = m.kind === "video" ? 10_000 : 2_000;
  for (;;) {
    const st = readStatus(await api("GET", pollPath(m, id), key), m.kind);
    if (st.status === "completed" || st.status === "failed") return st;
    if ((Date.now() - started) / 1000 > timeoutSec) return { status: "timeout" };
    onTick?.(st.status, Math.round((Date.now() - started) / 1000));
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, m.kind === "video" ? 20_000 : 5_000);
  }
}

export async function download(url, file) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!resp.ok || !resp.body) throw new CliError(`Download failed: HTTP ${resp.status}`);
  mkdirSync(dirname(file), { recursive: true });
  await pipeline(Readable.fromWeb(resp.body), createWriteStream(file));
  return file;
}
