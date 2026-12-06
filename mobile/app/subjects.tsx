import { Ionicons } from '@expo/vector-icons';
import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Button,
  Card,
  Chip,
  EmptyState,
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../components/ui';
import { apiFetch } from '../lib/api';
import type { Subject } from '../lib/study-types';
import { useTheme } from '../theme/ThemeProvider';

export default function SubjectsScreen() {
  const router = useRouter();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [examDate, setExamDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setLoadError(null);

      void apiFetch<Subject[]>('/subjects')
        .then((items) => {
          if (active) {
            setSubjects(items);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setLoadError(errorMessage(error, 'Unable to load subjects.'));
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });

      return () => {
        active = false;
      };
    }, [reloadKey]),
  );

  async function handleCreateSubject() {
    setFormError(null);
    setFieldError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFieldError('Enter a subject name.');
      return;
    }
    if (trimmedName.length > 200) {
      setFieldError('Subject names must be 200 characters or fewer.');
      return;
    }

    const parsedDate = parseExamDate(examDate);
    if (parsedDate.error) {
      setFormError(parsedDate.error);
      return;
    }

    setCreating(true);
    try {
      const created = await apiFetch<Subject>('/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          exam_date: parsedDate.value,
        }),
      });
      setSubjects((current) => [created, ...current]);
      setName('');
      setExamDate('');
      setShowForm(false);
    } catch (error) {
      setFormError(errorMessage(error, 'Unable to create the subject.'));
    } finally {
      setCreating(false);
    }
  }

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <FlatList
        contentContainerStyle={styles.listContent}
        data={loading ? [] : subjects}
        keyExtractor={(subject) => subject.id}
        style={styles.list}
        ListEmptyComponent={
          loading || loadError ? undefined : (
            <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
              <EmptyState
                actionLabel="Create a subject"
                icon="book-outline"
                message="Add your first subject to keep course notes and study tools together."
                onAction={() => setShowForm(true)}
                title="No subjects yet"
              />
            </View>
          )
        }
        ListHeaderComponent={
          <View style={styles.page}>
            <GradientHeader
              right={
                <Pressable
                  accessibilityLabel="Open settings"
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => router.push('/settings')}
                  style={styles.iconButton}
                >
                  <Ionicons
                    color={gradient.text}
                    name="settings-outline"
                    size={22}
                  />
                </Pressable>
              }
              subtitle="Create a subject for each course or exam."
              title="Your subjects"
            >
              <Chip
                label={`${subjects.length} ${subjects.length === 1 ? 'subject' : 'subjects'}`}
                variant="selected"
              />
            </GradientHeader>
            <View style={[styles.content, { gap: spacing.lg, padding: spacing.md }]}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleGroup}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Subjects
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    Tap a subject to open its study hub.
                  </Text>
                </View>
                <Button
                  onPress={() => {
                    setShowForm(true);
                    setFormError(null);
                  }}
                  title="Add subject"
                  variant="secondary"
                />
              </View>

              {loadError ? (
                <ErrorCard
                  message={loadError}
                  onRetry={() => setReloadKey((key) => key + 1)}
                />
              ) : null}
              {loading ? (
                <View style={{ gap: spacing.sm }}>
                  <Skeleton height={84} />
                  <Skeleton height={84} />
                </View>
              ) : null}
              {showForm ? (
                <Card>
                  <View style={[styles.form, { gap: spacing.md }]}>
                    <Text style={[type.heading, { color: colors.text }]}>
                      Create a subject
                    </Text>
                    <FormField
                      autoCapitalize="words"
                      label="Subject name"
                      maxLength={200}
                      onChangeText={(value) => {
                        setName(value);
                        setFieldError(null);
                      }}
                      placeholder="e.g. Database Management Systems"
                      value={name}
                    />
                    {fieldError ? (
                      <Text
                        accessibilityRole="alert"
                        style={[type.caption, { color: colors.danger }]}
                      >
                        {fieldError}
                      </Text>
                    ) : null}
                    <FormField
                      autoCapitalize="none"
                      label="Exam date (optional)"
                      onChangeText={(value) => {
                        setExamDate(value);
                        setFormError(null);
                      }}
                      placeholder="YYYY-MM-DD"
                      value={examDate}
                    />
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      Use year-month-day format, for example 2026-12-20.
                    </Text>
                    {formError ? (
                      <Text
                        accessibilityRole="alert"
                        style={[type.caption, { color: colors.danger }]}
                      >
                        {formError}
                      </Text>
                    ) : null}
                    <View style={[styles.formActions, { gap: spacing.sm }]}>
                      <Button
                        disabled={creating}
                        onPress={() => {
                          setShowForm(false);
                          setFormError(null);
                          setFieldError(null);
                        }}
                        title="Cancel"
                        variant="ghost"
                      />
                      <Button
                        disabled={!name.trim()}
                        loading={creating}
                        onPress={() => void handleCreateSubject()}
                        title="Create subject"
                      />
                    </View>
                  </View>
                </Card>
              ) : null}
            </View>
          </View>
        }
        renderItem={({ item: subject }) => (
          <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: '/subject/[id]',
                  params: { id: subject.id },
                })
              }
              style={{ marginBottom: spacing.sm }}
            >
              <Card>
                <View style={[styles.subjectRow, { gap: spacing.sm }]}>
                  <View style={styles.subjectDetails}>
                    <Text
                      numberOfLines={1}
                      style={[type.body, { color: colors.text }]}
                    >
                      {subject.name}
                    </Text>
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      {subject.exam_date
                        ? `Exam ${formatDate(subject.exam_date)}`
                        : 'No exam date set'}
                    </Text>
                  </View>
                  <Ionicons
                    color={colors.accent}
                    name="chevron-forward"
                    size={22}
                  />
                </View>
              </Card>
            </Pressable>
          </View>
        )}
      />
      <SubjectTabBar activeTab="Notes" />
    </SafeAreaView>
  );
}

type FormFieldProps = Pick<
  TextInputProps,
  'autoCapitalize' | 'maxLength' | 'onChangeText' | 'placeholder' | 'value'
> & {
  label: string;
};

function FormField({
  label,
  autoCapitalize,
  maxLength,
  onChangeText,
  placeholder,
  value,
}: FormFieldProps) {
  const { colors, radius, spacing, type } = useTheme();

  return (
    <View style={[styles.field, { gap: spacing.xs }]}>
      <Text style={[type.caption, { color: colors.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={autoCapitalize}
        maxLength={maxLength}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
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
        value={value}
      />
    </View>
  );
}

function ErrorCard({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { colors, spacing, type } = useTheme();

  return (
    <Card>
      <View style={{ gap: spacing.sm }}>
        <Text
          accessibilityRole="alert"
          style={[type.body, { color: colors.danger }]}
        >
          {message}
        </Text>
        <Button onPress={onRetry} title="Try again" variant="secondary" />
      </View>
    </Card>
  );
}

function parseExamDate(value: string): {
  value: string | null;
  error: string | null;
} {
  const trimmed = value.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { value: null, error: 'Enter the date as YYYY-MM-DD.' };
  }

  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== trimmed
  ) {
    return { value: null, error: 'Enter a valid calendar date.' };
  }
  return { value: trimmed, error: null };
}

function formatDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString();
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  listContent: {
    alignItems: 'center',
    flexGrow: 1,
    paddingBottom: 16,
  },
  list: {
    minWidth: 0,
    width: '100%',
  },
  page: {
    maxWidth: 720,
    width: '100%',
  },
  content: {
    width: '100%',
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sectionTitleGroup: {
    flex: 1,
    gap: 4,
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  subjectRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  subjectDetails: {
    flex: 1,
    gap: 4,
  },
  form: {
    width: '100%',
  },
  field: {
    width: '100%',
  },
  input: {
    borderWidth: 1,
    minHeight: 48,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
