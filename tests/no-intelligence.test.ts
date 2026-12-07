import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createApp } from "../apps/server/src/app.ts";
import { createStore, type Store } from "../apps/server/src/db.ts";

// CopilotKit 클라우드 키(CPK_INTELLIGENCE_API_KEY) 없이 띄운 오이 서버.
let db: Store, directory: string, token: string;
let app: Awaited<ReturnType<typeof createApp>>["app"];
const headers = () => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
before(async () => {
  directory = await mkdtemp(join(tmpdir(), "oi-no-intelligence-"));
  db = await createStore();
  ({ app } = await createApp(db, {
    mode: "sample",
    port: 8787,
    host: "127.0.0.1",
    publicUrl: "http://localhost:8787",
    dataDir: directory,
    agentBackend: "sample",
    googleRedirectUri: "http://localhost:8787/api/google/callback",
    allowedOrigins: ["http://localhost:8081"],
  }));
  const session = await app.request("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  token = (await session.json()).token;
});
after(async () => {
  await db.close();
  await rm(directory, { recursive: true, force: true });
});

test("without a CopilotKit key the app keeps one conversation in the Oi database", async () => {
  const workspace = await (await app.request("/api/workspace", { headers: headers() })).json();
  assert.equal(workspace.runtime.richThreads, false);
  assert.equal((await app.request("/api/main-thread", { headers: headers() })).status, 404);

  const messages = [
    { id: "m1", role: "user", content: "오늘 일정 알려줘" },
    { id: "m2", role: "assistant", content: "오늘은 일정이 3개 있어요." },
  ];
  const saved = await app.request("/api/conversation", {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({ messages }),
  });
  assert.equal(saved.status, 200);
  const loaded = await (await app.request("/api/conversation", { headers: headers() })).json();
  assert.deepEqual(loaded.messages, messages);
});

test("without a CopilotKit key a chat turn still runs through the self-hosted runtime", async () => {
  const response = await app.request("/api/copilotkit/agent/default/run", {
    method: "POST",
    headers: { ...headers(), Accept: "text/event-stream" },
    body: JSON.stringify({
      threadId: "local-main",
      runId: "run-1",
      messages: [{ id: "u1", role: "user", content: "Show my calendar" }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  });
  assert.equal(response.status, 200);
  const stream = await response.text();
  assert.match(stream, /RUN_STARTED/);
  assert.match(stream, /RUN_FINISHED/);
  assert.match(stream, /캘린더에 일정이 3개 있어요/);
});
