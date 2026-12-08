// 계속 학습(학습 카드, 대화의 👍·👎)과 Claude 연결(선택) 화면이에요.
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Download, ThumbsDown, ThumbsUp } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { ClaudeJob, ClaudeStatus } from "../../../packages/domain/src/claude";
import { useAgentWorkspace } from "./agent-workspace";
import { FadeIn } from "./motion";
import {
  Button,
  Card,
  CheckRow,
  Chip,
  colors,
  ErrorNotice,
  Field,
  relativeDate,
  SectionHeading,
  Sheet,
  s,
} from "./ui";
import { useWorkspace } from "./workspace";

interface LearningStats {
  auto: boolean;
  available: boolean;
  facts: number;
  lessons: number;
  examples: { total: number; good: number; bad: number; corrected: number; claude: number };
  lastLearnedAt?: string;
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 학습 데이터(JSONL)를 휴대폰에서는 공유 시트로, 웹에서는 파일로 내려받아요. */
async function downloadLearning(api: { url(path: string): string; token: string }, all: boolean) {
  const path = `/api/agent/learning/export${all ? "?all=1" : ""}`;
  const name = `oi-learning${all ? "-all" : ""}.jsonl`;
  if (Platform.OS === "web") {
    const response = await fetch(api.url(path), {
      headers: { Authorization: `Bearer ${api.token}` },
    });
    if (!response.ok) throw new Error("학습 데이터를 내려받지 못했어요.");
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = href;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return;
  }
  const target = `${FileSystem.cacheDirectory}${name}`;
  const result = await FileSystem.downloadAsync(api.url(path), target, {
    headers: { Authorization: `Bearer ${api.token}` },
  });
  if (result.status !== 200) throw new Error("학습 데이터를 내려받지 못했어요.");
  if (!(await Sharing.isAvailableAsync())) throw new Error("이 기기에서는 공유할 수 없어요.");
  await Sharing.shareAsync(target, { mimeType: "text/plain", dialogTitle: "학습 데이터" });
}

export function LearningCard() {
  const { api } = useWorkspace();
  const { data } = useAgentWorkspace();
  const [stats, setStats] = useState<LearningStats>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const memoryCount = data?.memories.length;
  const load = useCallback(
    () =>
      api
        .request<LearningStats>("/api/agent/learning")
        .then((next) => {
          setStats(next);
          setError("");
        })
        .catch((e) => setError(errorText(e))),
    [api],
  );
  // 기억이 늘거나 줄면(대화에서 새로 배우면) 숫자도 다시 불러와요.
  useEffect(() => {
    void memoryCount;
    void load();
  }, [load, memoryCount]);
  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card style={{ gap: 10 }}>
      <SectionHeading title="학습" />
      <CheckRow
        label="대화하면서 배우기"
        checked={stats?.auto ?? true}
        onPress={() =>
          void act(async () =>
            setStats(
              await api.request<LearningStats>("/api/agent/learning/settings", {
                auto: !(stats?.auto ?? true),
              }),
            ),
          )
        }
      />
      <Text style={s.small}>
        {stats?.available === false
          ? "AI 모델이 연결되면 대화에서 저절로 배워요. 지금은 대화 기록과 좋아요·아쉬워요 표시만 모아요."
          : "대화가 끝날 때마다 나에 대한 것과 바라는 점을 뽑아 기억에 더해요. 답이 아쉬우면 답 아래 엄지 버튼으로 고칠 점을 알려 주세요."}
      </Text>
      {stats && (
        <View style={{ gap: 4, paddingVertical: 6 }}>
          <Text style={s.text}>
            기억 {stats.facts}개 · 바라는 점 {stats.lessons}개 · 학습 데이터{" "}
            {stats.examples.total.toLocaleString("ko-KR")}건
          </Text>
          <Text style={s.small}>
            좋았던 답 {stats.examples.good} · 고쳐 준 답 {stats.examples.corrected} · Claude 답{" "}
            {stats.examples.claude}
            {stats.lastLearnedAt
              ? ` · 마지막으로 배운 때 ${relativeDate(stats.lastLearnedAt)}`
              : ""}
          </Text>
        </View>
      )}
      <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Button
          small
          icon={Download}
          busy={busy}
          disabled={!stats?.examples.total}
          onPress={() => void act(() => downloadLearning(api, false))}
        >
          학습 데이터 내려받기
        </Button>
        <Button
          small
          busy={busy}
          disabled={!stats?.examples.bad}
          onPress={() => void act(() => downloadLearning(api, true))}
        >
          아쉬운 답까지 전부
        </Button>
      </View>
      <Text style={s.small}>
        PC에서 모델 자체를 미세조정할 때 쓰는 JSONL 파일이에요. 방법은 docs/LEARNING.md에 있어요.
      </Text>
      <ErrorNotice error={error} />
    </Card>
  );
}

const jobStatus: Record<ClaudeJob["status"], string> = {
  running: "하는 중",
  succeeded: "끝남",
  failed: "멈춤",
};

export function ClaudeCard() {
  const { api } = useWorkspace();
  const [status, setStatus] = useState<ClaudeStatus>();
  const [apiKey, setApiKey] = useState("");
  const [codeToken, setCodeToken] = useState("");
  const [model, setModel] = useState<ClaudeStatus["model"]>("opus");
  const [mode, setMode] = useState<ClaudeStatus["mode"]>("auto");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const show = useCallback((next: ClaudeStatus) => {
    setStatus(next);
    setModel(next.model);
    setMode(next.mode);
  }, []);
  const load = useCallback(
    () =>
      api
        .request<ClaudeStatus>("/api/agent/claude")
        .then(show)
        .catch((e) => setError(errorText(e))),
    [api, show],
  );
  useEffect(() => {
    void load();
  }, [load]);
  // Claude Code가 일하는 동안에는 가끔 다시 확인해요.
  const running = status?.jobs.some((job) => job.status === "running");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [running, load]);
  async function save(body: Record<string, string>) {
    setBusy(true);
    setError("");
    try {
      show(await api.request<ClaudeStatus>("/api/agent/claude", body));
      if ("apiKey" in body) setApiKey("");
      if ("codeToken" in body) setCodeToken("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const changed =
    !!apiKey.trim() ||
    !!codeToken.trim() ||
    (status && (model !== status.model || mode !== status.mode));
  const apiLine = !status
    ? ""
    : status.api.connected
      ? status.api.from === "server"
        ? "API 키: 서버 설정(.env)의 키로 연결됨"
        : `API 키: 연결됨 (${status.api.hint})`
      : "API 키: 없음";
  const codeLine = !status
    ? ""
    : !status.code.available
      ? "Claude Code: 지금은 못 써요"
      : status.code.using === "token"
        ? `Claude Code: 구독 토큰으로 돌아요${status.code.hint ? ` (${status.code.hint})` : ""}`
        : status.code.using === "api"
          ? "Claude Code: API 키로 돌아요"
          : "Claude Code: 키나 토큰이 필요해요";
  return (
    <Card style={{ gap: 10 }}>
      <View style={[s.between, { marginBottom: 8 }]}>
        <Text style={s.heading}>Claude 연결</Text>
        <Chip>선택</Chip>
      </View>
      <Text style={s.small}>
        어려운 코딩이나 분석은 Claude에게 묻고, 큰 코딩 작업은 오이의 컴퓨터에서 Claude Code가
        맡아요. 보낸 내용은 Anthropic 서버로 가요.
      </Text>
      {!!status && (
        <View style={{ gap: 3 }}>
          <Text style={s.text}>{apiLine}</Text>
          <Text style={s.text}>{codeLine}</Text>
          {!status.code.available && !!status.code.reason && (
            <Text style={s.small}>{status.code.reason}</Text>
          )}
          {!!status.usage && (
            <Text style={s.small}>
              이번 달 {status.usage.requests}번 물어봄 · 토큰{" "}
              {Math.round(
                (status.usage.inputTokens + status.usage.outputTokens) / 1000,
              ).toLocaleString("ko-KR")}
              천 개
            </Text>
          )}
        </View>
      )}
      <Field
        label="Claude API 키"
        value={apiKey}
        onChangeText={setApiKey}
        placeholder={status?.api.from === "app" ? "새 키로 바꿀 때만 넣어요" : "sk-ant-api03-…"}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Text style={s.small}>console.anthropic.com에서 만들어요. 쓴 만큼 요금이 나가요.</Text>
      <Field
        label="Claude Code 토큰 (구독이 있을 때)"
        value={codeToken}
        onChangeText={setCodeToken}
        placeholder="sk-ant-oat01-…"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Text style={s.small}>
        Claude Pro·Max 구독이 있으면 PC 터미널에서 claude setup-token으로 만든 토큰을 넣어요. 큰
        코딩 작업을 구독으로 돌려요. 없으면 API 키로 돌아요.
      </Text>
      <View style={[s.row, { gap: 8 }]}>
        <Button small primary={model === "opus"} onPress={() => setModel("opus")}>
          Opus 5.5
        </Button>
        <Button small primary={model === "sonnet"} onPress={() => setModel("sonnet")}>
          Sonnet 5.5
        </Button>
      </View>
      <Text style={s.small}>Opus가 더 똑똑하고, Sonnet이 더 빠르고 싸요.</Text>
      <CheckRow
        label="어려운 일은 알아서 Claude에게 묻기"
        checked={mode === "auto"}
        onPress={() => setMode(mode === "auto" ? "ask" : "auto")}
      />
      <Text style={s.small}>끄면 "Claude한테 물어봐"처럼 말할 때만 써요.</Text>
      <Button
        busy={busy}
        disabled={!changed}
        onPress={() =>
          void save({
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
            ...(codeToken.trim() ? { codeToken: codeToken.trim() } : {}),
            model,
            mode,
          })
        }
      >
        저장
      </Button>
      {(status?.api.from === "app" || status?.code.from === "app") && (
        <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
          {status?.api.from === "app" && (
            <Button small danger busy={busy} onPress={() => void save({ apiKey: "" })}>
              API 키 지우기
            </Button>
          )}
          {status?.code.from === "app" && status.code.using === "token" && (
            <Button small danger busy={busy} onPress={() => void save({ codeToken: "" })}>
              토큰 지우기
            </Button>
          )}
        </View>
      )}
      {!!status?.jobs.length && (
        <View style={{ gap: 12, marginTop: 8 }}>
          <Text style={[s.small, { fontWeight: "600", color: colors.text }]}>Claude Code 작업</Text>
          {status.jobs.map((job) => (
            <View
              key={job.id}
              style={{
                gap: 4,
                paddingBottom: 12,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <View style={[s.between, { gap: 10 }]}>
                <Text style={[s.text, { flex: 1 }]} numberOfLines={2}>
                  {job.task}
                </Text>
                <Chip>{jobStatus[job.status]}</Chip>
              </View>
              {!!(job.result || job.error) && (
                <Text style={s.small} numberOfLines={4}>
                  {job.result || job.error}
                </Text>
              )}
              <Text style={s.small}>
                {job.folder} · {relativeDate(job.startedAt)}
                {job.costUsd !== undefined ? ` · $${job.costUsd.toFixed(2)}` : ""}
              </Text>
            </View>
          ))}
        </View>
      )}
      <ErrorNotice error={error} />
    </Card>
  );
}

/** 비서의 마지막 답 아래 작은 👍·👎. 👎는 어떻게 답하면 좋을지 받아서 배운 점으로 남겨요. */
export function FeedbackRow({
  threadId,
  messageId,
  user,
  assistant,
}: {
  threadId: string;
  messageId: string;
  user: string;
  assistant: string;
}) {
  const { api } = useWorkspace();
  const { refresh } = useAgentWorkspace();
  const [rated, setRated] = useState<"good" | "bad">();
  const [asking, setAsking] = useState(false);
  const [correction, setCorrection] = useState("");
  const [lesson, setLesson] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void messageId;
    setRated(undefined);
    setLesson("");
    setError("");
  }, [messageId]);
  async function send(rating: "good" | "bad", note?: string) {
    setBusy(true);
    setError("");
    try {
      const result = await api.request<{ lesson?: string }>("/api/agent/learning/feedback", {
        threadId,
        messageId,
        user,
        assistant,
        rating,
        ...(note ? { correction: note } : {}),
      });
      setRated(rating);
      setLesson(result.lesson ?? "");
      setAsking(false);
      setCorrection("");
      void refresh().catch(() => {});
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const thumb = (rating: "good" | "bad") => {
    const Icon = rating === "good" ? ThumbsUp : ThumbsDown;
    const on = rated === rating;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={rating === "good" ? "좋은 답이에요" : "아쉬운 답이에요"}
        accessibilityState={{ selected: on }}
        disabled={busy}
        hitSlop={8}
        onPress={() => (rating === "good" ? void send("good") : setAsking(true))}
        style={{ padding: 6, borderRadius: 14, backgroundColor: on ? colors.sky : "transparent" }}
      >
        <Icon size={15} color={on ? colors.blueDark : colors.muted} />
      </Pressable>
    );
  };
  return (
    <View style={{ gap: 4 }}>
      <View style={[s.row, { gap: 2, marginLeft: 4 }]}>
        {thumb("good")}
        {thumb("bad")}
      </View>
      {!!lesson && (
        <FadeIn from={4}>
          <Text style={[s.small, { marginLeft: 8 }]}>배운 점: {lesson}</Text>
        </FadeIn>
      )}
      <ErrorNotice error={error} />
      {asking && (
        <Sheet title="어떻게 답하면 좋을까요?" onClose={() => setAsking(false)}>
          <View style={{ gap: 12 }}>
            <Field
              label="고칠 점"
              value={correction}
              onChangeText={setCorrection}
              placeholder="더 짧게, 금액은 만 원 단위로"
              multiline
              maxLength={2000}
            />
            <Text style={s.small}>
              다음 대화부터 이 내용을 지켜요. 설정의 기억에서 고치거나 지울 수 있어요.
            </Text>
            <Button primary busy={busy} onPress={() => void send("bad", correction.trim())}>
              {correction.trim() ? "알려 주기" : "그냥 아쉬웠다고만 남기기"}
            </Button>
          </View>
        </Sheet>
      )}
    </View>
  );
}
