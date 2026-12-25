import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
// The gesture library's ScrollView, so swiping the cards never switches tabs.
import { ScrollView } from "react-native-gesture-handler";

import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { colorOf, FAMILY_COLOR } from "@/lib/member-colors";
import { eventEmoji, nextUp, whenLabel } from "@/lib/next-up";
import type { Row } from "@/lib/occurrences";

const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const timeFmt = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const GAP = Spacing.three;

/**
 * Today's events as big cards you swipe through, starting at what's on now or next.
 * When nothing is left today, one calm card says what's coming next.
 */
export function TodayStrip({
  events,
  later,
  pendingLabel,
  onPressEvent,
}: {
  events: Row[];
  later: Row | null;
  pendingLabel: string;
  onPressEvent?: (e: Row) => void;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(280, Math.round(width * 0.66));

  // Keep "Now" and "Next" current while the screen is open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const sorted = [...events].sort(
    (a, b) =>
      Number(b.all_day) - Number(a.all_day) ||
      Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
  const next = nextUp(sorted, now);
  const nextIndex = next ? sorted.indexOf(next) : -1;

  // Open on the event that's on now or next, not on this morning's.
  const scroller = useRef<ScrollViewInstance>(null);
  const scrolledTo = useRef<string | null>(null);
  const startAt = next ? `${next.event_id}:${next.occurrence_date}` : null;
  function scrollToNext() {
    if (!startAt || scrolledTo.current === startAt || nextIndex <= 0) return;
    scrolledTo.current = startAt;
    scroller.current?.scrollTo({
      x: nextIndex * (cardWidth + GAP),
      animated: false,
    });
  }

  if (!next) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.surface }]}>
        <Text style={styles.emptyEmoji}>🌿</Text>
        <View style={styles.flex}>
          <ThemedText type="smallBold">
            {events.length ? "All done for today" : "Nothing planned today"}
          </ThemedText>
          {later && (
            <ThemedText type="small" themeColor="textSecondary">
              Next: {eventEmoji(later)} {later.title} ·{" "}
              {whenLabel(later, now, deviceTimeZone)}
            </ThemedText>
          )}
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={cardWidth + GAP}
      decelerationRate="fast"
      onContentSizeChange={scrollToNext}
      style={styles.bleed}
      contentContainerStyle={styles.strip}
    >
      {sorted.map((e) => {
        const start = Date.parse(e.starts_at);
        const end = e.ends_at ? Date.parse(e.ends_at) : start + 3600_000;
        const isNow =
          !e.all_day && start <= now.getTime() && now.getTime() < end;
        const isPast = !e.all_day && end <= now.getTime();
        const badge = isNow ? "Now" : e === next ? "Next" : null;
        const colors = e.people.length ? e.people.map(colorOf) : [FAMILY_COLOR];
        const who = e.people.length
          ? e.people.map((p) => p.nickname).join(", ")
          : "Family";
        const time = e.all_day
          ? "All day"
          : `${timeFmt.format(start)}${e.ends_at ? ` – ${timeFmt.format(end)}` : ""}`;
        return (
          <Pressable
            key={`${e.event_id}:${e.occurrence_date}`}
            disabled={!onPressEvent}
            onPress={() => onPressEvent?.(e)}
            style={({ pressed }) => [styles.shadow, isPast && styles.past, pressed && { opacity: 0.8 }]}
          >
            <View
              accessible
              accessibilityLabel={`${badge ? `${badge}: ` : ""}${e.title}, ${time}, ${who}${e.location_label ? `, ${e.location_label}` : ""}`}
              style={[
                styles.card,
                {
                  width: cardWidth,
                  backgroundColor: theme.surface,
                  borderColor: isNow ? theme.today : "transparent",
                },
              ]}
            >
              <View style={styles.colorBar}>
                {colors.map((c, i) => (
                  <View key={i} style={[styles.flex, { backgroundColor: c }]} />
                ))}
              </View>
              <View style={styles.body}>
                <View style={styles.top}>
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    numberOfLines={1}
                    style={styles.flex}
                  >
                    {time}
                  </ThemedText>
                  {badge && (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: isNow
                            ? theme.today
                            : theme.accentSoft,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: isNow ? theme.onAccent : theme.accent },
                        ]}
                      >
                        {badge}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.emoji}>{eventEmoji(e)}</Text>
                <ThemedText style={styles.title} numberOfLines={2}>
                  {e.title}
                </ThemedText>
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  numberOfLines={1}
                >
                  {[who, e.location_label].filter(Boolean).join(" · ")}
                </ThemedText>
                {e.status === "pending" && (
                  <ThemedText
                    type="small"
                    numberOfLines={1}
                    style={{ color: theme.accent }}
                  >
                    {pendingLabel}
                  </ThemedText>
                )}
              </View>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Cards slide to the screen edges instead of stopping at the page margin.
  bleed: { marginHorizontal: -Spacing.four },
  strip: {
    gap: GAP,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  shadow: {
    borderRadius: 20,
    shadowColor: "#1F2A37",
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  card: {
    minHeight: 172,
    flex: 1,
    borderRadius: 20,
    borderWidth: 2,
    overflow: "hidden",
  },
  past: { opacity: 0.5 },
  colorBar: { flexDirection: "row", height: 5 },
  body: { padding: Spacing.three, gap: Spacing.one, flex: 1 },
  top: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  badge: {
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 12, fontWeight: "700" },
  emoji: { fontSize: 34, lineHeight: 42 },
  title: { fontSize: 18, lineHeight: 23, fontWeight: "700" },
  empty: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: 20,
  },
  emptyEmoji: { fontSize: 30 },
});
