/** The agent computer's status, shown in the header and read out by its button label. */
export function computerStatus(available: boolean, activeSessions: number) {
  return !available ? "오프라인" : activeSessions > 0 ? "직접 조작 가능" : "준비됨";
}

/**
 * Providers with a real desktop the agent sees and operates with mouse and keyboard, and the
 * user can watch live or take over. The "docker" provider is terminal-only.
 */
export const hasDesktop = (provider?: string) =>
  provider === "ubuntu" || provider === "e2b-desktop";
