// Claude 연결(선택). 앱 설정 화면과 서버가 같이 쓰는 모양이에요.
export type ClaudeModelChoice = "opus" | "sonnet";
export const claudeModelIds: Record<ClaudeModelChoice, string> = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
};
/** auto: 어려운 일이면 비서가 알아서 Claude에게 물어요. ask: 사용자가 Claude를 말할 때만. */
export type ClaudeMode = "auto" | "ask";
export interface ClaudeJob {
  id: string;
  task: string;
  folder: string;
  status: "running" | "succeeded" | "failed";
  model: string;
  startedAt: string;
  finishedAt?: string;
  /** Claude Code가 마지막에 남긴 요약. */
  result?: string;
  error?: string;
  costUsd?: number;
  turns?: number;
}
export interface ClaudeUsage {
  month: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
}
export interface ClaudeStatus {
  /** Claude API(ask_claude). app: 앱에서 넣은 키, server: 서버 .env의 ANTHROPIC_API_KEY. */
  api: { connected: boolean; from?: "app" | "server"; hint?: string };
  /** Claude Code. token: 구독 토큰(claude setup-token), api: API 키로 실행. */
  code: {
    connected: boolean;
    from?: "app" | "server";
    using?: "token" | "api";
    hint?: string;
    /** 오이의 컴퓨터에서 돌릴 수 있는지. 아니면 reason에 이유. */
    available: boolean;
    reason?: string;
  };
  model: ClaudeModelChoice;
  mode: ClaudeMode;
  usage?: ClaudeUsage;
  jobs: ClaudeJob[];
}
