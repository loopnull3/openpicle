import { ArrowRight, Bell, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useAgentWorkspace } from "./agent-workspace";
import { Button, Card, colors, ErrorNotice, resultSummary, s } from "./ui";
import { useWorkspace } from "./workspace";

export function BackgroundUpdates() {
  const { data, mutate } = useAgentWorkspace();
  const { open } = useWorkspace();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // 작업 결과와 Claude Code 작업 알림은 대화에도 보여 줘요.
  const updates =
    data?.notifications.filter(
      (item) => !item.read && (item.taskId || item.kind === "claude-code"),
    ) || [];
  const update = updates[0];
  if (!update || data?.identity.showChatUpdates === false) return null;
  async function dismiss() {
    if (!update) return;
    setBusy(true);
    try {
      await mutate(`/notifications/${update.id}/read`, {});
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card style={{ backgroundColor: colors.sky, padding: 16, gap: 10 }}>
      <View style={[s.between, { gap: 12 }]}>
        <View style={[s.row, { gap: 7 }]}>
          <Bell size={14} color={colors.blueDark} />
          <Text style={s.small}>새 알림</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="새 알림 닫기"
          disabled={busy}
          onPress={() => void dismiss()}
          hitSlop={10}
          style={{ padding: 6 }}
        >
          <X size={16} color={colors.muted} />
        </Pressable>
      </View>
      <Text style={s.heading}>{update.title}</Text>
      <Text style={s.text}>{resultSummary(update.body)}</Text>
      <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
        {!!update.taskId && (
          <Button
            small
            icon={ArrowRight}
            onPress={() => update.taskId && open({ type: "task", taskId: update.taskId })}
          >
            작업 보기
          </Button>
        )}
        {updates.length > 1 && (
          <Button small onPress={() => open({ type: "notifications" })}>
            알림 {updates.length - 1}개 더 보기
          </Button>
        )}
      </View>
      <ErrorNotice error={error} />
    </Card>
  );
}
