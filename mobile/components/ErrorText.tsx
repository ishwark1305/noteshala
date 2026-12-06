import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '../constants/theme';

export function ErrorText({ children }: { children: string | null | undefined }) {
  if (!children) {
    return null;
  }

  return (
    <View accessibilityRole="alert" style={styles.container}>
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.dangerBackground,
    borderRadius: 10,
    padding: spacing.sm,
  },
  text: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
  },
});
