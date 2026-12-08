// 앱 첫 화면: 서버 주소, 가입(비밀번호 → 내 이름 → 비서 이름), 로그인.
import { ArrowLeft } from "lucide-react-native";
import { type ReactNode, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { iyeyo } from "./korean";
import { AnimatedPressable, FadeIn, usePressScale } from "./motion";
import { Button, Card, colors, ErrorNotice, Field, IconButton, Mascot, s } from "./ui";

type Avatar = "sky" | "sand" | "lilac";
export type SignupInput = {
  password: string;
  name: string;
  assistantName: string;
  avatar: Avatar;
};

function Shell({
  children,
  mascot = "sky",
  onBack,
}: {
  children: ReactNode;
  mascot?: Avatar;
  onBack?: () => void;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        {onBack && (
          <View style={{ position: "absolute", top: 12, left: 16, zIndex: 1 }}>
            <IconButton icon={ArrowLeft} label="이전" onPress={onBack} />
          </View>
        )}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            alignItems: "center",
            padding: 24,
          }}
        >
          <View style={{ width: "100%", maxWidth: 420, gap: 22, alignItems: "center" }}>
            <FadeIn from={14} scale={0.8} duration={420}>
              <Mascot size={72} variant={mascot} />
            </FadeIn>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Heading({ title, detail }: { title: string; detail?: string }) {
  return (
    <FadeIn delay={80} style={{ alignItems: "center", gap: 8 }}>
      <Text
        style={{
          fontSize: 26,
          color: colors.text,
          letterSpacing: -0.8,
          fontWeight: "600",
          textAlign: "center",
        }}
      >
        {title}
      </Text>
      {!!detail && <Text style={[s.muted, { textAlign: "center" }]}>{detail}</Text>}
    </FadeIn>
  );
}

function TextLink({ children, onPress }: { children: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, paddingVertical: 4 })}
    >
      <Text style={[s.muted, { textAlign: "center", textDecorationLine: "underline" }]}>
        {children}
      </Text>
    </Pressable>
  );
}

function Steps({ current }: { current: number }) {
  return (
    <View style={[s.row, { gap: 6 }]} accessibilityLabel={`3단계 중 ${current + 1}단계`}>
      {[0, 1, 2].map((step) => (
        <View
          key={step}
          style={{
            width: step === current ? 18 : 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: step <= current ? colors.blueDark : "#D8DBDE",
          }}
        />
      ))}
    </View>
  );
}

export function ServerScreen({
  initial,
  busy,
  error,
  onSubmit,
}: {
  initial: string;
  busy: boolean;
  error: string;
  onSubmit: (address: string) => void;
}) {
  const [address, setAddress] = useState(initial);
  return (
    <Shell>
      <Heading title="오이 서버 연결" detail="집에서 켜 둔 오이 서버 주소를 넣어 주세요." />
      <FadeIn delay={170} from={18} style={{ width: "100%" }}>
        <Card style={{ width: "100%" }}>
          <ErrorNotice error={error} />
          <Field
            label="서버 주소"
            value={address}
            onChangeText={setAddress}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="예: http://192.168.0.10:8080"
            onSubmitEditing={() => onSubmit(address)}
          />
          <Button primary busy={busy} disabled={!address.trim()} onPress={() => onSubmit(address)}>
            다음
          </Button>
          <Text style={[s.small, { marginTop: 15 }]}>주소는 이 휴대폰에만 저장돼요.</Text>
        </Card>
      </FadeIn>
    </Shell>
  );
}

export function LoginScreen({
  busy,
  error,
  onSubmit,
  onChangeServer,
}: {
  busy: boolean;
  error: string;
  onSubmit: (password: string) => void;
  onChangeServer?: () => void;
}) {
  const [password, setPassword] = useState("");
  const [help, setHelp] = useState(false);
  return (
    <Shell>
      <Heading title="로그인" />
      <FadeIn delay={170} from={18} style={{ width: "100%" }}>
        <Card style={{ width: "100%" }}>
          <ErrorNotice error={error} />
          <Field
            label="비밀번호"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => password && onSubmit(password)}
          />
          <Button primary busy={busy} disabled={!password} onPress={() => onSubmit(password)}>
            로그인
          </Button>
          {help && (
            <FadeIn from={-4}>
              <Text style={[s.small, { marginTop: 15 }]}>
                서버의 .env 파일에 있는 OI_ACCESS_KEY 값을 넣어도 들어갈 수 있어요.
              </Text>
            </FadeIn>
          )}
        </Card>
      </FadeIn>
      <FadeIn delay={240} style={{ gap: 6 }}>
        {!help && <TextLink onPress={() => setHelp(true)}>비밀번호를 잊었어요</TextLink>}
        {onChangeServer && <TextLink onPress={onChangeServer}>다른 서버에 연결</TextLink>}
      </FadeIn>
    </Shell>
  );
}

function AvatarChoice({
  variant,
  selected,
  onPress,
}: {
  variant: Avatar;
  selected: boolean;
  onPress: () => void;
}) {
  const press = usePressScale(0.9);
  const labels = { sky: "하늘색", sand: "모래색", lilac: "연보라색" };
  return (
    <AnimatedPressable
      accessibilityRole="radio"
      accessibilityLabel={`${labels[variant]} 카피바라`}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      onPressIn={press.pressIn}
      onPressOut={press.pressOut}
      style={{
        padding: 7,
        borderRadius: 26,
        borderWidth: 2,
        borderColor: selected ? colors.blueDark : "transparent",
        backgroundColor: selected ? colors.sky : colors.canvas,
        transform: [{ scale: press.scale }],
      }}
    >
      <Mascot size={58} variant={variant} />
    </AnimatedPressable>
  );
}

/** 가입 → 내 이름 → 비서 이름. 마지막에 한 번에 서버에 보내요. */
export function SignupScreen({
  busy,
  error,
  sample,
  onDone,
  onSkip,
  onChangeServer,
}: {
  busy: boolean;
  error: string;
  sample: boolean;
  onDone: (input: SignupInput) => void;
  onSkip: () => void;
  onChangeServer?: () => void;
}) {
  const [step, setStep] = useState(0);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [name, setName] = useState("");
  const [assistantName, setAssistantName] = useState("오이");
  const [avatar, setAvatar] = useState<Avatar>("sky");
  const [problem, setProblem] = useState("");
  const back = () => {
    setProblem("");
    setStep(step - 1);
  };

  if (step === 0) {
    const next = () => {
      if (password.length < 6) return setProblem("비밀번호는 6자 이상으로 정해 주세요.");
      if (password !== confirm) return setProblem("비밀번호가 서로 달라요.");
      setProblem("");
      setStep(1);
    };
    return (
      <Shell key="password">
        <Steps current={0} />
        <Heading title="가입" detail="이 서버에 처음 가입한 사람만 쓸 수 있어요." />
        <FadeIn delay={170} from={18} style={{ width: "100%" }}>
          <Card style={{ width: "100%" }}>
            <ErrorNotice error={problem || error} />
            <Field
              label="비밀번호"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="6자 이상"
            />
            <Field
              label="비밀번호 확인"
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={next}
            />
            <Button primary disabled={!password || !confirm} onPress={next}>
              가입하기
            </Button>
          </Card>
        </FadeIn>
        <FadeIn delay={240} style={{ gap: 6 }}>
          {sample && <TextLink onPress={onSkip}>가입 없이 둘러보기</TextLink>}
          {onChangeServer && <TextLink onPress={onChangeServer}>다른 서버에 연결</TextLink>}
        </FadeIn>
      </Shell>
    );
  }

  if (step === 1)
    return (
      <Shell key="name" onBack={back}>
        <Steps current={1} />
        <Heading title="이름을 알려 주세요" detail="비서가 이 이름으로 불러요." />
        <FadeIn delay={170} from={18} style={{ width: "100%" }}>
          <Card style={{ width: "100%" }}>
            <Field
              label="이름"
              value={name}
              onChangeText={setName}
              placeholder="예: 지우"
              autoFocus
              maxLength={40}
              onSubmitEditing={() => name.trim() && setStep(2)}
            />
            <Button primary disabled={!name.trim()} onPress={() => setStep(2)}>
              다음
            </Button>
          </Card>
        </FadeIn>
      </Shell>
    );

  const assistant = assistantName.trim();
  return (
    <Shell key="assistant" onBack={back} mascot={avatar}>
      <Steps current={2} />
      <Heading title="비서 이름을 정해 주세요" />
      <FadeIn delay={170} from={18} style={{ width: "100%" }}>
        <Card style={{ width: "100%", gap: 4 }}>
          <ErrorNotice error={error} />
          <View style={[s.row, { gap: 12, justifyContent: "center", marginBottom: 16 }]}>
            {(["sky", "sand", "lilac"] as const).map((item) => (
              <AvatarChoice
                key={item}
                variant={item}
                selected={avatar === item}
                onPress={() => setAvatar(item)}
              />
            ))}
          </View>
          <Field
            label="비서 이름"
            value={assistantName}
            onChangeText={setAssistantName}
            maxLength={40}
          />
          <View style={[s.row, { gap: 7, flexWrap: "wrap", marginTop: -6, marginBottom: 16 }]}>
            {["오이", "하루", "모모", "봄이"].map((item) => (
              <Button
                key={item}
                small
                primary={assistant === item}
                onPress={() => setAssistantName(item)}
              >
                {item}
              </Button>
            ))}
          </View>
          {!!assistant && (
            <View
              style={{
                alignSelf: "flex-start",
                maxWidth: "90%",
                paddingHorizontal: 15,
                paddingVertical: 11,
                borderRadius: 20,
                borderBottomLeftRadius: 7,
                backgroundColor: "#EEEEF0",
                marginBottom: 16,
              }}
            >
              <Text style={[s.text, { fontSize: 15 }]}>
                {`${name.trim()}님, 안녕하세요. ${iyeyo(assistant)}.`}
              </Text>
            </View>
          )}
          <Button
            primary
            busy={busy}
            disabled={!assistant}
            onPress={() =>
              onDone({ password, name: name.trim(), assistantName: assistant, avatar })
            }
          >
            시작하기
          </Button>
        </Card>
      </FadeIn>
    </Shell>
  );
}

export function OfflineScreen({
  error,
  onRetry,
  onChangeServer,
}: {
  error: string;
  onRetry: () => void;
  onChangeServer?: () => void;
}) {
  return (
    <Shell>
      <View style={{ width: "100%", gap: 12 }}>
        <ErrorNotice error={error} />
        <Button primary onPress={onRetry}>
          다시 시도
        </Button>
        {onChangeServer && <Button onPress={onChangeServer}>다른 서버에 연결</Button>}
      </View>
    </Shell>
  );
}
