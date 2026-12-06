import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, GradientHeader } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useTheme, useThemeStatus } from '../theme/ThemeProvider';
import type { ThemeMode } from '../theme/tokens';

const modeOptions: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const { signOut, session } = useAuth();
  const { colors, gradient, mode, radius, setMode, spacing, type } = useTheme();
  const { error: themeError } = useThemeStatus();
  const [actionError, setActionError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function handleModeChange(nextMode: ThemeMode) {
    setActionError(null);
    try {
      await setMode(nextMode);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Unable to save appearance.',
      );
    }
  }

  async function handleSignOut() {
    setActionError(null);
    setSigningOut(true);
    try {
      await signOut();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Unable to sign out.',
      );
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.page}>
          <GradientHeader
            right={
              <Pressable
                accessibilityLabel="Back to home"
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => router.back()}
                style={styles.backButton}
              >
                <Ionicons color={gradient.text} name="arrow-back" size={22} />
              </Pressable>
            }
            subtitle="Appearance and your account."
            title="Settings"
          />
          <View style={[styles.content, { gap: spacing.md, padding: spacing.md }]}>
            <Card>
              <View style={{ gap: spacing.md }}>
                <View style={{ gap: spacing.xs }}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Appearance
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    Choose how NoteShala looks on this device.
                  </Text>
                </View>
                <View
                  accessibilityRole="radiogroup"
                  style={[
                    styles.segmentedControl,
                    {
                      backgroundColor: colors.track,
                      borderRadius: radius.button,
                      gap: spacing.xs,
                      padding: spacing.xs,
                    },
                  ]}
                >
                  {modeOptions.map((option) => {
                    const selected = mode === option.value;
                    return (
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        key={option.value}
                        onPress={() => void handleModeChange(option.value)}
                        style={[
                          styles.segment,
                          { borderRadius: radius.button - spacing.xs },
                          selected && { backgroundColor: colors.accent },
                        ]}
                      >
                        <Text
                          style={[
                            type.body,
                            {
                              color: selected ? gradient.text : colors.textMuted,
                            },
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {actionError || themeError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[type.caption, { color: colors.danger }]}
                  >
                    {actionError ?? themeError}
                  </Text>
                ) : null}
              </View>
            </Card>

            <Card>
              <View style={[styles.accountRow, { gap: spacing.md }]}>
                <View
                  style={[
                    styles.accountIcon,
                    {
                      backgroundColor: colors.chipBg,
                      borderRadius: radius.button,
                    },
                  ]}
                >
                  <Ionicons
                    color={colors.accent}
                    name="person-outline"
                    size={22}
                  />
                </View>
                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Account
                  </Text>
                  <Text style={[type.body, { color: colors.textMuted }]}>
                    {session?.user.email ?? 'No signed-in account'}
                  </Text>
                </View>
              </View>
            </Card>

            <Button
              loading={signingOut}
              onPress={() => void handleSignOut()}
              title="Sign out"
              variant="secondary"
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    flexGrow: 1,
  },
  page: {
    maxWidth: 720,
    width: '100%',
  },
  content: {
    width: '100%',
  },
  backButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  segmentedControl: {
    flexDirection: 'row',
  },
  segment: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 8,
  },
  accountRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  accountIcon: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
});
