import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, lineLimit, padding, privacySensitive, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { PlatformColor } from 'react-native';

/** What the widget shows; the app fills it in (see lib/widget-sync.ts). */
export type NextUpProps = {
  /** The next event today, or '' when nothing else is on. */
  nextTitle: string;
  nextWhen: string;
  nextEmoji: string;
  /** e.g. "Tomorrow: Swimming 7:30 AM" when today is done; otherwise ''. */
  laterLine: string;
  /** The first few open to-dos, and how many there are in all. */
  todos: string[];
  todoCount: number;
};

/**
 * "Next up": the next thing on today and your to-dos, on the Home Screen and the Lock Screen.
 * Event names, times and to-dos are marked private: iOS greys them out while the phone is
 * locked, so someone picking up a locked phone sees only "Next up" and how many to-dos there are.
 * Runs in the widget, not the app: everything it uses is declared inside the function.
 */
const NextUp = (p: NextUpProps, env: WidgetEnvironment) => {
  'widget';
  const accent = env.colorScheme === 'dark' ? '#8EA7D6' : '#3B5B92';
  const secondary = { type: 'hierarchical' as const, style: 'secondary' as const };
  const todoLine = p.todoCount === 0 ? 'No to-dos' : p.todoCount === 1 ? '1 to-do' : `${p.todoCount} to-dos`;
  const headline = p.nextTitle ? `${p.nextEmoji} ${p.nextTitle}` : p.laterLine || 'Nothing else today';
  const root = [containerBackground(PlatformColor('systemBackground'), 'widget'), widgetURL('familyagent:///')];

  if (env.widgetFamily === 'accessoryInline') {
    return <Text modifiers={[...root, privacySensitive()]}>{p.nextTitle ? `${p.nextEmoji} ${p.nextTitle} · ${p.nextWhen}` : todoLine}</Text>;
  }

  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={root}>
        <Text modifiers={[font({ weight: 'semibold', size: 15 }), lineLimit(1), privacySensitive()]}>{headline}</Text>
        {p.nextTitle ? <Text modifiers={[font({ size: 13 }), lineLimit(1), privacySensitive()]}>{p.nextWhen}</Text> : null}
        <Text modifiers={[font({ size: 13 }), lineLimit(1)]}>{todoLine}</Text>
      </VStack>
    );
  }

  const next = (
    <VStack alignment="leading" spacing={3}>
      <Text modifiers={[font({ weight: 'bold', size: 11 }), foregroundStyle(accent)]}>{p.nextTitle ? 'NEXT UP' : 'TODAY'}</Text>
      <Text modifiers={[font({ weight: 'semibold', size: 16 }), lineLimit(3), privacySensitive()]}>{headline}</Text>
      {p.nextTitle ? <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary), lineLimit(1), privacySensitive()]}>{p.nextWhen}</Text> : null}
      <Spacer />
      <Text modifiers={[font({ weight: 'medium', size: 12 }), foregroundStyle(accent)]}>{todoLine}</Text>
    </VStack>
  );

  if (env.widgetFamily === 'systemSmall') {
    return (
      <HStack modifiers={root}>
        {next}
        <Spacer />
      </HStack>
    );
  }

  // Medium (and larger): next up on the left, to-dos on the right.
  return (
    <HStack alignment="top" spacing={14} modifiers={root}>
      {next}
      <Spacer />
      <VStack alignment="leading" spacing={6} modifiers={[padding({ top: 2 })]}>
        <Text modifiers={[font({ weight: 'bold', size: 11 }), foregroundStyle(accent)]}>TO-DO</Text>
        {p.todos.length ? (
          p.todos.map((t, i) => (
            <Text key={i} modifiers={[font({ size: 13 }), lineLimit(1), privacySensitive()]}>
              ○ {t}
            </Text>
          ))
        ) : (
          <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>All done 🎉</Text>
        )}
        <Spacer />
      </VStack>
    </HStack>
  );
};

export default createWidget<NextUpProps>('NextUp', NextUp, {
  nextTitle: '',
  nextWhen: '',
  nextEmoji: '',
  laterLine: 'Open nBOT to see your day',
  todos: [],
  todoCount: 0,
});
