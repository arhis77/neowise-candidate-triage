import test from "node:test";
import assert from "node:assert/strict";
import { decideTriage, startServer } from "./server.mjs";
import { classify } from "./mock-ai.mjs";

test("empty and broken input is rejected", async () => {
  for (const body of ["{", JSON.stringify({}), JSON.stringify({ text: "  " }), JSON.stringify({ text: 5 })]) {
    const result = await decideTriage(body, classify);
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { status: "invalid_input" });
  }
});

test("timeout becomes manual review", async () => {
  const started = Date.now();
  const result = await decideTriage(JSON.stringify({ text: "заказ [timeout]" }), classify);
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body, { status: "manual_review", topic: null, draft: null });
  assert.ok(Date.now() - started < 1000);
});

test("bad model answers become manual review", async () => {
  for (const text of ["сбой [error]", "ответ [bad-json]", "возврат [bad-topic]", "пусто [empty-draft]"]) {
    const result = await decideTriage(JSON.stringify({ text }), classify);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { status: "manual_review", topic: null, draft: null });
  }
});

test("a delivery request is ready", async () => {
  const result = await decideTriage(JSON.stringify({ text: "Где доставка заказа?" }), classify);
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.status, "ready");
  assert.equal(result.body.topic, "delivery");
  assert.equal(typeof result.body.draft, "string");
  assert.ok(result.body.draft.trim() !== "");
});

test("the server rejects an empty request", async () => {
  const server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const { port } = server.address();
    const reply = await fetch(`http://127.0.0.1:${port}/api/triage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "" }),
    });
    assert.equal(reply.status, 400);
    assert.deepEqual(await reply.json(), { status: "invalid_input" });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
