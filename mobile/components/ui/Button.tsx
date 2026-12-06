import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  title: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({
  title,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
  onBlur,
  onFocus,
  ...pressableProps
}: ButtonProps) {
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || loading;
  const isPrimary = variant === 'primary';
  const spinnerColor = isPrimary ? gradient.text : colors.accent;

  return (
    <Pressable
      {...pressableProps}
      accessibilityRole="button"
      accessibilityLabel={pressableProps.accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      style={({ pressed }) => [
        styles.button,
        {
          borderRadius: radius.button,
          minHeight: 48,
          opacity: isDisabled ? 0.55 : 1,
          paddingHorizontal: isPrimary ? 0 : spacing.lg,
        },
        variant === 'secondary' && {
          backgroundColor: colors.surface,
          borderColor: colors.accent,
          borderWidth: 2,
        },
        pressed && !isDisabled && styles.pressed,
        style,
        focused && { borderColor: colors.accent, borderWidth: 2 },
      ]}
    >
      {isPrimary ? (
        <LinearGradient
          colors={[...gradient.colors]}
          end={gradient.end}
          start={gradient.start}
          style={[
            styles.content,
            {
              borderRadius: radius.button,
              minHeight: 48,
              paddingHorizontal: spacing.lg,
            },
          ]}
        >
          {loading ? (
            <ActivityIndicator color={spinnerColor} />
          ) : (
            <Text style={[type.body, { color: gradient.text }]}>{title}</Text>
          )}
        </LinearGradient>
      ) : (
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator color={spinnerColor} />
          ) : (
            <Text style={[type.body, { color: colors.accent }]}>{title}</Text>
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'stretch',
    borderCurve: 'continuous',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  content: {
    alignItems: 'center',
    flexDirection: 'row',
    flexGrow: 1,
    gap: 8,
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ scale: 0.98 }],
  },
});
