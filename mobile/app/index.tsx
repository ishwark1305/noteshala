import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Button,
  Card,
  Chip,
  EmptyState,
  GradientHeader,
  ProgressBar,
  Skeleton,
  StatTile,
  SubjectTabBar,
} from '../components/ui';
import { Col, Row } from '../components/layout';
import { useBreakpoint } from '../hooks/useBreakpoint';
import LandingPage from '../components/landing/LandingPage';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  RevisionPlan,
  RevisionPlanTask,
  Subject,
  TopicProgress,
} from '../lib/study-types';
import { useTheme } from '../theme/ThemeProvider';

export default function HomeScreen() {
  const { session } = useAuth();

  if (Platform.OS === 'web' && !session) {
    return <LandingPage />;
  }

  return <SignedInHomeScreen />;
}

function SignedInHomeScreen() {
  const router = useRouter();
  const { signOut, session } = useAuth();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const { bp } = useBreakpoint();
  const subjectColumns = bp === 'sm' ? 1 : bp === 'xl' ? 3 : 2;
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(
    null,
  );
  const [weakTopics, setWeakTopics] = useState<TopicProgress[]>([]);
  const [todayPlan, setTodayPlan] = useState<RevisionPlan | null>(null);
  const [todayTopics, setTodayTopics] = useState<TopicProgress[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [weakTopicsLoading, setWeakTopicsLoading] = useState(false);
  const [todayPlanLoading, setTodayPlanLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [weakTopicsError, setWeakTopicsError] = useState<string | null>(null);
  const [todayPlanError, setTodayPlanError] = useState<string | null>(null);
  const [todayTopicsError, setTodayTopicsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [weakReloadKey, setWeakReloadKey] = useState(0);
  const [todayReloadKey, setTodayReloadKey] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setSubjectsLoading(true);
      setLoadError(null);

      void apiFetch<Subject[]>('/subjects')
        .then((items) => {
          if (!active) {
            return;
          }
          setSubjects(items);
          setSelectedSubjectId((current) =>
            items.some((subject) => subject.id === current)
              ? current
              : (items[0]?.id ?? null),
          );
        })
        .catch((error: unknown) => {
          if (active) {
            setLoadError(errorMessage(error, 'Unable to load subjects.'));
          }
        })
        .finally(() => {
          if (active) {
            setSubjectsLoading(false);
          }
        });

      return () => {
        active = false;
      };
    }, [reloadKey]),
  );

  useEffect(() => {
    if (!selectedSubjectId) {
      setWeakTopics([]);
      setWeakTopicsError(null);
      setWeakTopicsLoading(false);
      return;
    }

    let active = true;
    setWeakTopicsLoading(true);
    setWeakTopicsError(null);
    setWeakTopics([]);

    void apiFetch<TopicProgress[]>(
      `/progress/weak-topics?subject_id=${encodeURIComponent(selectedSubjectId)}`,
    )
      .then((items) => {
        if (active) {
          setWeakTopics(items);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setWeakTopicsError(
            errorMessage(error, 'Unable to load weak topics.'),
          );
        }
      })
      .finally(() => {
        if (active) {
          setWeakTopicsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [selectedSubjectId, weakReloadKey]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!selectedSubjectId) {
        setTodayPlan(null);
        setTodayTopics([]);
        setTodayPlanError(null);
        setTodayTopicsError(null);
        setTodayPlanLoading(false);
        return () => {
          active = false;
        };
      }

      setTodayPlanLoading(true);
      setTodayPlanError(null);
      setTodayTopicsError(null);
      void Promise.all([
        apiFetch<RevisionPlan>(
          `/plan?subject_id=${encodeURIComponent(selectedSubjectId)}`,
        ).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason: unknown) => ({ status: 'rejected' as const, reason }),
        ),
        apiFetch<TopicProgress[]>(
          `/progress/topics?subject_id=${encodeURIComponent(selectedSubjectId)}`,
        ).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason: unknown) => ({ status: 'rejected' as const, reason }),
        ),
      ])
        .then(([planResult, topicResult]) => {
          if (!active) {
            return;
          }
          if (planResult.status === 'fulfilled') {
            setTodayPlan(planResult.value);
          } else if (
            planResult.reason instanceof ApiError &&
            planResult.reason.status === 404
          ) {
            setTodayPlan(null);
            setTodayPlanError(null);
          } else {
            setTodayPlanError(
              errorMessage(planResult.reason, 'Unable to load today’s plan.'),
            );
          }

          if (topicResult.status === 'fulfilled') {
            setTodayTopics(topicResult.value);
          } else {
            setTodayTopics([]);
            setTodayTopicsError(
              errorMessage(topicResult.reason, 'Unable to load quiz topics.'),
            );
          }
        })
        .finally(() => {
          if (active) {
            setTodayPlanLoading(false);
          }
        });

      return () => {
        active = false;
      };
    }, [selectedSubjectId, todayReloadKey]),
  );

  async function handleSignOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await signOut();
    } catch (error) {
      setSignOutError(errorMessage(error, 'Unable to sign out.'));
    } finally {
      setSigningOut(false);
    }
  }

  const selectedSubject = subjects.find(
    (subject) => subject.id === selectedSubjectId,
  );
  const todayDate = localDateString(new Date());
  const todayPlanDay = todayPlan?.plan_json.find(
    (day) => day.date === todayDate,
  );
  const weakTopicAccuracy = weakTopics.length
    ? Math.round(
        weakTopics.reduce((total, topic) => total + topic.accuracy, 0) /
          weakTopics.length,
      )
    : null;
  const todayMinutes =
    todayPlanDay?.tasks.reduce((total, task) => total + task.minutes, 0) ?? 0;

  function openTodayTask(task: RevisionPlanTask) {
    if (!selectedSubjectId) {
      return;
    }
    if (task.type !== 'quiz') {
      router.push({
        pathname: '/plan',
        params: { subject_id: selectedSubjectId },
      });
      return;
    }
    const taskTopic = task.topic.trim().toLowerCase();
    const isMixedQuiz =
      taskTopic === 'all topics' || taskTopic.includes('mixed quiz');
    const topic = todayTopics.find(
      (item) => item.topic.trim().toLowerCase() === taskTopic,
    );
    if (topic) {
      router.push({
        pathname: '/quiz',
        params: { subject_id: selectedSubjectId, topic_id: topic.topic_id },
      });
    } else if (isMixedQuiz || todayTopicsError) {
      router.push({
        pathname: '/quiz',
        params: { subject_id: selectedSubjectId },
      });
    } else {
      router.push({
        pathname: '/plan',
        params: { subject_id: selectedSubjectId },
      });
    }
  }

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <FlatList
        contentContainerStyle={styles.listContent}
        data={subjectsLoading ? [] : subjects}
        numColumns={subjectColumns}
        key={`subjects-${subjectColumns}`}
        columnWrapperStyle={
          subjectColumns > 1 ? [styles.subjectGridRow, { gap: spacing.md }] : undefined
        }
        keyExtractor={(subject) => subject.id}
        style={styles.list}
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
              subtitle="Your notes, your exam prep"
              title={greeting()}
            >
              <View style={{ gap: spacing.md }}>
                <Chip
                  label="Build your study streak"
                  variant="selected"
                />
                <Row gap="xs">
                  <Col sm={6} md={6} lg={3} xl={3}>
                    <StatTile
                      value={
                        weakTopicsLoading || weakTopicAccuracy === null
                          ? '—'
                          : `${weakTopicAccuracy}%`
                      }
                      caption="Quiz accuracy"
                    />
                  </Col>
                  <Col sm={6} md={6} lg={3} xl={3}>
                    <StatTile
                      value={todayPlanLoading ? '—' : todayMinutes}
                      caption="Today's minutes"
                    />
                  </Col>
                  <Col sm={6} md={6} lg={3} xl={3}>
                    <StatTile value={subjects.length} caption="Subjects" />
                  </Col>
                  <Col sm={6} md={6} lg={3} xl={3}>
                    <StatTile value={weakTopics.length} caption="Weak topics" />
                  </Col>
                </Row>
              </View>
            </GradientHeader>
            <View style={[styles.content, { gap: spacing.md, padding: spacing.md }]}>
              {loadError ? (
                <ErrorCard
                  message={loadError}
                  onRetry={() => setReloadKey((key) => key + 1)}
                />
              ) : null}
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleGroup}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Your subjects
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    Choose a course to see its study progress.
                  </Text>
                </View>
                <Button
                  onPress={() => router.push('/subjects')}
                  title="Manage"
                  variant="secondary"
                />
              </View>
              {subjectsLoading ? (
                <View style={{ gap: spacing.sm }}>
                  <Skeleton height={100} />
                  <Skeleton height={100} />
                </View>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          subjectsLoading || loadError ? undefined : (
            <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
              <EmptyState
                actionLabel="Create a subject"
                icon="book-outline"
                message="Add a subject to organize your notes and start studying."
                onAction={() => router.push('/subjects')}
                title="No subjects yet"
              />
            </View>
          )
        }
        renderItem={({ item: subject }) => {
          const selected = selectedSubjectId === subject.id;
          return (
            <View style={styles.subjectCell}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setSelectedSubjectId(subject.id)}
                style={{ marginBottom: spacing.sm }}
              >
                <Card
                  style={[
                    styles.subjectCard,
                    {
                      borderColor: selected ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <View style={{ gap: spacing.sm }}>
                    <View style={styles.subjectRow}>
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
                      <Button
                        onPress={() =>
                          router.push({
                            pathname: '/subject/[id]',
                            params: { id: subject.id },
                          })
                        }
                        title="Open"
                        variant="ghost"
                      />
                    </View>
                    <ProgressBar
                      value={
                        selected && weakTopicAccuracy !== null
                          ? weakTopicAccuracy
                          : 0
                      }
                    />
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      {selected && weakTopicAccuracy !== null
                        ? `${weakTopicAccuracy}% weak-topic quiz accuracy`
                        : selected
                          ? 'Quiz accuracy will appear after your first attempt.'
                          : 'Select to view quiz accuracy.'}
                    </Text>
                  </View>
                </Card>
              </Pressable>
            </View>
          );
        }}
        ListFooterComponent={
          selectedSubject ? (
            <View style={[styles.footerContent, { gap: spacing.lg, padding: spacing.md }]}>
              <Row gap="lg">
                <Col sm={12} md={6} lg={4} xl={4}>
                  <View style={[styles.section, { gap: spacing.sm }]}>
                <View style={styles.sectionHeader}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Needs attention
                  </Text>
                  <Chip label={`${weakTopics.length}`} variant="highlight" />
                </View>
                {weakTopicsError ? (
                  <ErrorCard
                    message={weakTopicsError}
                    onRetry={() => setWeakReloadKey((key) => key + 1)}
                  />
                ) : weakTopicsLoading ? (
                  <View style={{ gap: spacing.sm }}>
                    <Skeleton height={56} />
                    <Skeleton height={56} />
                  </View>
                ) : weakTopics.length ? (
                  <View style={[styles.chips, { gap: spacing.xs }]}>
                    {weakTopics.map((topic) => (
                      <Chip
                        key={topic.topic_id}
                        label={`${topic.topic} · ${topic.accuracy}%`}
                        onPress={() =>
                          router.push({
                            pathname: '/quiz',
                            params: {
                              subject_id: selectedSubject.id,
                              topic_id: topic.topic_id,
                            },
                          })
                        }
                        variant="highlight"
                      />
                    ))}
                  </View>
                ) : (
                  <Card>
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      No weak topics yet. Quiz results will appear here when available.
                    </Text>
                  </Card>
                )}
                  </View>
                </Col>

                <Col sm={12} md={6} lg={8} xl={8}>
                  <Card>
                <View style={{ gap: spacing.md }}>
                  <View style={styles.todayHeader}>
                    <View style={{ flex: 1, gap: spacing.xs }}>
                      <Text style={[type.heading, { color: colors.text }]}>
                        Today · {selectedSubject.name}
                      </Text>
                      <Text style={[type.caption, { color: colors.textMuted }]}>
                        {formatDate(todayDate)}
                      </Text>
                    </View>
                    <Button
                      onPress={() =>
                        router.push({
                          pathname: '/plan',
                          params: { subject_id: selectedSubject.id },
                        })
                      }
                      title={todayPlan ? 'Open plan' : 'Create plan'}
                      variant="secondary"
                    />
                  </View>
                  {todayPlanLoading ? (
                    <Skeleton height={64} />
                  ) : todayPlanError ? (
                    <View style={{ gap: spacing.sm }}>
                      <Text
                        accessibilityRole="alert"
                        style={[type.caption, { color: colors.danger }]}
                      >
                        {todayPlanError}
                      </Text>
                      <Button
                        onPress={() => setTodayReloadKey((key) => key + 1)}
                        title="Try again"
                        variant="ghost"
                      />
                    </View>
                  ) : !todayPlan ? (
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      Create a revision plan to see today's study tasks here.
                    </Text>
                  ) : todayPlanDay?.tasks.length ? (
                    <View style={{ gap: spacing.sm }}>
                      {todayPlanDay.tasks.map((task) => (
                        <Pressable
                          accessibilityLabel={`${task.topic}, ${task.minutes} minutes, ${task.type}`}
                          accessibilityRole="button"
                          key={task.id}
                          onPress={() => openTodayTask(task)}
                          style={[
                            styles.todayTaskRow,
                            {
                              borderBottomColor: colors.border,
                              gap: spacing.sm,
                            },
                          ]}
                        >
                          <View style={{ flex: 1, gap: spacing.xs }}>
                            <Text
                              style={[
                                type.body,
                                {
                                  color: task.done
                                    ? colors.textMuted
                                    : colors.text,
                                },
                              ]}
                            >
                              {task.topic}
                            </Text>
                            <Text
                              style={[type.caption, { color: colors.textMuted }]}
                            >
                              {task.minutes} min{task.done ? ' · Done' : ''}
                            </Text>
                          </View>
                          <Chip label={task.type} />
                          {task.type === 'quiz' ? (
                            <Ionicons
                              color={colors.accent}
                              name="chevron-forward"
                              size={18}
                            />
                          ) : null}
                        </Pressable>
                      ))}
                    </View>
                  ) : (
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      No study tasks are scheduled for today.
                    </Text>
                  )}
                  {todayTopicsError &&
                  todayPlanDay?.tasks.some((task) => task.type === 'quiz') ? (
                    <Text style={[type.caption, { color: colors.warning }]}>
                      Quiz topic details could not be loaded. Tapping a quiz task opens a mixed quiz.
                    </Text>
                  ) : null}
                </View>
                  </Card>
                </Col>
              </Row>

              <View style={[styles.section, { gap: spacing.sm }]}>
                <Text style={[type.heading, { color: colors.text }]}>
                  Quick actions
                </Text>
                <View style={[styles.quickActions, { gap: spacing.sm }]}>
                  <Button
                    onPress={() =>
                      router.push({
                        pathname: '/chat',
                        params: { subject_id: selectedSubject.id },
                      })
                    }
                    title="Ask Notes"
                    variant="secondary"
                    style={styles.quickButton}
                  />
                  <Button
                    onPress={() =>
                      router.push({
                        pathname: '/quiz',
                        params: { subject_id: selectedSubject.id },
                      })
                    }
                    title="Quiz me"
                    style={styles.quickButton}
                  />
                  <Button
                    onPress={() =>
                      router.push({
                        pathname: '/plan',
                        params: { subject_id: selectedSubject.id },
                      })
                    }
                    title="Plan"
                    variant="secondary"
                    style={styles.quickButton}
                  />
                  <Button
                    onPress={() =>
                      router.push({
                        pathname: '/progress',
                        params: { subject_id: selectedSubject.id },
                      })
                    }
                    title="Progress"
                    variant="secondary"
                    style={styles.quickButton}
                  />
                </View>
              </View>

              <Card>
                <View style={{ gap: spacing.sm }}>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    Signed in as {session?.user.email ?? 'your account'}
                  </Text>
                  {signOutError ? (
                    <Text
                      accessibilityRole="alert"
                      style={[type.caption, { color: colors.danger }]}
                    >
                      {signOutError}
                    </Text>
                  ) : null}
                  <Button
                    loading={signingOut}
                    onPress={() => void handleSignOut()}
                    title="Sign out"
                    variant="ghost"
                  />
                </View>
              </Card>
            </View>
          ) : undefined
        }
      />
      <SubjectTabBar activeTab="Home" subjectId={selectedSubjectId ?? undefined} />
    </SafeAreaView>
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

function formatDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString();
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) {
    return 'Good morning';
  }
  if (hour < 18) {
    return 'Good afternoon';
  }
  return 'Good evening';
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
    maxWidth: '100%',
    width: '100%',
  },
  content: {
    width: '100%',
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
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
  subjectGridRow: {
    alignItems: 'stretch',
    width: '100%',
  },
  subjectCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 6,
  },
  subjectCard: {
    borderWidth: 2,
  },
  subjectRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  subjectDetails: {
    flex: 1,
    gap: 4,
    justifyContent: 'center',
    minHeight: 48,
  },
  section: {
    width: '100%',
  },
  footerContent: {
    alignSelf: 'center',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  quickActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  quickButton: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: 100,
  },
  todayHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  todayTaskRow: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    minHeight: 52,
    paddingVertical: 6,
  },
});
