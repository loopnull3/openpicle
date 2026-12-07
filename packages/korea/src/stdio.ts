#!/usr/bin/env node
/**
 * 오이 한국 커넥터를 독립 MCP 서버(stdio)로 실행합니다. Claude Desktop, Cursor 등
 * 다른 MCP 클라이언트에서도 쓸 수 있습니다. 키는 환경 변수로 넘깁니다.
 *
 *   node --import tsx packages/korea/src/stdio.ts
 *   (예: DATA_GO_KR_API_KEY=... NAVER_CLIENT_ID=... NAVER_CLIENT_SECRET=...)
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createKoreaMcpServer, koreaKeysFromEnv } from "./index.ts";

const keys = koreaKeysFromEnv();
const server = createKoreaMcpServer(() => keys);
await server.connect(new StdioServerTransport());
