import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type CitationPillProps = {
  fileName: string;
  pageNumber?: number | null;
  topic?: string | null;
};

export function CitationPill({
  fileName,
  pageNumber,
  topic,
}: CitationPillProps) {
  const { colors, radius, spacing, type } = useTheme();
  const details = [
    pageNumber === null || pageNumber === undefined ? null : `p.${pageNumber}`,
    topic || null,
  ].filter((detail): detail is string => detail !== null);
  const citationText = [fileName, ...details].join(' · ');

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: colors.chipBg,
          borderRadius: radius.chip,
          gap: spacing.xs,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={[type.caption, styles.text, { color: colors.chipText }]}
      >
        {citationText}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    maxWidth: '100%',
  },
  text: {
    flexShrink: 1,
  },
});
