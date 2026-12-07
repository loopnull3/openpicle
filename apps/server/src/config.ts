import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

/** .env keys whose file value loses to a different value already set in the environment. */
export function shadowedEnvKeys(
  file: Record<string, string | undefined>,
  env: Record<string, string | undefined> = process.env,
): string[] {
  return Object.keys(file).filter((key) => env[key] !== undefined && env[key] !== file[key]);
}

if (existsSync(".env")) {
  // loadEnvFile never overrides existing variables. A stale shell or system-wide value
  // (for example OPENAI_API_KEY) would otherwise silently replace the .env setting.
  const shadowed = shadowedEnvKeys(parseEnv(readFileSync(".env", "utf8")));
  process.loadEnvFile(".env");
  if (shadowed.length)
    console.warn(
      `[오이] .env 대신 환경 변수의 ${shadowed.join(", ")} 값을 씁니다. ` +
        ".env 값을 쓰려면 셸에서 해당 변수를 지우세요(unset).",
    );
}
// Capture the full setup/activation funnel while preserving explicit SDK opt-outs
// and any deployment-specific sampling rate. Config loads before runtime imports.
process.env.COPILOTKIT_TELEMETRY_SAMPLE_RATE ??= "1";
// 직접 호스팅(CopilotKit 클라우드 키도, 텔레메트리 ID도 없음)이면 사용 통계를 밖으로 보내지 않아요.
if (!process.env.CPK_INTELLIGENCE_API_KEY?.trim() && !process.env.CPK_TELEMETRY_ID?.trim())
  process.env.COPILOTKIT_TELEMETRY_DISABLED ??= "true";

export interface Config {
  mode: "sample" | "live";
  port: number;
  host: string;
  publicUrl: string;
  dataDir: string;
  databaseUrl?: string;
  accessKey?: string;
  encryptionKey?: string;
  model?: string;
  jevMode?: "off" | "sample" | "live";
  typesafeApiKey?: string;
  jevModel?: string;
  agentBackend: "sample" | "model" | "agui";
  agentUrl?: string;
  agentToken?: string;
  intelligenceApiKey?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri: string;
  workerUrl?: string;
  workerToken?: string;
  taskWorkerEnabled?: boolean;
  webSearchEnabled?: boolean;
  computerEnabled?: boolean;
  computerImage?: string;
  /** Set at startup for an install whose computers were named before the first rename. */
  computerLegacyNames?: boolean;
  /** The name in this install's computer names, read from DATA_DIR/computer-name at startup. */
  computerBrand?: "oi" | "openfuse" | "openmuse";
  computerDeploymentId?: string;
  computerProvider?: ComputerProvider;
  computerE2bTemplate?: string;
  e2bApiKey?: string;
  /** Docker network the ubuntu desktops join; the API then reaches them by container name. */
  computerDesktopNetwork?: string;
  /** Host address a desktop's screen port is published on when no network is set. */
  computerDesktopBind?: string;
  computerDesktopMemory?: string;
  computerDesktopCpus?: string;
  /** Claude Desktop style MCP server list loaded at startup (MCP_CONFIG). */
  mcpConfigFile?: string;
  /** Whether MCP servers may be launched as local commands (MCP_STDIO, default true). */
  mcpStdioEnabled?: boolean;
  /** MCP tools offered to the model directly; the rest go through mcp_find_tools. */
  mcpDirectToolLimit?: number;
  allowedOrigins: string[];
  trustProxy?: boolean;
}

export type ComputerProvider = "ubuntu" | "docker" | "e2b-desktop";
/** Providers whose computer has a graphical desktop the agent can see and operate. */
export const hasDesktop = (
  provider: ComputerProvider | undefined,
): provider is "ubuntu" | "e2b-desktop" => provider === "ubuntu" || provider === "e2b-desktop";

/** Pinned so live rankings do not shift when TypeSafe moves the `jev-latest` alias. */
export const defaultJevModel = "jev-1.13.0";

export const intelligenceKeyRequiredMessage =
  "이 데모는 CPK_INTELLIGENCE_API_KEY가 필요합니다. " +
  "오이 서버는 이 키 없이도 돌아가며, 대화는 오이 데이터베이스에 저장돼요. " +
  "안내: https://docs.copilotkit.ai/intelligence/connect-your-runtime";

export function required(name: string, message: string, value = process.env[name]): string {
  if (!value?.trim()) throw new Error(message);
  return value.trim();
}

/** CopilotKit Intelligence (클라우드 대화 목록)는 선택이에요. 키가 있으면 공백만 정리해요. */
export function optionalIntelligenceKey(value = process.env.CPK_INTELLIGENCE_API_KEY) {
  return value?.trim() || undefined;
}

/** Accept a full worker URL, or host:port from a platform that omits the scheme. */
export function browserWorkerUrl(value?: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.includes("://") ? trimmed : `http://${trimmed}`;
}

/** The data directory when DATA_DIR is unset, relative to `cwd`. */
export function defaultDataDir(cwd = process.cwd()): string {
  // Legacy names, kept so existing installs keep working: the newest existing one wins.
  for (const name of [".oi", ".openfuse", ".openmuse"])
    if (existsSync(resolve(cwd, name))) return name;
  return ".oi";
}

/** The access key from OI_ACCESS_KEY, else from its legacy names. */
export function accessKeyFromEnv(env: Record<string, string | undefined> = process.env) {
  // Legacy names, kept so existing installs keep working.
  return env.OI_ACCESS_KEY || env.OPENFUSE_ACCESS_KEY || env.OPENMUSE_ACCESS_KEY;
}

// Provider SDKs retry transient failures before the response starts, with
// exponential backoff: OpenAI and Anthropic retry HTTP 408, 409, 429, 5xx and
// connection errors and honor retry-after; Gemini retries 408, 429, 500, 502,
// 503 and 504. Other 4xx responses such as 400, 401 and 403 fail on the first
// attempt, and a stream that fails after it starts is not retried. External
// writes never re-fire here: they are dispatched outside the model loop through
// reviewed, idempotency-keyed actions.
export const MODEL_MAX_RETRIES = 2;
export function readConfig(): Config {
  const mode = process.env.WORKSPACE_MODE ?? "sample";
  if (mode !== "sample" && mode !== "live")
    throw new Error("WORKSPACE_MODE must be sample or live");
  const backend = process.env.AGENT_BACKEND ?? (mode === "sample" ? "sample" : "model");
  if (backend !== "sample" && backend !== "model" && backend !== "agui")
    throw new Error("AGENT_BACKEND must be sample, model or agui");
  if (mode === "live" && backend === "sample")
    throw new Error("Live workspaces cannot use the sample agent");
  const jevMode = process.env.JEV_MODE ?? "off";
  if (jevMode !== "off" && jevMode !== "sample" && jevMode !== "live")
    throw new Error("JEV_MODE must be off, sample or live");
  const typesafeApiKey = process.env.TYPESAFE_API_KEY?.trim();
  if (jevMode === "live" && !typesafeApiKey)
    throw new Error("JEV_MODE=live requires a nonblank TYPESAFE_API_KEY");
  const computerProvider = process.env.COMPUTER_PROVIDER?.trim() || "ubuntu";
  if (
    computerProvider !== "ubuntu" &&
    computerProvider !== "docker" &&
    computerProvider !== "e2b-desktop"
  )
    throw new Error("COMPUTER_PROVIDER must be ubuntu, docker or e2b-desktop");
  const desktopNetwork = process.env.COMPUTER_DESKTOP_NETWORK?.trim() || undefined;
  if (desktopNetwork && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(desktopNetwork))
    throw new Error("COMPUTER_DESKTOP_NETWORK is invalid");
  const desktopMemory = process.env.COMPUTER_DESKTOP_MEMORY?.trim() || "4g";
  if (!/^\d+(\.\d+)?[bkmg]?$/i.test(desktopMemory))
    throw new Error("COMPUTER_DESKTOP_MEMORY must look like 4g or 2048m");
  const desktopCpus = process.env.COMPUTER_DESKTOP_CPUS?.trim() || "2";
  if (!/^\d+(\.\d+)?$/.test(desktopCpus))
    throw new Error("COMPUTER_DESKTOP_CPUS must be a number such as 2 or 1.5");
  const desktopBind = process.env.COMPUTER_DESKTOP_BIND?.trim() || "127.0.0.1";
  if (!/^[0-9a-fA-F.:]+$/.test(desktopBind))
    throw new Error("COMPUTER_DESKTOP_BIND must be an IP address such as 127.0.0.1");
  const e2bApiKey = process.env.E2B_API_KEY?.trim();
  if (process.env.COMPUTER_ENABLED === "true" && computerProvider === "e2b-desktop") {
    if (!e2bApiKey)
      throw new Error("COMPUTER_PROVIDER=e2b-desktop requires a nonblank E2B_API_KEY");
    // Sandboxes are matched by metadata across the whole E2B team, and every default
    // install would otherwise derive the same deployment label from localhost:8787.
    if (!process.env.COMPUTER_DEPLOYMENT_ID?.trim())
      throw new Error(
        "COMPUTER_PROVIDER=e2b-desktop requires a unique COMPUTER_DEPLOYMENT_ID, e.g. from `openssl rand -hex 12`",
      );
  }
  const port = Number(process.env.PORT ?? 8787);
  const publicUrl = process.env.PUBLIC_API_URL ?? `http://localhost:${port}`;
  const config: Config = {
    mode,
    port,
    host: process.env.HOST ?? "127.0.0.1",
    publicUrl,
    dataDir: resolve(process.env.DATA_DIR ?? defaultDataDir()),
    databaseUrl: process.env.DATABASE_URL,
    accessKey: accessKeyFromEnv(),
    encryptionKey: process.env.TOKEN_ENCRYPTION_KEY,
    model: process.env.MODEL,
    jevMode,
    typesafeApiKey,
    jevModel: process.env.JEV_MODEL?.trim() || defaultJevModel,
    agentBackend: backend,
    agentUrl: process.env.AGENT_URL,
    agentToken: process.env.AGENT_TOKEN,
    intelligenceApiKey: optionalIntelligenceKey(),
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: `${publicUrl}/api/google/callback`,
    workerUrl: browserWorkerUrl(process.env.BROWSER_WORKER_URL),
    workerToken: process.env.WORKER_TOKEN,
    taskWorkerEnabled: process.env.TASK_WORKER_ENABLED !== "false",
    webSearchEnabled: process.env.WEB_SEARCH_ENABLED !== "false",
    computerEnabled: process.env.COMPUTER_ENABLED === "true",
    computerImage: process.env.COMPUTER_IMAGE,
    // A blank line from .env is unset; otherwise every such install would share one name.
    computerDeploymentId: process.env.COMPUTER_DEPLOYMENT_ID?.trim() || undefined,
    computerProvider,
    computerE2bTemplate: process.env.COMPUTER_E2B_TEMPLATE?.trim() || "desktop",
    e2bApiKey,
    computerDesktopNetwork: desktopNetwork,
    computerDesktopBind: desktopBind,
    computerDesktopMemory: desktopMemory,
    computerDesktopCpus: desktopCpus,
    mcpConfigFile: process.env.MCP_CONFIG?.trim()
      ? resolve(process.env.MCP_CONFIG.trim())
      : undefined,
    mcpStdioEnabled: process.env.MCP_STDIO !== "false",
    mcpDirectToolLimit: Math.max(0, Math.min(120, Number(process.env.MCP_DIRECT_TOOLS ?? 40) || 0)),
    allowedOrigins: (
      process.env.ALLOWED_ORIGINS ?? "http://localhost:8081,http://127.0.0.1:8081"
    ).split(","),
    // Only trust X-Forwarded-For/X-Real-IP when the deployment is known to sit
    // behind a proxy that sets them; otherwise a direct caller can spoof them.
    trustProxy: process.env.TRUST_PROXY === "true",
  };
  if (
    mode === "live" &&
    (!config.accessKey || config.accessKey.length < 24 || !config.encryptionKey)
  )
    throw new Error(
      "live 모드에는 OI_ACCESS_KEY(24자 이상)와 TOKEN_ENCRYPTION_KEY(32바이트 base64)가 필요합니다",
    );
  if (mode === "sample" && !["127.0.0.1", "localhost", "::1"].includes(config.host))
    throw new Error(
      "sample 모드는 이 컴퓨터에서만 열립니다. HOST는 127.0.0.1 같은 루프백 주소여야 합니다.",
    );
  return config;
}
