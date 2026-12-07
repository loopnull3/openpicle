import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { z } from "zod";
import type { DockerRunner } from "./computer.ts";
import type {
  DesktopBox,
  DesktopDriver,
  DesktopErrors,
  DesktopHandle,
  DesktopInfo,
} from "./computer-e2b-desktop.ts";
import type { Config } from "./config.ts";
import { AppError } from "./errors.ts";

/**
 * 오이의 자체 호스팅 우분투 컴퓨터.
 *
 * E2B Desktop과 같은 DesktopDriver 계약을 로컬 Docker 엔진으로 구현합니다. 각 소유자의
 * 컴퓨터는 apps/ubuntu 이미지로 만든 컨테이너 하나이고, /workspace는 이름 있는 볼륨이라
 * 컨테이너를 멈췄다 켜도 남습니다. 화면은 컨테이너 안의 x11vnc + websockify(noVNC)가
 * 6080 포트로 내보내고, 사용자는 API 서버의 `/desktop/<token>/` 프록시로만 봅니다.
 * 토큰은 이 프로세스 메모리에만 있고 스트림을 다시 시작하면 바뀝니다.
 */

const user = "user";
const display = ":0";
const novncPort = 6080;
const controlMs = 15_000;
const setupMs = 45_000;
const viewTtlMs = 12 * 60 * 60_000;
const managedLabel = /^dev\.[a-z0-9-]+\.(managed|deployment|owner)$/;
const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
const sessionEnv = [
  `DISPLAY=${display}`,
  "XMODIFIERS=@im=fcitx",
  "GTK_IM_MODULE=fcitx",
  "QT_IM_MODULE=fcitx",
];

class UbuntuCommandExitError extends Error {
  constructor(readonly exitCode: number) {
    super(`Command exited with ${exitCode}`);
  }
}
class UbuntuInvalidArgumentError extends Error {}
class UbuntuTimeoutError extends Error {}
const errors: DesktopErrors = {
  CommandExitError: UbuntuCommandExitError,
  InvalidArgumentError: UbuntuInvalidArgumentError,
  TimeoutError: UbuntuTimeoutError,
};

/** Signed-in viewers reach a desktop only through these unguessable, expiring tokens. */
export class DesktopViews {
  private readonly views = new Map<
    string,
    { container: string; host: string; port: number; expiresAt: number }
  >();
  open(container: string, host: string, port: number) {
    this.revoke(container);
    const token = randomBytes(24).toString("base64url");
    this.views.set(token, { container, host, port, expiresAt: Date.now() + viewTtlMs });
    return token;
  }
  has(token: string) {
    return !!this.resolve(token);
  }
  resolve(token: string) {
    const view = this.views.get(token);
    if (!view) return undefined;
    if (view.expiresAt <= Date.now()) {
      this.views.delete(token);
      return undefined;
    }
    return { host: view.host, port: view.port };
  }
  revoke(container: string) {
    for (const [token, view] of this.views)
      if (view.container === container) this.views.delete(token);
  }
}

const inspection = z.array(
  z.object({
    Id: z.string(),
    Name: z.string(),
    Config: z.object({
      Image: z.string(),
      Labels: z.record(z.string(), z.string()).nullable(),
    }),
    HostConfig: z.object({
      Privileged: z.boolean(),
      Binds: z.array(z.string()).nullable(),
    }),
    Mounts: z.array(z.object({ Type: z.string(), Destination: z.string() })),
    State: z.object({ Running: z.boolean() }),
  }),
);

/** Desktop container and workspace volume names for one owner's labels. */
export function ubuntuNames(metadata: Record<string, string>) {
  const brand =
    Object.keys(metadata)
      .find((key) => key.endsWith(".managed"))
      ?.split(".")[1] ?? "oi";
  const id = createHash("sha256")
    .update(JSON.stringify(Object.entries(metadata).sort()))
    .digest("hex")
    .slice(0, 24);
  return { container: `${brand}-desktop-${id}`, volume: `${brand}-desktop-${id}-workspace` };
}

export interface UbuntuDesktopDriver extends DesktopDriver {
  views: DesktopViews;
}

export function ubuntuDesktopDriver(config: Config, docker: DockerRunner): UbuntuDesktopDriver {
  const views = new DesktopViews();
  const checked = async (args: string[], timeoutMs = controlMs) => {
    const result = await docker(args, { timeoutMs, maxOutputBytes: 4 * 1024 * 1024 });
    if (result.timedOut)
      throw new AppError(
        "오이의 컴퓨터를 켜지 못했어요. 서버에서 Docker가 실행 중인지 확인해 주세요.",
        503,
      );
    if (result.exitCode !== 0 || result.interrupted || result.truncated)
      throw new AppError(
        `Docker 작업에 실패했습니다: ${(result.stderr || result.stdout).trim().slice(0, 300)}`,
        503,
      );
    return result.stdout;
  };
  const labelArgs = (metadata: Record<string, string>) =>
    Object.entries(metadata).flatMap(([key, value]) => ["--label", `${key}=${value}`]);

  async function target(id: string) {
    if (config.computerDesktopNetwork) {
      const [info] = inspection.parse(JSON.parse(await checked(["container", "inspect", id])));
      return { host: info.Name.replace(/^\//, ""), port: novncPort };
    }
    const line = (await checked(["container", "port", id, `${novncPort}/tcp`]))
      .split("\n")
      .map((value) => value.trim())
      .find((value) => /:\d+$/.test(value));
    const match = line?.match(/^(.*):(\d+)$/);
    if (!match) throw new AppError("데스크톱 화면 포트를 찾지 못했습니다", 503);
    const host = match[1].replace(/^\[|\]$/g, "");
    return {
      host: host === "0.0.0.0" || host === "::" || host === "" ? "127.0.0.1" : host,
      port: Number(match[2]),
    };
  }

  function exec(id: string, asUser: string, command: string, timeoutMs = setupMs) {
    return docker(
      [
        "exec",
        "--user",
        asUser,
        ...sessionEnv.flatMap((value) => ["--env", value]),
        id,
        "/bin/bash",
        "--noprofile",
        "--norc",
        "-c",
        command,
      ],
      { timeoutMs, maxOutputBytes: 1024 * 1024 },
    );
  }

  function background(
    id: string,
    command: string,
    options: Parameters<DesktopBox["run"]>[1],
  ): DesktopHandle {
    const marker = randomUUID();
    const args = [
      "exec",
      ...(options.stdin ? ["--interactive"] : []),
      "--user",
      options.user,
      "--workdir",
      options.cwd,
      ...[...sessionEnv, `OI_RUN=${marker}`].flatMap((value) => ["--env", value]),
      ...Object.entries(options.envs)
        .filter(([key]) => key !== "DISPLAY")
        .flatMap(([key, value]) => ["--env", `${key}=${value}`]),
      id,
      "/bin/bash",
      "--noprofile",
      "--norc",
      "-c",
      command,
    ];
    const env: Record<string, string> = {};
    for (const key of ["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"])
      if (process.env[key]) env[key] = process.env[key] as string;
    const child = spawn("docker", args, {
      shell: false,
      stdio: [options.stdin ? "pipe" : "ignore", "pipe", "pipe"],
      env,
    });
    const out = new StringDecoder("utf8"),
      err = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => options.onStdout(out.write(chunk)));
    child.stderr?.on("data", (chunk: Buffer) => options.onStderr(err.write(chunk)));
    child.stdin?.on("error", () => {});
    let timedOut = false,
      killed = false;
    // A docker exec client that dies does not stop the process inside the container, so
    // every process carrying this run's marker in its environment is killed there too.
    const killInside = () =>
      docker(
        [
          "exec",
          "--user",
          "root",
          id,
          "/bin/sh",
          "-c",
          `for p in /proc/[0-9]*; do tr '\\0' '\\n' < "$p/environ" 2>/dev/null | grep -qx 'OI_RUN=${marker}' && kill -9 "\${p#/proc/}" 2>/dev/null; done; exit 0`,
        ],
        { timeoutMs: controlMs },
      );
    const kill = async () => {
      killed = true;
      await killInside().catch(() => {});
      child.kill("SIGKILL");
      return true;
    };
    const timer = setTimeout(() => {
      timedOut = true;
      void kill();
    }, options.timeoutMs);
    const done = new Promise<{ exitCode: number }>((resolve, reject) => {
      child.on("error", () => {
        clearTimeout(timer);
        reject(new Error("Docker CLI could not be started"));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        const rest = out.end();
        if (rest) options.onStdout(rest);
        const restErr = err.end();
        if (restErr) options.onStderr(restErr);
        if (timedOut) reject(new UbuntuTimeoutError("[deadline_exceeded] command timed out"));
        else if (killed) reject(new Error("Command was interrupted"));
        else resolve({ exitCode: code ?? 1 });
      });
    });
    return {
      wait: () => done,
      kill,
      sendStdin: (data) =>
        new Promise<void>((resolve, reject) => {
          if (!child.stdin) return reject(new Error("stdin is closed"));
          child.stdin.write(data, (error) => (error ? reject(error) : resolve()));
        }),
      closeStdin: async () => {
        child.stdin?.end();
      },
    };
  }

  function box(id: string): DesktopBox {
    return {
      async run(command, options) {
        // Same contract as E2B: a missing working directory is refused before starting.
        const cwd = await docker(["exec", "--user", options.user, id, "test", "-d", options.cwd], {
          timeoutMs: controlMs,
        });
        if (cwd.exitCode !== 0) throw new UbuntuInvalidArgumentError("cwd does not exist");
        return background(id, command, options);
      },
      async setup(command, asUser) {
        const result = await exec(id, asUser, command);
        if (result.timedOut || result.interrupted) throw new Error("Desktop setup timed out");
        return result.exitCode ?? 1;
      },
      async writeRootFile(path, data) {
        const result = await docker(
          [
            "exec",
            "--interactive",
            "--user",
            "root",
            id,
            "/bin/sh",
            "-c",
            'cat > "$1"',
            "sh",
            path,
          ],
          { timeoutMs: controlMs, input: data },
        );
        if (result.exitCode !== 0) throw new Error("Could not write the desktop file");
      },
      async readFile(path) {
        const result = await docker(["exec", "--user", user, id, "base64", "-w0", path], {
          timeoutMs: controlMs,
          maxOutputBytes: 16 * 1024 * 1024,
        });
        if (result.exitCode !== 0 || result.truncated)
          throw new Error("Could not read the desktop file");
        return new Uint8Array(Buffer.from(result.stdout.trim(), "base64"));
      },
      async keepAlive() {
        // Local containers do not expire; Stop is always explicit.
      },
      async stream(known) {
        const tagFile = "/tmp/oi-stream";
        const tag = (url: string) => createHash("sha256").update(url).digest("hex").slice(0, 16);
        if (known) {
          const token = known.match(/\/desktop\/([^/]+)\//)?.[1];
          const state = await exec(
            id,
            user,
            [
              "v=0",
              "pgrep -x x11vnc >/dev/null && v=$((v | 1))",
              `netstat -tln | grep -q ':${novncPort} ' && v=$((v | 2))`,
              `[ "$(cat ${tagFile} 2>/dev/null)" = ${tag(known)} ] && v=$((v | 4))`,
              "exit $v",
            ].join("; "),
            controlMs,
          );
          if (state.exitCode === 7 && token && views.has(token)) return known;
        }
        const password = randomBytes(12)
          .toString("base64")
          .replace(/[^A-Za-z0-9]/g, "")
          .slice(0, 8)
          .padEnd(8, "0");
        // Stopping runs as its own command: `pkill -f` matches full command lines, so a script
        // that also starts the proxy would match its own name and kill itself.
        await exec(
          id,
          user,
          [
            "pkill -x x11vnc; pkill -f '[w]ebsockify'",
            `for i in $(seq 50); do pgrep -x x11vnc >/dev/null || netstat -tln | grep -q ':${novncPort} ' || exit 0; sleep 0.1; done`,
            "pkill -9 -x x11vnc; pkill -9 -f '[w]ebsockify'; sleep 0.3",
          ].join("\n"),
          controlMs,
        );
        const started = await exec(
          id,
          user,
          [
            `x11vnc -storepasswd ${quote(password)} /tmp/oi-vnc.pass >/dev/null 2>&1 || exit 3`,
            `setsid x11vnc -display ${display} -rfbauth /tmp/oi-vnc.pass -rfbport 5900 -localhost -forever -shared -noxdamage -quiet </dev/null >/tmp/oi-x11vnc.log 2>&1 &`,
            `setsid websockify --web /usr/share/novnc ${novncPort} localhost:5900 </dev/null >/tmp/oi-websockify.log 2>&1 &`,
            `for i in $(seq 100); do pgrep -x x11vnc >/dev/null && netstat -tln | grep -q ':${novncPort} ' && exit 0; sleep 0.1; done`,
            "exit 4",
          ].join("\n"),
        );
        if (started.exitCode !== 0) throw new Error("Desktop stream did not start");
        const { host, port } = await target(id);
        const token = views.open(id, host, port);
        const base = new URL(config.publicUrl);
        const prefix = base.pathname.replace(/\/$/, "");
        const query = new URLSearchParams({
          autoconnect: "true",
          reconnect: "true",
          resize: "scale",
          path: `${prefix}/desktop/${token}/websockify`.replace(/^\//, ""),
          password,
        });
        const url = `${base.origin}${prefix}/desktop/${token}/vnc.html?${query}`;
        await exec(id, user, `printf %s ${tag(url)} > ${tagFile}`, controlMs);
        return url;
      },
    };
  }

  return {
    views,
    errors: async () => errors,
    failure:
      "우분투 데스크톱 작업에 실패했습니다. Docker 엔진이 켜져 있고 이미지가 빌드되었는지 확인하세요 (docker build -t oi-ubuntu:local apps/ubuntu).",
    matchesTemplate: (info, template) => info.templateId === template,
    async list(metadata) {
      const output = await checked([
        "container",
        "ls",
        "--all",
        "--no-trunc",
        "--format",
        "{{.ID}}",
        ...Object.entries(metadata).flatMap(([key, value]) => [
          "--filter",
          `label=${key}=${value}`,
        ]),
      ]);
      return output
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean);
    },
    async info(sandboxId): Promise<DesktopInfo> {
      const [info] = inspection
        .length(1)
        .parse(JSON.parse(await checked(["container", "inspect", sandboxId])));
      if (info.HostConfig.Privileged || info.HostConfig.Binds?.length)
        throw new AppError(
          "데스크톱 컨테이너의 격리 설정이 예상과 다릅니다; 연결을 거부합니다",
          409,
        );
      return {
        sandboxId: info.Id,
        templateId: info.Config.Image,
        name: info.Name.replace(/^\//, ""),
        state: info.State.Running ? "running" : "paused",
        endAt: new Date(Date.now() + 365 * 24 * 60 * 60_000),
        metadata: Object.fromEntries(
          Object.entries(info.Config.Labels ?? {}).filter(([key]) => managedLabel.test(key)),
        ),
        lifecycle: { onTimeout: "pause", autoResume: false },
      };
    },
    async create(template, metadata) {
      const names = ubuntuNames(metadata);
      const volume = (
        await checked([
          "volume",
          "ls",
          "--filter",
          `name=^${names.volume}$`,
          "--format",
          "{{.Name}}",
        ])
      ).trim();
      if (!volume) await checked(["volume", "create", ...labelArgs(metadata), names.volume]);
      const network = config.computerDesktopNetwork
        ? ["--network", config.computerDesktopNetwork]
        : ["--publish", `${config.computerDesktopBind ?? "127.0.0.1"}::${novncPort}`];
      return (
        await checked(
          [
            "container",
            "create",
            "--pull",
            "never",
            "--name",
            names.container,
            "--hostname",
            "oi-ubuntu",
            ...labelArgs(metadata),
            "--shm-size",
            "1g",
            "--memory",
            config.computerDesktopMemory ?? "4g",
            "--cpus",
            config.computerDesktopCpus ?? "2",
            "--pids-limit",
            "4096",
            "--restart",
            "no",
            "--mount",
            `type=volume,source=${names.volume},target=/workspace`,
            ...network,
            template,
          ],
          60_000,
        )
      ).trim();
    },
    async pause(sandboxId) {
      views.revoke(sandboxId);
      await checked(["container", "stop", "--time", "5", sandboxId], 30_000);
    },
    async connect(sandboxId) {
      const [info] = inspection.parse(
        JSON.parse(await checked(["container", "inspect", sandboxId])),
      );
      if (!info.State.Running) await checked(["container", "start", sandboxId], 30_000);
      return box(info.Id);
    },
  };
}
