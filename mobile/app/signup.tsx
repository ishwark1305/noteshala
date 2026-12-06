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

export default function SignupScreen() {
  const { error: authError } = useAuth();
  const { colors, gradient, spacing, type } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSignup() {
    setError(null);
    setMessage(null);
    if (!supabase) {
      setError(supabaseConfigError ?? 'Supabase is not configured.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (signupError) {
        setError(signupError.message);
      } else if (!data.session) {
        setMessage('Check your email to confirm your account, then sign in.');
      }
    } catch (signupError) {
      setError(
        signupError instanceof Error
          ? signupError.message
          : 'Unable to create your account.',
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
              Start studying smarter
            </Text>
          </GradientHeader>
          <View style={[styles.content, { padding: spacing.md }]}>
            <Card>
              <View style={{ gap: spacing.md }}>
                <View style={{ gap: spacing.xs }}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Create your account
                  </Text>
                  <Text style={[type.body, { color: colors.textMuted }]}>
                    Build a study space from your course notes.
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
                {message ? (
                  <View
                    style={[
                      styles.notice,
                      {
                        backgroundColor: colors.chipBg,
                        borderColor: colors.border,
                        borderRadius: 12,
                        padding: spacing.sm,
                      },
                    ]}
                  >
                    <Text style={[type.caption, { color: colors.chipText }]}>
                      {message}
                    </Text>
                  </View>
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
                  autoComplete="new-password"
                  label="Password"
                  onChangeText={setPassword}
                  secureTextEntry
                  textContentType="newPassword"
                  value={password}
                />
                <Button
                  disabled={!email.trim() || !password}
                  loading={submitting}
                  onPress={() => void handleSignup()}
                  title="Create account"
                />
                <View style={[styles.footer, { gap: spacing.xs }]}>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    Already have an account?
                  </Text>
                  <Link asChild href="/login">
                    <Pressable accessibilityRole="link">
                      <Text style={[type.caption, { color: colors.accent }]}>
                        Sign in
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
  notice: {
    borderWidth: 1,
  },
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    paddingTop: 4,
  },
});
