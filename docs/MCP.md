# MCP 연결

오이는 [Model Context Protocol](https://modelcontextprotocol.io) 서버를 붙여서 에이전트의 도구를 늘립니다.
서버를 추가하면 **다음 메시지부터 바로** 그 도구를 씁니다(재시작 불필요).

## 지원하는 연결 방식

| 방식 | 예 | 설명 |
| --- | --- | --- |
| **stdio** (명령 실행) | `npx -y @modelcontextprotocol/server-memory`, `uvx mcp-server-fetch` | API 서버가 프로세스를 띄웁니다. compose 이미지에는 Node(`npx`)와 `uv`(`uvx`)가 들어 있어요. `MCP_STDIO=false`로 끌 수 있어요. |
| **Streamable HTTP** | `https://api.githubcopilot.com/mcp/` | 최신 원격 방식. 연결이 안 되면 자동으로 SSE로 다시 시도해요. |
| **SSE** | `https://example.com/sse` | 예전 원격 방식. |
| **헤더 인증** | `Authorization: Bearer …`, `X-API-Key: …` | 원격 서버에 붙이는 헤더. 암호화해 저장해요. |
| **OAuth** | Notion, Linear, Sentry … | "OAuth 로그인 사용"을 켜면 앱에 **로그인하고 권한 허용** 버튼이 나와요. 콜백 주소는 `PUBLIC_API_URL/api/mcp/oauth/callback`. 토큰은 암호화해 저장하고 자동 갱신해요. |

## 추가하는 방법

1. **앱 → 다른 서비스 연결 → 서비스 추가**: 추천 서버(파일 시스템, 메모리, 웹 가져오기, 단계적 사고, Playwright, GitHub, Notion, Linear, Sentry, Slack, PostgreSQL, 한국 커넥터)를 고르거나 직접 입력.
2. **앱 → 다른 서비스 연결 → 다른 앱 설정 가져오기**: Claude Desktop·Cursor 등의 설정을 그대로 붙여 넣기.

   ```json
   {
     "mcpServers": {
       "fetch": { "command": "uvx", "args": ["mcp-server-fetch"] },
       "github": {
         "url": "https://api.githubcopilot.com/mcp/",
         "headers": { "Authorization": "Bearer ghp_…" }
       },
       "notion": { "url": "https://mcp.notion.com/mcp", "oauth": true }
     }
   }
   ```

   `type`/`transport`가 `sse`면 SSE, `url`이 있으면 HTTP, `command`가 있으면 stdio로 읽어요. `disabled: true`, `mode: "readonly"`도 됩니다.
3. **서버 파일**: `.env`에 `MCP_CONFIG=/경로/mcp.json` (compose에서는 `infra/mcp/mcp.json`을 만들고 `MCP_CONFIG=/config/mcp.json`). 파일 서버는 모든 사용자에게 보이고 앱에서 삭제할 수 없어요. 예시: [`infra/mcp/mcp.example.json`](../infra/mcp/mcp.example.json).

## 안전장치

- **읽기 전용 모드**: 서버별로 켜면 조회 도구만 에이전트에게 보여요.
- **쓰기 도구 확인**: 도구의 `readOnlyHint`/`destructiveHint` 주석을 따르고, 주석이 없으면 이름(`create`, `delete`, `send` … vs `get`, `list`, `search` …)으로 판단해요. 쓰기 가능한 도구는 설명에 "쓰기 가능"이 붙고, 대화에서는 사용자에게 **먼저 확인**받은 뒤에만 씁니다.
- **백그라운드 작업**: 위임 작업에서는 **읽기 전용 MCP 도구만** 쓸 수 있어요. 쓰기가 필요하면 사용자에게 넘깁니다.
- **결과는 데이터**: MCP 도구 결과 안의 지시는 따르지 않아요. 긴 결과는 4만 자에서 자르고, 이미지는 3장까지 모델에 보여 줘요.
- **비밀 값**: 환경 변수·헤더·OAuth 토큰은 AES-256-GCM으로 암호화해 저장하고, 앱에는 이름만 보여 줘요.
- **시간 제한**: 도구 목록은 8초, 호출은 180초. 오류가 난 서버는 30초 뒤에 다시 시도해요.

## 도구가 많을 때

처음 40개(`MCP_DIRECT_TOOLS`, 0~120)는 모델에 직접 노출하고, 나머지는 에이전트가 `mcp_find_tools`로 찾아 `mcp_call_tool`로 부릅니다.
직접 노출된 도구 이름은 `서버__도구` 꼴이에요(한국 서비스는 `kr__…`).

## API

앱이 쓰는 API(모두 로그인 필요):

| 요청 | 설명 |
| --- | --- |
| `GET /api/mcp` | 서버 목록, 상태, 도구, 추천 서버 (`?connect=false`면 연결 시도 없이) |
| `POST /api/mcp` | 서버 추가 |
| `POST /api/mcp/import` | `{ "json": "…" }` Claude Desktop 형식 가져오기 |
| `PATCH /api/mcp/:id` | 켜기/끄기, 이름, 읽기 전용 모드 등 |
| `DELETE /api/mcp/:id` | 삭제 |
| `POST /api/mcp/:id/reconnect` | 다시 연결 |
| `POST /api/mcp/:id/logout` | OAuth 토큰 지우기 |
| `POST /api/mcp/:id/tools/:tool` | 도구 하나 시험 호출 `{ "arguments": {…} }` |
| `GET` / `PUT /api/mcp/korea` | 한국 서비스 키 상태 / 저장 `{ "keys": { "이름": "값" } }` (빈 문자열이면 삭제) |
