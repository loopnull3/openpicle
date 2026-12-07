import { KeyRound, Landmark, LogIn, Plug, RefreshCw, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import { Button, Card, CheckRow, Chip, colors, ErrorNotice, Field, s } from "./ui";
import { useWorkspace } from "./workspace";

/**
 * 앱 화면의 "다른 서비스 연결"(MCP)과 "한국 서비스" 섹션.
 * 서버 API: GET/POST /api/mcp, PATCH/DELETE /api/mcp/:id, POST /api/mcp/import,
 * GET/PUT /api/mcp/korea. 비밀 값(헤더, 환경 변수, API 키)은 서버가 이름만 돌려줍니다.
 */

type McpStatus = "disabled" | "connecting" | "connected" | "error" | "auth_required";
interface McpServerView {
  id: string;
  name: string;
  source: "builtin" | "file" | "user";
  transport: "stdio" | "http" | "sse";
  command?: string;
  args: string[];
  url?: string;
  oauth: boolean;
  enabled: boolean;
  mode: "auto" | "readonly";
  envKeys: string[];
  headerKeys: string[];
  status: McpStatus;
  error?: string;
  authUrl?: string;
  stderr?: string;
  tools: { name: string; title?: string; description?: string; readOnly: boolean }[];
}
interface McpPreset {
  id: string;
  name: string;
  description: string;
  category: string;
  transport: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  oauth?: boolean;
  docs: string;
}
interface McpOverview {
  stdioEnabled: boolean;
  oauthRedirectUrl: string;
  presets: McpPreset[];
  servers: McpServerView[];
}
interface KoreaOverview {
  keys: { name: string; configured: boolean; fromEnvironment: boolean }[];
  status: {
    서비스: { 키: string; 이름: string; 연결됨: boolean; 용도: string; 발급방법?: string }[];
  };
  tools: { name: string; title: string; requires: string[]; available: boolean }[];
}

const statusText: Record<McpStatus, string> = {
  disabled: "꺼짐",
  connecting: "연결 중",
  connected: "연결됨",
  error: "오류",
  auth_required: "로그인 필요",
};
const statusTint: Record<McpStatus, string> = {
  disabled: colors.line,
  connecting: colors.sky,
  connected: colors.green,
  error: colors.orange,
  auth_required: colors.lavender,
};
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "문제가 생겼어요. 다시 시도해 주세요.";

/** "KEY=value" 줄들 ↔ 객체 */
function parsePairs(text: string, separator: "=" | ":") {
  const result: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const index = line.indexOf(separator);
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    if (key) result[key] = line.slice(index + 1).trim();
  }
  return result;
}
/** 공백으로 나누되 따옴표로 묶은 인자는 하나로 둡니다. */
function splitArgs(text: string) {
  return [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

export function McpSection({ query }: { query: string }) {
  const { api, notify } = useWorkspace();
  const [data, setData] = useState<McpOverview>();
  const [korea, setKorea] = useState<KoreaOverview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [koreaOpen, setKoreaOpen] = useState(false);

  const load = useCallback(
    async (connect = true) => {
      try {
        const [servers, keys] = await Promise.all([
          api.request<McpOverview>(`/api/mcp${connect ? "" : "?connect=false"}`),
          api.request<KoreaOverview>("/api/mcp/korea"),
        ]);
        setData(servers);
        setKorea(keys);
        setError("");
      } catch (e) {
        setError(errorText(e));
      }
    },
    [api],
  );
  useEffect(() => {
    void load(false).then(() => load(true));
  }, [load]);

  async function run(label: string, work: () => Promise<unknown>, done?: string) {
    setBusy(label);
    setError("");
    try {
      await work();
      await load(true);
      if (done) notify(done);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  const needle = query.trim().toLowerCase();
  const servers = (data?.servers ?? []).filter(
    (server) =>
      !needle ||
      `${server.name} ${server.url ?? ""} ${server.command ?? ""} ${server.tools.map((t) => t.name).join(" ")}`
        .toLowerCase()
        .includes(needle),
  );
  const koreaConnected = korea?.keys.filter((key) => key.configured).length ?? 0;

  return (
    <View style={{ gap: 14 }}>
      <View style={s.between}>
        <Text style={s.heading}>다른 서비스 연결</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="연결 상태 새로고침"
          onPress={() => void load(true)}
          hitSlop={10}
        >
          <RefreshCw size={16} color={colors.muted} />
        </Pressable>
      </View>
      <Text style={s.muted}>
        노션·깃허브 같은 서비스를 오이와 연결해요. 연결하면 오이가 그 서비스에서 바로 찾아보고
        정리해 드려요.
      </Text>
      <ErrorNotice error={error} />
      {!data ? (
        <ActivityIndicator color={colors.blueDark} />
      ) : (
        servers.map((server) => (
          <ServerCard
            key={server.id}
            server={server}
            busy={busy}
            onToggle={() =>
              void run(server.id, () =>
                api.request(
                  `/api/mcp/${encodeURIComponent(server.id)}`,
                  { enabled: !server.enabled },
                  "PATCH",
                ),
              )
            }
            onMode={() =>
              void run(server.id, () =>
                api.request(
                  `/api/mcp/${encodeURIComponent(server.id)}`,
                  { mode: server.mode === "auto" ? "readonly" : "auto" },
                  "PATCH",
                ),
              )
            }
            onReconnect={() =>
              void run(server.id, () =>
                api.request(`/api/mcp/${encodeURIComponent(server.id)}/reconnect`, {}),
              )
            }
            onLogout={() =>
              void run(
                server.id,
                () => api.request(`/api/mcp/${encodeURIComponent(server.id)}/logout`, {}),
                "로그인 정보를 지웠어요",
              )
            }
            onDelete={() =>
              void run(
                server.id,
                () => api.request(`/api/mcp/${encodeURIComponent(server.id)}`, undefined, "DELETE"),
                `${server.name} 연결을 지웠어요`,
              )
            }
            onKorea={() => setKoreaOpen(true)}
          />
        ))
      )}
      {koreaOpen && korea && (
        <KoreaKeys
          korea={korea}
          onClose={() => setKoreaOpen(false)}
          onSave={(keys) =>
            run(
              "korea",
              () => api.request("/api/mcp/korea", { keys }, "PUT"),
              "인증키를 저장했어요",
            )
          }
          busy={busy === "korea"}
        />
      )}
      {!koreaOpen && (
        <Card style={{ gap: 8, backgroundColor: colors.sky }}>
          <View style={[s.row, { gap: 10 }]}>
            <Landmark size={18} color={colors.text} />
            <Text style={[s.text, { fontWeight: "600", flex: 1 }]}>한국 서비스</Text>
            <Chip>{`${korea?.keys.length ?? 0}개 중 ${koreaConnected}개 연결됨`}</Chip>
          </View>
          <Text style={s.small}>
            정부24 혜택, 사업자 조회, 날씨, 네이버·카카오 검색, 전자공시, 한국은행·통계청, 법령,
            주소, 택배 조회까지. 각 사이트에서 받은 인증키만 넣으면 바로 쓸 수 있어요.
          </Text>
          <Button small icon={KeyRound} onPress={() => setKoreaOpen(true)}>
            인증키 관리
          </Button>
        </Card>
      )}
      <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Button small primary icon={Plug} onPress={() => setAdding(!adding)}>
          {adding ? "닫기" : "서비스 추가"}
        </Button>
        <Button small onPress={() => setImporting(!importing)}>
          {importing ? "닫기" : "다른 앱 설정 가져오기"}
        </Button>
      </View>
      {adding && data && (
        <AddServer
          presets={data.presets}
          stdioEnabled={data.stdioEnabled}
          busy={busy === "add"}
          onAdd={(body) =>
            run(
              "add",
              async () => {
                await api.request("/api/mcp", body);
                setAdding(false);
              },
              `${body.name} 연결을 추가했어요`,
            )
          }
        />
      )}
      {importing && (
        <ImportServers
          busy={busy === "import"}
          onImport={(json) =>
            run("import", async () => {
              const result = await api.request<{
                added: string[];
                skipped: { name: string; reason: string }[];
              }>("/api/mcp/import", { json });
              setImporting(false);
              notify(
                `${result.added.length}개를 추가했어요${result.skipped.length ? `. ${result.skipped.length}개는 건너뛰었어요 (${result.skipped.map((s) => `${s.name}: ${s.reason}`).join(", ")})` : ""}`,
              );
            })
          }
        />
      )}
    </View>
  );
}

function ServerCard({
  server,
  busy,
  onToggle,
  onMode,
  onReconnect,
  onLogout,
  onDelete,
  onKorea,
}: {
  server: McpServerView;
  busy: string;
  onToggle: () => void;
  onMode: () => void;
  onReconnect: () => void;
  onLogout: () => void;
  onDelete: () => void;
  onKorea: () => void;
}) {
  const [open, setOpen] = useState(false);
  const where =
    server.source === "builtin"
      ? "오이에 기본으로 들어 있어요"
      : server.transport === "stdio"
        ? open
          ? `실행 명령: ${[server.command, ...server.args].join(" ")}`
          : "오이 서버에서 직접 실행해요"
        : `서버 주소: ${server.url}`;
  const writeCount = server.tools.filter((tool) => !tool.readOnly).length;
  return (
    <Card style={{ gap: 9, paddingVertical: 16 }}>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={{ gap: 6 }}>
        <View style={[s.row, { gap: 8 }]}>
          <Text style={[s.text, { fontWeight: "600", flex: 1 }]} numberOfLines={1}>
            {server.name}
          </Text>
          {busy === server.id && <ActivityIndicator size="small" color={colors.blueDark} />}
          <Chip tint={statusTint[server.status]}>{statusText[server.status]}</Chip>
        </View>
        <Text style={s.small} numberOfLines={open ? undefined : 1}>
          {where}
        </Text>
        <Text style={s.small}>
          {server.status === "connected"
            ? `할 수 있는 일 ${server.tools.length}가지${writeCount ? ` · 내용을 바꾸는 일 ${writeCount}가지` : ""}${server.mode === "readonly" ? " · 보기만 허용" : ""}`
            : server.source === "file"
              ? "설정 파일에서 불러왔어요"
              : ""}
        </Text>
      </Pressable>
      {!!server.error && server.status !== "disabled" && (
        <Text style={[s.small, { color: colors.danger }]}>{server.error}</Text>
      )}
      {server.status === "auth_required" && server.authUrl && (
        <Button
          small
          primary
          icon={LogIn}
          onPress={() => void Linking.openURL(server.authUrl ?? "")}
        >
          로그인하고 허용하기
        </Button>
      )}
      {open && (
        <View style={{ gap: 8 }}>
          {!!server.stderr && (
            <Text style={[s.small, { fontFamily: "monospace" }]} numberOfLines={8}>
              {server.stderr}
            </Text>
          )}
          {(server.envKeys.length > 0 || server.headerKeys.length > 0) && (
            <Text style={s.small}>
              저장된 인증 정보: {[...server.envKeys, ...server.headerKeys].join(", ")} (내용은 보여
              주지 않아요)
            </Text>
          )}
          {server.tools.slice(0, 40).map((tool) => (
            <Text key={tool.name} style={s.small} numberOfLines={2}>
              {tool.readOnly ? "📖" : "✏️"} {tool.title ?? tool.name}
              {tool.description ? ` — ${tool.description}` : ""}
            </Text>
          ))}
          {server.tools.length > 40 && (
            <Text style={s.small}>…외 {server.tools.length - 40}개</Text>
          )}
          <CheckRow label="사용하기" checked={server.enabled} onPress={onToggle} />
          <CheckRow
            label="보기만 허용 (내용은 바꾸지 않아요)"
            checked={server.mode === "readonly"}
            onPress={onMode}
          />
          <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
            <Button small icon={RefreshCw} onPress={onReconnect}>
              다시 연결
            </Button>
            {server.source === "builtin" && (
              <Button small icon={KeyRound} onPress={onKorea}>
                인증키 관리
              </Button>
            )}
            {server.oauth && (
              <Button small onPress={onLogout}>
                로그아웃
              </Button>
            )}
            {server.source === "user" && (
              <Button small danger icon={Trash2} onPress={onDelete}>
                삭제
              </Button>
            )}
          </View>
        </View>
      )}
    </Card>
  );
}

function AddServer({
  presets,
  stdioEnabled,
  busy,
  onAdd,
}: {
  presets: McpPreset[];
  stdioEnabled: boolean;
  busy: boolean;
  onAdd: (body: Record<string, unknown> & { name: string }) => void;
}) {
  const [preset, setPreset] = useState<McpPreset>();
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<"stdio" | "http" | "sse">("http");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [url, setUrl] = useState("");
  const [env, setEnv] = useState("");
  const [headers, setHeaders] = useState("");
  const [oauth, setOauth] = useState(false);
  const [readonly, setReadonly] = useState(false);
  const choose = (item: McpPreset) => {
    setPreset(item);
    setName(item.name);
    setTransport(item.transport);
    setCommand(item.command ?? "");
    setArgs((item.args ?? []).map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(" "));
    setUrl(item.url ?? "");
    setEnv(
      Object.entries(item.env ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join("\n"),
    );
    setHeaders(
      Object.entries(item.headers ?? {})
        .map(([k, v]) => `${k}: ${v}`)
        .join("\n"),
    );
    setOauth(!!item.oauth);
  };
  const shown = useMemo(
    () => presets.filter((item) => stdioEnabled || item.transport !== "stdio"),
    [presets, stdioEnabled],
  );
  return (
    <Card style={{ gap: 12 }}>
      <Text style={s.heading}>추천 서비스</Text>
      <View style={[s.row, { gap: 7, flexWrap: "wrap" }]}>
        {shown.map((item) => (
          <Button key={item.id} small primary={preset?.id === item.id} onPress={() => choose(item)}>
            {item.name}
          </Button>
        ))}
      </View>
      {preset && (
        <Text style={s.small}>
          {preset.description} · 도움말: {preset.docs}
        </Text>
      )}
      <Field label="이름" value={name} onChangeText={setName} placeholder="예: GitHub" />
      <View style={[s.row, { gap: 7 }]}>
        {(stdioEnabled ? (["http", "sse", "stdio"] as const) : (["http", "sse"] as const)).map(
          (kind) => (
            <Button
              key={kind}
              small
              primary={transport === kind}
              onPress={() => setTransport(kind)}
            >
              {kind === "http" ? "서버 주소" : kind === "sse" ? "서버 주소 (SSE)" : "실행 명령"}
            </Button>
          ),
        )}
      </View>
      {transport === "stdio" ? (
        <>
          <Field
            label="실행 명령 (stdio)"
            value={command}
            onChangeText={setCommand}
            placeholder="npx, uvx, node, python…"
            autoCapitalize="none"
          />
          <Field
            label="명령 뒤에 붙일 값"
            value={args}
            onChangeText={setArgs}
            placeholder="-y @modelcontextprotocol/server-memory"
            autoCapitalize="none"
          />
          <Field
            label="추가 정보 (한 줄에 '이름=값', 암호화해 저장 · 환경 변수)"
            value={env}
            onChangeText={setEnv}
            multiline
            autoCapitalize="none"
          />
        </>
      ) : (
        <>
          <Field
            label="서버 주소"
            value={url}
            onChangeText={setUrl}
            placeholder="https://…/mcp"
            autoCapitalize="none"
            keyboardType="url"
          />
          <Field
            label="인증 정보 (한 줄에 '이름: 값', 암호화해 저장 · 헤더)"
            value={headers}
            onChangeText={setHeaders}
            multiline
            autoCapitalize="none"
          />
          <CheckRow
            label="서비스 계정으로 로그인 (노션, Linear 등 · OAuth)"
            checked={oauth}
            onPress={() => setOauth(!oauth)}
          />
        </>
      )}
      <CheckRow
        label="보기만 허용 (내용은 바꾸지 않아요)"
        checked={readonly}
        onPress={() => setReadonly(!readonly)}
      />
      <Button
        primary
        busy={busy}
        disabled={
          !name.trim() ||
          (transport === "stdio" ? !command.trim() : !/^https?:\/\/.+/.test(url.trim()))
        }
        onPress={() =>
          onAdd({
            name: name.trim(),
            transport,
            preset: preset?.id,
            mode: readonly ? "readonly" : "auto",
            ...(transport === "stdio"
              ? { command: command.trim(), args: splitArgs(args), env: parsePairs(env, "=") }
              : { url: url.trim(), headers: parsePairs(headers, ":"), oauth }),
          })
        }
      >
        추가하고 연결하기
      </Button>
    </Card>
  );
}

function ImportServers({ busy, onImport }: { busy: boolean; onImport: (json: string) => void }) {
  const [json, setJson] = useState("");
  return (
    <Card style={{ gap: 10 }}>
      <Text style={s.muted}>
        Claude Desktop이나 Cursor에서 쓰던 설정을 그대로 붙여 넣으세요. (MCP 설정 JSON:{" "}
        {'{ "mcpServers": { … } }'})
      </Text>
      <Field
        label="설정 내용"
        value={json}
        onChangeText={setJson}
        multiline
        autoCapitalize="none"
      />
      <Button primary busy={busy} disabled={json.trim().length < 2} onPress={() => onImport(json)}>
        가져오기
      </Button>
    </Card>
  );
}

function KoreaKeys({
  korea,
  busy,
  onSave,
  onClose,
}: {
  korea: KoreaOverview;
  busy: boolean;
  onSave: (keys: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const services = korea.status.서비스;
  return (
    <Card style={{ gap: 12 }}>
      <View style={s.between}>
        <Text style={s.heading}>한국 서비스 인증키</Text>
        <Button small onPress={onClose}>
          닫기
        </Button>
      </View>
      <Text style={s.small}>
        인증키는 암호화해서 저장하고 다시 보여 주지 않아요. 바꿀 것만 새로 넣고, 지우려면 "삭제"를
        누르세요. 서버를 설치할 때 넣어 둔 인증키가 있으면 그게 먼저 쓰여요.
      </Text>
      {services.map((service) => {
        const key = korea.keys.find((item) => item.name === service.키);
        return (
          <View key={service.키} style={{ gap: 4 }}>
            <View style={[s.row, { gap: 8 }]}>
              <Text style={[s.text, { fontWeight: "600", flex: 1 }]}>{service.이름}</Text>
              <Chip tint={service.연결됨 ? colors.green : colors.line}>
                {key?.fromEnvironment ? "서버에 설정됨" : service.연결됨 ? "연결됨" : "연결 안 됨"}
              </Chip>
            </View>
            <Text style={s.small}>{service.용도}</Text>
            {!!service.발급방법 && <Text style={s.small}>받는 곳: {service.발급방법}</Text>}
            {!key?.fromEnvironment && (
              <View style={[s.row, { gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="인증키"
                    accessibilityLabel={service.이름}
                    value={values[service.키] ?? ""}
                    onChangeText={(text) => setValues({ ...values, [service.키]: text })}
                    placeholder={
                      service.연결됨 ? "저장돼 있어요 (바꾸려면 새로 입력)" : "여기에 붙여 넣기"
                    }
                    secureTextEntry
                    autoCapitalize="none"
                  />
                </View>
                {service.연결됨 && (
                  <Button small danger onPress={() => void onSave({ [service.키]: "" })}>
                    삭제
                  </Button>
                )}
              </View>
            )}
          </View>
        );
      })}
      <Button
        primary
        busy={busy}
        disabled={!Object.values(values).some((value) => value.trim())}
        onPress={() =>
          void onSave(
            Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim())),
          ).then(() => setValues({}))
        }
      >
        저장
      </Button>
      <Text style={s.small}>
        쓸 수 있는 기능 {korea.tools.length}개 중{" "}
        {korea.tools.filter((tool) => tool.available).length}개
      </Text>
    </Card>
  );
}
