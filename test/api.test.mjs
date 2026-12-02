import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBody, findModel, readStatus, decodeJob, encodeJob, pollPath } from "../lib/api.mjs";

const PRO = { id: "nano-banana/pro", kind: "image", apiModel: "pro", endpoint: "/v1/gemini/generate",
  pollEndpoint: "/v1/gemini/generations/{task_uuid}", resolutions: ["standard", "2k", "4k"], resolutionField: "quality",
  ratios: ["auto", "1:1", "16:9"], imageField: "images", imageArray: true, maxImages: 10, maxPrompt: 4000 };
const GPT = { id: "chatgpt-image/chatgpt-2.6-flare", kind: "image", apiModel: "chatgpt-2.6", body: { quality: "flare" },
  ratios: ["auto", "1:1"], imageField: "images", imageArray: true, maxImages: 8, maxPrompt: 4000 };
const KLING = { id: "kling-video/kling_2.5_turbo", kind: "video", apiModel: "kling_2.5_turbo", durations: [5, 10],
  durationAsString: true, ratios: ["16:9"], imageField: "image_url", imageArray: false, maxImages: 1, maxPrompt: 8000,
  pollEndpoint: "/v1/kling/generations/{generation_id}" };

test("builds bodies from the catalog", () => {
  assert.deepEqual(buildBody(PRO, { prompt: " fox ", quality: "2k", ratio: "1:1", refs: ["https://x/a.jpg"] }),
    { prompt: "fox", model: "pro", quality: "2k", aspect_ratio: "1:1", images: ["https://x/a.jpg"] });
  assert.deepEqual(buildBody(GPT, { prompt: "cat", ratio: "auto" }), { prompt: "cat", model: "chatgpt-2.6", quality: "flare" });
  assert.deepEqual(buildBody(KLING, { prompt: "car", duration: "5", refs: ["https://x/c.jpg"] }),
    { prompt: "car", model: "kling_2.5_turbo", duration: "5", image_url: "https://x/c.jpg" });
});

test("validates against the catalog", () => {
  assert.throws(() => buildBody(PRO, { prompt: "x", quality: "8k" }), /Quality/);
  assert.throws(() => buildBody(PRO, { prompt: "x", ratio: "9:21" }), /Aspect ratio/);
  assert.throws(() => buildBody(PRO, { prompt: "x".repeat(4001) }), /too long/);
  assert.throws(() => buildBody(PRO, { prompt: "x", refs: ["http://x/a.jpg"] }), /https/);
  assert.throws(() => buildBody(KLING, { prompt: "x", duration: "7" }), /Duration/);
  assert.throws(() => buildBody(PRO, { prompt: "  " }), /prompt is required/);
});

test("finds models by full or short id; jobs round-trip", () => {
  assert.equal(findModel([PRO, GPT], "pro").id, "nano-banana/pro");
  assert.throws(() => findModel([PRO], "nope"), /Unknown model/);
  assert.deepEqual(decodeJob(encodeJob(KLING, "g-1")), ["kling-video/kling_2.5_turbo", "g-1"]);
  assert.equal(pollPath(KLING, "g-1"), "/v1/kling/generations/g-1");
});

test("reads status and result links", () => {
  assert.deepEqual(readStatus({ status: "completed", result_image_url: "https://cdn/x.png" }, "image"),
    { status: "completed", urls: ["https://cdn/x.png"] });
  assert.deepEqual(readStatus({ status: "completed", video_url: "https://cdn/v.mp4", video_urls: ["https://cdn/v.mp4"] }, "video"),
    { status: "completed", urls: ["https://cdn/v.mp4"] });
  assert.equal(readStatus({ status: "failed", message: "MODERATION_FAILED" }, "image").error, "MODERATION_FAILED");
  assert.equal(readStatus({ status: "processing" }, "image").status, "processing");
});
