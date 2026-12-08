// 앱 곳곳에서 쓰는 움직임. React Native 기본 Animated만 써서 안드로이드·iOS·웹에서 똑같이 돌아요.
// 휴대폰에서 '동작 줄이기'를 켜 두면 움직임 없이 바로 보여 줘요.
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";

export const native = Platform.OS !== "web";
export const easeOut = Easing.bezier(0.2, 0.9, 0.25, 1);

let reduced = false;
AccessibilityInfo.isReduceMotionEnabled?.()
  .then((value) => {
    reduced = value;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener?.("reduceMotionChanged", (value) => {
  reduced = value;
});
export const reduceMotion = () => reduced;

/** 처음 나타날 때(또는 replay 값이 바뀔 때마다) 아래에서 살짝 올라오며 나타나요. */
export function FadeIn({
  children,
  delay = 0,
  from = 10,
  scale,
  duration = 280,
  replay,
  style,
  ...props
}: ViewProps & {
  children?: ReactNode;
  delay?: number;
  from?: number;
  scale?: number;
  duration?: number;
  replay?: unknown;
  style?: StyleProp<ViewStyle>;
}) {
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: easeOut,
      useNativeDriver: native,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, delay, duration, replay]);
  return (
    <Animated.View
      {...props}
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) },
            ...(scale === undefined
              ? []
              : [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [scale, 1] }) }]),
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** 보였다가 사라질 때도 부드럽게 빠지도록, 사라지는 동안은 화면에 남겨 둬요. */
export function usePresence(visible: boolean, enter = 260, exit = 180) {
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) setMounted(true);
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reduced ? 0 : visible ? enter : exit,
      easing: visible ? easeOut : Easing.in(Easing.cubic),
      useNativeDriver: native,
    });
    animation.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [visible, progress, enter, exit]);
  return { mounted: mounted || visible, progress };
}

/** 누르는 동안 살짝 작아졌다가 떼면 통통 튀며 돌아와요. */
export function usePressScale(to = 0.96) {
  const scale = useRef(new Animated.Value(1)).current;
  const go = (toValue: number) => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue,
      speed: 40,
      bounciness: toValue === 1 ? 9 : 0,
      useNativeDriver: native,
    }).start();
  };
  return { scale, pressIn: () => go(to), pressOut: () => go(1) };
}

export const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** 작업 중일 때 위아래로 천천히 떠 있어요. */
export function Float({
  active,
  children,
  distance = 3,
}: {
  active: boolean;
  children: ReactNode;
  distance?: number;
}) {
  const lift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || reduced) {
      Animated.timing(lift, { toValue: 0, duration: 200, useNativeDriver: native }).start();
      return;
    }
    const half = { duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: native };
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(lift, { ...half, toValue: 1 }),
        Animated.timing(lift, { ...half, toValue: 0 }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, lift]);
  return (
    <Animated.View
      style={{
        transform: [
          { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -distance] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** 답변을 쓰는 동안 점 세 개가 차례로 튀어 올라요. */
export function TypingDots({ color }: { color: string }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(t, {
        toValue: 1,
        duration: 1150,
        easing: Easing.linear,
        useNativeDriver: native,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <>
      {[0, 1, 2].map((i) => {
        const at = i * 0.15;
        const inputRange = [0, 0.05 + at, 0.2 + at, 0.35 + at, 1];
        return (
          <Animated.View
            key={i}
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: color,
              opacity: reduced
                ? 0.6
                : t.interpolate({ inputRange, outputRange: [0.35, 0.35, 1, 0.35, 0.35] }),
              transform: [
                {
                  translateY: reduced
                    ? 0
                    : t.interpolate({ inputRange, outputRange: [0, 0, -4, 0, 0] }),
                },
              ],
            }}
          />
        );
      })}
    </>
  );
}
