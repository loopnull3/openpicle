// CopilotKit 클라이언트가 던지는 영어 오류를 앱에서 보여 줄 한국어 문장으로 바꿉니다.
export const modelMissingMessage =
  "AI 모델이 연결되지 않았어요. 서버의 .env에 MODEL과 OPENAI_API_KEY를 넣고 다시 실행해 주세요.";

export function friendlyChatError(message: string, modelReady: boolean) {
  if (!message) return "";
  const status = /Runtime info request failed with status (\d+)/i.exec(message)?.[1];
  if (status === "503" || (!modelReady && /status 503|Runtime info/i.test(message)))
    return modelMissingMessage;
  if (status === "401" || status === "403") return "로그인이 만료됐어요. 다시 로그인해 주세요.";
  if (status)
    return `서버에서 대화를 시작하지 못했어요 (오류 ${status}). 잠시 후 다시 시도해 주세요.`;
  if (/Invalid API Key|Incorrect API key/i.test(message))
    return "AI 모델 비밀번호가 맞지 않아요. .env의 OPENAI_API_KEY와 llama-server의 --api-key 값이 같은지 확인해 주세요.";
  if (/Connection error|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|fetch failed/i.test(message))
    return "AI 모델에 연결할 수 없어요. PC가 켜져 있고 llama-server가 실행 중인지 확인해 주세요.";
  if (/Failed to fetch|Network request failed|NetworkError|Load failed/i.test(message))
    return "서버에 연결할 수 없어요. 서버가 켜져 있는지, 같은 와이파이인지 확인해 주세요.";
  return message;
}
