import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

import { Button } from './Button';
import { Card } from './Card';

type EmptyStateProps = {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
};

export function EmptyState({
  icon,
  title,
  message,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const { colors, spacing, type } = useTheme();

  return (
    <Card>
      <View style={[styles.content, { gap: spacing.md }]}>
        <Ionicons color={colors.accent} name={icon} size={38} />
        <Text style={[type.heading, { color: colors.text }]}>{title}</Text>
        <Text
          style={[
            type.body,
            styles.message,
            { color: colors.textMuted },
          ]}
        >
          {message}
        </Text>
        <Button onPress={onAction} title={actionLabel} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: {
    alignItems: 'center',
  },
  message: {
    textAlign: 'center',
  },
});
