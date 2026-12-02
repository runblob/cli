// runblob public API: requests, catalog-driven bodies and prices, safe task creation, polling, downloads.
// Node ≥ 18 (global fetch). Everything here maps to documented public endpoints.

import { createWriteStream, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { KEY_RE, storedKey } from "./config.mjs";

export const API_BASE = (process.env.RUNBLOB_API_BASE || "https://platform.runblob.io").replace(/\/$/, "");
export const VERSION = "0.2.0";

export class CliError extends Error {
  constructor(message, { exitCode = 1, hint, code, status } = {}) {
    super(message);
    Object.assign(this, { exitCode, hint, code, status });
  }
}

/** The request may have started a paid task but no answer came back: never resend it blindly. */
/** The request may or may not have started a paid task (exit code 3). */
export class OutcomeUnknown extends CliError {
  constructor(message, opts = {}) { super(message, { exitCode: 3, ...opts }); }
}

export function resolveKey(flagKey, { required = true } = {}) {
  const key = (flagKey || storedKey()?.key || "").trim();
  if (!key) {
    if (!required) return null;
    throw new CliError("No API key yet.", { exitCode: 2, hint: "Run `runblob init` (or `runblob login`), or set RUNBLOB_API_KEY. Keys: https://runblob.io" });
  }
  if (!KEY_RE.test(key)) throw new CliError("That does not look like a runblob API key (sk-…).", { exitCode: 2 });
  return key;
}

// ── HTTP ────────────────────────────────────────────────────────────────────────────────────────

// Network errors raised before the request left this machine: always safe to retry.
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"]);
const notSent = (e) => NOT_SENT.has(e?.cause?.code ?? e?.code);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const backoff = (attempt) => Math.min(8000, 500 * 2 ** attempt) * (0.5 + Math.random() / 2);

function apiError(status, data, method = "POST") {
  const detail = typeof data?.detail === "string" ? data.detail : data?.detail?.code || data?.detail?.message
    || (data?.detail ? JSON.stringify(data.detail).slice(0, 200) : `HTTP ${status}`);
  if (status === 401 || status === 403) return new CliError("The API key is invalid or revoked.", { exitCode: 2, status, hint: "Run `runblob login` with a fresh key from https://runblob.io" });
  if (status === 402 || detail === "INSUFFICIENT_CREDITS") return new CliError("Not enough balance.", { status, hint: "Top up at https://runblob.io" });
  if (status === 429) return new CliError("Too many requests right now.", { status, hint: "Wait a little or lower --concurrency." });
  if (status === 422 || status === 400) return new CliError(`The API rejected the parameters: ${detail}`, { status });
  if (status === 503) return new CliError(`runblob is temporarily unavailable (${detail}).`, { status, hint: method === "GET" ? "Try again shortly." : "Nothing was started or charged. Try again shortly." });
  return new CliError(`HTTP ${status}: ${detail}`, { status });
}

/**
 * One API call. Reads (GET) and idempotent creates are retried on network errors, 429 and 5xx.
 * A create that is NOT replay-safe is retried only when it surely did not start a task (connection refused,
 * 429, 503); otherwise OutcomeUnknown is thrown, so a flaky network never costs a second generation.
 */
export async function api(method, path, key, body, { replaySafe = method === "GET", headers = {}, retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    let resp;
    try {
      resp = await fetch(API_BASE + path, {
        method,
        headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          "User-Agent": `runblob-cli/${VERSION}`, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      if (!replaySafe && !notSent(e)) {
        throw new OutcomeUnknown("No answer from runblob — the task may already be running.",
          { hint: "Check `runblob jobs` before starting it again; nothing is resent automatically." });
      }
      if (attempt >= retries) throw new CliError(`Network error: ${e?.cause?.code || e.message}`, { hint: "Check your connection and try again." });
      await sleep(backoff(attempt));
      continue;
    }
    const text = await resp.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { detail: text.slice(0, 200) }; }
    if (resp.ok) return data;
    const err = apiError(resp.status, data, method);
    if (!replaySafe && resp.status >= 500 && resp.status !== 503) {
      throw new OutcomeUnknown(`runblob answered ${resp.status} — the task may already be running.`,
        { hint: "Check `runblob jobs` before starting it again; nothing is resent automatically.", status: resp.status });
    }
    const retryable = resp.status === 429 || resp.status >= 500;
    if (retryable && attempt < retries) {
      await sleep(Number(resp.headers.get("retry-after")) * 1000 || backoff(attempt));
      continue;
    }
    throw err;
  }
}

// ── catalog ─────────────────────────────────────────────────────────────────────────────────────

/** Variants of /v1/data/models[/api] with a stable id "family/variant" (own prices with a key). */
export async function catalog(key) {
  const data = key ? await api("GET", "/v1/data/models/api", key) : await api("GET", "/v1/data/models", null);
  const out = [];
  for (const fam of data.models || []) {
    for (const v of fam.variants || []) {
      if (v.restricted || v.disabled) continue;
      out.push({ ...v, id: `${fam.slug}/${v.id}`, family: fam.name, slug: fam.slug, kind: fam.category });
    }
  }
  return out;
}

export function findModel(models, id) {
  const m = models.find((x) => x.id === id) || models.find((x) => x.id.endsWith(`/${id}`));
  if (!m) throw new CliError(`Unknown model "${id}".`, { hint: "See `runblob models`, or run `runblob image` / `runblob video` without -m to pick one." });
  return m;
}

export const isVideo = (m) => m.kind === "video" || m.kind === "motion";
export const defaultResolution = (m) => (m.resolutions?.length ? (m.resolutions.includes("2k") && m.kind === "image" ? "2k" : m.resolutions[0]) : undefined);
export const defaultDuration = (m) => (m.durations?.length ? (m.durations.includes(5) ? 5 : m.durations[0]) : undefined);

/** Price of one run from the caller's catalog. Returns { amount, perSecond } or null when it cannot be known. */
export function priceOf(m, { quality, duration, videoReference = false } = {}) {
  const res = quality ?? defaultResolution(m);
  const dur = Number(duration ?? defaultDuration(m)) || undefined;
  let prices = (m.prices || []).filter((p) => p.videoReference === undefined || p.videoReference === videoReference);
  if (res !== undefined && prices.some((p) => p.resolution !== undefined)) prices = prices.filter((p) => String(p.resolution) === String(res));
  if (dur !== undefined && prices.some((p) => p.duration !== undefined)) prices = prices.filter((p) => Number(p.duration) === dur);
  const p = prices[0];
  if (!p) return null;
  if (p.unit === "second") return dur ? { amount: p.amount * dur, perSecond: p.amount } : { amount: null, perSecond: p.amount };
  return { amount: p.amount, perSecond: null };
}

export function buildBody(m, o) {
  const prompt = (o.prompt || "").trim();
  if (!prompt && !m.firstFrameField) throw new CliError("A prompt is required.");
  if (m.maxPrompt && prompt.length > m.maxPrompt) throw new CliError(`The prompt is too long for ${m.id} (max ${m.maxPrompt} characters).`);
  const body = { prompt };
  if (m.apiModel) body.model = m.apiModel;
  Object.assign(body, m.body || {});
  if (o.ratio) {
    if (m.ratios && !m.ratios.includes(o.ratio)) throw new CliError(`Aspect ratio for ${m.id}: ${m.ratios.join(", ")}`);
    if (!(o.ratio === "auto" && m.slug === "chatgpt-image")) body.aspect_ratio = o.ratio;
  }
  if (o.quality) {
    if (!m.resolutionField || (m.resolutions && !m.resolutions.includes(String(o.quality)))) {
      throw new CliError(`Quality for ${m.id}: ${(m.resolutions || []).join(", ") || "not adjustable"}`);
    }
    body[m.resolutionField] = /^\d+$/.test(String(o.quality)) ? Number(o.quality) : o.quality;
  }
  if (o.duration) {
    const d = Number(o.duration);
    if (m.durations && !m.durations.includes(d)) throw new CliError(`Duration for ${m.id}: ${m.durations.join(", ")} s`);
    body.duration = m.durationAsString ? String(d) : d;
  }
  const refs = o.refs || [];
  for (const r of refs) if (!/^https:\/\//.test(r)) throw new CliError(`References must be public https links: ${r}`);
  if (refs.length) {
    if (!m.imageField) throw new CliError(`${m.id} does not take reference images.`);
    if (m.maxImages && refs.length > m.maxImages) throw new CliError(`${m.id} takes at most ${m.maxImages} reference images.`);
    body[m.imageField] = m.imageArray ? refs : refs[0];
  }
  if (o.firstFrame && m.firstFrameField) body[m.firstFrameField] = o.firstFrame;
  if (o.lastFrame && m.lastFrameField) body[m.lastFrameField] = o.lastFrame;
  return body;
}

// ── tasks ───────────────────────────────────────────────────────────────────────────────────────

export const taskId = (data) => data.task_uuid || data.generation_id || data.id;
export const pollPath = (m, id) => m.pollEndpoint.replace("{task_uuid}", id).replace("{generation_id}", id);
export const encodeJob = (m, id) => `${m.id}:${id}`;

export function decodeJob(job) {
  const i = String(job).lastIndexOf(":");
  if (i <= 0) throw new CliError("A job id looks like <model>:<task id>, as shown by `runblob jobs`.");
  return [job.slice(0, i), job.slice(i + 1)];
}

/** Only Nano Banana honours Idempotency-Key: there a resent create returns the same task. */
export const idempotent = (m) => m.slug === "nano-banana";

/** Start a task. `idempotencyKey` should be stable per logical request (batch rows reuse theirs). */
export async function createTask(key, m, body, idempotencyKey = randomUUID()) {
  const data = await api("POST", m.endpoint, key, body, {
    replaySafe: idempotent(m), headers: idempotent(m) ? { "Idempotency-Key": idempotencyKey } : {},
  });
  const id = taskId(data);
  if (!id) throw new CliError("The API did not return a task id.");
  return { id, job: encodeJob(m, id), cost: data.price != null ? Number(data.price) : null };
}

const DONE = new Set(["completed", "succeeded", "success"]);
const FAILED = new Set(["failed", "error", "cancelled", "canceled"]);

export function resultUrls(data, video) {
  const keys = video ? ["video_url", "video_urls"] : ["result_image_url", "image_url", "image_urls"];
  const urls = [];
  for (const k of keys) {
    const v = data?.[k] ?? data?.output?.[k]; // Seedance nests results under `output`
    if (typeof v === "string" && v) urls.push(v);
    if (Array.isArray(v)) urls.push(...v.filter((x) => typeof x === "string"));
  }
  return [...new Set(urls)];
}

export function readStatus(data, video) {
  const s = String(data?.status || "").toLowerCase();
  if (DONE.has(s)) return { status: "completed", urls: resultUrls(data, video) };
  if (FAILED.has(s)) return { status: "failed", error: data.message || data.error?.message || data.error?.code || "generation failed" };
  return { status: s === "pending" || s === "queued" ? "queued" : "running" };
}

export async function checkTask(key, m, id) {
  return readStatus(await api("GET", pollPath(m, id), key), isVideo(m));
}

/** Poll until done; `onStatus(status)` on every check. Returns the final status or { status: "timeout" }. */
export async function waitTask(key, m, id, { timeoutSec, onStatus }) {
  const started = Date.now();
  let delay = isVideo(m) ? 8000 : 2000;
  for (;;) {
    const st = await checkTask(key, m, id);
    onStatus?.(st.status);
    if (st.status === "completed" || st.status === "failed") return st;
    if ((Date.now() - started) / 1000 > timeoutSec) return { status: "timeout" };
    await sleep(delay);
    delay = Math.min(delay * 1.4, isVideo(m) ? 20_000 : 5000);
  }
}

/** Stream a result to disk; `onProgress(done, total)` while downloading. */
export async function download(url, file, onProgress) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!resp.ok || !resp.body) throw new CliError(`Download failed: HTTP ${resp.status}`, { hint: url });
  const total = Number(resp.headers.get("content-length")) || 0;
  let done = 0;
  const meter = new Transform({ transform(chunk, _e, cb) { done += chunk.length; onProgress?.(done, total); cb(null, chunk); } });
  mkdirSync(dirname(file), { recursive: true });
  await pipeline(Readable.fromWeb(resp.body), meter, createWriteStream(file));
  return { file, bytes: done };
}

// ── history listings the API offers with an API key ─────────────────────────────────────────────

export const LISTINGS = [
  { slug: "nano-banana", path: "/v1/gemini/generations" },
  { slug: "chatgpt-image", path: "/v1/chatgpt-images/generations" },
];
