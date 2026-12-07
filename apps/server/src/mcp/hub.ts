import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  auth,
  type OAuthClientProvider,
  UnauthorizedError,
} from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type {
  OAuthClientInformationMixed,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  type CallToolResult,
  CallToolResultSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  available,
  createKoreaMcpServer,
  type KoreaKeys,
  koreaKeyNames,
  koreaKeysFromEnv,
  koreaStatus,
  koreaTools,
} from "../../../../packages/korea/src/index.ts";
import type { Config } from "../config.ts";
import type { Store } from "../db.ts";
import { AppError } from "../errors.ts";
import { mcpPresets } from "./presets.ts";
import { SecretBox } from "./secrets.ts";

/**
 * 오이의 MCP 허브: 어떤 MCP 서버든 연결해 그 도구를 에이전트에게 줍니다.
 *
 * - stdio: API 서버 컴퓨터에서 명령(npx, uvx, node, python 등)을 실행
 * - http: Streamable HTTP(실패하면 SSE로 재시도), 헤더 토큰 또는 OAuth 로그인
 * - sse: 옛 HTTP+SSE 방식
 * - 내장 "korea": 정부24·네이버·카카오 등 한국 서비스 (프로세스 안에서 바로 연결)
 *
 * 서버 목록은 세 곳에서 옵니다: 내장 서버, MCP_CONFIG 파일(Claude Desktop 형식), 앱에서 추가한 서버.
 * 헤더와 환경 변수 값은 암호화해 저장하고 API 응답에는 이름만 내보냅니다.
 */

export type McpTransportKind = "stdio" | "http" | "sse";
export type McpMode = "auto" | "readonly";
const nameKey = /^[A-Za-z_][A-Za-z0-9_]*$/;
const headerKey = /^[A-Za-z0-9-]{1,100}$/;

export const mcpServerInputSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    transport: z.enum(["stdio", "http", "sse"]),
    command: z.string().trim().min(1).max(500).optional(),
    args: z.array(z.string().max(4000)).max(64).default([]),
    env: z.record(z.string().regex(nameKey), z.string().max(8000)).optional(),
    cwd: z.string().trim().max(1000).optional(),
    url: z
      .url({ protocol: /^https?$/ })
      .max(2000)
      .optional(),
    headers: z.record(z.string().regex(headerKey), z.string().max(8000)).optional(),
    oauth: z.boolean().default(false),
    enabled: z.boolean().default(true),
    mode: z.enum(["auto", "readonly"]).default("auto"),
    preset: z.string().max(60).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.transport === "stdio" && !value.command)
      ctx.addIssue({
        code: "custom",
        path: ["command"],
        message: "실행 명령을 넣어 주세요",
      });
    if (value.transport !== "stdio" && !value.url)
      ctx.addIssue({ code: "custom", path: ["url"], message: "서버 주소를 넣어 주세요" });
  });
export type McpServerInput = z.input<typeof mcpServerInputSchema>;
export const mcpServerUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  enabled: z.boolean().optional(),
  mode: z.enum(["auto", "readonly"]).optional(),
  command: z.string().trim().min(1).max(500).optional(),
  args: z.array(z.string().max(4000)).max(64).optional(),
  cwd: z.string().trim().max(1000).optional(),
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .optional(),
  env: z.record(z.string().regex(nameKey), z.string().max(8000)).optional(),
  headers: z.record(z.string().regex(headerKey), z.string().max(8000)).optional(),
  oauth: z.boolean().optional(),
});

/** Claude Desktop / Cursor style: { "mcpServers": { "name": { command, args, env } | { url, headers } } } */
export const mcpConfigFileSchema = z.object({
  mcpServers: z.record(
    z.string().min(1).max(60),
    z.object({
      command: z.string().optional(),
      args: z.array(z.string()).optional(),
      env: z.record(z.string(), z.string()).optional(),
      cwd: z.string().optional(),
      url: z.string().optional(),
      serverUrl: z.string().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      type: z.string().optional(),
      transport: z.string().optional(),
      disabled: z.boolean().optional(),
      oauth: z.boolean().optional(),
      mode: z.enum(["auto", "readonly"]).optional(),
    }),
  ),
});

interface StoredServer {
  id: string;
  name: string;
  transport: McpTransportKind;
  command?: string;
  args: string[];
  cwd?: string;
  url?: string;
  oauth: boolean;
  enabled: boolean;
  mode: McpMode;
  preset?: string;
  envKeys: string[];
  headerKeys: string[];
  /** Sealed { env, headers }. */
  secret?: string;
  createdAt: string;
  updatedAt: string;
}
export interface McpServerConfig extends Omit<StoredServer, "secret"> {
  source: "builtin" | "file" | "user";
  env: Record<string, string>;
  headers: Record<string, string>;
}
export type McpStatus = "disabled" | "connecting" | "connected" | "error" | "auth_required";
export interface McpToolInfo {
  serverId: string;
  serverName: string;
  mode: McpMode;
  tool: Tool;
  readOnly: boolean;
}
interface Connection {
  fingerprint: string;
  status: McpStatus;
  client?: Client;
  tools: Tool[];
  error?: string;
  authUrl?: string;
  stderr: string;
  promise?: Promise<void>;
  connectedAt?: number;
}

const connectMs = 25_000;
const callMs = 180_000;
const koreaId = "korea";
const readVerb =
  /^(get|list|search|read|fetch|query|find|lookup|describe|show|view|retrieve|check|count|browse|status|inspect|explain|summarize|translate|convert|calculate|resolve|lookup)$/;
const writeVerb =
  /^(create|update|delete|remove|send|post|put|patch|write|add|set|move|rename|merge|close|archive|publish|submit|upload|execute|exec|run|invoke|insert|edit|reply|comment|cancel|approve|pay|transfer|buy|order|book|push|commit|deploy|kill|stop|start|install|drop|grant|revoke|invite|share|schedule)$/;

/** Read-only by annotation, or by a read-style name when the server says nothing. */
export function isReadOnlyTool(tool: Pick<Tool, "name" | "annotations">) {
  const hints = tool.annotations;
  if (hints?.readOnlyHint === true) return true;
  if (hints?.readOnlyHint === false || hints?.destructiveHint === true) return false;
  const words = tool.name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.some((word) => writeVerb.test(word))) return false;
  return words.slice(0, 2).some((word) => readVerb.test(word));
}

/** Resolves with `work`, or rejects after `ms` without keeping the process alive. */
function deadline<T>(work: Promise<T>, ms: number, message: string) {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
      timer.unref();
    }),
  ]).finally(() => clearTimeout(timer));
}

const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);

/** OAuth state for remote MCP servers, persisted per owner and server. */
interface OAuthRecord {
  id: string;
  secret?: string;
}
interface OAuthSecret {
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  verifier?: string;
}

export class McpHub {
  private readonly connections = new Map<string, Connection>();
  /** OAuth `state` → who started the login, kept in memory for 15 minutes. */
  private readonly pendingLogins = new Map<
    string,
    { owner: string; serverId: string; expiresAt: number }
  >();
  readonly secrets: SecretBox;
  private readonly envKorea: KoreaKeys;
  constructor(
    private readonly db: Store,
    private readonly config: Config,
    options: { koreaEnv?: KoreaKeys } = {},
  ) {
    this.secrets = new SecretBox(config);
    this.envKorea = options.koreaEnv ?? koreaKeysFromEnv();
  }

  // ---------- 한국 서비스 키 ----------
  /** Keys from the environment win over keys saved in the app. */
  async koreaKeys(owner: string): Promise<KoreaKeys> {
    const record = await this.db.get<{ id: string; secret?: string }>(
      owner,
      "connector-secrets",
      koreaId,
    );
    const saved = await this.secrets.open<KoreaKeys>(record?.secret, {});
    return { ...saved, ...this.envKorea };
  }
  async koreaOverview(owner: string) {
    const keys = await this.koreaKeys(owner);
    return {
      keys: koreaKeyNames.map((name) => ({
        name,
        configured: Boolean(keys[name]),
        fromEnvironment: Boolean(this.envKorea[name]),
      })),
      status: koreaStatus(keys),
      tools: koreaTools.map((tool) => ({
        name: tool.name,
        title: tool.title,
        requires: tool.requires,
        available: available(tool, keys),
      })),
    };
  }
  /** Set (non-empty) or clear (empty string) app-saved keys; environment keys are untouched. */
  async setKoreaKeys(owner: string, changes: Record<string, string>) {
    const record = await this.db.get<{ id: string; secret?: string }>(
      owner,
      "connector-secrets",
      koreaId,
    );
    const saved = await this.secrets.open<KoreaKeys>(record?.secret, {});
    for (const [name, value] of Object.entries(changes)) {
      if (!koreaKeyNames.includes(name as never))
        throw new AppError(`알 수 없는 인증키예요: ${name}`, 422);
      const trimmed = value.trim();
      if (trimmed.length > 500) throw new AppError(`${name} 값이 너무 길어요`, 422);
      if (trimmed) saved[name as keyof KoreaKeys] = trimmed;
      else delete saved[name as keyof KoreaKeys];
    }
    await this.db.put(owner, "connector-secrets", {
      id: koreaId,
      secret: await this.secrets.seal(saved),
    });
    await this.reset(owner, koreaId);
    return this.koreaOverview(owner);
  }

  // ---------- 서버 목록 ----------
  private async fileServers(): Promise<McpServerConfig[]> {
    const path = this.config.mcpConfigFile;
    if (!path) return [];
    let parsed: z.infer<typeof mcpConfigFileSchema>;
    try {
      parsed = mcpConfigFileSchema.parse(JSON.parse(await readFile(path, "utf8")));
    } catch (error) {
      console.warn(
        `[오이] MCP_CONFIG(${path})를 읽지 못했습니다: ${error instanceof Error ? error.message : error}`,
      );
      return [];
    }
    return Object.entries(parsed.mcpServers).map(([name, entry]) => {
      const url = entry.url ?? entry.serverUrl;
      const kind = (entry.type ?? entry.transport ?? "").toLowerCase();
      return {
        id: `file:${name}`,
        name,
        source: "file" as const,
        transport: url ? (kind === "sse" ? "sse" : "http") : "stdio",
        command: entry.command,
        args: entry.args ?? [],
        cwd: entry.cwd,
        url,
        oauth: entry.oauth ?? false,
        enabled: !entry.disabled,
        mode: entry.mode ?? "auto",
        envKeys: Object.keys(entry.env ?? {}),
        headerKeys: Object.keys(entry.headers ?? {}),
        env: entry.env ?? {},
        headers: entry.headers ?? {},
        createdAt: "",
        updatedAt: "",
      };
    });
  }
  private async builtin(owner: string): Promise<McpServerConfig> {
    const setting = await this.db.get<{ id: string; enabled: boolean; mode?: McpMode }>(
      owner,
      "mcp-builtin",
      koreaId,
    );
    return {
      id: koreaId,
      name: "한국 서비스 (기본 제공)",
      source: "builtin",
      transport: "stdio",
      args: [],
      oauth: false,
      enabled: setting?.enabled ?? true,
      mode: setting?.mode ?? "auto",
      envKeys: [],
      headerKeys: [],
      env: {},
      headers: {},
      createdAt: "",
      updatedAt: "",
    };
  }
  async servers(owner: string): Promise<McpServerConfig[]> {
    const stored = await this.db.list<StoredServer>(owner, "mcp-servers");
    const user = await Promise.all(
      stored.map(async (server) => {
        const secret = await this.secrets.open<{
          env: Record<string, string>;
          headers: Record<string, string>;
        }>(server.secret, { env: {}, headers: {} });
        const { secret: _, ...rest } = server;
        return { ...rest, source: "user" as const, env: secret.env, headers: secret.headers };
      }),
    );
    user.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return [await this.builtin(owner), ...(await this.fileServers()), ...user];
  }
  private async server(owner: string, id: string) {
    const found = (await this.servers(owner)).find((server) => server.id === id);
    if (!found) throw new AppError("연결된 서비스를 찾지 못했어요", 404);
    return found;
  }

  /** What the app shows: configuration without secret values, plus live status and tools. */
  async overview(owner: string, options: { connect?: boolean } = {}) {
    const servers = await this.servers(owner);
    if (options.connect)
      await Promise.allSettled(
        servers.filter((s) => s.enabled).map((s) => this.ensure(owner, s).catch(() => {})),
      );
    return {
      stdioEnabled: this.config.mcpStdioEnabled !== false,
      oauthRedirectUrl: this.redirectUrl(),
      presets: mcpPresets,
      servers: servers.map((server) => {
        const connection = this.connections.get(`${owner}:${server.id}`);
        const status: McpStatus = !server.enabled
          ? "disabled"
          : (connection?.status ?? "connecting");
        return {
          id: server.id,
          name: server.name,
          source: server.source,
          transport: server.transport,
          command: server.command,
          args: server.args,
          cwd: server.cwd,
          url: server.url,
          oauth: server.oauth,
          enabled: server.enabled,
          mode: server.mode,
          preset: server.preset,
          envKeys: Object.keys(server.env),
          headerKeys: Object.keys(server.headers),
          status,
          error: server.enabled ? connection?.error : undefined,
          authUrl: connection?.authUrl,
          stderr: connection?.status === "error" ? connection.stderr.slice(-1500) : undefined,
          tools: (connection?.tools ?? []).map((tool) => ({
            name: tool.name,
            title: tool.title ?? tool.annotations?.title,
            description: tool.description?.slice(0, 300),
            readOnly: isReadOnlyTool(tool),
          })),
        };
      }),
    };
  }

  async add(owner: string, raw: unknown) {
    const input = mcpServerInputSchema.parse(raw);
    this.assertAllowed(input.transport);
    const now = new Date().toISOString();
    const id = randomUUID();
    const existing = await this.servers(owner);
    if (existing.some((server) => server.name === input.name))
      throw new AppError("같은 이름의 서비스가 이미 있어요. 다른 이름을 써 주세요.", 409);
    await this.db.put<StoredServer>(owner, "mcp-servers", {
      id,
      name: input.name,
      transport: input.transport,
      command: input.transport === "stdio" ? input.command : undefined,
      args: input.transport === "stdio" ? input.args : [],
      cwd: input.cwd || undefined,
      url: input.transport === "stdio" ? undefined : input.url,
      oauth: input.transport !== "stdio" && input.oauth,
      enabled: input.enabled,
      mode: input.mode,
      preset: input.preset,
      envKeys: Object.keys(input.env ?? {}),
      headerKeys: Object.keys(input.headers ?? {}),
      secret: await this.secrets.seal({ env: input.env ?? {}, headers: input.headers ?? {} }),
      createdAt: now,
      updatedAt: now,
    });
    return id;
  }
  /** Import a pasted Claude Desktop style config; returns the names added and skipped. */
  async import(owner: string, raw: unknown) {
    const parsed = mcpConfigFileSchema.parse(typeof raw === "string" ? JSON.parse(raw) : raw);
    const names = new Set((await this.servers(owner)).map((server) => server.name));
    const added: string[] = [],
      skipped: { name: string; reason: string }[] = [];
    for (const [name, entry] of Object.entries(parsed.mcpServers)) {
      if (names.has(name)) {
        skipped.push({ name, reason: "같은 이름이 이미 있어요" });
        continue;
      }
      const url = entry.url ?? entry.serverUrl;
      const kind = (entry.type ?? entry.transport ?? "").toLowerCase();
      try {
        await this.add(owner, {
          name,
          transport: url ? (kind === "sse" ? "sse" : "http") : "stdio",
          command: entry.command,
          args: entry.args ?? [],
          env: entry.env,
          cwd: entry.cwd,
          url,
          headers: entry.headers,
          oauth: entry.oauth ?? false,
          enabled: !entry.disabled,
          mode: entry.mode ?? "auto",
        });
        added.push(name);
        names.add(name);
      } catch (error) {
        skipped.push({
          name,
          reason: error instanceof Error ? error.message : "추가하지 못했어요",
        });
      }
    }
    return { added, skipped };
  }
  async update(owner: string, id: string, raw: unknown) {
    const changes = mcpServerUpdateSchema.parse(raw);
    if (id === koreaId) {
      const current = await this.builtin(owner);
      await this.db.put(owner, "mcp-builtin", {
        id: koreaId,
        enabled: changes.enabled ?? current.enabled,
        mode: changes.mode ?? current.mode,
      });
      await this.reset(owner, id);
      return;
    }
    if (id.startsWith("file:"))
      throw new AppError("설정 파일로 추가한 서비스는 그 파일에서 바꿔 주세요", 409);
    const stored = await this.db.get<StoredServer>(owner, "mcp-servers", id);
    if (!stored) throw new AppError("연결된 서비스를 찾지 못했어요", 404);
    const secret = await this.secrets.open(stored.secret, {
      env: {} as Record<string, string>,
      headers: {} as Record<string, string>,
    });
    const env = changes.env ?? secret.env,
      headers = changes.headers ?? secret.headers;
    const next: StoredServer = {
      ...stored,
      name: changes.name ?? stored.name,
      enabled: changes.enabled ?? stored.enabled,
      mode: changes.mode ?? stored.mode,
      command: stored.transport === "stdio" ? (changes.command ?? stored.command) : undefined,
      args: stored.transport === "stdio" ? (changes.args ?? stored.args) : [],
      cwd: changes.cwd ?? stored.cwd,
      url: stored.transport === "stdio" ? undefined : (changes.url ?? stored.url),
      oauth: stored.transport !== "stdio" && (changes.oauth ?? stored.oauth),
      envKeys: Object.keys(env),
      headerKeys: Object.keys(headers),
      secret: await this.secrets.seal({ env, headers }),
      updatedAt: new Date().toISOString(),
    };
    await this.db.put(owner, "mcp-servers", next);
    await this.reset(owner, id);
  }
  async remove(owner: string, id: string) {
    if (id === koreaId || id.startsWith("file:"))
      throw new AppError("기본 제공 서비스와 설정 파일로 추가한 서비스는 끄기만 할 수 있어요", 409);
    await this.db.remove(owner, "mcp-servers", id);
    await this.db.remove(owner, "mcp-oauth", id);
    await this.reset(owner, id);
  }
  /** Drop the live connection; the next use connects again with the current settings. */
  async reset(owner: string, id: string) {
    const key = `${owner}:${id}`;
    const connection = this.connections.get(key);
    this.connections.delete(key);
    await connection?.client?.close().catch(() => {});
  }
  async close() {
    const all = [...this.connections.values()];
    this.connections.clear();
    await Promise.allSettled(all.map((connection) => connection.client?.close()));
  }

  // ---------- 연결 ----------
  private assertAllowed(transport: McpTransportKind) {
    if (transport === "stdio" && this.config.mcpStdioEnabled === false)
      throw new AppError(
        "이 서버에서는 실행 명령으로 연결하는 서비스를 쓸 수 없어요. 서버 주소로 연결하는 서비스를 써 주세요.",
        403,
      );
  }
  private async ensure(owner: string, server: McpServerConfig): Promise<Connection> {
    const key = `${owner}:${server.id}`;
    const koreaKeys = server.id === koreaId ? await this.koreaKeys(owner) : undefined;
    const print = fingerprint({
      server,
      korea: koreaKeys ? Object.keys(koreaKeys).sort() : undefined,
    });
    let connection = this.connections.get(key);
    if (connection && connection.fingerprint !== print) {
      await this.reset(owner, server.id);
      connection = undefined;
    }
    if (connection?.promise) await connection.promise;
    if (connection?.status === "connected" || connection?.status === "auth_required")
      return connection;
    // A failed connection is retried at most every 30 seconds.
    if (
      connection?.status === "error" &&
      connection.connectedAt &&
      Date.now() - connection.connectedAt < 30_000
    )
      return connection;
    const fresh: Connection = { fingerprint: print, status: "connecting", tools: [], stderr: "" };
    this.connections.set(key, fresh);
    fresh.promise = this.open(owner, server, fresh, koreaKeys)
      .catch((error: unknown) => {
        fresh.status = fresh.status === "auth_required" ? "auth_required" : "error";
        if (fresh.status === "error")
          fresh.error = error instanceof Error ? error.message : "연결하지 못했어요";
        void fresh.client?.close().catch(() => {});
        fresh.client = undefined;
      })
      .finally(() => {
        fresh.promise = undefined;
        fresh.connectedAt = Date.now();
      });
    await fresh.promise;
    return fresh;
  }
  private async open(
    owner: string,
    server: McpServerConfig,
    connection: Connection,
    koreaKeys?: KoreaKeys,
  ) {
    const client = new Client({ name: "oi", title: "오이", version: "0.1.0" });
    connection.client = client;
    const withTimeout = <T>(work: Promise<T>) =>
      deadline(work, connectMs, "25초 동안 응답이 없어서 연결하지 못했어요");
    if (server.id === koreaId) {
      const keys = koreaKeys ?? {};
      const mcp = createKoreaMcpServer(() => keys, { onlyAvailable: true });
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverSide);
      await client.connect(clientSide);
    } else if (server.transport === "stdio") {
      this.assertAllowed("stdio");
      const transport = new StdioClientTransport({
        command: server.command ?? "",
        args: server.args,
        env: { ...getDefaultEnvironment(), ...server.env },
        cwd: server.cwd || undefined,
        stderr: "pipe",
      });
      transport.stderr?.on("data", (chunk: Buffer) => {
        connection.stderr = (connection.stderr + chunk.toString("utf8")).slice(-4000);
      });
      await withTimeout(client.connect(transport));
    } else {
      const provider = server.oauth ? this.oauthProvider(owner, server) : undefined;
      const url = new URL(server.url ?? "");
      const requestInit = { headers: server.headers };
      const sse = () =>
        new SSEClientTransport(url, {
          requestInit,
          authProvider: provider,
          eventSourceInit: {
            fetch: (input, init) =>
              fetch(input, {
                ...init,
                headers: { ...(init?.headers as Record<string, string>), ...server.headers },
              }),
          },
        });
      try {
        await withTimeout(
          client.connect(
            server.transport === "sse"
              ? sse()
              : (new StreamableHTTPClientTransport(url, {
                  requestInit,
                  authProvider: provider,
                }) as Transport),
          ),
        );
      } catch (error) {
        if (error instanceof UnauthorizedError || provider?.pendingUrl) {
          connection.status = "auth_required";
          connection.authUrl = provider?.pendingUrl;
          connection.error = server.oauth
            ? "로그인이 필요해요. '로그인하고 허용하기'를 눌러 주세요."
            : "인증이 필요해요. 인증키를 넣거나 서비스 계정 로그인을 켜 주세요.";
          throw error;
        }
        if (server.transport !== "http") throw error;
        // Older servers only speak HTTP+SSE.
        await client.close().catch(() => {});
        const fallback = new Client({ name: "oi", title: "오이", version: "0.1.0" });
        connection.client = fallback;
        await withTimeout(fallback.connect(sse()));
      }
    }
    const active = connection.client as Client;
    const tools: Tool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await withTimeout(active.listTools(cursor ? { cursor } : {}));
      tools.push(...result.tools);
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    connection.tools = tools;
    connection.status = "connected";
    connection.error = undefined;
    connection.authUrl = undefined;
    active.onclose = () => {
      if (connection.status === "connected") {
        connection.status = "error";
        connection.error = "연결이 끊어졌어요. 다음에 쓸 때 다시 연결할게요.";
        connection.connectedAt = 0;
      }
    };
  }

  /** Enabled tools across servers; slow servers are skipped after `budgetMs` (they keep connecting). */
  async tools(owner: string, options: { readOnlyOnly?: boolean; budgetMs?: number } = {}) {
    const servers = (await this.servers(owner)).filter((server) => server.enabled);
    await deadline(
      Promise.allSettled(servers.map((server) => this.ensure(owner, server))),
      options.budgetMs ?? 8000,
      "budget",
    ).catch(() => {});
    const list: McpToolInfo[] = [];
    for (const server of servers) {
      const connection = this.connections.get(`${owner}:${server.id}`);
      if (connection?.status !== "connected") continue;
      for (const tool of connection.tools) {
        const readOnly = isReadOnlyTool(tool);
        if ((options.readOnlyOnly || server.mode === "readonly") && !readOnly) continue;
        list.push({
          serverId: server.id,
          serverName: server.name,
          mode: server.mode,
          tool,
          readOnly,
        });
      }
    }
    return list;
  }

  async call(
    owner: string,
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    options: { signal?: AbortSignal; readOnlyOnly?: boolean } = {},
  ): Promise<CallToolResult> {
    const server = await this.server(owner, serverId);
    if (!server.enabled) throw new AppError(`${server.name} 연결이 꺼져 있어요`, 409);
    const connection = await this.ensure(owner, server);
    if (connection.status !== "connected" || !connection.client)
      throw new AppError(connection.error ?? `${server.name}에 연결하지 못했어요`, 503);
    const tool = connection.tools.find((item) => item.name === name);
    if (!tool) throw new AppError(`${server.name}에는 ${name} 기능이 없어요`, 404);
    if ((options.readOnlyOnly || server.mode === "readonly") && !isReadOnlyTool(tool))
      throw new AppError(
        `${name}은(는) 내용을 바꿀 수 있는 기능이라 ${server.mode === "readonly" ? "보기만 허용한 연결" : "백그라운드 작업"}에서는 쓸 수 없어요`,
        403,
      );
    return (await connection.client.callTool({ name, arguments: args }, CallToolResultSchema, {
      signal: options.signal,
      timeout: callMs,
      resetTimeoutOnProgress: true,
    })) as CallToolResult;
  }

  // ---------- OAuth (원격 MCP 서버 로그인) ----------
  redirectUrl() {
    return `${this.config.publicUrl.replace(/\/$/, "")}/api/mcp/oauth/callback`;
  }
  private oauthProvider(owner: string, server: McpServerConfig) {
    const hub = this;
    const load = async () =>
      hub.secrets.open<OAuthSecret>(
        (await hub.db.get<OAuthRecord>(owner, "mcp-oauth", server.id))?.secret,
        {},
      );
    const save = async (change: Partial<OAuthSecret>) => {
      const current = await load();
      await hub.db.put<OAuthRecord>(owner, "mcp-oauth", {
        id: server.id,
        secret: await hub.secrets.seal({ ...current, ...change }),
      });
    };
    const provider: OAuthClientProvider & { pendingUrl?: string } = {
      get redirectUrl() {
        return hub.redirectUrl();
      },
      get clientMetadata() {
        return {
          client_name: "오이 (Oi)",
          redirect_uris: [hub.redirectUrl()],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        };
      },
      state() {
        const state = randomBytes(24).toString("base64url");
        for (const [key, value] of hub.pendingLogins)
          if (value.expiresAt < Date.now()) hub.pendingLogins.delete(key);
        hub.pendingLogins.set(state, {
          owner,
          serverId: server.id,
          expiresAt: Date.now() + 15 * 60_000,
        });
        return state;
      },
      clientInformation: async () => (await load()).client,
      saveClientInformation: (client) => save({ client }),
      tokens: async () => (await load()).tokens,
      saveTokens: (tokens) => save({ tokens }),
      redirectToAuthorization(url) {
        provider.pendingUrl = url.toString();
      },
      saveCodeVerifier: (verifier) => save({ verifier }),
      codeVerifier: async () => {
        const verifier = (await load()).verifier;
        if (!verifier) throw new Error("로그인을 처음부터 다시 해 주세요");
        return verifier;
      },
      invalidateCredentials: async (scope) => {
        const current = await load();
        if (scope === "all")
          return save({ client: undefined, tokens: undefined, verifier: undefined });
        if (scope === "tokens") return save({ ...current, tokens: undefined });
        if (scope === "client") return save({ ...current, client: undefined });
        if (scope === "verifier") return save({ ...current, verifier: undefined });
      },
    };
    return provider;
  }
  /** Browser redirect target after the user approves a remote MCP server. */
  async finishLogin(state: string, code: string) {
    const pending = this.pendingLogins.get(state);
    this.pendingLogins.delete(state);
    if (!pending || pending.expiresAt < Date.now())
      throw new AppError("로그인 시간이 지났어요. 앱에서 다시 시도해 주세요.", 400);
    const server = await this.server(pending.owner, pending.serverId);
    const result = await auth(this.oauthProvider(pending.owner, server), {
      serverUrl: server.url ?? "",
      authorizationCode: code,
    });
    if (result !== "AUTHORIZED") throw new AppError("로그인을 마치지 못했어요", 502);
    await this.reset(pending.owner, server.id);
    return server.name;
  }
  /** Forget a remote server's OAuth tokens so the next connection asks to sign in again. */
  async logout(owner: string, id: string) {
    await this.db.remove(owner, "mcp-oauth", id);
    await this.reset(owner, id);
  }
}
