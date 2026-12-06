import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type TextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
};

export function TextField({ label, ...inputProps }: TextFieldProps) {
  const { colors, radius, spacing, type } = useTheme();

  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.caption, { color: colors.text }]}>{label}</Text>
      <TextInput
        {...inputProps}
        accessibilityLabel={inputProps.accessibilityLabel ?? label}
        placeholderTextColor={inputProps.placeholderTextColor ?? colors.textMuted}
        selectionColor={colors.accent}
        style={[
          styles.input,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radius.button,
            color: colors.text,
            paddingHorizontal: spacing.md,
          },
          type.body,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    minHeight: 48,
  },
});
