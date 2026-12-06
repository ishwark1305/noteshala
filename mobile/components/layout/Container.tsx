import type { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useBreakpoint } from '../../hooks/useBreakpoint';

type ContainerProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const maxWidths = {
  sm: '100%',
  md: 720,
  lg: 1040,
  xl: 1200,
} as const;

const horizontalPadding = {
  sm: 16,
  md: 24,
  lg: 32,
  xl: 32,
} as const;

export function Container({ children, style }: ContainerProps) {
  const { bp } = useBreakpoint();

  return (
    <View
      style={[
        styles.container,
        {
          maxWidth: maxWidths[bp],
          paddingHorizontal: horizontalPadding[bp],
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'center',
    width: '100%',
  },
});
