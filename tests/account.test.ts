import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../apps/server/src/app.ts";
import type { Config } from "../apps/server/src/config.ts";
import { createStore } from "../apps/server/src/db.ts";
import type { Workspace } from "../packages/domain/src/index.ts";

const accessKey = "a-private-test-key-with-enough-characters";
async function server(mode: Config["mode"]) {
  const directory = await mkdtemp(join(tmpdir(), "oi-account-"));
  const db = await createStore();
  const { app } = await createApp(db, {
    mode,
    port: 8787,
    host: "127.0.0.1",
    publicUrl: "http://localhost:8787",
    dataDir: directory,
    agentBackend: "sample",
    googleRedirectUri: "http://localhost:8787/api/google/callback",
    allowedOrigins: [],
    accessKey,
    encryptionKey: Buffer.alloc(32, 7).toString("base64"),
  });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    app,
    post,
    close: async () => {
      await db.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test("the first sign-up owns the server, names the user and the assistant", async () => {
  const s = await server("live");
  try {
    assert.deepEqual(await (await s.app.request("/api/account")).json(), {
      exists: false,
      mode: "live",
    });
    const short = await s.post("/api/signup", {
      password: "123",
      name: "지우",
      assistantName: "하루",
    });
    assert.equal(short.status, 422);
    assert.match((await short.json()).error, /6자 이상/);

    const signup = await s.post("/api/signup", {
      password: "my secret",
      name: "지우",
      assistantName: "하루",
      avatar: "sand",
    });
    assert.equal(signup.status, 200);
    const { token } = await signup.json();
    const auth = { Authorization: `Bearer ${token}` };
    const workspace: Workspace = await (
      await s.app.request("/api/workspace", { headers: auth })
    ).json();
    assert.equal(workspace.profile.name, "지우");
    const agent = await (await s.app.request("/api/agent", { headers: auth })).json();
    assert.equal(agent.identity.name, "하루");
    assert.equal(agent.identity.avatar, "sand");
    assert.equal((await (await s.app.request("/api/account")).json()).exists, true);

    // 두 번째 가입은 안 되고, 비밀번호나 서버 접근 키로만 들어갈 수 있어요.
    const again = await s.post("/api/signup", {
      password: "another one",
      name: "남",
      assistantName: "봇",
    });
    assert.equal(again.status, 409);
    assert.equal((await s.post("/api/session", { password: "wrong pass" })).status, 401);
    assert.equal((await s.post("/api/session", {})).status, 401);
    assert.equal((await s.post("/api/session", { password: "my secret" })).status, 200);
    // 예전 앱은 accessKey 칸으로 보내요.
    assert.equal((await s.post("/api/session", { accessKey: "my secret" })).status, 200);
    assert.equal((await s.post("/api/session", { password: accessKey })).status, 200);

    const renamed = await s.app.request("/api/profile", {
      method: "PUT",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "지우우" }),
    });
    assert.equal(renamed.status, 200);
    const after: Workspace = await (
      await s.app.request("/api/workspace", { headers: auth })
    ).json();
    assert.equal(after.profile.name, "지우우");
  } finally {
    await s.close();
  }
});

test("without an account, live mode still takes the access key and sample mode stays open", async () => {
  const live = await server("live");
  const sample = await server("sample");
  try {
    assert.equal((await live.post("/api/session", {})).status, 401);
    assert.equal((await live.post("/api/session", { accessKey })).status, 200);
    assert.equal((await sample.post("/api/session", {})).status, 200);
    const { token } = await (await sample.post("/api/session", {})).json();
    const workspace: Workspace = await (
      await sample.app.request("/api/workspace", { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    assert.equal(workspace.profile.name, "지우");
  } finally {
    await live.close();
    await sample.close();
  }
});
