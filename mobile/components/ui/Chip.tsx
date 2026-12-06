import { LinearGradient } from 'expo-linear-gradient';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type ChipProps = {
  label: string;
  variant?: 'default' | 'highlight' | 'selected';
  tone?: 'success' | 'warning' | 'danger' | 'muted';
  onPress?: PressableProps['onPress'];
  style?: StyleProp<ViewStyle>;
};

export function Chip({
  label,
  variant = 'default',
  tone,
  onPress,
  style,
}: ChipProps) {
  const { colors, gradient, radius, spacing, type } = useTheme();
  const selected = variant === 'selected';
  const toneColor = tone ? colors[tone === 'muted' ? 'textMuted' : tone] : null;
  const textColor = toneColor
    ? toneColor
    : variant === 'highlight'
      ? colors.highlightText
      : selected
        ? gradient.text
        : colors.chipText;

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={[
        styles.chip,
        {
          borderRadius: radius.chip,
          minHeight: 44,
          paddingHorizontal: selected ? 0 : spacing.md,
        },
        variant === 'default' && { backgroundColor: colors.chipBg },
        variant === 'highlight' && {
          backgroundColor: colors.highlightBg,
        },
        tone && {
          backgroundColor: colors.transparent,
          borderColor: toneColor ?? undefined,
          borderWidth: 1,
        },
        style,
      ]}
    >
      {selected ? (
        <LinearGradient
          colors={[...gradient.colors]}
          end={gradient.end}
          start={gradient.start}
          style={[
            styles.selectedFill,
            {
              borderRadius: radius.chip,
              paddingHorizontal: spacing.md,
            },
          ]}
        >
          <Text style={[type.caption, { color: textColor }]}>{label}</Text>
        </LinearGradient>
      ) : (
        <View style={styles.labelWrap}>
          <Text style={[type.caption, { color: textColor }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    borderCurve: 'continuous',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  labelWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedFill: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
  },
});
