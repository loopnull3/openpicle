/**
 * 앱의 "MCP 연결" 화면에 보여 줄 추천 서버. 사용자가 고르면 이 값이 입력란에 채워지고,
 * 필요한 키만 넣으면 됩니다. 목록에 없는 서버도 명령어나 URL로 직접 추가할 수 있습니다.
 * (stdio 프리셋은 API 서버가 도는 컴퓨터에 Node.js(npx) 또는 uv(uvx)가 있어야 합니다.)
 */
export interface McpPreset {
  id: string;
  name: string;
  description: string;
  category: "korea" | "dev" | "work" | "web" | "data" | "system";
  transport: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  url?: string;
  /** Environment variables or headers the user must fill in, with a hint each. */
  env?: Record<string, string>;
  headers?: Record<string, string>;
  oauth?: boolean;
  docs: string;
}

export const mcpPresets: McpPreset[] = [
  {
    id: "korea-standalone",
    name: "오이 한국 커넥터 (단독 실행)",
    description:
      "오이에 내장된 한국 서비스 MCP를 별도 프로세스로 실행합니다. 다른 키 세트를 쓰고 싶을 때만 필요합니다.",
    category: "korea",
    transport: "stdio",
    command: "node",
    args: ["--import", "tsx", "packages/korea/src/stdio.ts"],
    env: { DATA_GO_KR_API_KEY: "공공데이터포털 인증키" },
    docs: "docs/KOREA.md",
  },
  {
    id: "filesystem",
    name: "파일 시스템",
    description: "지정한 폴더의 파일을 읽고 씁니다.",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "/허용할/폴더"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem",
  },
  {
    id: "memory",
    name: "지식 그래프 메모리",
    description: "대화를 넘어 기억할 사실을 그래프로 저장합니다.",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/memory",
  },
  {
    id: "fetch",
    name: "웹 페이지 가져오기",
    description: "URL을 받아 마크다운으로 변환합니다 (uv 필요).",
    category: "web",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-fetch"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/fetch",
  },
  {
    id: "sequential-thinking",
    name: "단계적 사고",
    description: "복잡한 문제를 단계별로 나눠 생각하도록 돕습니다.",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking",
  },
  {
    id: "playwright",
    name: "Playwright 브라우저",
    description: "헤드리스 브라우저를 접근성 트리로 조작합니다.",
    category: "web",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest", "--headless"],
    docs: "https://github.com/microsoft/playwright-mcp",
  },
  {
    id: "github",
    name: "GitHub",
    description: "저장소, 이슈, PR을 조회하고 관리합니다 (GitHub 원격 MCP, 개인 액세스 토큰).",
    category: "dev",
    transport: "http",
    url: "https://api.githubcopilot.com/mcp/",
    headers: { Authorization: "Bearer <GitHub 개인 액세스 토큰>" },
    docs: "https://github.com/github/github-mcp-server",
  },
  {
    id: "notion",
    name: "Notion",
    description: "Notion 페이지와 데이터베이스를 검색하고 편집합니다 (OAuth 로그인).",
    category: "work",
    transport: "http",
    url: "https://mcp.notion.com/mcp",
    oauth: true,
    docs: "https://developers.notion.com/docs/mcp",
  },
  {
    id: "linear",
    name: "Linear",
    description: "Linear 이슈와 프로젝트를 다룹니다 (OAuth 로그인).",
    category: "work",
    transport: "http",
    url: "https://mcp.linear.app/mcp",
    oauth: true,
    docs: "https://linear.app/docs/mcp",
  },
  {
    id: "sentry",
    name: "Sentry",
    description: "오류와 이슈를 조회합니다 (OAuth 로그인).",
    category: "dev",
    transport: "http",
    url: "https://mcp.sentry.dev/mcp",
    oauth: true,
    docs: "https://docs.sentry.io/product/sentry-mcp/",
  },
  {
    id: "slack",
    name: "Slack",
    description: "Slack 채널과 메시지를 다룹니다 (봇 토큰, Node.js 필요).",
    category: "work",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-slack"],
    env: { SLACK_BOT_TOKEN: "xoxb-…", SLACK_TEAM_ID: "T…" },
    docs: "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/slack",
  },
  {
    id: "postgres",
    name: "PostgreSQL",
    description: "PostgreSQL 데이터베이스를 읽기 전용으로 질의합니다.",
    category: "data",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@host/db"],
    docs: "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/postgres",
  },
  {
    id: "custom-http",
    name: "직접 입력 (원격 URL)",
    description: "Streamable HTTP 또는 SSE로 동작하는 원격 MCP 서버 주소를 넣습니다.",
    category: "system",
    transport: "http",
    url: "https://",
    docs: "https://modelcontextprotocol.io",
  },
];
