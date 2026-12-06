import { Link } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, GradientHeader, TextField } from '../components/ui';
import { useAuth } from '../lib/auth';
import { supabase, supabaseConfigError } from '../lib/supabase';
import { useTheme } from '../theme/ThemeProvider';

export default function LoginScreen() {
  const { error: authError } = useAuth();
  const { colors, gradient, spacing, type } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin() {
    setError(null);
    if (!supabase) {
      setError(supabaseConfigError ?? 'Supabase is not configured.');
      return;
    }

    setSubmitting(true);
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (loginError) {
        setError(loginError.message);
      }
    } catch (loginError) {
      setError(
        loginError instanceof Error ? loginError.message : 'Unable to sign in.',
      );
    } finally {
      setSubmitting(false);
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
            subtitle="Your notes, your exam prep"
            title="NoteShala"
          >
            <Text style={[type.display, { color: gradient.text }]}>
              Welcome back
            </Text>
          </GradientHeader>
          <View style={[styles.content, { padding: spacing.md }]}>
            <Card>
              <View style={{ gap: spacing.md }}>
                <View style={{ gap: spacing.xs }}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Sign in
                  </Text>
                  <Text style={[type.body, { color: colors.textMuted }]}>
                    Continue learning from your notes.
                  </Text>
                </View>
                {error ?? authError ?? supabaseConfigError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[type.caption, { color: colors.danger }]}
                  >
                    {error ?? authError ?? supabaseConfigError}
                  </Text>
                ) : null}
                <TextField
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  label="Email"
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  textContentType="emailAddress"
                  value={email}
                />
                <TextField
                  autoCapitalize="none"
                  autoComplete="current-password"
                  label="Password"
                  onChangeText={setPassword}
                  secureTextEntry
                  textContentType="password"
                  value={password}
                />
                <Button
                  disabled={!email.trim() || !password}
                  loading={submitting}
                  onPress={() => void handleLogin()}
                  title="Sign in"
                />
                <View style={[styles.footer, { gap: spacing.xs }]}>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    New to NoteShala?
                  </Text>
                  <Link asChild href="/signup">
                    <Pressable accessibilityRole="link">
                      <Text style={[type.caption, { color: colors.accent }]}>
                        Create an account
                      </Text>
                    </Pressable>
                  </Link>
                </View>
              </View>
            </Card>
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
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    paddingTop: 4,
  },
});
