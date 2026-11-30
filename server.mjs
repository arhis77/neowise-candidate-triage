import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const TOPICS = new Set(["delivery", "pricing", "other"]);

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function manualReview() {
  return { statusCode: 200, body: { status: "manual_review", topic: null, draft: null } };
}

export async function decideTriage(rawBody, classifyFn = classify) {
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { statusCode: 400, body: { status: "invalid_input" } };
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { statusCode: 400, body: { status: "invalid_input" } };
  }
  const text = payload.text;
  if (typeof text !== "string" || text.trim() === "") {
    return { statusCode: 400, body: { status: "invalid_input" } };
  }

  try {
    const raw = await classifyFn(text, { signal: AbortSignal.timeout(300) });
    const parsed = JSON.parse(raw);
    const topic = parsed?.topic;
    const draft = typeof parsed?.draft === "string" ? parsed.draft.trim() : "";
    if (!TOPICS.has(topic) || draft === "") return manualReview();
    return { statusCode: 200, body: { status: "ready", topic, draft } };
  } catch {
    return manualReview();
  }
}

async function handleTriage(request, response) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const result = await decideTriage(Buffer.concat(chunks).toString("utf8"));
  return json(response, result.statusCode, result.body);
}

export function startServer(port = Number(process.env.PORT || 3000)) {
  const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      await handleTriage(request, response);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
  server.listen(port, "127.0.0.1");
  return server;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) startServer();
