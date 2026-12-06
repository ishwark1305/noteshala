import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type BubbleProps = {
  role: 'user' | 'assistant';
  children: ReactNode;
};

export function Bubble({ role, children }: BubbleProps) {
  const { colors, gradient, radius, spacing, type } = useTheme();
  const isUser = role === 'user';
  const content = typeof children === 'string' ? (
    <Text
      style={[
        type.body,
        { color: isUser ? gradient.text : colors.text },
      ]}
    >
      {children}
    </Text>
  ) : (
    children
  );

  return (
    <View style={[styles.row, isUser && styles.userRow]}>
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: isUser ? undefined : colors.surface,
            borderColor: isUser ? undefined : colors.border,
            borderWidth: isUser ? 0 : 1,
            borderRadius: radius.card,
            padding: spacing.md,
          },
          isUser ? styles.userBubble : styles.assistantBubble,
        ]}
      >
        {isUser ? (
          <LinearGradient
            colors={[...gradient.colors]}
            end={gradient.end}
            start={gradient.start}
            style={[
              styles.gradientBubble,
              {
                borderRadius: radius.card,
                borderBottomRightRadius: spacing.xs,
              },
            ]}
          >
            {content}
          </LinearGradient>
        ) : (
          content
        )}
      </View>
      {isUser ? (
        <View
          style={[
            styles.tail,
            {
              borderLeftColor: colors.transparent,
              borderRightColor: colors.transparent,
              borderTopColor: gradient.colors[1],
              right: spacing.md,
            },
          ]}
        />
      ) : (
        <View
          style={[
            styles.tail,
            {
              borderLeftColor: colors.transparent,
              borderRightColor: colors.transparent,
              borderTopColor: colors.surface,
              left: spacing.md,
            },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
    position: 'relative',
  },
  userRow: {
    alignSelf: 'flex-end',
  },
  bubble: {
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  userBubble: {
    borderBottomRightRadius: 6,
  },
  assistantBubble: {
    borderBottomLeftRadius: 6,
  },
  gradientBubble: {
    margin: -12,
    padding: 12,
  },
  tail: {
    bottom: -5,
    position: 'absolute',
    width: 0,
    height: 0,
    borderLeftWidth: 9,
    borderRightWidth: 9,
    borderTopWidth: 10,
  },
});
