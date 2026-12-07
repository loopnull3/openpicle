import { z } from "zod";
import {
  type ComputerState,
  computerBrand,
  computerFilesScript,
  computerIdentity,
  type DockerResult,
  type DockerRunner,
} from "./computer.ts";
import { desktopCommand, type E2BDesktopComputer } from "./computer-e2b-desktop.ts";
import type { ComputerProvider, Config } from "./config.ts";
import { AppError } from "./errors.ts";

export interface ComputerSession {
  exec(command: string, cwd: string, signal?: AbortSignal): Promise<DockerResult>;
  file(input: string, seconds: number, maxOutputBytes: number): Promise<DockerResult>;
  stop(): Promise<void>;
}
export interface ComputerBackend {
  provider: ComputerProvider;
  receipts: string;
  network: "enabled" | "disabled";
  state(owner: string): Promise<ComputerState>;
  start(owner: string): Promise<void>;
  stop(owner: string): Promise<void>;
  running(owner: string): Promise<ComputerSession>;
}
const controlTimeout = 10000;
const stopped = () => new AppError("터미널이나 파일을 쓰려면 먼저 컴퓨터를 켜 주세요", 409);
const inspectionSchema = z.object({
  Id: z.string(),
  Name: z.string(),
  Config: z.object({
    Image: z.string(),
    User: z.string(),
    Labels: z.record(z.string(), z.string()).nullable(),
    Env: z.array(z.string()),
    Entrypoint: z.array(z.string()).nullable(),
    Cmd: z.array(z.string()).nullable(),
    WorkingDir: z.string(),
  }),
  HostConfig: z.object({
    ReadonlyRootfs: z.boolean(),
    Privileged: z.boolean(),
    CapDrop: z.array(z.string()).nullable(),
    CapAdd: z.array(z.string()).nullable(),
    SecurityOpt: z.array(z.string()).nullable(),
    NetworkMode: z.string(),
    Memory: z.number(),
    MemorySwap: z.number(),
    PidsLimit: z.number().nullable(),
    NanoCpus: z.number(),
    Binds: z.array(z.string()).nullable(),
    Devices: z.array(z.unknown()).nullable(),
    DeviceRequests: z.array(z.unknown()).nullable(),
    PortBindings: z.record(z.string(), z.unknown()).nullable(),
    PidMode: z.string(),
    IpcMode: z.string(),
    Tmpfs: z.record(z.string(), z.string()).nullable(),
    RestartPolicy: z.object({ Name: z.string() }),
  }),
  Mounts: z.array(
    z.object({
      Type: z.string(),
      Name: z.string().optional(),
      Destination: z.string(),
      RW: z.boolean(),
    }),
  ),
  NetworkSettings: z.object({ Networks: z.record(z.string(), z.unknown()) }),
  State: z.object({ Running: z.boolean() }),
});
type Inspection = z.infer<typeof inspectionSchema>;
export class DockerComputer implements ComputerBackend {
  readonly provider = "docker";
  readonly receipts = "computer-commands";
  readonly network = "disabled";
  constructor(
    private readonly config: Config,
    private readonly docker: DockerRunner,
  ) {}
  private image() {
    // An install created under an earlier name keeps the image it already built.
    const image =
      this.config.computerImage ??
      (computerBrand(this.config) === "oi" ? "oi-computer:local" : "openfuse-computer:local");
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,250}$/.test(image))
      throw new AppError("COMPUTER_IMAGE 값이 올바르지 않아요", 503);
    return image;
  }
  /** Images an existing computer may run. Without COMPUTER_IMAGE, an install created before
   * the rename also keeps the default image its computers were created from. */
  private images() {
    if (this.config.computerImage !== undefined || computerBrand(this.config) !== "openmuse")
      return [this.image()];
    // Legacy name, kept so existing installs keep working.
    return [this.image(), "openmuse-computer:local"];
  }
  private async checked(args: string[]) {
    const result = await this.docker(args, { timeoutMs: controlTimeout });
    if (result.timedOut)
      throw new AppError(
        "Docker 엔진이 10초 안에 응답하지 않았어요. 엔진 상태를 확인해 주세요.",
        503,
      );
    if (result.interrupted || result.exitCode !== 0 || result.truncated)
      throw new AppError(
        "Docker 작업에 실패했어요. 엔진이 켜져 있는지, 컴퓨터 이미지가 로컬에 빌드되어 있는지 확인해 주세요(docker build -t oi-computer:local apps/computer).",
        503,
      );
    return result.stdout;
  }
  private async inspect(owner: string): Promise<Inspection | undefined> {
    const identity = computerIdentity(this.config, owner);
    const found = (
      await this.checked([
        "container",
        "ls",
        "--all",
        "--filter",
        `name=^/${identity.container}$`,
        "--format",
        "{{.ID}}",
      ])
    ).trim();
    if (!found) return undefined;
    const raw = JSON.parse(await this.checked(["container", "inspect", identity.container]));
    const result = z.array(inspectionSchema).length(1).safeParse(raw);
    if (!result.success)
      throw new AppError("컴퓨터 격리 상태를 확인하지 못해서 연결하지 않았어요", 409);
    const c = result.data[0],
      h = c.HostConfig;
    const empty = (list: unknown[] | null) => !list?.length;
    const safe =
      c.Name === `/${identity.container}` &&
      this.images().includes(c.Config.Image) &&
      c.Config.User === "1000:1000" &&
      c.Config.WorkingDir === "/workspace" &&
      Object.entries(identity.labels).every(([key, value]) => c.Config.Labels?.[key] === value) &&
      c.Config.Env.every((value) =>
        ["PATH", "HOME", "LANG", "NODE_VERSION", "YARN_VERSION"].includes(value.split("=")[0]),
      ) &&
      JSON.stringify(c.Config.Entrypoint) === '["/usr/bin/sleep"]' &&
      JSON.stringify(c.Config.Cmd) === '["infinity"]' &&
      h.ReadonlyRootfs &&
      !h.Privileged &&
      h.CapDrop?.includes("ALL") &&
      empty(h.CapAdd) &&
      h.SecurityOpt?.length === 1 &&
      h.SecurityOpt.includes("no-new-privileges") &&
      h.NetworkMode === "none" &&
      h.Memory > 0 &&
      h.Memory <= 536870912 &&
      h.MemorySwap === h.Memory &&
      h.PidsLimit !== null &&
      h.PidsLimit > 0 &&
      h.PidsLimit <= 128 &&
      h.NanoCpus > 0 &&
      h.NanoCpus <= 1000000000 &&
      empty(h.Binds) &&
      empty(h.Devices) &&
      empty(h.DeviceRequests) &&
      !Object.keys(h.PortBindings ?? {}).length &&
      h.PidMode === "" &&
      h.IpcMode === "private" &&
      h.RestartPolicy.Name === "no" &&
      Object.keys(h.Tmpfs ?? {}).length === 1 &&
      h.Tmpfs?.["/tmp"] === "rw,nosuid,nodev,noexec,size=67108864,mode=1777" &&
      c.Mounts.length === 1 &&
      c.Mounts[0].Type === "volume" &&
      c.Mounts[0].Name === identity.volume &&
      c.Mounts[0].Destination === "/workspace" &&
      c.Mounts[0].RW &&
      Object.keys(c.NetworkSettings.Networks).every((network) => network === "none");
    if (!safe)
      throw new AppError(
        "컴퓨터의 소유자나 격리 설정이 이 서버와 맞지 않아서 연결하지 않았어요",
        409,
      );
    await this.verifyVolume(owner);
    return c;
  }
  private async verifyVolume(owner: string) {
    const identity = computerIdentity(this.config, owner);
    const parsed = z
      .array(
        z.object({
          Name: z.string(),
          Labels: z.record(z.string(), z.string()).nullable(),
          Driver: z.string(),
          Options: z.record(z.string(), z.unknown()).nullable(),
          Scope: z.string(),
        }),
      )
      .length(1)
      .safeParse(JSON.parse(await this.checked(["volume", "inspect", identity.volume])));
    if (!parsed.success) throw new AppError("작업 공간의 소유자를 확인하지 못했어요", 409);
    const v = parsed.data[0];
    if (
      v.Name !== identity.volume ||
      v.Driver !== "local" ||
      v.Scope !== "local" ||
      Object.keys(v.Options ?? {}).length ||
      !Object.entries(identity.labels).every(([key, value]) => v.Labels?.[key] === value)
    )
      throw new AppError("작업 공간의 소유자나 격리 설정이 맞지 않아요", 409);
  }

  async state(owner: string): Promise<ComputerState> {
    const info = await this.inspect(owner);
    return !info ? "missing" : info.State.Running ? "running" : "stopped";
  }
  async start(owner: string) {
    const identity = computerIdentity(this.config, owner);
    const existing = await this.inspect(owner);
    if (existing) {
      if (!existing.State.Running) await this.checked(["container", "start", identity.container]);
      return;
    }
    const labels = Object.entries(identity.labels).flatMap(([key, value]) => [
      "--label",
      `${key}=${value}`,
    ]);
    const volume = (
      await this.checked([
        "volume",
        "ls",
        "--filter",
        `name=^${identity.volume}$`,
        "--format",
        "{{.Name}}",
      ])
    ).trim();
    if (!volume) await this.checked(["volume", "create", ...labels, identity.volume]);
    await this.verifyVolume(owner);
    await this.checked([
      "container",
      "create",
      "--pull",
      "never",
      "--name",
      identity.container,
      ...labels,
      "--user",
      "1000:1000",
      "--workdir",
      "/workspace",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--network",
      "none",
      "--ipc",
      "private",
      "--memory",
      "512m",
      "--memory-swap",
      "512m",
      "--cpus",
      "1",
      "--pids-limit",
      "128",
      "--restart",
      "no",
      "--tmpfs",
      "/tmp:rw,nosuid,nodev,noexec,size=67108864,mode=1777",
      "--mount",
      `type=volume,source=${identity.volume},target=/workspace`,
      "--env",
      "HOME=/workspace",
      "--env",
      "LANG=C.UTF-8",
      "--entrypoint",
      "/usr/bin/sleep",
      this.image(),
      "infinity",
    ]);
    await this.inspect(owner);
    await this.checked(["container", "start", identity.container]);
  }
  async stop(owner: string) {
    if ((await this.inspect(owner))?.State.Running)
      await this.checked([
        "container",
        "stop",
        "--time",
        "2",
        computerIdentity(this.config, owner).container,
      ]);
  }
  async running(owner: string): Promise<ComputerSession> {
    if ((await this.state(owner)) !== "running") throw stopped();
    const container = computerIdentity(this.config, owner).container;
    return {
      exec: (command, cwd, signal) =>
        this.docker(
          [
            "exec",
            "--user",
            "1000:1000",
            "--workdir",
            cwd,
            container,
            "/usr/bin/timeout",
            "--signal=TERM",
            "--kill-after=2s",
            "30s",
            "/bin/bash",
            "--noprofile",
            "--norc",
            "-c",
            command,
          ],
          { timeoutMs: 35000, signal },
        ),
      file: (input, _seconds, maxOutputBytes) =>
        this.docker(
          [
            "exec",
            "-i",
            "--user",
            "1000:1000",
            container,
            "/usr/bin/timeout",
            "--kill-after=1s",
            "8s",
            "/usr/bin/python3",
            "-I",
            computerFilesScript(this.config),
          ],
          { timeoutMs: 10000, input, maxOutputBytes },
        ),
      stop: async () => {
        await this.checked(["container", "stop", "--time", "2", container]);
      },
    };
  }
}

export class DesktopComputerBackend implements ComputerBackend {
  readonly receipts = "computer-desktop-commands";
  readonly network = "enabled";
  constructor(
    private readonly config: Config,
    private readonly desktop: E2BDesktopComputer,
    readonly provider: ComputerProvider = "e2b-desktop",
  ) {}
  private labels(owner: string) {
    return computerIdentity(this.config, owner).labels;
  }
  state(owner: string) {
    return this.desktop.state(this.labels(owner));
  }
  start(owner: string) {
    return this.desktop.start(this.labels(owner));
  }
  stop(owner: string) {
    return this.desktop.stop(this.labels(owner));
  }
  async running(owner: string): Promise<ComputerSession> {
    const labels = this.labels(owner);
    const verified = await this.desktop.inspect(labels);
    if (verified?.state !== "running") throw stopped();
    return {
      exec: (command, cwd, signal) =>
        this.desktop.run(labels, desktopCommand(command), {
          cwd,
          timeoutMs: 35000,
          signal,
          verified,
        }),
      file: (input, seconds, maxOutputBytes) =>
        this.desktop.run(
          labels,
          `/usr/bin/timeout --kill-after=1s ${seconds}s /usr/bin/python3 -I ${computerFilesScript(this.config)}`,
          {
            timeoutMs: (seconds + 2) * 1000,
            input,
            maxOutputBytes,
            propagateAttachError: true,
            verified,
          },
        ),
      stop: () => this.stop(owner),
    };
  }
}
