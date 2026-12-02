import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildBody, findModel, readStatus, decodeJob, encodeJob, pollPath, priceOf, createTask, OutcomeUnknown, CliError } from "../lib/api.mjs";
import { parseCsv, normaliseRow } from "../lib/commands.mjs";

const PRO = { id: "nano-banana/pro", slug: "nano-banana", kind: "image", apiModel: "pro", endpoint: "/v1/gemini/generate",
  pollEndpoint: "/v1/gemini/generations/{task_uuid}", resolutions: ["standard", "2k", "4k"], resolutionField: "quality",
  ratios: ["auto", "1:1", "16:9"], imageField: "images", imageArray: true, maxImages: 10, maxPrompt: 4000,
  prices: [{ unit: "generation", resolution: "standard", amount: 0.0395 }, { unit: "generation", resolution: "2k", amount: 0.0495 },
    { unit: "generation", resolution: "4k", amount: 0.0795 }] };
const GPT = { id: "chatgpt-image/chatgpt-2.6-flare", slug: "chatgpt-image", kind: "image", apiModel: "chatgpt-2.6", body: { quality: "flare" },
  endpoint: "/v1/chatgpt-images/generate", ratios: ["auto", "1:1"], imageField: "images", imageArray: true, maxImages: 8, maxPrompt: 4000,
  prices: [{ unit: "generation", amount: 0.012 }] };
const K25 = { id: "kling-video/kling_2.5_turbo", slug: "kling-video", kind: "video", apiModel: "kling_2.5_turbo", durations: [5, 10],
  durationAsString: true, ratios: ["16:9"], imageField: "image_url", imageArray: false, maxImages: 1, maxPrompt: 8000,
  endpoint: "/v1/kling/generate", pollEndpoint: "/v1/kling/generations/{generation_id}",
  prices: [{ unit: "generation", duration: 5, amount: 0.19 }, { unit: "generation", duration: 10, amount: 0.37 }] };
const K4 = { id: "kling-video/kling_4", slug: "kling-video", kind: "video", resolutions: ["720", "1080"], durations: [3, 4, 5, 6, 10],
  prices: [{ unit: "second", resolution: "720", amount: 0.1436 }, { unit: "second", resolution: "1080", amount: 0.2024 }] };

test("builds bodies from the catalog", () => {
  assert.deepEqual(buildBody(PRO, { prompt: " fox ", quality: "2k", ratio: "1:1", refs: ["https://x/a.jpg"] }),
    { prompt: "fox", model: "pro", quality: "2k", aspect_ratio: "1:1", images: ["https://x/a.jpg"] });
  assert.deepEqual(buildBody(GPT, { prompt: "cat", ratio: "auto" }), { prompt: "cat", model: "chatgpt-2.6", quality: "flare" });
  assert.deepEqual(buildBody(K25, { prompt: "car", duration: "5", refs: ["https://x/c.jpg"] }),
    { prompt: "car", model: "kling_2.5_turbo", duration: "5", image_url: "https://x/c.jpg" });
});

test("validates against the catalog", () => {
  assert.throws(() => buildBody(PRO, { prompt: "x", quality: "8k" }), /Quality/);
  assert.throws(() => buildBody(PRO, { prompt: "x", ratio: "9:21" }), /Aspect ratio/);
  assert.throws(() => buildBody(PRO, { prompt: "x".repeat(4001) }), /too long/);
  assert.throws(() => buildBody(PRO, { prompt: "x", refs: ["http://x/a.jpg"] }), /https/);
  assert.throws(() => buildBody(K25, { prompt: "x", duration: "7" }), /Duration/);
  assert.throws(() => buildBody(PRO, { prompt: "  " }), /prompt is required/);
});

test("prices from the caller's catalog: per run, per duration and per second", () => {
  assert.equal(priceOf(PRO, {}).amount, 0.0495);               // default 2k for images
  assert.equal(priceOf(PRO, { quality: "4k" }).amount, 0.0795);
  assert.equal(priceOf(K25, { duration: 10 }).amount, 0.37);
  assert.equal(priceOf(K25, {}).amount, 0.19);
  const k4 = priceOf(K4, { quality: "1080", duration: 5 });
  assert.equal(k4.perSecond, 0.2024);
  assert.ok(Math.abs(k4.amount - 1.012) < 1e-9);
  assert.equal(priceOf(GPT, {}).amount, 0.012);
});

test("models by full or short id; jobs round-trip; status reading", () => {
  assert.equal(findModel([PRO, GPT], "pro").id, "nano-banana/pro");
  assert.throws(() => findModel([PRO], "nope"), /Unknown model/);
  assert.deepEqual(decodeJob(encodeJob(K25, "g-1")), ["kling-video/kling_2.5_turbo", "g-1"]);
  assert.equal(pollPath(K25, "g-1"), "/v1/kling/generations/g-1");
  assert.deepEqual(readStatus({ status: "completed", result_image_url: "https://cdn/x.png" }, false), { status: "completed", urls: ["https://cdn/x.png"] });
  assert.deepEqual(readStatus({ status: "completed", video_url: "https://cdn/v.mp4", video_urls: ["https://cdn/v.mp4"] }, true), { status: "completed", urls: ["https://cdn/v.mp4"] });
  assert.equal(readStatus({ status: "failed", message: "MODERATION_FAILED" }, false).error, "MODERATION_FAILED");
  assert.equal(readStatus({ status: "pending" }, false).status, "queued");
  // Seedance nests results and errors
  assert.deepEqual(readStatus({ status: "completed", output: { video_urls: ["https://cdn/s.mp4"] } }, true).urls, ["https://cdn/s.mp4"]);
  assert.equal(readStatus({ status: "failed", error: { code: "CONTENT_REJECTED", message: "Declined" } }, true).error, "Declined");
});

// ── no double charges ────────────────────────────────────────────────────────────────────────

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function fakeFetch(steps) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step instanceof Error) throw step;
    return new Response(JSON.stringify(step.body ?? {}), { status: step.status });
  };
  return calls;
}
const timeout = () => Object.assign(new Error("timeout"), { name: "TimeoutError" });
const refused = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });

test("Kling: no answer or 5xx on create is never resent", async () => {
  for (const step of [timeout(), { status: 502 }, { status: 504 }, { status: 500 }]) {
    const calls = fakeFetch([step, { status: 201, body: { generation_id: "g-2" } }]);
    await assert.rejects(createTask("sk-x", K25, { prompt: "x" }), OutcomeUnknown);
    assert.equal(calls.length, 1);
  }
});

test("Kling: resent only when it surely did not start (refused, 429, 503)", async () => {
  const calls = fakeFetch([refused(), { status: 429 }, { status: 503 }, { status: 201, body: { generation_id: "g-1", price: "0.19" } }]);
  const t = await createTask("sk-x", K25, { prompt: "x" });
  assert.equal(t.id, "g-1");
  assert.equal(t.cost, 0.19);
  assert.equal(calls.length, 4);
});

test("Nano Banana: resent with the same Idempotency-Key", async () => {
  const calls = fakeFetch([timeout(), { status: 502 }, { status: 201, body: { task_uuid: "t-1" } }]);
  assert.equal((await createTask("sk-x", PRO, { prompt: "x" }, "row-key-1")).id, "t-1");
  assert.equal(calls.length, 3);
  assert.deepEqual([...new Set(calls.map((c) => c.headers["Idempotency-Key"]))], ["row-key-1"]);
});

test("API errors become clear messages", async () => {
  fakeFetch([{ status: 402, body: { detail: "INSUFFICIENT_CREDITS" } }]);
  await assert.rejects(createTask("sk-x", PRO, { prompt: "x" }), (e) => e instanceof CliError && /balance/i.test(e.message));
});

// ── batch input ──────────────────────────────────────────────────────────────────────────────

test("CSV with quotes, commas and newlines", () => {
  const rows = parseCsv('prompt,model,refs\n"a fox, in snow",nano-banana/pro,https://x/a.jpg|https://x/b.jpg\n"multi\nline ""quoted""",,\n\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].prompt, "a fox, in snow");
  assert.equal(rows[1].prompt, 'multi\nline "quoted"');
});

test("rows are validated with their number and get stable idempotency keys", () => {
  const list = [PRO, K25];
  const a = normaliseRow({ prompt: "fox", refs: "https://x/a.jpg|https://x/b.jpg" }, 0, { batchId: "b1" }, list);
  assert.deepEqual(a.body.images, ["https://x/a.jpg", "https://x/b.jpg"]);
  assert.equal(a.cost, 0.0495);
  assert.equal(a.idem, normaliseRow({ prompt: "fox", refs: "https://x/a.jpg|https://x/b.jpg" }, 0, { batchId: "b1" }, list).idem);
  assert.notEqual(a.idem, normaliseRow({ prompt: "fox" }, 1, { batchId: "b1" }, list).idem);
  assert.throws(() => normaliseRow({ prompt: "x", model: "kling-video/kling_2.5_turbo", duration: 7 }, 4, {}, list), /Row 5: Duration/);
});
