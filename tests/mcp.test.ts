import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { Config } from "../apps/server/src/config.ts";
import { createStore, type Store } from "../apps/server/src/db.ts";
import { mcpAgentTools, mcpToolName, toolResultParts } from "../apps/server/src/mcp/agent-tools.ts";
import { isReadOnlyTool, McpHub } from "../apps/server/src/mcp/hub.ts";

const owner = "local-user";
let db: Store, directory: string, config: Config, http: Server, httpUrl: string;

/** A real Streamable HTTP MCP server with one read and one write tool, behind a bearer token. */
function startHttpServer() {
  return new Promise<void>((ready) => {
    http = createServer(async (req, res) => {
      if (req.headers.authorization !== "Bearer test-token") {
        res.writeHead(401).end("unauthorized");
        return;
      }
      const server = new McpServer({ name: "fixture", version: "1.0.0" });
      server.registerTool(
        "list_notes",
        { description: "List notes", inputSchema: z.object({ tag: z.string().optional() }) },
        async ({ tag }) => ({ content: [{ type: "text", text: `notes:${tag ?? "all"}` }] }),
      );
      server.registerTool(
        "create_note",
        { description: "Create a note", inputSchema: z.object({ text: z.string() }) },
        async ({ text }) => ({ content: [{ type: "text", text: `created:${text}` }] }),
      );
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
      await transport.handleRequest(req, res, body);
    });
    http.listen(0, "127.0.0.1", () => {
      const address = http.address();
      httpUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/mcp`;
      ready();
    });
  });
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "oi-mcp-"));
  db = await createStore();
  config = {
    mode: "sample",
    port: 8787,
    host: "127.0.0.1",
    publicUrl: "http://localhost:8787",
    dataDir: directory,
    agentBackend: "sample",
    googleRedirectUri: "",
    allowedOrigins: [],
  };
  await startHttpServer();
});
after(async () => {
  http.close();
  await db.close();
  await rm(directory, { recursive: true, force: true });
});

test("the built-in Korean server is connected in-process and explains missing keys", async () => {
  const hub = new McpHub(db, config, { koreaEnv: {} });
  try {
    const tools = await hub.tools(owner);
    const names = tools.filter((t) => t.serverId === "korea").map((t) => t.tool.name);
    assert.ok(names.includes("korea_connector_status"));
    assert.ok(names.includes("upbit_ticker"), "keyless tools are always offered");
    assert.ok(!names.includes("gov24_search_services"), "tools without their key are hidden");
    const status = await hub.call(owner, "korea", "korea_connector_status", {});
    const text = status.content[0]?.type === "text" ? status.content[0].text : "";
    assert.match(text, /DATA_GO_KR_API_KEY/);
    assert.match(text, /data\.go\.kr/);

    await hub.setKoreaKeys(owner, { DATA_GO_KR_API_KEY: "fixture-key" });
    const after = (await hub.tools(owner)).map((t) => t.tool.name);
    assert.ok(after.includes("gov24_search_services"), "saving a key reconnects with its tools");
    const overview = await hub.koreaOverview(owner);
    assert.equal(overview.keys.find((k) => k.name === "DATA_GO_KR_API_KEY")?.configured, true);
    assert.doesNotMatch(
      JSON.stringify(overview),
      /fixture-key/,
      "key values never leave the server",
    );
    await hub.setKoreaKeys(owner, { DATA_GO_KR_API_KEY: "" });
    assert.ok(!(await hub.tools(owner)).some((t) => t.tool.name === "gov24_search_services"));
  } finally {
    await hub.close();
  }
});

test("environment keys win over saved keys", async () => {
  const hub = new McpHub(db, config, { koreaEnv: { NAVER_CLIENT_ID: "env-id" } });
  try {
    await hub.setKoreaKeys(owner, { NAVER_CLIENT_ID: "saved-id" });
    assert.equal((await hub.koreaKeys(owner)).NAVER_CLIENT_ID, "env-id");
    const key = (await hub.koreaOverview(owner)).keys.find((k) => k.name === "NAVER_CLIENT_ID");
    assert.equal(key?.fromEnvironment, true);
    await hub.setKoreaKeys(owner, { NAVER_CLIENT_ID: "" });
  } finally {
    await hub.close();
  }
});

test("a remote Streamable HTTP server connects with a header token and keeps it secret", async () => {
  const hub = new McpHub(db, config, { koreaEnv: {} });
  try {
    const id = await hub.add(owner, {
      name: "노트",
      transport: "http",
      url: httpUrl,
      headers: { Authorization: "Bearer test-token" },
    });
    const overview = await hub.overview(owner, { connect: true });
    const server = overview.servers.find((s) => s.id === id);
    assert.equal(server?.status, "connected", server?.error);
    assert.deepEqual(server?.headerKeys, ["Authorization"]);
    assert.doesNotMatch(JSON.stringify(overview), /test-token/);
    assert.deepEqual(
      server?.tools.map((t) => [t.name, t.readOnly]),
      [
        ["list_notes", true],
        ["create_note", false],
      ],
    );
    const listed = await hub.call(owner, id, "list_notes", { tag: "할일" });
    assert.deepEqual(listed.content, [{ type: "text", text: "notes:할일" }]);

    // Background tasks and read-only servers never get write tools.
    const taskTools = await hub.tools(owner, { readOnlyOnly: true });
    assert.ok(!taskTools.some((t) => t.tool.name === "create_note"));
    await assert.rejects(
      hub.call(owner, id, "create_note", { text: "x" }, { readOnlyOnly: true }),
      /내용을 바꿀 수 있는 기능/,
    );
    await hub.update(owner, id, { mode: "readonly" });
    assert.ok(!(await hub.tools(owner)).some((t) => t.tool.name === "create_note"));
    await hub.update(owner, id, { mode: "auto" });

    // A wrong token is reported as needing authentication, not as a crash.
    await hub.update(owner, id, { headers: { Authorization: "Bearer wrong" } });
    const failed = (await hub.overview(owner, { connect: true })).servers.find((s) => s.id === id);
    assert.notEqual(failed?.status, "connected");
    await hub.remove(owner, id);
  } finally {
    await hub.close();
  }
});

test("stdio servers run as local commands, and the Korean connector runs standalone", async () => {
  const hub = new McpHub(db, config, { koreaEnv: {} });
  try {
    const id = await hub.add(owner, {
      name: "한국 단독",
      transport: "stdio",
      command: process.execPath,
      args: ["--import", "tsx", resolve("packages/korea/src/stdio.ts")],
      env: { KOSIS_API_KEY: "kosis-fixture" },
    });
    const server = (await hub.overview(owner, { connect: true })).servers.find((s) => s.id === id);
    assert.equal(server?.status, "connected", `${server?.error} ${server?.stderr}`);
    assert.ok(server?.tools.some((t) => t.name === "gov24_search_services"));
    const result = await hub.call(owner, id, "korea_connector_status", {});
    const text = result.content[0]?.type === "text" ? result.content[0].text : "";
    assert.match(text, /"키":"KOSIS_API_KEY","이름":"KOSIS 인증키","연결됨":true/);
    await hub.remove(owner, id);

    const locked = new McpHub(db, { ...config, mcpStdioEnabled: false }, { koreaEnv: {} });
    await assert.rejects(
      locked.add(owner, { name: "막힘", transport: "stdio", command: "node" }),
      /실행 명령으로 연결하는 서비스를 쓸 수 없어요/,
    );
    await locked.close();
  } finally {
    await hub.close();
  }
});

test("Claude Desktop configs import, and MCP_CONFIG files are listed read-only", async () => {
  const file = join(directory, "mcp.json");
  await writeFile(
    file,
    JSON.stringify({
      mcpServers: { 파일서버: { url: httpUrl, headers: { Authorization: "Bearer test-token" } } },
    }),
  );
  const hub = new McpHub(db, { ...config, mcpConfigFile: file }, { koreaEnv: {} });
  try {
    const result = await hub.import(
      owner,
      JSON.stringify({
        mcpServers: {
          memory: {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-memory"],
            disabled: true,
          },
          remote: { type: "sse", url: "https://example.invalid/sse" },
        },
      }),
    );
    assert.deepEqual(result.added, ["memory", "remote"]);
    const again = await hub.import(
      owner,
      JSON.stringify({ mcpServers: { memory: { command: "npx" } } }),
    );
    assert.equal(again.skipped[0]?.name, "memory");
    const servers = (await hub.overview(owner, { connect: false })).servers;
    assert.deepEqual(
      servers.map((s) => [s.name, s.source, s.transport, s.enabled]),
      [
        ["한국 서비스 (기본 제공)", "builtin", "stdio", true],
        ["파일서버", "file", "http", true],
        ["memory", "user", "stdio", false],
        ["remote", "user", "sse", true],
      ],
    );
    await assert.rejects(hub.remove(owner, "file:파일서버"), /끄기만/);
    await assert.rejects(hub.remove(owner, "korea"), /끄기만/);
    for (const server of servers.filter((s) => s.source === "user"))
      await hub.remove(owner, server.id);
  } finally {
    await hub.close();
  }
});

test("agent tools: direct MCP tools up to the limit, the rest through find and call", async () => {
  const hub = new McpHub(db, config, { koreaEnv: {} });
  try {
    const id = await hub.add(owner, {
      name: "Notes Server",
      transport: "http",
      url: httpUrl,
      headers: { Authorization: "Bearer test-token" },
    });
    const all = await mcpAgentTools(hub, owner, { scope: "chat", directLimit: 100 });
    const names = all.tools.map((t) => t.name);
    assert.ok(names.includes("Notes_Server__create_note"));
    assert.ok(names.includes("kr__korea_connector_status"));
    assert.ok(names.includes("mcp_find_tools") && names.includes("mcp_call_tool"));
    assert.match(all.instructions, /확인/);

    const few = await mcpAgentTools(hub, owner, { scope: "chat", directLimit: 1 });
    assert.equal(few.tools.length, 3);
    const run = (name: string) => {
      const tool = few.tools.find((t) => t.name === name);
      assert.ok(tool?.execute, name);
      return tool.execute as (a: unknown) => Promise<unknown>;
    };
    const found = (await run("mcp_find_tools")({ query: "note" })) as { tool: string }[];
    assert.ok(found.some((f) => f.tool === "list_notes"));
    assert.equal(
      await run("mcp_call_tool")({ server: id, tool: "list_notes", arguments: {} }),
      JSON.stringify({ result: "notes:all" }),
    );
    const task = await mcpAgentTools(hub, owner, { scope: "task", directLimit: 100 });
    assert.ok(!task.tools.some((t) => t.name === "Notes_Server__create_note"));
    await hub.remove(owner, id);
  } finally {
    await hub.close();
  }
});

test("tool names, read-only detection and result conversion", () => {
  assert.equal(mcpToolName("x", "GitHub", "list_issues"), "GitHub__list_issues");
  assert.match(
    mcpToolName("korea", "한국", "gov24_search_services"),
    /^kr__gov24_search_services$/,
  );
  const long = mcpToolName("y", "s".repeat(80), "t".repeat(80));
  assert.ok(long.length <= 64 && /^[A-Za-z0-9_-]+$/.test(long));
  assert.match(mcpToolName("z", "노트", "검색"), /^mcp___[0-9a-f]{8}$/);
  for (const name of ["list_issues", "getUser", "search-repos", "notion-search", "read_file"])
    assert.equal(isReadOnlyTool({ name }), true, name);
  for (const name of [
    "create_issue",
    "send_message",
    "delete_file",
    "browser_navigate",
    "edit_file",
  ])
    assert.equal(isReadOnlyTool({ name }), false, name);
  assert.equal(isReadOnlyTool({ name: "do_it", annotations: { readOnlyHint: true } }), true);
  assert.equal(isReadOnlyTool({ name: "list_x", annotations: { destructiveHint: true } }), false);
  assert.equal(
    toolResultParts({ content: [{ type: "text", text: "a" }], isError: true }),
    JSON.stringify({ error: "a" }),
  );
  const parts = toolResultParts({
    content: [
      { type: "text", text: "화면" },
      { type: "image", data: "AAAA", mimeType: "image/png" },
    ],
  });
  assert.ok(Array.isArray(parts) && parts[1]?.type === "image");
});
