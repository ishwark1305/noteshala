import type { ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';
import type { GridGap } from './Grid';

type SectionProps = {
  children: ReactNode;
  title?: string;
  gap?: GridGap;
  style?: StyleProp<ViewStyle>;
};

export function Section({
  children,
  title,
  gap = 'lg',
  style,
}: SectionProps) {
  const { colors, spacing, type } = useTheme();

  return (
    <View style={[styles.section, { gap: spacing[gap] }, style]}>
      {title ? (
        <Text style={[type.heading, { color: colors.text }]}>{title}</Text>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    minWidth: 0,
    width: '100%',
  },
});
