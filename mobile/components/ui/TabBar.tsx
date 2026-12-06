import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../theme/ThemeProvider';

const tabs = [
  { key: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'Notes', icon: 'book-outline', activeIcon: 'book' },
  {
    key: 'Chat',
    icon: 'chatbubble-ellipses-outline',
    activeIcon: 'chatbubble-ellipses',
  },
  { key: 'Quiz', icon: 'help-circle-outline', activeIcon: 'help-circle' },
  { key: 'Tools', icon: 'color-wand-outline', activeIcon: 'color-wand' },
] as const;

export type TabBarTab = (typeof tabs)[number]['key'];
type TabBarProps = {
  activeTab: TabBarTab;
  onTabPress: (tab: TabBarTab) => void;
};

export function TabBar({ activeTab, onTabPress }: TabBarProps) {
  const { colors, radius, spacing, type } = useTheme();
  const insets = useSafeAreaInsets();
  const [focusedTab, setFocusedTab] = useState<TabBarTab | null>(null);

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderTopLeftRadius: radius.tabBar,
          borderTopRightRadius: radius.tabBar,
          paddingBottom: Math.max(insets.bottom, spacing.sm),
          paddingHorizontal: spacing.xs,
          paddingTop: spacing.sm,
        },
      ]}
    >
      {tabs.map((tab) => {
        const selected = activeTab === tab.key;
        const tintColor = selected ? colors.accent : colors.textMuted;

        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={tab.key}
            onPress={() => onTabPress(tab.key)}
            onBlur={() => setFocusedTab(null)}
            onFocus={() => setFocusedTab(tab.key)}
            style={[
              styles.tab,
              focusedTab === tab.key && {
                borderColor: colors.accent,
                borderRadius: radius.button,
                borderWidth: 2,
              },
            ]}
          >
            <Ionicons
              color={tintColor}
              name={selected ? tab.activeIcon : tab.icon}
              size={22}
            />
            <Text style={[type.caption, { color: tintColor }]}>
              {tab.key}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderCurve: 'continuous',
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  tab: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
    justifyContent: 'center',
    minHeight: 48,
  },
});
