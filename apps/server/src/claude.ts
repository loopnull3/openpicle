// Claude 연결(선택). 로컬 모델이 혼자 하기 어려운 일을 Claude에게 넘겨요.
// - ask_claude: Claude API(Messages)로 어려운 코딩·디버깅·분석 질문을 묻고 답을 받아요.
// - claude_code: 오이의 우분투 컴퓨터 안에서 Claude Code를 백그라운드로 돌려 큰 코딩 작업을 맡겨요.
//   컴퓨터 명령은 30초 제한이라, 작업은 setsid로 띄워 두고 서버가 1분마다 끝났는지 확인해 알림을 보내요.
// 키는 앱에서 넣으면 DB에 암호화해 두고, 없으면 서버 .env의 ANTHROPIC_API_KEY·CLAUDE_CODE_OAUTH_TOKEN을 써요.
import { createHash, randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import {
  type ClaudeJob,
  type ClaudeMode,
  type ClaudeModelChoice,
  type ClaudeStatus,
  type ClaudeUsage,
  claudeModelIds,
} from "../../../packages/domain/src/claude.ts";
import type { Config } from "./config.ts";
import type { Store } from "./db.ts";
import { AppError } from "./errors.ts";
import { backgroundFailure, providerFailure } from "./log.ts";
import type { SecretBox } from "./mcp/secrets.ts";

/** ComputerService 중에서 Claude Code 작업에 쓰는 부분만. 테스트에서는 가짜로 바꿔 끼워요. */
export interface ClaudeComputer {
  snapshot(owner: string): Promise<{ status: string }>;
  start(owner: string): Promise<unknown>;
  mkdir(owner: string, path: string): Promise<unknown>;
  write(owner: string, path: string, text: string): Promise<unknown>;
  read(owner: string, path: string): Promise<{ text: string }>;
  execute(
    owner: string,
    raw: { command: string; cwd?: string },
    options?: { idempotencyKey?: string },
  ): Promise<{ status: string; stdout: string; stderr: string }>;
}
/** Anthropic 클라이언트 중에서 쓰는 부분만. */
export type ClaudeClient = Pick<Anthropic, "beta" | "models">;

interface ClaudeRecord {
  id: "claude";
  /** { apiKey?, codeToken? }를 SecretBox로 암호화한 값. */
  secret?: string;
  apiHint?: string;
  codeHint?: string;
  model?: ClaudeModelChoice;
  mode?: ClaudeMode;
  usage?: ClaudeUsage;
  updatedAt?: string;
}
interface Keys {
  apiKey?: string;
  codeToken?: string;
}

const jobs = "claude-jobs";
const jobRoot = "/workspace/.oi/claude";
const date = () => new Date().toISOString();
const month = () => new Date().toISOString().slice(0, 7);
const hint = (key: string) => `${key.slice(0, 10)}…${key.slice(-4)}`;
const clip = (text: string, limit: number) =>
  text.length > limit
    ? `${text.slice(0, limit)}\n…(길어서 ${text.length - limit}자를 줄였어요)`
    : text;
/** bash의 작은따옴표 안에 안전하게 넣어요. */
export const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const tooLong = 6 * 60 * 60 * 1000;

const askSystem =
  "You are helping 오이 (Oi), a personal assistant app that runs a smaller local model on the user's own server. " +
  "The local assistant forwards tasks that are too hard for it: coding, debugging, code review, math, long analysis. " +
  "Answer the task completely and correctly. For code, give complete working code and say where each piece goes. " +
  "Write in Korean unless the task or code calls for another language. The local assistant will pass a short summary to the user, " +
  "so put the conclusion first. Do not ask follow-up questions; if something is ambiguous, state your assumption and continue.";

const codeSystem =
  "This job was handed over by 오이 (Oi), the user's personal assistant, from the user's phone. Nobody can answer questions while you work, " +
  "so make reasonable choices, note them, and finish the task. You run inside the user's own sandboxed Ubuntu computer. " +
  "When done, reply in Korean with a short summary for the user: what you built or changed, the file paths, how to run or test it, and anything the user must do next.";

/** 컴퓨터 안에서 Claude Code를 한 번 돌리는 스크립트. 키는 .env에서 읽자마자 지워요. */
export function claudeRunScript(options: { maxTurns?: number } = {}) {
  return `#!/bin/bash
# 오이가 Claude Code를 백그라운드로 돌리는 스크립트예요. 끝나면 exit 파일에 종료 코드를 남겨요.
dir="$(cd "$(dirname "$0")" && pwd)"
set -a; . "$dir/.env"; set +a; rm -f "$dir/.env"
export PATH="$HOME/.local/bin:$PATH" DISABLE_UPDATES=1 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
finish() { echo "$1" > "$dir/exit"; exit 0; }
if ! command -v claude >/dev/null 2>&1; then
  echo installing > "$dir/state"
  (cd /tmp && curl -fsSL https://claude.ai/install.sh | bash) > "$dir/install.log" 2>&1
  hash -r
fi
if ! command -v claude >/dev/null 2>&1; then
  echo "Claude Code를 설치하지 못했어요. 컴퓨터의 인터넷 연결을 확인해 주세요." > "$dir/error"
  finish 127
fi
mkdir -p "$OI_FOLDER" && cd "$OI_FOLDER" || { echo "작업 폴더를 열지 못했어요: $OI_FOLDER" > "$dir/error"; finish 1; }
echo running > "$dir/state"
extra=()
[ -n "$OI_BUDGET_USD" ] && extra+=(--max-budget-usd "$OI_BUDGET_USD")
claude -p "$(cat "$dir/prompt.txt")" \\
  --output-format json \\
  --model "$OI_MODEL" \\
  --max-turns ${options.maxTurns ?? 100} \\
  --permission-mode bypassPermissions \\
  --append-system-prompt "$(cat "$dir/system.txt")" \\
  "\${extra[@]}" > "$dir/result.json" 2> "$dir/stderr.log" < /dev/null
code=$?
echo done > "$dir/state"
finish $code
`;
}

/** 끝난 작업의 결과를 한 번에 모아 JSON으로 출력하는 명령. */
export function claudeSummaryCommand(dir: string) {
  return `python3 -I - ${shellQuote(dir)} <<'PY'
import json, os, sys
d = sys.argv[1]
def read(name, limit=4000):
    try:
        with open(os.path.join(d, name), encoding="utf-8", errors="replace") as f:
            return f.read()[-limit:]
    except OSError:
        return ""
out = {"exit": read("exit").strip(), "error": read("error").strip(), "stderr": read("stderr.log", 1500).strip(), "install": read("install.log", 800).strip()}
try:
    with open(os.path.join(d, "result.json"), encoding="utf-8") as f:
        r = json.load(f)
    if isinstance(r, list):
        r = next((x for x in reversed(r) if isinstance(x, dict) and x.get("type") == "result"), {})
    out["result"] = {k: r.get(k) for k in ("subtype", "is_error", "result", "total_cost_usd", "num_turns", "errors")}
    if isinstance(out["result"].get("result"), str):
        out["result"]["result"] = out["result"]["result"][:12000]
except (OSError, ValueError):
    pass
print(json.dumps(out, ensure_ascii=False))
PY`;
}

/** /workspace 안의 폴더만 받아요. */
export function workspaceFolder(folder = "/workspace") {
  const value = folder.trim() || "/workspace";
  const parts = value.split("/");
  if (
    parts[1] !== "workspace" ||
    parts[0] !== "" ||
    parts.includes("..") ||
    value.includes("\0") ||
    value.startsWith("/workspace/.oi")
  )
    throw new AppError("작업 폴더는 /workspace 안에서 골라 주세요", 422);
  return value.replace(/\/+$/, "") || "/workspace";
}

function friendlyError(error: unknown) {
  if (error instanceof Anthropic.AuthenticationError)
    return "Claude API 키가 맞지 않아요. 설정에서 키를 다시 넣어 주세요.";
  if (error instanceof Anthropic.PermissionDeniedError)
    return "이 키로는 이 Claude 모델을 쓸 수 없어요. Anthropic 콘솔에서 권한을 확인해 주세요.";
  if (error instanceof Anthropic.RateLimitError)
    return "Claude 사용 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.";
  if (error instanceof Anthropic.APIConnectionError)
    return "Claude에 연결하지 못했어요. 서버의 인터넷 연결을 확인해 주세요.";
  if (error instanceof Anthropic.APIUserAbortError) return "Claude에게 묻던 중에 멈췄어요.";
  if (error instanceof Anthropic.APIError) {
    if (/credit balance/i.test(error.message))
      return "Anthropic 계정의 크레딧이 부족해요. 콘솔에서 충전해 주세요.";
    if ((error.status ?? 0) >= 500)
      return "Claude 서버가 잠시 응답하지 않아요. 조금 뒤 다시 해 주세요.";
    return "Claude에게 묻지 못했어요. 요청을 조금 줄여서 다시 해 주세요.";
  }
  return error instanceof Error ? error.message : "Claude에게 묻지 못했어요.";
}

export class ClaudeService {
  private polling = false;
  constructor(
    private readonly db: Store,
    private readonly config: Config,
    private readonly secrets: SecretBox,
    private readonly computer: ClaudeComputer,
    private readonly hooks: {
      notify?: (owner: string, title: string, body: string, key: string) => Promise<void>;
      /** Claude의 답을 로컬 모델 학습 데이터로 남겨요. */
      teacher?: (owner: string, question: string, answer: string, model: string) => Promise<void>;
      client?: (apiKey: string) => ClaudeClient;
      /** API 키로 Claude Code를 돌릴 때 한 번에 쓸 수 있는 최대 금액(달러). */
      budgetUsd?: number;
    } = {},
  ) {}

  private client(apiKey: string): ClaudeClient {
    return this.hooks.client?.(apiKey) ?? new Anthropic({ apiKey, maxRetries: 2 });
  }
  private async record(owner: string) {
    return (await this.db.get<ClaudeRecord>(owner, "agent-settings", "claude")) ?? { id: "claude" };
  }
  private async keys(owner: string) {
    const record = await this.record(owner);
    const saved = await this.secrets.open<Keys>(record.secret, {});
    const envApi = process.env.ANTHROPIC_API_KEY?.trim() || undefined;
    const envCode = process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() || undefined;
    return {
      record,
      apiKey: saved.apiKey ?? envApi,
      apiFrom: saved.apiKey ? ("app" as const) : envApi ? ("server" as const) : undefined,
      codeToken: saved.codeToken ?? envCode,
      codeFrom: saved.codeToken ? ("app" as const) : envCode ? ("server" as const) : undefined,
    };
  }
  /** 오이의 컴퓨터에서 Claude Code를 돌릴 수 없는 이유. 돌릴 수 있으면 undefined. */
  private codeBlocked() {
    if (!this.config.computerEnabled)
      return "Claude Code는 오이의 컴퓨터 안에서 돌아요. 서버에서 컴퓨터를 켜 주세요(COMPUTER_ENABLED=true).";
    if (this.config.computerProvider === "docker")
      return "인터넷이 막힌 Docker 컴퓨터에서는 Claude Code를 쓸 수 없어요. COMPUTER_PROVIDER=ubuntu로 바꿔 주세요.";
    return undefined;
  }

  async status(owner: string): Promise<ClaudeStatus> {
    const keys = await this.keys(owner);
    const reason = this.codeBlocked();
    const recent = (await this.db.list<ClaudeJob>(owner, jobs))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, 5);
    const usage = keys.record.usage?.month === month() ? keys.record.usage : undefined;
    return {
      api: {
        connected: !!keys.apiKey,
        from: keys.apiFrom,
        hint: keys.apiFrom === "app" ? keys.record.apiHint : undefined,
      },
      code: {
        connected: !!(keys.codeToken || keys.apiKey),
        from: keys.codeToken ? keys.codeFrom : keys.apiFrom,
        using: keys.codeToken ? "token" : keys.apiKey ? "api" : undefined,
        hint: keys.codeFrom === "app" ? keys.record.codeHint : undefined,
        available: !reason,
        reason,
      },
      model: keys.record.model ?? "opus",
      mode: keys.record.mode ?? "auto",
      usage,
      jobs: recent,
    };
  }

  /** 앱에서 키·모델·사용 방식을 바꿔요. 빈 문자열은 그 키를 지워요. */
  async save(
    owner: string,
    input: { apiKey?: string; codeToken?: string; model?: ClaudeModelChoice; mode?: ClaudeMode },
  ) {
    const record = await this.record(owner);
    const saved = await this.secrets.open<Keys>(record.secret, {});
    const next: Keys = { ...saved };
    const changes: Partial<ClaudeRecord> = {};
    if (input.apiKey !== undefined) {
      const key = input.apiKey.trim();
      if (key) {
        if (!key.startsWith("sk-ant-"))
          throw new AppError("Claude API 키는 sk-ant-로 시작해요. 다시 확인해 주세요.", 422);
        try {
          await this.client(key).models.retrieve(
            claudeModelIds[input.model ?? record.model ?? "opus"],
          );
        } catch (error) {
          providerFailure("claude key check", error);
          throw new AppError(friendlyError(error), 422);
        }
        next.apiKey = key;
        changes.apiHint = hint(key);
      } else {
        delete next.apiKey;
        changes.apiHint = undefined;
      }
    }
    if (input.codeToken !== undefined) {
      const token = input.codeToken.trim();
      if (token) {
        if (!token.startsWith("sk-ant-"))
          throw new AppError(
            "Claude Code 토큰은 sk-ant-로 시작해요. PC에서 claude setup-token으로 만든 값을 넣어 주세요.",
            422,
          );
        next.codeToken = token;
        changes.codeHint = hint(token);
      } else {
        delete next.codeToken;
        changes.codeHint = undefined;
      }
    }
    if (input.model) changes.model = input.model;
    if (input.mode) changes.mode = input.mode;
    await this.db.put<ClaudeRecord>(owner, "agent-settings", {
      ...record,
      ...changes,
      secret: next.apiKey || next.codeToken ? await this.secrets.seal(next) : undefined,
      updatedAt: date(),
    });
    return this.status(owner);
  }

  /** 대화 도구로 쓸지, 어떻게 안내할지. */
  async availability(owner: string) {
    const status = await this.status(owner);
    return {
      api: status.api.connected,
      code: status.code.connected && status.code.available,
      mode: status.mode,
    };
  }

  async ask(owner: string, input: { question: string; context?: string }, signal?: AbortSignal) {
    const keys = await this.keys(owner);
    if (!keys.apiKey)
      return { error: "Claude API 키가 없어요. 앱의 설정에서 Claude를 연결하면 쓸 수 있어요." };
    const model = claudeModelIds[keys.record.model ?? "opus"];
    const content = input.context?.trim()
      ? `${input.question.trim()}\n\n<context>\n${input.context.trim()}\n</context>`
      : input.question.trim();
    try {
      // 정책상 거절되면 Anthropic이 권하는 다른 모델로 서버에서 바로 다시 시도해요(fallbacks: default).
      const stream = this.client(keys.apiKey).beta.messages.stream(
        {
          model,
          max_tokens: 64000,
          thinking: { type: "adaptive" },
          output_config: { effort: "high" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: askSystem,
          messages: [{ role: "user", content }],
        },
        { signal },
      );
      const message = await stream.finalMessage();
      await this.count(owner, message.usage.input_tokens, message.usage.output_tokens);
      if (message.stop_reason === "refusal")
        return { error: "Claude가 이 요청에는 답하지 않았어요. 질문을 바꿔서 다시 해 보세요." };
      const answer = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
        .trim();
      if (!answer) return { error: "Claude가 빈 답을 보냈어요. 다시 물어봐 주세요." };
      await this.hooks
        .teacher?.(owner, content, answer, message.model)
        .catch((error) => backgroundFailure("claude teacher example", error));
      return {
        answer: clip(answer, 20000),
        model: message.model,
        ...(message.stop_reason === "max_tokens"
          ? { note: "답이 너무 길어 중간에 끊겼어요." }
          : {}),
      };
    } catch (error) {
      providerFailure("claude ask", error);
      return { error: friendlyError(error) };
    }
  }
  private async count(owner: string, input: number, output: number) {
    const record = await this.record(owner);
    const current =
      record.usage?.month === month()
        ? record.usage
        : { month: month(), requests: 0, inputTokens: 0, outputTokens: 0 };
    await this.db.put<ClaudeRecord>(owner, "agent-settings", {
      ...record,
      usage: {
        ...current,
        requests: current.requests + 1,
        inputTokens: current.inputTokens + input,
        outputTokens: current.outputTokens + output,
      },
    });
  }

  /** 오이의 컴퓨터에서 Claude Code 작업을 시작하고 바로 돌아와요. 끝나면 poll이 알림을 보내요. */
  async startCode(owner: string, input: { task: string; folder?: string }, requestKey?: string) {
    // 같은 대화 요청이 다시 실행돼도 작업을 두 번 띄우지 않아요.
    const id = requestKey
      ? createHash("sha256").update(`claude-code:${requestKey}`).digest("hex").slice(0, 32)
      : randomUUID();
    const existing = await this.db.get<ClaudeJob>(owner, jobs, id);
    if (existing) return existing;
    const keys = await this.keys(owner);
    // 구독 토큰이 있으면 그걸로(정액제), 없으면 API 키로 돌려요.
    const credential: Record<string, string> | undefined = keys.codeToken
      ? { CLAUDE_CODE_OAUTH_TOKEN: keys.codeToken }
      : keys.apiKey
        ? { ANTHROPIC_API_KEY: keys.apiKey }
        : undefined;
    if (!credential)
      throw new AppError(
        "Claude Code를 쓰려면 앱의 설정에서 Claude API 키나 Claude Code 토큰을 넣어 주세요.",
        409,
      );
    const blocked = this.codeBlocked();
    if (blocked) throw new AppError(blocked, 409);
    const task = input.task.trim();
    if (!task) throw new AppError("Claude Code에게 맡길 일을 알려 주세요", 422);
    const folder = workspaceFolder(input.folder);
    if ((await this.db.listByStatus(owner, jobs, "running")).length >= 2)
      throw new AppError(
        "Claude Code 작업이 이미 두 개 돌고 있어요. 하나가 끝나면 다시 맡겨 주세요.",
        409,
      );
    const model = claudeModelIds[keys.record.model ?? "opus"];
    const dir = `${jobRoot}/${id}`;
    await this.computer.start(owner);
    await this.computer.mkdir(owner, dir);
    await this.computer.write(owner, `${dir}/prompt.txt`, task);
    await this.computer.write(owner, `${dir}/system.txt`, codeSystem);
    await this.computer.write(owner, `${dir}/run.sh`, claudeRunScript());
    const env: Record<string, string> = {
      ...credential,
      OI_FOLDER: folder,
      OI_MODEL: model,
      // 구독 토큰은 정액제라 금액 한도를 걸지 않아요.
      ...(credential.ANTHROPIC_API_KEY
        ? { OI_BUDGET_USD: String(this.hooks.budgetUsd ?? 10) }
        : {}),
    };
    await this.computer.write(
      owner,
      `${dir}/.env`,
      Object.entries(env)
        .map(([key, value]) => `${key}=${shellQuote(value)}`)
        .join("\n"),
    );
    const job: ClaudeJob = {
      id,
      task: task.slice(0, 4000),
      folder,
      status: "running",
      model,
      startedAt: date(),
    };
    await this.db.put(owner, jobs, job);
    const launched = await this.computer.execute(
      owner,
      {
        command: `setsid nohup bash ${shellQuote(`${dir}/run.sh`)} > ${shellQuote(`${dir}/runner.log`)} 2>&1 < /dev/null & echo started`,
        cwd: "/workspace",
      },
      { idempotencyKey: `claude-job:${id}` },
    );
    if (launched.status !== "succeeded") {
      await this.computer
        .execute(owner, { command: `rm -f ${shellQuote(`${dir}/.env`)}`, cwd: "/workspace" })
        .catch(() => {});
      const failed = await this.finish(owner, job, {
        status: "failed",
        error: `시작하지 못했어요. ${(launched.stderr || launched.stdout).trim().slice(0, 300)}`,
      });
      throw new AppError(failed.error ?? "Claude Code를 시작하지 못했어요", 503);
    }
    return job;
  }

  async jobs(owner: string, id?: string) {
    if (id) {
      const job = await this.db.get<ClaudeJob>(owner, jobs, id);
      if (!job) throw new AppError("그 Claude Code 작업을 찾지 못했어요", 404);
      if (job.status === "running") await this.check(owner, job);
      return [(await this.db.get<ClaudeJob>(owner, jobs, id)) ?? job];
    }
    return (await this.db.list<ClaudeJob>(owner, jobs))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, 5);
  }

  /** 서버의 1분 주기 정리에서 불러요. 돌고 있는 작업이 끝났는지 확인해요. */
  async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const { owner, value } of await this.db.scan<ClaudeJob>(jobs))
        if (value.status === "running")
          await this.check(owner, value).catch((error) => backgroundFailure("claude job", error));
    } finally {
      this.polling = false;
    }
  }

  private async check(owner: string, job: ClaudeJob) {
    const dir = `${jobRoot}/${job.id}`;
    try {
      await this.computer.read(owner, `${dir}/exit`);
    } catch {
      // 아직 안 끝났거나 컴퓨터가 꺼졌어요.
      const computer = await this.computer.snapshot(owner).catch(() => ({ status: "error" }));
      if (computer.status === "stopped")
        await this.finish(owner, job, {
          status: "failed",
          error: "오이의 컴퓨터가 꺼져서 작업이 멈췄어요. 다시 맡겨 주세요.",
        });
      else if (Date.now() - Date.parse(job.startedAt) > tooLong)
        await this.finish(owner, job, {
          status: "failed",
          error: "6시간이 지나도 끝나지 않아 기다리기를 멈췄어요. 컴퓨터에서 직접 확인해 주세요.",
        });
      return;
    }
    const summary = await this.computer.execute(
      owner,
      { command: claudeSummaryCommand(dir), cwd: "/workspace" },
      { idempotencyKey: `claude-job-summary:${job.id}` },
    );
    let parsed: {
      exit?: string;
      error?: string;
      stderr?: string;
      install?: string;
      result?: {
        subtype?: string;
        is_error?: boolean;
        result?: string;
        total_cost_usd?: number;
        num_turns?: number;
        errors?: string[];
      };
    } = {};
    try {
      parsed = JSON.parse(summary.stdout.trim().split("\n").at(-1) ?? "{}");
    } catch {}
    const result = parsed.result;
    const ok = parsed.exit === "0" && result?.subtype === "success" && !result.is_error;
    await this.finish(owner, job, {
      status: ok ? "succeeded" : "failed",
      result: result?.result?.trim() || undefined,
      costUsd: typeof result?.total_cost_usd === "number" ? result.total_cost_usd : undefined,
      turns: typeof result?.num_turns === "number" ? result.num_turns : undefined,
      error: ok
        ? undefined
        : parsed.error ||
          (result?.subtype === "error_max_turns"
            ? "단계 수 한도까지 일하고 멈췄어요. 이어서 하려면 다시 맡겨 주세요."
            : result?.subtype === "error_max_budget_usd"
              ? "정해 둔 금액 한도까지 써서 멈췄어요."
              : result?.errors?.join(" ").slice(0, 500) ||
                result?.result?.slice(0, 500) ||
                parsed.stderr?.slice(-500) ||
                `Claude Code가 종료 코드 ${parsed.exit || "?"}로 끝났어요.`),
    });
  }

  private async finish(owner: string, job: ClaudeJob, change: Partial<ClaudeJob>) {
    const finished = await this.db.compareAndSwap<ClaudeJob>(
      owner,
      jobs,
      job.id,
      { status: "running" },
      { ...change, finishedAt: date() },
    );
    if (!finished) return (await this.db.get<ClaudeJob>(owner, jobs, job.id)) ?? job;
    const title =
      finished.status === "succeeded"
        ? "Claude Code 작업이 끝났어요"
        : "Claude Code 작업이 멈췄어요";
    const body =
      finished.status === "succeeded"
        ? clip(finished.result || `${finished.folder}에서 맡긴 일을 마쳤어요.`, 600)
        : finished.error || "작업이 멈췄어요.";
    await this.hooks
      .notify?.(owner, title, body, `claude-job:${job.id}`)
      .catch((error) => backgroundFailure("claude job notify", error));
    return finished;
  }
}
