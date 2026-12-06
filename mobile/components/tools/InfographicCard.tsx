import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';

import type { InfographicSpec, ToolCitation } from '../../lib/tools-types';
import { useTheme } from '../../theme/ThemeProvider';

const iconNames: Record<
  InfographicSpec['key_points'][number]['icon'],
  keyof typeof Ionicons.glyphMap
> = {
  book: 'book-outline',
  formula: 'calculator-outline',
  warning: 'warning-outline',
  idea: 'bulb-outline',
  check: 'checkmark-circle-outline',
  link: 'link-outline',
  clock: 'time-outline',
  star: 'star-outline',
};

type InfographicCardProps = {
  spec: InfographicSpec;
  citations: ToolCitation[];
  captureRef: Ref<ViewShotRef>;
};

export function InfographicCard({
  spec,
  citations,
  captureRef,
}: InfographicCardProps) {
  const { colors, gradient, radius, spacing, type } = useTheme();
  const cardColors = {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  };

  return (
    <ViewShot
      ref={captureRef}
      style={[
        styles.capture,
        cardColors,
        { borderRadius: radius.card, aspectRatio: 3 / 4 },
      ]}
    >
      <LinearGradient
        colors={[...gradient.colors]}
        end={gradient.end}
        start={gradient.start}
        style={[styles.hero, { padding: spacing.lg }]}
      >
        <Text
          numberOfLines={2}
          style={[type.title, { color: gradient.text }]}
        >
          {spec.title}
        </Text>
        <Text
          numberOfLines={2}
          style={[type.body, { color: gradient.text, opacity: 0.9 }]}
        >
          {spec.subtitle}
        </Text>
      </LinearGradient>

      <View style={[styles.body, { gap: spacing.sm, padding: spacing.md }]}>
        {spec.template === 'key_points' ? (
          <View style={styles.keyPointGrid}>
            {spec.key_points.map((point) => (
              <View
                key={`${point.heading}-${point.text}`}
                style={[
                  styles.keyPoint,
                  {
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    borderRadius: radius.button,
                    gap: spacing.xs,
                    padding: spacing.sm,
                    width: spec.key_points.length > 4 ? '48%' : '48%',
                  },
                ]}
              >
                <View style={styles.pointHeading}>
                  <Ionicons
                    color={colors.accent}
                    name={iconNames[point.icon]}
                    size={18}
                  />
                  <Text
                    numberOfLines={2}
                    style={[type.caption, styles.pointTitle, { color: colors.text }]}
                  >
                    {point.heading}
                  </Text>
                </View>
                <Text
                  numberOfLines={4}
                  style={[type.caption, { color: colors.textMuted }]}
                >
                  {point.text}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {spec.template === 'process' ? (
          <View style={[styles.processList, { gap: spacing.sm }]}>
            {(spec.steps ?? []).map((step) => (
              <View
                key={step.n}
                style={[
                  styles.processStep,
                  {
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    borderRadius: radius.button,
                    gap: spacing.sm,
                    padding: spacing.sm,
                  },
                ]}
              >
                <View
                  style={[
                    styles.stepNumber,
                    { backgroundColor: colors.accent },
                  ]}
                >
                  <Text style={[type.caption, { color: gradient.text }]}>
                    {step.n}
                  </Text>
                </View>
                <Text
                  numberOfLines={3}
                  style={[type.body, styles.stepText, { color: colors.text }]}
                >
                  {step.text}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {spec.template === 'compare' && spec.compare ? (
          <View
            style={[
              styles.compareTable,
              {
                backgroundColor: colors.bg,
                borderColor: colors.border,
                borderRadius: radius.button,
              },
            ]}
          >
            <View style={styles.compareHeader}>
              <Text
                numberOfLines={2}
                style={[type.caption, styles.compareCell, { color: colors.accent }]}
              >
                {spec.compare.left}
              </Text>
              <Text
                numberOfLines={2}
                style={[type.caption, styles.compareCell, { color: colors.accent }]}
              >
                {spec.compare.right}
              </Text>
            </View>
            {spec.compare.rows.map((row) => (
              <View
                key={`${row.label}-${row.left}`}
                style={[styles.compareRow, { borderTopColor: colors.border }]}
              >
                <Text
                  numberOfLines={2}
                  style={[type.caption, styles.compareLabel, { color: colors.text }]}
                >
                  {row.label}
                </Text>
                <Text
                  numberOfLines={3}
                  style={[type.caption, styles.compareCell, { color: colors.textMuted }]}
                >
                  {row.left}
                </Text>
                <Text
                  numberOfLines={3}
                  style={[type.caption, styles.compareCell, { color: colors.textMuted }]}
                >
                  {row.right}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {spec.formulas.length ? (
          <View
            style={[
              styles.formulaBox,
              {
                backgroundColor: colors.chipBg,
                borderRadius: radius.button,
                padding: spacing.sm,
              },
            ]}
          >
            <Text style={[type.caption, { color: colors.chipText }]}>
              FORMULAS
            </Text>
            {spec.formulas.map((formula) => (
              <Text
                key={formula}
                style={[type.body, { color: colors.chipText }]}
              >
                {formula}
              </Text>
            ))}
          </View>
        ) : null}

        {spec.exam_tip ? (
          <View
            style={[
              styles.tip,
              {
                backgroundColor: colors.highlightBg,
                borderRadius: radius.button,
                padding: spacing.sm,
              },
            ]}
          >
            <Ionicons color={colors.highlightText} name="star" size={18} />
            <Text style={[type.caption, styles.tipText, { color: colors.highlightText }]}>
              {spec.exam_tip}
            </Text>
          </View>
        ) : null}
      </View>

      <View
        style={[
          styles.footer,
          {
            borderTopColor: colors.border,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
          },
        ]}
      >
        <Text
          numberOfLines={2}
          style={[type.caption, { color: colors.textMuted }]}
        >
          Sources: {sourceSummary(citations)}
        </Text>
      </View>
    </ViewShot>
  );
}

function sourceSummary(citations: ToolCitation[]): string {
  if (!citations.length) {
    return 'your study notes';
  }
  const unique = new Map<string, ToolCitation>();
  for (const citation of citations) {
    const key = `${citation.file_name}-${citation.page ?? 'all'}`;
    if (!unique.has(key)) {
      unique.set(key, citation);
    }
  }
  const sourceNames = [...unique.values()].slice(0, 3).map((citation) =>
    citation.page === null
      ? citation.file_name
      : `${citation.file_name} p.${citation.page}`,
  );
  const extraCount = unique.size - sourceNames.length;
  return `${sourceNames.join(' · ')}${extraCount > 0 ? ` · +${extraCount} more` : ''}`;
}

const styles = StyleSheet.create({
  capture: {
    alignSelf: 'center',
    borderWidth: 1,
    maxWidth: 430,
    overflow: 'hidden',
    width: '100%',
  },
  hero: {
    gap: 6,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  keyPointGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  keyPoint: {
    borderWidth: 1,
    minHeight: 65,
  },
  pointHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  pointTitle: {
    flex: 1,
  },
  processList: {
    justifyContent: 'center',
  },
  processStep: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 48,
  },
  stepNumber: {
    alignItems: 'center',
    borderRadius: 999,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  stepText: {
    flex: 1,
  },
  compareTable: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  compareHeader: {
    flexDirection: 'row',
    gap: 6,
    padding: 8,
  },
  compareRow: {
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 6,
    padding: 7,
  },
  compareLabel: {
    flex: 0.8,
  },
  compareCell: {
    flex: 1,
  },
  formulaBox: {
    gap: 4,
  },
  tip: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  tipText: {
    flex: 1,
  },
  footer: {
    borderTopWidth: 1,
  },
});
