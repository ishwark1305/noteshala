import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type StatTileProps = {
  value: string | number;
  caption: string;
};

export function StatTile({ value, caption }: StatTileProps) {
  const { gradient, radius, spacing, type } = useTheme();

  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor: gradient.overlay,
          borderColor: gradient.overlayBorder,
          borderRadius: radius.button,
          gap: spacing.xs,
          padding: spacing.md,
        },
      ]}
    >
      <Text style={[type.title, { color: gradient.text }]}>{value}</Text>
      <Text
        style={[type.caption, styles.caption, { color: gradient.text }]}
      >
        {caption}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderCurve: 'continuous',
    borderWidth: 1,
    flex: 1,
  },
  caption: {
    opacity: 0.88,
  },
});
