/**
 * 앱의 "다른 서비스 연결" 화면(MCP)에 보여 줄 추천 서버. 사용자가 고르면 이 값이 입력란에 채워지고,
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
    name: "한국 서비스 (따로 실행)",
    description:
      "오이에 기본으로 들어 있는 한국 서비스를 따로 실행해요. 다른 인증키 묶음을 쓰고 싶을 때만 필요해요.",
    category: "korea",
    transport: "stdio",
    command: "node",
    args: ["--import", "tsx", "packages/korea/src/stdio.ts"],
    env: { DATA_GO_KR_API_KEY: "공공데이터포털 인증키" },
    docs: "docs/KOREA.md",
  },
  {
    id: "filesystem",
    name: "내 폴더",
    description: "정해 둔 폴더의 파일을 읽고 써요.",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "/허용할/폴더"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem",
  },
  {
    id: "memory",
    name: "기억 노트",
    description: "대화가 끝나도 기억해 둘 내용을 따로 저장해요.",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/memory",
  },
  {
    id: "fetch",
    name: "웹페이지 읽기",
    description: "주소를 주면 웹페이지 내용을 읽기 좋게 정리해 와요. (서버에 uv 필요)",
    category: "web",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-fetch"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/fetch",
  },
  {
    id: "sequential-thinking",
    name: "차근차근 생각하기",
    description: "어려운 문제를 단계별로 나눠 생각하게 도와요.",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
    docs: "https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking",
  },
  {
    id: "playwright",
    name: "Playwright 브라우저",
    description: "화면 없는 브라우저로 웹사이트를 열고 클릭·입력해요.",
    category: "web",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest", "--headless"],
    docs: "https://github.com/microsoft/playwright-mcp",
  },
  {
    id: "github",
    name: "GitHub",
    description:
      "저장소와 이슈, PR을 찾아보고 관리해요. GitHub 설정 → Developer settings에서 만든 인증키(개인 액세스 토큰)가 필요해요.",
    category: "dev",
    transport: "http",
    url: "https://api.githubcopilot.com/mcp/",
    headers: { Authorization: "Bearer <GitHub에서 만든 인증키>" },
    docs: "https://github.com/github/github-mcp-server",
  },
  {
    id: "notion",
    name: "Notion",
    description: "노션 페이지와 데이터베이스를 찾아보고 고쳐요. 노션 계정으로 로그인하면 돼요.",
    category: "work",
    transport: "http",
    url: "https://mcp.notion.com/mcp",
    oauth: true,
    docs: "https://developers.notion.com/docs/mcp",
  },
  {
    id: "linear",
    name: "Linear",
    description: "Linear 이슈와 프로젝트를 관리해요. Linear 계정으로 로그인하면 돼요.",
    category: "work",
    transport: "http",
    url: "https://mcp.linear.app/mcp",
    oauth: true,
    docs: "https://linear.app/docs/mcp",
  },
  {
    id: "sentry",
    name: "Sentry",
    description: "앱에서 생긴 오류를 찾아봐요. Sentry 계정으로 로그인하면 돼요.",
    category: "dev",
    transport: "http",
    url: "https://mcp.sentry.dev/mcp",
    oauth: true,
    docs: "https://docs.sentry.io/product/sentry-mcp/",
  },
  {
    id: "slack",
    name: "Slack",
    description:
      "슬랙 채널과 메시지를 읽고 보내요. 슬랙 앱 설정에서 받은 봇 인증키(Bot Token)가 필요해요.",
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
    description: "PostgreSQL 데이터베이스의 내용을 읽기만 해요.",
    category: "data",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@host/db"],
    docs: "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/postgres",
  },
  {
    id: "custom-http",
    name: "직접 입력 (서버 주소)",
    description: "목록에 없는 서비스는 서버 주소를 직접 넣어 연결해요. (MCP · HTTP/SSE)",
    category: "system",
    transport: "http",
    url: "https://",
    docs: "https://modelcontextprotocol.io",
  },
];
