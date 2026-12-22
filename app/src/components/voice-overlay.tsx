import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";
import { useDictation } from "@/hooks/use-dictation";
import { useTheme } from "@/hooks/use-theme";
import { getAutoSendMs } from "@/lib/voice-settings";

const ORB = 200;
/** Silence that ends a spoken message, unless a different pause is chosen in Settings. */
const DEFAULT_PAUSE_MS = 3000;

// The orb's light: soft blue into the nBOT navy, with pink and lavender swirling inside.
const ORB_FILL =
  "radial-gradient(circle at 35% 30%, #F4F7FF 0%, #B9CCF4 28%, #7F9FDC 62%, #3B5B92 100%)";
const SWIRL_PINK =
  "radial-gradient(circle at 50% 50%, rgba(246,188,214,0.85) 0%, rgba(246,188,214,0) 62%)";
const SWIRL_LAVENDER =
  "radial-gradient(circle at 50% 50%, rgba(196,178,246,0.9) 0%, rgba(196,178,246,0) 60%)";
const SWIRL_AQUA =
  "radial-gradient(circle at 50% 50%, rgba(168,226,240,0.7) 0%, rgba(168,226,240,0) 58%)";
const GLOSS =
  "radial-gradient(circle at 32% 24%, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0.15) 22%, rgba(255,255,255,0) 40%)";

/**
 * Hands-free voice mode: a glowing orb that listens, swells with the person's voice and
 * sends by itself after a short pause. Cancel stops without sending.
 */
export function VoiceOverlay({
  visible,
  hints,
  onClose,
  onSend,
}: {
  visible: boolean;
  hints: string[];
  onClose: () => void;
  onSend: (text: string) => void;
}) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const reduceMotion = useReducedMotion();
  const [text, setText] = useState("");
  const pauseMs = getAutoSendMs() || DEFAULT_PAUSE_MS;

  // Voice level 0..1, eased so the orb moves smoothly rather than jittering.
  const level = useSharedValue(0);
  const onVolume = useCallback(
    (v: number) => {
      level.set(
        withTiming(v, { duration: 160, easing: Easing.out(Easing.quad) }),
      );
    },
    [level],
  );

  const finish = (spoken: string) => {
    const t = spoken.trim();
    setText("");
    level.set(0);
    if (t) onSend(t);
    else onClose();
  };
  const dictation = useDictation({
    setText,
    hints,
    onVolume,
    autoSendMs: pauseMs,
    onAutoSend: finish,
  });

  function cancel() {
    dictation.stop();
    setText("");
    level.set(0);
    onClose();
  }

  function send() {
    dictation.stop();
    finish(text);
  }

  // Always-on gentle motion: breathing, colours swirling inside, ripples while speaking.
  const breath = useSharedValue(0);
  const swirl = useSharedValue(0);
  const ripple = useSharedValue(0);
  const ripple2 = useSharedValue(0);
  useEffect(() => {
    if (!visible || reduceMotion) return;
    breath.set(
      withRepeat(
        withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      ),
    );
    swirl.set(
      withRepeat(withTiming(1, { duration: 14000, easing: Easing.linear }), -1),
    );
    ripple.set(
      withRepeat(
        withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }),
        -1,
      ),
    );
    ripple2.set(
      withDelay(
        900,
        withRepeat(
          withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }),
          -1,
        ),
      ),
    );
    return () => {
      [breath, swirl, ripple, ripple2].forEach((v) => {
        cancelAnimation(v);
        v.set(0);
      });
    };
  }, [visible, reduceMotion, breath, swirl, ripple, ripple2]);

  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + breath.get() * 0.025 + level.get() * 0.09 }],
  }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: 0.45 + breath.get() * 0.1 + level.get() * 0.45,
    transform: [{ scale: 1 + breath.get() * 0.04 + level.get() * 0.22 }],
  }));
  // Swirling colour clouds inside the orb, each circling at its own speed and distance.
  const cloud = (turns: number, radius: number, phase: number) => {
    "worklet";
    const a = (swirl.get() * turns + phase) * Math.PI * 2;
    return {
      transform: [
        { translateX: Math.cos(a) * radius },
        { translateY: Math.sin(a) * radius },
      ],
    };
  };
  const pinkStyle = useAnimatedStyle(() => cloud(1, ORB * 0.22, 0));
  const lavenderStyle = useAnimatedStyle(() => cloud(-1, ORB * 0.2, 0.35));
  const aquaStyle = useAnimatedStyle(() => cloud(2, ORB * 0.16, 0.7));
  // Ripples spread out only while the person is speaking.
  const rippleStyle = (p: typeof ripple) => {
    "worklet";
    return {
      opacity: (1 - p.get()) * Math.min(1, level.get() * 2.2) * 0.6,
      transform: [{ scale: 1 + p.get() * 0.55 }],
    };
  };
  const ripple1Style = useAnimatedStyle(() => rippleStyle(ripple));
  const ripple2Style = useAnimatedStyle(() => rippleStyle(ripple2));

  const listening = dictation.listening;
  const seconds = Math.round(pauseMs / 1000);
  const prompt = dictation.error
    ? dictation.error
    : listening
      ? text
        ? `I'll send it when you pause for ${seconds} s`
        : "Go ahead, I'm listening"
      : text
        ? "Tap the orb to keep talking"
        : "Tap the orb to talk";
  const glowColor = dark ? "rgba(142,167,214,0.55)" : "rgba(110,143,214,0.45)";

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="overFullScreen"
      transparent
      onShow={() => dictation.start("")}
      onRequestClose={cancel}
    >
      <View style={[styles.flex, { backgroundColor: theme.background }]}>
        <SafeAreaView style={styles.flex} edges={["top", "bottom"]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? "Listening" : "Start listening"}
            disabled={listening}
            onPress={() => dictation.start(text)}
            style={styles.stage}
          >
            <Animated.View
              style={[
                styles.round,
                styles.ripple,
                { borderColor: glowColor },
                ripple1Style,
              ]}
            />
            <Animated.View
              style={[
                styles.round,
                styles.ripple,
                { borderColor: glowColor },
                ripple2Style,
              ]}
            />
            <Animated.View
              style={[
                styles.round,
                styles.glow,
                {
                  backgroundColor: glowColor,
                  boxShadow: `0 0 100px 60px ${glowColor}`,
                },
                glowStyle,
              ]}
            />
            <Animated.View style={[styles.round, styles.orb, orbStyle]}>
              <Animated.View
                style={[
                  styles.cloud,
                  { backgroundImage: SWIRL_LAVENDER },
                  lavenderStyle,
                ]}
              />
              <Animated.View
                style={[
                  styles.cloud,
                  { backgroundImage: SWIRL_PINK },
                  pinkStyle,
                ]}
              />
              <Animated.View
                style={[
                  styles.cloud,
                  styles.cloudSmall,
                  { backgroundImage: SWIRL_AQUA },
                  aquaStyle,
                ]}
              />
              <View
                style={[StyleSheet.absoluteFill, { backgroundImage: GLOSS }]}
              />
              {!listening && (
                <SymbolView name="mic.fill" size={40} tintColor="#FFFFFF" />
              )}
            </Animated.View>
          </Pressable>

          <View style={styles.words}>
            {!!text && (
              <ThemedText style={styles.transcript} numberOfLines={5}>
                {text}
              </ThemedText>
            )}
            <ThemedText
              type={text ? "small" : "smallBold"}
              style={[
                styles.center,
                { color: dictation.error ? theme.danger : theme.textSecondary },
              ]}
            >
              {prompt}
            </ThemedText>
          </View>

          <View style={styles.buttons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              onPress={cancel}
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: theme.backgroundElement,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <SymbolView name="xmark" size={22} tintColor={theme.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send now"
              disabled={!text.trim()}
              onPress={send}
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: theme.accent,
                  opacity: !text.trim() ? 0.3 : pressed ? 0.6 : 1,
                },
              ]}
            >
              <SymbolView
                name="arrow.up"
                size={24}
                tintColor={theme.onAccent}
              />
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  round: {
    position: "absolute",
    width: ORB,
    height: ORB,
    borderRadius: ORB / 2,
  },
  ripple: { borderWidth: 1.5 },
  glow: { width: ORB * 0.78, height: ORB * 0.78, borderRadius: ORB },
  orb: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundImage: ORB_FILL,
  },
  cloud: {
    position: "absolute",
    width: ORB * 1.05,
    height: ORB * 1.05,
    left: -ORB * 0.02,
    top: -ORB * 0.02,
  },
  cloudSmall: {
    width: ORB * 0.8,
    height: ORB * 0.8,
    left: ORB * 0.1,
    top: ORB * 0.1,
  },
  words: { minHeight: 160, paddingHorizontal: Spacing.four, gap: Spacing.two },
  center: { textAlign: "center" },
  transcript: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "600",
    textAlign: "center",
  },
  buttons: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.five,
    paddingBottom: Spacing.four,
  },
  button: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
});
