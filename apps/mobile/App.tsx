import { CopilotKitProvider } from "@copilotkit/react-native/headless";
import { StatusBar } from "expo-status-bar";
import {
  Bell,
  Check,
  Lightbulb,
  type LucideIcon,
  Menu,
  MessageCircle,
  PanelsTopLeft,
  Shapes,
  SquareCheck,
  X,
} from "lucide-react-native";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { Section, Workspace } from "../../packages/domain/src";
import {
  AgentActivityScreen,
  AgentStatus,
  AppsScreen,
  GoalsScreen,
  IdeasScreen,
} from "./src/agent-ui";
import { AgentWorkspaceProvider, useAgentWorkspace } from "./src/agent-workspace";
import { apiUrl, createSession, FuseApi, setApiUrl } from "./src/api";
import { ChatScreen, WorkspaceTools } from "./src/chat";
import { ComputerEntry } from "./src/computer";
import { ComputerDraftProvider } from "./src/computer-drafts";
import { ConnectionContext } from "./src/connection";
import { choosesServer, loadConnection, saveConnection } from "./src/connection-store";
import { Details } from "./src/details";
import {
  AnimatedPressable,
  FadeIn,
  Float,
  native,
  reduceMotion,
  usePresence,
  usePressScale,
} from "./src/motion";
import { BrowserScreen, CalendarScreen, FilesScreen, MailScreen } from "./src/screens";
import { normalizeServerUrl } from "./src/server-url";
import { ThreadsProvider, ThreadsSheet, useFuseThread } from "./src/threads";
import { Button, Card, colors, ErrorNotice, Field, IconButton, Mascot, s } from "./src/ui";
import { type Detail, useWorkspace, WorkspaceContext } from "./src/workspace";

const nav: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "chat", label: "대화", icon: MessageCircle },
  { id: "activity", label: "활동", icon: PanelsTopLeft },
  { id: "ideas", label: "아이디어", icon: Lightbulb },
  { id: "goals", label: "목표", icon: SquareCheck },
  { id: "apps", label: "앱", icon: Shapes },
];
const titles: Partial<Record<Section, { title: string }>> = {
  activity: { title: "활동" },
  ideas: { title: "아이디어" },
  goals: { title: "목표" },
  apps: { title: "앱" },
  connections: { title: "앱" },
  mail: { title: "메일" },
  calendar: { title: "캘린더" },
  browser: { title: "브라우저" },
  files: { title: "파일" },
};
export default function App() {
  const [token, setToken] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [server, setServer] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const connect = useCallback(async (key?: string, address?: string) => {
    setBusy(true);
    setError("");
    try {
      if (choosesServer && address !== undefined) {
        const url = normalizeServerUrl(address);
        if (!url) throw new Error("서버 주소를 다시 확인해 주세요. 예: http://192.168.0.10:8080");
        setApiUrl(url);
        setServer(url);
      }
      const session = await createSession(key).catch((e: unknown) => {
        // fetch rejects with a TypeError when the server cannot be reached at all.
        if (e instanceof TypeError)
          throw new Error(
            `${apiUrl()}에 연결할 수 없어요. 서버가 켜져 있는지, 같은 와이파이에 있는지 확인해 주세요.`,
          );
        throw e;
      });
      if (choosesServer)
        await saveConnection({ server: apiUrl(), accessKey: key }).catch(() => undefined);
      setToken(session.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    let alive = true;
    void loadConnection().then((saved) => {
      if (!alive) return;
      if (saved.accessKey) setAccessKey(saved.accessKey);
      // A phone build without a built-in server address asks for one on first launch.
      const address =
        saved.server ?? (choosesServer && !process.env.EXPO_PUBLIC_API_URL ? "" : apiUrl());
      setServer(address);
      if (!address) {
        setBusy(false);
        return;
      }
      void connect(saved.accessKey, choosesServer ? address : undefined);
    });
    return () => {
      alive = false;
    };
  }, [connect]);
  const signOut = useCallback(() => {
    setToken("");
    setAccessKey("");
    setError("");
    void saveConnection({ server: apiUrl() }).catch(() => undefined);
  }, []);
  const connection = useMemo(() => ({ signOut }), [signOut]);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {token ? (
        <ConnectionContext.Provider value={connection}>
          <CopilotKitProvider
            runtimeUrl={`${apiUrl()}/api/copilotkit`}
            headers={{ Authorization: `Bearer ${token}` }}
          >
            <WorkspaceApp token={token} />
          </CopilotKitProvider>
        </ConnectionContext.Provider>
      ) : (
        <SafeAreaView
          style={{
            flex: 1,
            backgroundColor: colors.canvas,
            justifyContent: "center",
            alignItems: "center",
            padding: 24,
          }}
        >
          <View style={{ width: "100%", maxWidth: 420, gap: 22, alignItems: "center" }}>
            <FadeIn from={14} scale={0.8} duration={420}>
              <Float active={busy}>
                <Mascot size={72} />
              </Float>
            </FadeIn>
            <FadeIn delay={90}>
              <Text
                style={{ fontSize: 32, color: colors.text, letterSpacing: -1, fontWeight: "500" }}
              >
                오이
              </Text>
            </FadeIn>
            {busy ? (
              <ActivityIndicator color={colors.blueDark} />
            ) : (
              <FadeIn delay={170} from={18} style={{ width: "100%" }}>
                <Card style={{ width: "100%" }}>
                  <ErrorNotice error={error} />
                  {choosesServer && (
                    <Field
                      label="오이 서버 주소"
                      value={server}
                      onChangeText={setServer}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      placeholder="예: http://192.168.0.10:8080"
                    />
                  )}
                  <Field
                    label="접속 비밀번호"
                    value={accessKey}
                    onChangeText={setAccessKey}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="설치할 때 나온 비밀번호"
                  />
                  <Button
                    primary
                    onPress={() =>
                      void connect(accessKey || undefined, choosesServer ? server : undefined)
                    }
                  >
                    시작하기
                  </Button>
                  <Text style={[s.small, { marginTop: 15 }]}>
                    {choosesServer
                      ? "주소와 비밀번호는 이 휴대폰에만 저장돼요."
                      : "체험용 서버는 비워 둬도 돼요."}
                  </Text>
                </Card>
              </FadeIn>
            )}
          </View>
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}
function WorkspaceApp({ token }: { token: string }) {
  const api = useMemo(() => new FuseApi(token), [token]);
  const connection = useContext(ConnectionContext);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [section, setSection] = useState<Section>("chat");
  const [detail, setDetail] = useState<Detail>();
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState<{ id: number; text: string }>();
  const refresh = useCallback(async () => {
    const snapshot = await api.request<Workspace>("/api/workspace");
    setWorkspace(snapshot);
    setError("");
  }, [api]);
  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
  }, [refresh]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh().catch((e) => setError(String(e)));
    });
    return () => listener.remove();
  }, [refresh]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5500);
    return () => clearTimeout(timer);
  }, [toast]);
  const navigate = useCallback(
    (next: Section) =>
      setSection(next === "today" ? "chat" : next === "connections" ? "apps" : next),
    [],
  );
  const open = useCallback((next: Detail) => setDetail(next), []);
  const close = useCallback(() => setDetail(undefined), []);
  const ask = useCallback((text: string) => {
    setPrompt({ id: Date.now(), text });
    setSection("chat");
  }, []);
  if (!workspace)
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: colors.canvas,
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          gap: 18,
        }}
      >
        <Float active={!error}>
          <Mascot size={56} />
        </Float>
        {error ? (
          <>
            <ErrorNotice error={error} />
            <Button onPress={() => void refresh().catch((e) => setError(String(e)))}>
              다시 시도
            </Button>
            {choosesServer && connection && (
              <Button onPress={connection.signOut}>다른 서버에 연결</Button>
            )}
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.blueDark} />
            <Text style={s.muted}>불러오는 중…</Text>
          </>
        )}
      </SafeAreaView>
    );
  return (
    <WorkspaceContext.Provider
      value={{ workspace, api, section, navigate, refresh, open, close, notify: setToast, ask }}
    >
      <AgentWorkspaceProvider>
        <ComputerDraftProvider key={token}>
          <ThreadsProvider>
            <WorkspaceShell
              detail={detail}
              toast={toast}
              clearToast={() => setToast("")}
              error={error}
              prompt={prompt}
            />
          </ThreadsProvider>
        </ComputerDraftProvider>
      </AgentWorkspaceProvider>
    </WorkspaceContext.Provider>
  );
}
function WorkspaceShell({
  detail,
  toast,
  clearToast,
  error,
  prompt,
}: {
  detail?: Detail;
  toast: string;
  clearToast: () => void;
  error: string;
  prompt?: { id: number; text: string };
}) {
  const { workspace, section, navigate, open } = useWorkspace();
  const { data } = useAgentWorkspace();
  const {
    selection,
    visited,
    mainId,
    loading: threadsLoading,
    error: threadsError,
    retry: retryThreads,
    enabled: richThreads,
  } = useFuseThread();
  const [threadsOpen, setThreadsOpen] = useState(false);
  const { width } = useWindowDimensions();
  const desktop = width >= 900;
  const pending =
    (data?.notifications.filter((n) => !n.read).length || 0) +
    workspace.actions.filter((a) => a.status === "awaiting_review").length;
  const activeTask =
    data?.tasks.find(
      (task) => task.status === "waiting_approval" || task.status === "waiting_input",
    ) || data?.tasks.find((task) => task.status === "running");
  const agentName = data?.identity.name || "오이";
  const status = activeTask
    ? activeTask.status === "waiting_approval"
      ? `확인 필요 · ${activeTask.title}`
      : activeTask.status === "waiting_input"
        ? `답변 필요 · ${activeTask.title}`
        : activeTask.plan.find((step) => step.status === "running")?.title || activeTask.title
    : data?.tasks.some((task) => task.status === "queued")
      ? "곧 시작해요"
      : "대기 중";
  const title = titles[section] || titles.apps;
  const Screen =
    section === "mail"
      ? MailScreen
      : section === "calendar"
        ? CalendarScreen
        : section === "browser"
          ? BrowserScreen
          : section === "files"
            ? FilesScreen
            : section === "activity"
              ? AgentActivityScreen
              : section === "ideas"
                ? IdeasScreen
                : section === "goals"
                  ? GoalsScreen
                  : AppsScreen;
  const utility = ["mail", "calendar", "browser", "files"].includes(section);
  return (
    <>
      <WorkspaceTools />
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={["top", "bottom"]}>
        <View style={{ flex: 1, width: "100%", maxWidth: 760, alignSelf: "center" }}>
          <View
            style={{
              height: desktop ? 146 : 122,
              paddingTop: desktop ? 14 : 2,
              marginHorizontal: 20,
            }}
          >
            <View style={{ position: "absolute", left: 0, top: 16 }}>
              <IconButton
                icon={Menu}
                label="대화 목록과 메뉴 열기"
                onPress={() => setThreadsOpen(true)}
              />
            </View>
            <View pointerEvents="box-none" style={{ alignItems: "center", gap: 1 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${agentName} 활동과 확인 요청 보기`}
                onPress={() => navigate("activity")}
                style={({ pressed }) => ({
                  alignItems: "center",
                  maxWidth: "70%",
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Float active={activeTask?.status === "running"}>
                  <Mascot size={desktop ? 58 : 49} variant={data?.identity.avatar} />
                </Float>
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "600",
                    color: colors.text,
                    letterSpacing: -0.4,
                  }}
                >
                  {agentName}
                </Text>
                <FadeIn key={status} from={4} duration={240}>
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 11, color: colors.muted, marginBottom: 6 }}
                  >
                    {status}
                  </Text>
                </FadeIn>
              </Pressable>
              {section === "chat" && <ComputerEntry />}
            </View>
            <View style={{ position: "absolute", right: 0, top: 16 }}>
              <IconButton
                icon={Bell}
                label={`알림, 확인할 것 ${pending}개`}
                onPress={() => open({ type: "notifications" })}
              />
              {pending > 0 && (
                <FadeIn
                  from={0}
                  scale={0.2}
                  pointerEvents="none"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 4,
                    position: "absolute",
                    top: 7,
                    right: 9,
                    backgroundColor: colors.blueDark,
                  }}
                />
              )}
            </View>
          </View>
          <View style={{ flex: 1, minHeight: 0 }}>
            {section !== "chat" && (
              <FadeIn key={section} from={12} style={{ flex: 1 }}>
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{
                    paddingHorizontal: desktop ? 42 : 22,
                    paddingBottom: 28,
                  }}
                  keyboardShouldPersistTaps="handled"
                >
                  {utility && (
                    <Button
                      small
                      style={{ alignSelf: "flex-start", marginBottom: 18 }}
                      onPress={() => navigate("apps")}
                    >
                      앱으로 돌아가기
                    </Button>
                  )}
                  <Text style={[s.title, { fontSize: 25, marginBottom: 22 }]}>{title?.title}</Text>
                  <ErrorNotice error={error} />
                  <Screen />
                </ScrollView>
              </FadeIn>
            )}
            <FadeIn
              replay={section === "chat"}
              from={8}
              style={{
                display: section === "chat" ? "flex" : "none",
                flex: 1,
                paddingHorizontal: desktop ? 42 : 17,
              }}
            >
              <AgentStatus />
              {richThreads ? (
                <>
                  <ErrorNotice error={threadsError} />
                  {threadsError ? (
                    <Button onPress={retryThreads}>대화 다시 불러오기</Button>
                  ) : threadsLoading ? (
                    <ActivityIndicator color={colors.blueDark} />
                  ) : null}
                  {!threadsLoading && selection.id !== mainId && (
                    <Text style={[s.small, { textAlign: "center", marginBottom: 8 }]}>
                      따로 나눈 대화
                    </Text>
                  )}
                  {visited.map((thread) => (
                    <View
                      key={thread.id}
                      style={{ display: selection.id === thread.id ? "flex" : "none", flex: 1 }}
                    >
                      <ChatScreen
                        thread={thread}
                        active={section === "chat" && selection.id === thread.id}
                        prompt={selection.id === thread.id ? prompt : undefined}
                      />
                    </View>
                  ))}
                </>
              ) : (
                <ChatScreen prompt={prompt} active={section === "chat"} />
              )}
            </FadeIn>
          </View>
          <View
            style={{
              paddingHorizontal: 22,
              paddingTop: 10,
              paddingBottom: desktop ? 22 : 7,
              alignItems: "center",
            }}
          >
            <NavBar
              active={nav.findIndex(
                (item) => section === item.id || (item.id === "apps" && utility),
              )}
              onSelect={(id) => navigate(id)}
            />
          </View>
        </View>
        <Toast text={toast} onClose={clearToast} />
        {threadsOpen && <ThreadsSheet onClose={() => setThreadsOpen(false)} />}
        {detail && (
          <Details
            key={
              detail.type === "task"
                ? detail.taskId
                : detail.type === "file"
                  ? detail.file.id
                  : detail.type === "browser"
                    ? detail.browser.id
                    : detail.type === "mail"
                      ? detail.mail.id
                      : detail.type === "review"
                        ? detail.action.id
                        : detail.type === "email"
                          ? JSON.stringify(detail.draft)
                          : detail.type === "event"
                            ? detail.event?.id || "event-new"
                            : detail.type
            }
            detail={detail}
          />
        )}
      </SafeAreaView>
    </>
  );
}

// 아래 탭 막대. 선택 표시가 누른 탭으로 미끄러지듯 옮겨 가요.
function NavBar({ active, onSelect }: { active: number; onSelect: (id: Section) => void }) {
  const [width, setWidth] = useState(0);
  const position = useRef(new Animated.Value(Math.max(active, 0))).current;
  useEffect(() => {
    if (active < 0) return;
    if (reduceMotion()) position.setValue(active);
    else
      Animated.spring(position, {
        toValue: active,
        speed: 16,
        bounciness: 5,
        useNativeDriver: native,
      }).start();
  }, [active, position]);
  const tab = (width - 12) / nav.length; // 테두리 1px×2 + 안쪽 여백 5px×2
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{
        flexDirection: "row",
        width: "100%",
        maxWidth: 370,
        padding: 5,
        backgroundColor: "#FFF",
        borderRadius: 40,
        shadowColor: "#132631",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.07,
        shadowRadius: 18,
        elevation: 3,
        borderWidth: 1,
        borderColor: "#F8F8F8",
      }}
    >
      {width > 0 && active >= 0 && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 5,
            left: 5,
            width: tab,
            height: 47,
            borderRadius: 28,
            backgroundColor: "#F0F1F2",
            transform: [{ translateX: Animated.multiply(position, tab) }],
          }}
        />
      )}
      {nav.map((item, index) => (
        <NavTab
          key={item.id}
          item={item}
          selected={index === active}
          onPress={() => onSelect(item.id)}
        />
      ))}
    </View>
  );
}
function NavTab({
  item,
  selected,
  onPress,
}: {
  item: (typeof nav)[number];
  selected: boolean;
  onPress: () => void;
}) {
  const press = usePressScale(0.86);
  return (
    <AnimatedPressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected }}
      onPress={onPress}
      onPressIn={press.pressIn}
      onPressOut={press.pressOut}
      style={{
        flex: 1,
        height: 47,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ scale: press.scale }],
      }}
    >
      <item.icon size={23} strokeWidth={selected ? 2.1 : 1.8} color={colors.text} />
    </AnimatedPressable>
  );
}
// 아래에서 올라왔다가, 닫히거나 시간이 지나면 내려가며 사라져요.
function Toast({ text, onClose }: { text: string; onClose: () => void }) {
  const { mounted, progress } = usePresence(!!text);
  const last = useRef(text);
  if (text) last.current = text;
  if (!mounted) return null;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        bottom: 94,
        left: 20,
        right: 20,
        alignItems: "center",
        opacity: progress,
        transform: [
          { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
          { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
        ],
      }}
    >
      <View
        style={[
          s.row,
          {
            gap: 10,
            padding: 14,
            backgroundColor: colors.text,
            borderRadius: 20,
            maxWidth: 560,
          },
        ]}
      >
        <Check size={16} color={colors.blue} />
        <Text style={{ color: "#FFF", fontSize: 13, flexShrink: 1 }}>{last.current}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="알림 닫기" onPress={onClose}>
          <X size={16} color="#FFF" />
        </Pressable>
      </View>
    </Animated.View>
  );
}
