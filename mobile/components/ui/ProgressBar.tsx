import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  StyleSheet,
  View,
} from 'react-native';

import { useTheme } from '../../theme/ThemeProvider';

type ProgressBarProps = {
  value: number;
  height?: number;
};

export function ProgressBar({ value, height = 10 }: ProgressBarProps) {
  const { colors, gradient, radius } = useTheme();
  const progress = Math.max(0, Math.min(100, value));
  const scale = useRef(new Animated.Value(progress / 100)).current;

  useEffect(() => {
    const animation = Animated.timing(scale, {
      duration: 450,
      toValue: progress / 100,
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [progress, scale]);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: progress }}
      style={[
        styles.track,
        {
          backgroundColor: colors.track,
          borderRadius: radius.chip,
          height,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.fill,
          {
            borderRadius: radius.chip,
            transform: [{ scaleX: scale }],
            transformOrigin: 'left center',
          },
        ]}
      >
        <LinearGradient
          colors={[...gradient.colors]}
          end={gradient.end}
          start={gradient.start}
          style={styles.fill}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    overflow: 'hidden',
    width: '100%',
  },
  fill: {
    height: '100%',
    width: '100%',
  },
});
