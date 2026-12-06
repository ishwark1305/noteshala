import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../theme/ThemeProvider';

type GradientHeaderProps = {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children?: ReactNode;
  safeAreaTop?: boolean;
};

export function GradientHeader({
  title,
  subtitle,
  right,
  children,
  safeAreaTop = true,
}: GradientHeaderProps) {
  const { colors, gradient, radius, spacing, type } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <LinearGradient
      colors={[...gradient.colors]}
      end={gradient.end}
      start={gradient.start}
      style={[
        styles.container,
        {
          borderBottomLeftRadius: radius.header,
          borderBottomRightRadius: radius.header,
          padding: spacing.xl,
          paddingTop: spacing.xl + (safeAreaTop ? insets.top : 0),
        },
      ]}
    >
      <View style={styles.titleRow}>
        <View style={styles.titleGroup}>
          <Text style={[type.title, styles.title, { color: gradient.text }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                type.body,
                styles.subtitle,
                { color: gradient.text, opacity: 0.88 },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    borderCurve: 'continuous',
    gap: 20,
    minWidth: 0,
    width: '100%',
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 16,
    justifyContent: 'space-between',
    minWidth: 0,
  },
  titleGroup: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
  },
  subtitle: {
    flexShrink: 1,
  },
});
