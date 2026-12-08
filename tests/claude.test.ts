import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import {
  type ClaudeClient,
  type ClaudeComputer,
  ClaudeService,
  shellQuote,
  workspaceFolder,
} from "../apps/server/src/claude.ts";
import type { Config } from "../apps/server/src/config.ts";
import { createStore } from "../apps/server/src/db.ts";
import { SecretBox } from "../apps/server/src/mcp/secrets.ts";

const run = promisify(execFile);
const owner = "local-user";
const goodKey = "sk-ant-api03-good-test-key-0000";

function config(overrides: Partial<Config> = {}): Config {
  return {
    mode: "live",
    port: 8787,
    host: "127.0.0.1",
    publicUrl: "http://localhost:8787",
    dataDir: tmpdir(),
    agentBackend: "model",
    googleRedirectUri: "http://localhost:8787/api/google/callback",
    allowedOrigins: [],
    encryptionKey: Buffer.alloc(32, 9).toString("base64"),
    computerEnabled: true,
    computerProvider: "ubuntu",
    ...overrides,
  } as Config;
}

function fakeClient(
  calls: unknown[],
  reply: Partial<Anthropic.Beta.BetaMessage> = {},
): ClaudeClient {
  return {
    models: {
      retrieve: async () => {
        return { id: "claude-opus-5-5" };
      },
    },
    beta: {
      messages: {
        stream: (params: unknown) => {
          calls.push(params);
          return {
            finalMessage: async () => ({
              model: "claude-opus-5-5",
              stop_reason: "end_turn",
              content: [{ type: "text", text: "들여쓰기를 4칸으로 맞추면 돼요." }],
              usage: { input_tokens: 120, output_tokens: 80 },
              ...reply,
            }),
          };
        },
      },
    },
  } as unknown as ClaudeClient;
}

test("keys are checked, stored encrypted and only shown as a hint", async () => {
  const db = await createStore();
  const cfg = config();
  const claude = new ClaudeService(db, cfg, new SecretBox(cfg), {} as ClaudeComputer, {
    client: (apiKey) =>
      ({
        models: {
          retrieve: async () => {
            if (apiKey !== goodKey)
              throw new Anthropic.AuthenticationError(
                401,
                undefined,
                "invalid x-api-key",
                new Headers(),
              );
            return { id: "claude-opus-5-5" };
          },
        },
      }) as unknown as ClaudeClient,
  });
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    assert.equal((await claude.status(owner)).api.connected, false);
    await assert.rejects(claude.save(owner, { apiKey: "hello" }), /sk-ant-/);
    await assert.rejects(claude.save(owner, { apiKey: "sk-ant-api03-wrong" }), /키가 맞지 않아요/);
    const status = await claude.save(owner, { apiKey: goodKey, model: "sonnet", mode: "ask" });
    assert.equal(status.api.connected, true);
    assert.equal(status.api.from, "app");
    assert.equal(status.api.hint, "sk-ant-api…0000");
    assert.equal(status.code.using, "api", "토큰이 없으면 Claude Code도 API 키로 돌아요");
    assert.equal(status.model, "sonnet");
    assert.equal(status.mode, "ask");
    const stored = JSON.stringify(await db.get(owner, "agent-settings", "claude"));
    assert.ok(!stored.includes(goodKey), "키는 암호화해서 저장해요");

    const withToken = await claude.save(owner, { codeToken: "sk-ant-oat01-token-1234" });
    assert.equal(withToken.code.using, "token");
    assert.equal(withToken.api.connected, true, "토큰을 넣어도 API 키는 그대로예요");
    const cleared = await claude.save(owner, { apiKey: "", codeToken: "" });
    assert.equal(cleared.api.connected, false);
    assert.equal(cleared.code.connected, false);
  } finally {
    if (previous !== undefined) process.env.ANTHROPIC_API_KEY = previous;
    await db.close();
  }
});

test("ask_claude streams with high effort and fallbacks, counts usage and keeps the answer for learning", async () => {
  const db = await createStore();
  const cfg = config();
  const calls: unknown[] = [];
  const taught: string[] = [];
  const claude = new ClaudeService(db, cfg, new SecretBox(cfg), {} as ClaudeComputer, {
    client: () => fakeClient(calls),
    teacher: async (_owner, question, answer) => {
      taught.push(`${question} => ${answer}`);
    },
  });
  try {
    assert.match(
      (await claude.ask(owner, { question: "왜 오류가 나?" })).error ?? "",
      /키가 없어요/,
    );
    await claude.save(owner, { apiKey: goodKey });
    const reply = await claude.ask(owner, {
      question: "IndentationError가 나요",
      context: "def f():\nreturn 1",
    });
    assert.equal("answer" in reply && reply.answer, "들여쓰기를 4칸으로 맞추면 돼요.");
    const params = calls[0] as Record<string, unknown>;
    assert.equal(params.model, "claude-opus-5-5");
    assert.deepEqual(params.thinking, { type: "adaptive" });
    assert.deepEqual(params.output_config, { effort: "high" });
    assert.equal(params.fallbacks, "default");
    assert.deepEqual(params.betas, ["server-side-fallback-2026-07-01"]);
    assert.match(JSON.stringify(params.messages), /<context>/);
    assert.equal(taught.length, 1);
    const status = await claude.status(owner);
    assert.equal(status.usage?.requests, 1);
    assert.equal(status.usage?.inputTokens, 120);
  } finally {
    await db.close();
  }
});

test("a refusal comes back as a plain error instead of an empty answer", async () => {
  const db = await createStore();
  const cfg = config();
  const claude = new ClaudeService(db, cfg, new SecretBox(cfg), {} as ClaudeComputer, {
    client: () => fakeClient([], { stop_reason: "refusal", content: [] }),
  });
  try {
    await claude.save(owner, { apiKey: goodKey });
    assert.match((await claude.ask(owner, { question: "?" })).error ?? "", /답하지 않았어요/);
  } finally {
    await db.close();
  }
});

test("work folders stay inside /workspace", () => {
  assert.equal(workspaceFolder(), "/workspace");
  assert.equal(workspaceFolder("/workspace/my-app/"), "/workspace/my-app");
  assert.throws(() => workspaceFolder("/etc"));
  assert.throws(() => workspaceFolder("/workspace/../etc"));
  assert.throws(() => workspaceFolder("/workspace/.oi/claude"));
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
});

/** /workspace를 임시 폴더로 바꿔 이 컴퓨터에서 바로 bash로 돌리는 가짜 오이 컴퓨터. */
function localComputer(root: string, home: string): ClaudeComputer & { commands: string[] } {
  const local = (path: string) => path.replaceAll("/workspace", root);
  const commands: string[] = [];
  return {
    commands,
    snapshot: async () => ({ status: "running" }),
    start: async () => ({}),
    mkdir: async (_owner, path) => mkdir(local(path), { recursive: true }),
    write: async (_owner, path, text) => {
      await mkdir(dirname(local(path)), { recursive: true });
      await writeFile(local(path), local(text), { mode: 0o600 });
      return { path };
    },
    read: async (_owner, path) => ({ path, text: await readFile(local(path), "utf8") }),
    execute: async (_owner, raw) => {
      commands.push(raw.command);
      try {
        const { stdout, stderr } = await run("bash", ["-c", local(raw.command)], {
          cwd: local(raw.cwd ?? "/workspace"),
          env: { ...process.env, HOME: home, PATH: `/usr/bin:/bin` },
        });
        return { status: "succeeded", stdout, stderr };
      } catch (error) {
        const e = error as { stdout?: string; stderr?: string };
        return { status: "failed", stdout: e.stdout ?? "", stderr: e.stderr ?? "" };
      }
    },
  };
}

test("claude_code runs Claude Code in the background, forgets the key and reports when done", async () => {
  const root = await mkdtemp(join(tmpdir(), "oi-claude-ws-"));
  const home = await mkdtemp(join(tmpdir(), "oi-claude-home-"));
  const db = await createStore();
  const cfg = config();
  const notes: string[] = [];
  // 가짜 claude: 받은 인자와 키 종류를 남기고, 작업 폴더에 파일을 만든 뒤 결과 JSON을 내요.
  await mkdir(join(home, ".local/bin"), { recursive: true });
  await writeFile(
    join(home, ".local/bin/claude"),
    `#!/bin/bash
printf '%s\\n' "$@" > "$HOME/args.txt"
[ -n "$ANTHROPIC_API_KEY" ] && echo api > "$HOME/key.txt"
[ -n "$CLAUDE_CODE_OAUTH_TOKEN" ] && echo token > "$HOME/key.txt"
pwd > "$HOME/cwd.txt"
echo 'print("안녕")' > hello.py
echo '{"type":"result","subtype":"success","is_error":false,"result":"hello.py를 만들었어요. python3 hello.py로 실행하세요.","total_cost_usd":0.42,"num_turns":3}'
`,
  );
  await chmod(join(home, ".local/bin/claude"), 0o755);
  const computer = localComputer(root, home);
  const claude = new ClaudeService(db, cfg, new SecretBox(cfg), computer, {
    client: () => fakeClient([]),
    notify: async (_owner, title, body) => {
      notes.push(`${title}: ${body}`);
    },
  });
  try {
    await assert.rejects(
      claude.startCode(owner, { task: "앱 만들어 줘" }),
      /키나 Claude Code 토큰/,
    );
    await claude.save(owner, { apiKey: goodKey });
    const job = await claude.startCode(
      owner,
      { task: "인사하는 파이썬 파일 만들어 줘", folder: "/workspace/hello" },
      "req-1",
    );
    assert.equal(job.status, "running");
    // 같은 요청이 다시 와도 두 번 띄우지 않아요.
    assert.equal(
      (await claude.startCode(owner, { task: "인사하는 파이썬 파일 만들어 줘" }, "req-1")).id,
      job.id,
    );
    assert.ok(
      computer.commands.every((command) => !command.includes(goodKey)),
      "키는 명령 기록에 남지 않아요",
    );

    const dir = join(root, ".oi/claude", job.id);
    for (let i = 0; i < 100; i++) {
      if (
        await access(join(dir, "exit")).then(
          () => true,
          () => false,
        )
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await claude.poll();
    const [done] = await claude.jobs(owner, job.id);
    assert.equal(done.status, "succeeded");
    assert.match(done.result ?? "", /hello\.py를 만들었어요/);
    assert.equal(done.costUsd, 0.42);
    assert.equal(done.turns, 3);
    assert.match(notes[0], /^Claude Code 작업이 끝났어요: hello\.py/);

    assert.equal((await readFile(join(home, "key.txt"), "utf8")).trim(), "api");
    assert.equal((await readFile(join(home, "cwd.txt"), "utf8")).trim(), join(root, "hello"));
    assert.ok(await access(join(root, "hello/hello.py")).then(() => true));
    await assert.rejects(access(join(dir, ".env")), "키 파일은 읽자마자 지워요");
    const args = (await readFile(join(home, "args.txt"), "utf8")).split("\n");
    assert.equal(args[0], "-p");
    assert.equal(args[1], "인사하는 파이썬 파일 만들어 줘");
    assert.ok(args.includes("bypassPermissions"));
    assert.equal(args[args.indexOf("--model") + 1], "claude-opus-5-5");
    assert.equal(
      args[args.indexOf("--max-budget-usd") + 1],
      "10",
      "API 키로 돌 때는 금액 한도를 걸어요",
    );
    // 다시 확인해도 알림은 한 번만 가요.
    await claude.poll();
    assert.equal(notes.length, 1);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test("Claude Code is refused where the computer has no internet", async () => {
  const db = await createStore();
  const cfg = config({ computerProvider: "docker" });
  const claude = new ClaudeService(db, cfg, new SecretBox(cfg), {} as ClaudeComputer, {
    client: () => fakeClient([]),
  });
  try {
    await claude.save(owner, { codeToken: "sk-ant-oat01-token" });
    const status = await claude.status(owner);
    assert.equal(status.code.available, false);
    assert.match(status.code.reason ?? "", /Docker/);
    await assert.rejects(claude.startCode(owner, { task: "x" }), /Docker/);
    assert.deepEqual(await claude.availability(owner), { api: false, code: false, mode: "auto" });
  } finally {
    await db.close();
  }
});
