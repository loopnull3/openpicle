import { LogOut, Server } from "lucide-react-native";
import { createContext, useContext } from "react";
import { Text, View } from "react-native";
import { apiUrl } from "./api";
import { choosesServer } from "./connection-store";
import { Button, Card, colors, s } from "./ui";

/** Lets the phone app leave the current server (to switch servers or keys). */
export const ConnectionContext = createContext<{ signOut: () => void } | null>(null);

/** Shows which Oi server this phone is connected to; web always uses its own origin. */
export function ConnectionCard({ query = "" }: { query?: string }) {
  const connection = useContext(ConnectionContext);
  if (!choosesServer || !connection) return null;
  if (query && !"서버 연결 주소 오이".includes(query.trim())) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={s.heading}>서버 연결</Text>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Server size={18} color={colors.blueDark} />
          <Text style={[s.text, { flex: 1 }]} selectable>
            {apiUrl()}
          </Text>
        </View>
        <Text style={s.small}>
          이 휴대폰은 위 오이 서버에 연결돼 있어요. 연결을 해제하면 저장된 접근 키를 지우고 다른
          서버나 키로 다시 연결할 수 있어요.
        </Text>
        <Button small icon={LogOut} onPress={connection.signOut}>
          연결 해제
        </Button>
      </Card>
    </View>
  );
}
