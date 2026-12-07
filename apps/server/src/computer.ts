import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { z } from "zod";
import type {
  ComputerCommand,
  ComputerDirectory,
  ComputerSnapshot,
} from "../../../packages/domain/src/computer.ts";
import { readOrCreate } from "./auth.ts";
import {
  type ComputerBackend,
  DesktopComputerBackend,
  DockerComputer,
} from "./computer-backend.ts";
import {
  describeDesktopAction,
  desktopActionSchema,
  E2BDesktopComputer,
  resolution,
} from "./computer-e2b-desktop.ts";
import { ubuntuDesktopDriver } from "./computer-ubuntu.ts";
import { type Config, hasDesktop } from "./config.ts";
import type { Store } from "./db.ts";
import { AppError } from "./errors.ts";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const computerOutputLimit = 128 * 1024;
const fileLimit = 256 * 1024;
const leaseDuration = 180000;
export const computerCommandSchema = z.object({
  command: z.string().trim().min(1).max(16000),
  cwd: z.string().default("/workspace"),
});
export const computerPathSchema = z.object({ path: z.string().min(1).max(2048) });
export const computerWriteSchema = computerPathSchema.extend({ text: z.string().max(fileLimit) });
export type ComputerState = "missing" | "stopped" | "running";
export interface DockerResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  interrupted: boolean;
  truncated: boolean;
}
export type DockerRunner = (
  args: string[],
  options: { timeoutMs: number; input?: string; signal?: AbortSignal; maxOutputBytes?: number },
) => Promise<DockerResult>;

/** Shared byte cap for both providers; stdout and stderr consume one budget. */
export function computerOutput(maxOutputBytes = computerOutputLimit) {
  const limit = Math.min(maxOutputBytes, 15 * 1024 * 1024);
  const result: DockerResult = {
    stdout: "",
    stderr: "",
    exitCode: null,
    timedOut: false,
    interrupted: false,
    truncated: false,
  };
  const stdout: Buffer[] = [],
    stderr: Buffer[] = [];
  let count = 0;
  const capture = (chunks: Buffer[]) => (data: string | Buffer) => {
    const chunk = Buffer.from(data);
    const remaining = Math.max(0, limit - count);
    if (chunk.length > remaining) result.truncated = true;
    if (remaining) chunks.push(chunk.subarray(0, remaining));
    count += Math.min(remaining, chunk.length);
  };
  return {
    result,
    limit,
    stdout: capture(stdout),
    stderr: capture(stderr),
    finish() {
      result.stdout = Buffer.concat(stdout).toString("utf8");
      result.stderr = Buffer.concat(stderr).toString("utf8");
      return result;
    },
  };
}

// The only host process this provider can launch is Docker. User input is an argv
// element or stdin, never a host shell program. Do not add a shell fallback here.
export const runDocker: DockerRunner = (args, options) =>
  new Promise((resolve) => {
    const output = computerOutput(options.maxOutputBytes);
    const { result } = output;
    let settled = false;
    const env: Record<string, string> = {};
    for (const key of [
      "PATH",
      "HOME",
      "DOCKER_HOST",
      "DOCKER_CONTEXT",
      "DOCKER_CONFIG",
      "DOCKER_TLS_VERIFY",
      "DOCKER_CERT_PATH",
    ])
      if (process.env[key]) env[key] = process.env[key];
    const child = spawn("docker", args, { shell: false, stdio: ["pipe", "pipe", "pipe"], env });
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      resolve(output.finish());
    };
    const abort = () => {
      result.interrupted = true;
      child.kill("SIGKILL");
      finish();
    };
    const timer = setTimeout(() => {
      result.timedOut = true;
      child.kill("SIGKILL");
      finish();
    }, options.timeoutMs);
    child.stdout.on("data", output.stdout);
    child.stderr.on("data", output.stderr);
    child.on("error", () => {
      output.stderr("Docker CLI를 실행하지 못했어요. Docker를 설치하고 엔진을 켜 주세요.");
      finish();
    });
    child.on("close", (code) => {
      result.exitCode = code;
      finish();
    });
    child.stdin.on("error", () => {
      /* A failed Docker process may close stdin before consuming it. Its exit is retained. */
    });
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) abort();
    else child.stdin.end(options.input ?? "");
  });

export type ComputerBrand = "oi" | "openfuse" | "openmuse";
const brands: ComputerBrand[] = ["oi", "openfuse", "openmuse"];
/** The product name in this install's container, volume, sandbox and image names. */
export function computerBrand(config: Config): ComputerBrand {
  // Legacy names, kept so existing installs keep working: their computers already use them.
  return config.computerBrand ?? (config.computerLegacyNames ? "openmuse" : "oi");
}
/** Where files.py lives inside the computer. */
export const computerFilesScript = (config: Config) => `/opt/${computerBrand(config)}/files.py`;
export function computerIdentity(config: Config, owner: string) {
  const deployment = hash(config.computerDeploymentId ?? config.publicUrl).slice(0, 16);
  const ownerHash = hash(owner).slice(0, 24);
  const brand = computerBrand(config);
  const name = `${brand}-${deployment}-${ownerHash}`;
  return {
    container: `${name}-computer`,
    volume: `${name}-workspace`,
    labels: {
      [`dev.${brand}.managed`]: "computer-v1",
      [`dev.${brand}.deployment`]: deployment,
      [`dev.${brand}.owner`]: ownerHash,
    } as Record<string, string>,
  };
}
/**
 * Without COMPUTER_DEPLOYMENT_ID, a new install gets a random deployment name, so two installs
 * on one Docker engine never derive the same computer. An install that already has a signing
 * key started before this name existed: it keeps the PUBLIC_API_URL name its workspace uses.
 * The `computer-name` file works the same way: a new install records the current product name,
 * and an install without it keeps the computer names it already created.
 * Runs before createAuth, so a new install writes its names before its signing key. The key is
 * checked first, so a process starting alongside sees the names whenever it sees the key.
 */
export async function resolveComputerDeployment(config: Config) {
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  const exists = (file: string) =>
    access(file).then(
      () => true,
      () => false,
    );
  const existing = await exists(join(config.dataDir, "session-signing-key"));
  const namePath = join(config.dataDir, "computer-name");
  if (existing && !(await exists(namePath))) {
    config.computerLegacyNames = true;
    config.computerBrand = "openmuse";
  } else {
    // A new install records "oi"; one created under an earlier name keeps that name.
    const recorded = (await readOrCreate(namePath, () => computerBrand(config))).trim();
    if (brands.includes(recorded as ComputerBrand))
      config.computerBrand = recorded as ComputerBrand;
  }
  if (config.computerDeploymentId !== undefined) return;
  const path = join(config.dataDir, "computer-deployment-id");
  if (existing && !(await exists(path))) return;
  config.computerDeploymentId = await readOrCreate(path, () => randomBytes(16).toString("hex"));
}
export function workspacePath(path: string): string {
  if (
    path.includes("\0") ||
    path.length > 2048 ||
    !path.startsWith("/workspace") ||
    path.split("/").includes("..")
  )
    throw new AppError("/workspace 안의 절대 경로를 골라 주세요", 422);
  const normalized = posix.normalize(path);
  if (normalized !== "/workspace" && !normalized.startsWith("/workspace/"))
    throw new AppError("/workspace 안의 절대 경로를 골라 주세요", 422);
  return normalized;
}
/** Metadata for the latest screenshot blob, using the same shared data directory as Files. */
interface Screen {
  id: "latest";
  receiptId: string;
  mimeType: string;
  blob?: string;
  data?: string; // Older deployments stored base64; accepted until the next screenshot.
  takenAt?: string;
}
type Lease = {
  id: string;
  token: string;
  expiresAt: number;
  stopping: boolean;
  stopInFlight: boolean;
  stopAttempt: string;
  stopConfirmed: boolean;
  executorDone: boolean;
  operation: "command" | "operation";
};
export class ComputerService {
  private readonly backend: ComputerBackend;
  constructor(
    readonly db: Store,
    readonly config: Config,
    docker: DockerRunner = runDocker,
    // Set for the desktop providers (self-hosted ubuntu, or e2b-desktop); the terminal-only
    // Docker paths below never use it.
    private readonly desktop: E2BDesktopComputer | undefined = config.computerProvider ===
    "e2b-desktop"
      ? new E2BDesktopComputer(config)
      : config.computerProvider === "ubuntu"
        ? new E2BDesktopComputer(config, ubuntuDesktopDriver(config, docker))
        : undefined,
  ) {
    this.backend = desktop
      ? new DesktopComputerBackend(
          config,
          desktop,
          hasDesktop(config.computerProvider) ? config.computerProvider : "e2b-desktop",
        )
      : new DockerComputer(config, docker);
  }
  /** The host and port behind a desktop viewer token (self-hosted ubuntu only). */
  desktopView(token: string) {
    return this.desktop?.view(token);
  }
  // Receipts are kept per provider, so Docker history never shows up on the desktop.
  private get receipts() {
    return this.backend.receipts;
  }
  get provider() {
    return this.backend.provider;
  }
  private labels(owner: string) {
    return computerIdentity(this.config, owner).labels;
  }
  /** Whether the owner's computer runs, on whichever provider is configured. */
  private async isRunning(owner: string) {
    return (await this.backend.state(owner)) === "running";
  }
  private enabled() {
    if (!this.config.computerEnabled)
      throw new AppError(
        this.provider === "docker"
          ? "컴퓨터가 설정되지 않았어요. COMPUTER_ENABLED를 켜고 로컬 컴퓨터 이미지를 빌드해 주세요."
          : "컴퓨터가 설정되지 않았어요. COMPUTER_ENABLED를 켜고 데스크톱 제공자를 설정해 주세요.",
        503,
      );
  }
  private async acquire(owner: string, operation: Lease["operation"] = "operation") {
    this.enabled();
    const previous = await this.db.get<Lease>(owner, "computer-state", "lease");
    const lease = {
      id: "lease",
      token: randomUUID(),
      expiresAt: Date.now() + leaseDuration,
      stopping: false,
      stopInFlight: false,
      stopAttempt: "",
      stopConfirmed: false,
      executorDone: operation !== "command",
      operation,
    };
    if (previous && previous.expiresAt > Date.now())
      throw new AppError(
        "컴퓨터가 다른 작업을 하고 있어요. 지금 작업이 끝날 때까지 기다려 주세요.",
        409,
      );
    const claimed = previous
      ? await this.db.compareAndSwap<Lease>(
          owner,
          "computer-state",
          "lease",
          { token: previous.token, expiresAt: previous.expiresAt },
          lease,
        )
      : await this.db.insertIfAbsent(owner, "computer-state", lease);
    if (!claimed)
      throw new AppError(
        "컴퓨터가 다른 작업을 하고 있어요. 지금 작업이 끝날 때까지 기다려 주세요.",
        409,
      );
    return lease;
  }
  private async exclusive<T>(
    owner: string,
    operation: (lease: Lease) => Promise<T>,
    kind: Lease["operation"] = "operation",
  ) {
    const lease = await this.acquire(owner, kind);
    try {
      return await operation(lease);
    } finally {
      // A stopped command must acknowledge completion before a new lifecycle can
      // begin. A delayed Docker client can otherwise exec into a restarted box.
      if (kind === "command")
        await this.db.compareAndSwap(
          owner,
          "computer-state",
          "lease",
          { token: lease.token },
          { executorDone: true },
        );
      await this.db.compareAndSwap(
        owner,
        "computer-state",
        "lease",
        { token: lease.token, stopping: false },
        { expiresAt: 0 },
      );
      await this.releaseStopped(owner, lease.token);
    }
  }
  private async releaseStopped(owner: string, token: string) {
    await this.db.compareAndSwap(
      owner,
      "computer-state",
      "lease",
      { token, stopping: true, stopConfirmed: true, executorDone: true, stopInFlight: false },
      { expiresAt: 0 },
    );
  }
  private async commands(owner: string) {
    const commands = await this.db.list<ComputerCommand>(owner, this.receipts);
    const lease = await this.db.get<Lease>(owner, "computer-state", "lease");
    if (!lease || lease.expiresAt <= Date.now()) {
      for (const command of commands)
        if (command.status === "running") {
          const saved = await this.db.compareAndSwap<ComputerCommand>(
            owner,
            this.receipts,
            command.id,
            { status: "running" },
            {
              status: "interrupted",
              completedAt: new Date().toISOString(),
              stderr:
                "실행이 중단됐어요. 결과를 알 수 없으니 다시 실행하기 전에 파일을 확인해 주세요.",
            },
          );
          if (saved) Object.assign(command, saved);
        }
    }
    return commands.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 100);
  }
  async snapshot(owner: string): Promise<ComputerSnapshot> {
    const base = {
      enabled: Boolean(this.config.computerEnabled),
      provider: this.provider,
      workspacePath: "/workspace" as const,
      network: this.backend.network,
      commands: await this.commands(owner),
    };
    if (!base.enabled)
      return {
        ...base,
        status: "unconfigured",
        message:
          this.provider === "ubuntu"
            ? "서버에서 우분투 컴퓨터를 켜 주세요. 이미지를 빌드하고(docker build -t oi-ubuntu:local apps/ubuntu) COMPUTER_ENABLED=true로 API를 다시 시작하면 돼요."
            : this.provider === "e2b-desktop"
              ? "데스크톱, 터미널, 작업 파일을 쓰려면 서버에서 E2B 데스크톱 컴퓨터를 켜 주세요."
              : "터미널과 작업 파일을 쓰려면 서버에서 Docker 컴퓨터를 켜 주세요(docker build -t oi-computer:local apps/computer).",
      };
    try {
      return { ...base, status: (await this.isRunning(owner)) ? "running" : "stopped" };
    } catch (error) {
      return {
        ...base,
        status: "error",
        message:
          error instanceof AppError
            ? error.message
            : "컴퓨터 상태를 확인하지 못했어요. 컴퓨터 제공자 설정을 확인해 주세요.",
      };
    }
  }
  async start(owner: string) {
    await this.exclusive(owner, () => this.backend.start(owner));
    return this.snapshot(owner);
  }
  async stop(owner: string) {
    this.enabled();
    let lease = await this.db.get<Lease>(owner, "computer-state", "lease");
    if (!lease || lease.expiresAt <= Date.now()) lease = await this.acquire(owner);
    else if ((lease.operation !== "command" && !lease.stopping) || lease.stopInFlight)
      throw new AppError("컴퓨터가 다른 작업을 하고 있어요. 잠시 뒤 다시 멈춰 주세요.", 409);
    const attempt = randomUUID();
    const stopping = await this.db.compareAndSwap<Lease>(
      owner,
      "computer-state",
      "lease",
      {
        token: lease.token,
        stopping: lease.stopping,
        ...(lease.stopAttempt !== undefined ? { stopAttempt: lease.stopAttempt } : {}),
      },
      {
        stopping: true,
        stopInFlight: true,
        stopAttempt: attempt,
        stopConfirmed: false,
        expiresAt: Date.now() + leaseDuration,
      },
    );
    if (!stopping) throw new AppError("컴퓨터가 이미 다른 멈춤 요청을 처리하고 있어요", 409);
    try {
      // Record intent before Docker Stop so a concurrently exiting command
      // cannot report success over the user's interruption.
      for (const command of await this.db.list<ComputerCommand>(owner, this.receipts))
        if (command.status === "running")
          await this.db.compareAndSwap(
            owner,
            this.receipts,
            command.id,
            { status: "running" },
            {
              status: "interrupted",
              completedAt: new Date().toISOString(),
              stderr: "사용자가 멈췄어요. 이 명령을 다시 실행하기 전에 작업 공간을 확인해 주세요.",
            },
          );
      await this.backend.stop(owner);
      await this.db.compareAndSwap(
        owner,
        "computer-state",
        "lease",
        { token: lease.token, stopAttempt: attempt },
        { stopInFlight: false, stopConfirmed: true },
      );
      await this.releaseStopped(owner, lease.token);
    } catch (error) {
      // Keep the command quarantine, but allow an explicit retry after a
      // transient Docker failure. Only an in-flight Stop excludes another Stop.
      await this.db.compareAndSwap(
        owner,
        "computer-state",
        "lease",
        { token: lease.token, stopAttempt: attempt },
        { stopInFlight: false, stopConfirmed: false },
      );
      throw error;
    }
    return this.snapshot(owner);
  }
  private async running(owner: string) {
    this.enabled();
    return this.backend.running(owner);
  }
  async execute(
    owner: string,
    raw: unknown,
    options: { idempotencyKey?: string; signal?: AbortSignal } = {},
  ): Promise<ComputerCommand> {
    this.enabled();
    const args = computerCommandSchema.parse(raw),
      cwd = workspacePath(args.cwd);
    const id = options.idempotencyKey
      ? hash(`computer-command:${options.idempotencyKey}`)
      : randomUUID();
    const previous = await this.db.get<ComputerCommand>(owner, this.receipts, id);
    if (previous) {
      if (previous.command !== args.command || previous.cwd !== cwd)
        throw new AppError("이 작업 ID는 이미 다른 명령에 쓰였어요", 409);
      await this.commands(owner);
      return (await this.db.get<ComputerCommand>(owner, this.receipts, id)) ?? previous;
    }
    return this.exclusive(
      owner,
      async (lease) => {
        const session = await this.running(owner);
        if (options.signal?.aborted) throw new AppError("명령을 실행하기 전에 중단됐어요", 409);
        const command: ComputerCommand = {
          id,
          command: args.command,
          cwd,
          status: "running",
          stdout: "",
          stderr: "",
          truncated: false,
          startedAt: new Date().toISOString(),
        };
        const saved = await this.db.insertIfAbsent(owner, this.receipts, command);
        if (!saved) {
          const existing = await this.db.get<ComputerCommand>(owner, this.receipts, id);
          if (existing) return existing;
          throw new AppError("컴퓨터 실행 기록을 저장하지 못했어요", 500);
        }
        const active = await this.db.get<Lease>(owner, "computer-state", "lease");
        if (
          !active ||
          active.token !== lease.token ||
          active.stopping ||
          active.expiresAt <= Date.now()
        ) {
          const stopped: ComputerCommand = {
            ...command,
            status: "interrupted",
            stderr: "실행하기 전에 멈췄어요",
            completedAt: new Date().toISOString(),
          };
          const preserved = await this.db.compareAndSwap<ComputerCommand>(
            owner,
            this.receipts,
            id,
            { status: "running" },
            {
              status: "interrupted",
              stderr: stopped.stderr,
              completedAt: stopped.completedAt,
            },
          );
          return (
            preserved ?? (await this.db.get<ComputerCommand>(owner, this.receipts, id)) ?? stopped
          );
        }
        const receipt = await this.db.get<ComputerCommand>(owner, this.receipts, id);
        if (receipt && receipt.status !== "running") return receipt;
        let result: DockerResult;
        try {
          result = await session.exec(args.command, cwd, options.signal);
        } catch {
          result = {
            stdout: "",
            stderr: "실행이 중단됐어요. 다시 시도하기 전에 작업 공간을 확인해 주세요.",
            exitCode: null,
            interrupted: true,
            timedOut: false,
            truncated: false,
          };
        }
        const timedOut = result.timedOut || result.exitCode === 124;
        // A lost Docker client cannot cancel exec reliably. Stop the whole sandbox
        // to ensure no unknown command continues after the lease is released.
        if (result.timedOut || result.interrupted) {
          const attempt = randomUUID();
          const cleanup = await this.db.compareAndSwap<Lease>(
            owner,
            "computer-state",
            "lease",
            { token: lease.token, stopping: false },
            {
              stopping: true,
              stopInFlight: true,
              stopAttempt: attempt,
              stopConfirmed: false,
              expiresAt: Date.now() + leaseDuration,
            },
          );
          // An explicit Stop may already own cleanup. In either case the lease
          // cannot release until cleanup is confirmed and this executor is done.
          if (cleanup) {
            try {
              await session.stop();
              await this.db.compareAndSwap(
                owner,
                "computer-state",
                "lease",
                { token: lease.token, stopAttempt: attempt },
                { stopInFlight: false, stopConfirmed: true },
              );
            } catch {
              await this.db.compareAndSwap(
                owner,
                "computer-state",
                "lease",
                { token: lease.token, stopAttempt: attempt },
                { stopInFlight: false, stopConfirmed: false },
              );
              result.stderr +=
                "\n컴퓨터가 멈췄는지 확인하지 못했어요. 잠긴 상태로 두었으니 컴퓨터 제공자를 확인한 뒤 다시 멈춰 주세요.";
            }
          }
        }
        const final: ComputerCommand = {
          ...command,
          status: result.interrupted
            ? "interrupted"
            : timedOut
              ? "timed_out"
              : result.exitCode === 0
                ? "succeeded"
                : "failed",
          ...(result.exitCode !== null ? { exitCode: result.exitCode } : {}),
          stdout: result.stdout,
          stderr: result.stderr,
          truncated: result.truncated,
          completedAt: new Date().toISOString(),
        };
        const finished = await this.db.compareAndSwap<ComputerCommand>(
          owner,
          this.receipts,
          id,
          { status: "running" },
          { ...final },
        );
        if (finished) return finished;
        const interrupted = await this.db.get<ComputerCommand>(owner, this.receipts, id);
        return this.db.put(owner, this.receipts, {
          ...final,
          status: "interrupted",
          stderr: [result.stderr, interrupted?.stderr].filter(Boolean).join("\n"),
        });
      },
      "command",
    );
  }
  private async file<T>(
    owner: string,
    operation: string,
    rawPath: string,
    text?: string,
    base64?: string,
  ): Promise<T> {
    const path = workspacePath(rawPath);
    if (text !== undefined && Buffer.byteLength(text) > fileLimit)
      throw new AppError("텍스트 파일은 256KB 이하여야 해요", 413);
    return this.exclusive(owner, async () => {
      const session = await this.running(owner);
      const input = JSON.stringify({ operation, path, text, base64 });
      const maxOutputBytes = operation === "read_pdf" ? 15 * 1024 * 1024 : 2 * 1024 * 1024;
      // On E2B the request crosses the network on stdin after the process starts, so
      // the limit accounts for upload and expected download (PDF JSON can reach 14 MB).
      const expectedOutput = operation === "read_pdf" ? maxOutputBytes : 0;
      const seconds = 8 + Math.ceil(Math.max(input.length, expectedOutput) / (1024 * 1024));
      const result = await session.file(input, seconds, maxOutputBytes);
      if (result.exitCode !== 0 || result.timedOut || result.interrupted || result.truncated)
        throw new AppError(
          "컴퓨터에서 파일 작업을 하지 못했어요. 경로, 권한, 파일 크기를 확인해 주세요. 심볼릭 링크는 열 수 없어요.",
          422,
        );
      try {
        return JSON.parse(result.stdout) as T;
      } catch {
        throw new AppError("컴퓨터가 올바르지 않은 파일 응답을 보냈어요", 502);
      }
    });
  }
  private desktopOnly() {
    this.enabled();
    if (!this.desktop)
      throw new AppError(
        "이 컴퓨터에는 데스크톱 화면이 없어요. COMPUTER_PROVIDER=ubuntu로 설정해 주세요.",
        404,
      );
    return this.desktop;
  }
  /** Desktop stream URL for the owner's running E2B desktop (e2b-desktop provider only).
   * The first connection takes the lifecycle lease so it cannot race startup or Stop.
   * Cached viewers only check the stream and never block commands or actions. */
  async desktopUrl(owner: string) {
    const desktop = this.desktopOnly();
    return {
      url: await desktop.desktopUrl(this.labels(owner), (work) => this.exclusive(owner, work)),
    };
  }
  /** One screenshot, click, key or typing action on the running desktop, recorded as a
   * receipt in a separate action history. A stopped computer fails; it is never resumed here. */
  async desktopAction(owner: string, raw: unknown, options: { idempotencyKey?: string } = {}) {
    const desktop = this.desktopOnly();
    const action = desktopActionSchema.parse(raw);
    const id = options.idempotencyKey
      ? hash(`computer-desktop-action:${options.idempotencyKey}`)
      : randomUUID();
    // The display label truncates typed text, so bind the complete validated input.
    const actionHash = hash(JSON.stringify(action));
    return this.exclusive(owner, async () => {
      const previous = options.idempotencyKey
        ? await this.db.get<ComputerCommand>(owner, "computer-desktop-actions", id)
        : null;
      if (previous) {
        if (previous.actionHash !== actionHash)
          throw new AppError("이 작업 ID는 이미 다른 데스크톱 동작에 쓰였어요", 409);
        // Only the latest image is retained. Never dispatch again just to refresh it.
        const screen = await this.latestScreenshot(owner, id).catch(() => null);
        const image = screen?.bytes ?? Buffer.alloc(0);
        return {
          receipt: previous,
          width: resolution[0],
          height: resolution[1],
          image,
          mimeType: screen?.mimeType ?? "image/jpeg",
          data: image.toString("base64"),
          uncertain: previous.status === "interrupted",
          warning:
            "이 작업 ID에는 이미 실행 기록이 있어서 새 데스크톱 입력을 보내지 않았어요. " +
            (screen
              ? "저장된 스크린샷을 첨부했어요."
              : "다음 행동을 정하기 전에 스크린샷을 새로 찍어 주세요."),
        };
      }
      const receipt: ComputerCommand = {
        id,
        command: describeDesktopAction(action),
        ...(options.idempotencyKey ? { actionHash } : {}),
        cwd: "/workspace",
        status: "succeeded",
        stdout: "",
        stderr: "",
        truncated: false,
        startedAt: new Date().toISOString(),
      };
      let shot: Awaited<ReturnType<typeof desktop.act>>;
      try {
        shot = await desktop.act(this.labels(owner), action, async () => {
          // Save intent before dispatch: a process crash must not erase uncertain input.
          await this.db.put(owner, "computer-desktop-actions", {
            ...receipt,
            status: "interrupted",
            stderr:
              "데스크톱 입력을 보내는 중이라 확인되기 전까지 결과를 알 수 없어요. 같은 동작을 반복하기 전에 새 스크린샷을 확인하고, 자동으로 다시 시도하지 마세요.",
          });
        });
      } catch (error) {
        if (!(error instanceof AppError && error.status === 409))
          await this.db.put(owner, "computer-desktop-actions", {
            ...receipt,
            status: "failed",
            stderr: error instanceof Error ? error.message : "데스크톱 동작에 실패했어요",
            completedAt: new Date().toISOString(),
          });
        throw error;
      }
      const saved: ComputerCommand = {
        ...receipt,
        status: shot.uncertain ? "interrupted" : "succeeded",
        ...(shot.uncertain ? {} : { exitCode: 0 }),
        stdout: shot.warning ?? `스크린샷 ${shot.width}x${shot.height}`,
        stderr: shot.uncertain ? (shot.warning ?? "데스크톱 입력 결과를 알 수 없어요") : "",
        completedAt: new Date().toISOString(),
      };
      const data = Buffer.from(shot.image).toString("base64");
      let warning = shot.warning;
      try {
        await this.db.put(owner, "computer-desktop-actions", saved);
        if (data) {
          const directory = join(this.config.dataDir, "desktop-screens");
          await mkdir(directory, { recursive: true, mode: 0o700 });
          const blob = `${hash(owner)}.jpg`;
          const temporary = join(directory, `${receipt.id}.tmp`);
          try {
            await writeFile(temporary, shot.image, { mode: 0o600, flag: "wx" });
            await rename(temporary, join(directory, blob));
          } finally {
            await unlink(temporary).catch(() => {});
          }
          await this.db.put<Screen>(owner, "computer-desktop-screens", {
            id: "latest",
            receiptId: saved.id,
            mimeType: shot.mimeType,
            blob,
            takenAt: saved.completedAt,
          });
        }
      } catch {
        warning = shot.uncertain
          ? `${shot.warning} 최종 실행 기록이나 스크린샷을 저장하지 못했어요.`
          : "동작은 실행했지만 실행 기록이나 스크린샷을 저장하지 못했어요. 다시 시도하기 전에 스크린샷을 찍어 주세요.";
      }
      return { receipt: saved, ...shot, data, warning };
    });
  }
  /** The latest desktop screenshot, or the one `receiptId` took if it is still the latest. */
  async latestScreenshot(owner: string, receiptId?: string) {
    this.desktopOnly();
    const shot = await this.db.get<Screen>(owner, "computer-desktop-screens", "latest");
    if (!shot || (receiptId && shot.receiptId !== receiptId))
      throw new AppError("아직 데스크톱 스크린샷이 없어요", 404);
    return {
      mimeType: shot.mimeType,
      bytes:
        shot.blob === `${hash(owner)}.jpg`
          ? await readFile(join(this.config.dataDir, "desktop-screens", shot.blob))
          : Buffer.from(shot.data ?? "", "base64"),
    };
  }
  list(owner: string, path = "/workspace") {
    return this.file<ComputerDirectory>(owner, "list", path);
  }
  read(owner: string, path: string) {
    return this.file<{ path: string; text: string }>(owner, "read", path);
  }
  write(owner: string, path: string, text: string) {
    return this.file<{ path: string }>(owner, "write", path, text);
  }
  mkdir(owner: string, path: string) {
    return this.file<{ path: string }>(owner, "mkdir", path);
  }
  async writePdf(owner: string, path: string, bytes: Uint8Array) {
    if (bytes.length > 10 * 1024 * 1024 || Buffer.from(bytes.subarray(0, 5)).toString() !== "%PDF-")
      throw new AppError("10MB 이하의 PDF를 골라 주세요", 422);
    return this.file<{ path: string }>(
      owner,
      "write_pdf",
      path,
      undefined,
      Buffer.from(bytes).toString("base64"),
    );
  }
  async pdfBytes(owner: string, path: string) {
    const result = await this.file<{ path: string; base64: string }>(owner, "read_pdf", path);
    return { name: posix.basename(path), bytes: Buffer.from(result.base64, "base64") };
  }
}
