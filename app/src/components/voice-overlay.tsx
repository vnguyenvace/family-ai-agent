import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";
import { useDictation } from "@/hooks/use-dictation";
import { useTheme } from "@/hooks/use-theme";
import { getAutoSendMs } from "@/lib/voice-settings";

const ORB = 190;

/**
 * Full-screen voice mode: a glowing orb that swells with the person's voice and
 * shows their words as they speak. Send hands the text back; nothing is sent
 * without Send (or the auto-send pause set in Settings).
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
  const reduceMotion = useReducedMotion();
  const [text, setText] = useState("");

  // Voice level 0..1, eased so the orb moves smoothly rather than jittering.
  const level = useSharedValue(0);
  const onVolume = useCallback(
    (v: number) => {
      level.set(withTiming(v, { duration: 140 }));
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

  // Slow breathing and two orbiting rings, always gentle; still when Reduce Motion is on.
  const breath = useSharedValue(0);
  const spinA = useSharedValue(0);
  const spinB = useSharedValue(0);
  useEffect(() => {
    if (!visible || reduceMotion) return;
    breath.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
      ),
    );
    spinA.set(
      withRepeat(
        withTiming(360, { duration: 9000, easing: Easing.linear }),
        -1,
      ),
    );
    spinB.set(
      withRepeat(
        withTiming(-360, { duration: 13000, easing: Easing.linear }),
        -1,
      ),
    );
    return () => {
      cancelAnimation(breath);
      cancelAnimation(spinA);
      cancelAnimation(spinB);
    };
  }, [visible, reduceMotion, breath, spinA, spinB]);

  const core = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + breath.get() * 0.03 + level.get() * 0.12 }],
  }));
  const haloNear = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + breath.get() * 0.04 + level.get() * 0.25 }],
    opacity: 0.16 + level.get() * 0.24,
  }));
  const haloFar = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + breath.get() * 0.05 + level.get() * 0.45 }],
    opacity: 0.08 + level.get() * 0.12,
  }));
  const ringA = useAnimatedStyle(() => ({
    transform: [
      { rotateZ: `${spinA.get()}deg` },
      { scaleY: 0.34 },
      { scale: 1 + level.get() * 0.1 },
    ],
  }));
  const ringB = useAnimatedStyle(() => ({
    transform: [
      { rotateZ: `${60 + spinB.get()}deg` },
      { scaleY: 0.28 },
      { scale: 1 + level.get() * 0.14 },
    ],
  }));

  const listening = dictation.listening;
  const label = dictation.error
    ? dictation.error
    : listening
      ? text
        ? ""
        : "I'm listening…"
      : text
        ? "Tap the orb to keep talking"
        : "Tap the orb to talk";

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
          <View style={styles.top}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              VOICE
            </ThemedText>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? "Listening" : "Start listening"}
            disabled={listening}
            onPress={() => dictation.start(text)}
            style={styles.stage}
          >
            <Animated.View
              style={[
                styles.circle,
                styles.haloFar,
                { backgroundColor: theme.accent },
                haloFar,
              ]}
            />
            <Animated.View
              style={[
                styles.circle,
                styles.haloNear,
                { backgroundColor: theme.accent },
                haloNear,
              ]}
            />
            <Animated.View
              style={[
                styles.circle,
                styles.ring,
                { borderColor: theme.accent },
                ringA,
              ]}
            />
            <Animated.View
              style={[
                styles.circle,
                styles.ring,
                { borderColor: theme.today },
                ringB,
              ]}
            />
            <Animated.View
              style={[
                styles.circle,
                styles.core,
                { backgroundColor: theme.accent },
                core,
              ]}
            >
              {/* soft highlight for a glassy look */}
              <View style={styles.sheen} />
              <View style={styles.glint} />
              {!listening && (
                <SymbolView
                  name="mic.fill"
                  size={40}
                  tintColor={theme.onAccent}
                />
              )}
            </Animated.View>
          </Pressable>

          <View style={styles.words}>
            {!!label && (
              <ThemedText
                type="smallBold"
                style={[
                  styles.center,
                  {
                    color: dictation.error ? theme.danger : theme.textSecondary,
                  },
                ]}
              >
                {label}
              </ThemedText>
            )}
            {!!text && (
              <ThemedText style={styles.transcript} numberOfLines={5}>
                {text}
              </ThemedText>
            )}
            {listening && getAutoSendMs() ? (
              <ThemedText
                type="small"
                themeColor="textSecondary"
                style={styles.center}
              >
                {"Pause when you're done and I'll send it"}
              </ThemedText>
            ) : null}
          </View>

          <View style={styles.buttons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              onPress={cancel}
              style={({ pressed }) => [
                styles.round,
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
              accessibilityLabel="Send"
              disabled={!text.trim()}
              onPress={send}
              style={({ pressed }) => [
                styles.round,
                {
                  backgroundColor: theme.accent,
                  opacity: !text.trim() ? 0.35 : pressed ? 0.6 : 1,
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
  top: { alignItems: "center", paddingTop: Spacing.three },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  circle: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  core: { width: ORB, height: ORB, borderRadius: ORB / 2 },
  // A soft white glint and a smaller bright spot give the orb a glassy, lit look in light and dark mode.
  sheen: {
    position: 'absolute',
    width: ORB * 0.62,
    height: ORB * 0.36,
    borderRadius: ORB,
    top: ORB * 0.1,
    left: ORB * 0.1,
    backgroundColor: '#FFFFFF',
    opacity: 0.16,
    transform: [{ rotate: '-28deg' }],
  },
  glint: {
    position: 'absolute',
    width: ORB * 0.16,
    height: ORB * 0.1,
    borderRadius: ORB,
    top: ORB * 0.2,
    left: ORB * 0.24,
    backgroundColor: '#FFFFFF',
    opacity: 0.35,
    transform: [{ rotate: '-28deg' }],
  },
  haloNear: { width: ORB * 1.35, height: ORB * 1.35, borderRadius: ORB },
  haloFar: { width: ORB * 1.8, height: ORB * 1.8, borderRadius: ORB },
  ring: {
    width: ORB * 1.45,
    height: ORB * 1.45,
    borderRadius: ORB,
    borderWidth: 2,
    opacity: 0.55,
    overflow: "visible",
  },
  words: {
    minHeight: 150,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
    justifyContent: "flex-start",
  },
  center: { textAlign: "center" },
  transcript: {
    fontSize: 22,
    lineHeight: 30,
    fontWeight: "600",
    textAlign: "center",
  },
  buttons: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.five,
    paddingBottom: Spacing.four,
  },
  round: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
});
