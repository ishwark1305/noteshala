import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  FlatList,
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
import { apiFetch } from '../lib/api';
import type { QuizResults, Subject, TopicProgress } from '../lib/study-types';
import { useTheme } from '../theme/ThemeProvider';

export default function ProgressScreen() {
  const { subject_id: subjectIdParam } = useLocalSearchParams<{
    subject_id?: string;
  }>();
  const subjectId = Array.isArray(subjectIdParam)
    ? subjectIdParam[0]
    : subjectIdParam;
  const router = useRouter();
  const { isDesktop } = useBreakpoint();
  const { colors, gradient, spacing, type } = useTheme();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [results, setResults] = useState<QuizResults | null>(null);
  const [topics, setTopics] = useState<TopicProgress[]>([]);
  const [weakTopics, setWeakTopics] = useState<TopicProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!subjectId) {
        setLoadError('Progress is missing a subject.');
        setLoading(false);
        return () => {
          active = false;
        };
      }

      setLoading(true);
      setLoadError(null);
      void Promise.allSettled([
        apiFetch<Subject>(`/subjects/${encodeURIComponent(subjectId)}`),
        apiFetch<QuizResults>(
          `/quiz/results?subject_id=${encodeURIComponent(subjectId)}`,
        ),
        apiFetch<TopicProgress[]>(
          `/progress/topics?subject_id=${encodeURIComponent(subjectId)}`,
        ),
        apiFetch<TopicProgress[]>(
          `/progress/weak-topics?subject_id=${encodeURIComponent(subjectId)}`,
        ),
      ]).then(([subjectResult, resultsResult, topicsResult, weakResult]) => {
        if (!active) {
          return;
        }

        const errors: string[] = [];
        if (subjectResult.status === 'fulfilled') {
          setSubject(subjectResult.value);
        } else {
          errors.push(errorMessage(subjectResult.reason, 'Unable to load the subject.'));
        }
        if (resultsResult.status === 'fulfilled') {
          setResults(resultsResult.value);
        } else {
          errors.push(errorMessage(resultsResult.reason, 'Unable to load quiz results.'));
        }
        if (topicsResult.status === 'fulfilled') {
          setTopics(topicsResult.value);
        } else {
          errors.push(errorMessage(topicsResult.reason, 'Unable to load topic progress.'));
        }
        if (weakResult.status === 'fulfilled') {
          setWeakTopics(weakResult.value);
        } else {
          errors.push(errorMessage(weakResult.reason, 'Unable to load weak topics.'));
        }
        setLoadError(errors.length ? errors.join(' ') : null);
        setLoading(false);
      });

      return () => {
        active = false;
      };
    }, [reloadKey, subjectId]),
  );

  const sortedTopics = [...topics].sort((left, right) => {
    const priority = {
      weak: 0,
      not_enough_data: 1,
      average: 2,
      strong: 3,
    };
    return priority[left.status] - priority[right.status];
  });

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <FlatList
        key={isDesktop ? 'progress-grid' : 'progress-list'}
        contentContainerStyle={styles.listContent}
        data={loading ? [] : sortedTopics}
        keyExtractor={(topic) => topic.topic_id}
        numColumns={isDesktop ? 2 : 1}
        columnWrapperStyle={isDesktop ? styles.topicColumns : undefined}
        style={styles.list}
        ListHeaderComponent={
          <View style={styles.page}>
            <GradientHeader
              right={
                <Pressable
                  accessibilityLabel="Back to subject"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => router.back()}
                  style={styles.iconButton}
                >
                  <Ionicons color={gradient.text} name="arrow-back" size={22} />
                </Pressable>
              }
              subtitle={subject?.name ?? 'Your quiz performance by topic.'}
              title="Progress"
            >
              <Row gap="sm" style={styles.stats}>
                <Col sm={6}>
                  <StatTile
                    value={results ? `${results.accuracy}%` : '—'}
                    caption="Overall accuracy"
                  />
                </Col>
                <Col sm={6}>
                  <StatTile
                    value={results?.attempts ?? '—'}
                    caption="Questions attempted"
                  />
                </Col>
              </Row>
            </GradientHeader>
            <View style={[styles.content, { gap: spacing.md, padding: spacing.md }]}>
              {loadError ? (
                <Card>
                  <View style={{ gap: spacing.sm }}>
                    <Text
                      accessibilityRole="alert"
                      style={[type.body, { color: colors.danger }]}
                    >
                      {loadError}
                    </Text>
                    <Button
                      disabled={loading}
                      onPress={() => setReloadKey((key) => key + 1)}
                      title="Try again"
                      variant="secondary"
                    />
                  </View>
                </Card>
              ) : null}
              {loading ? (
                <View style={{ gap: spacing.sm }}>
                  <Skeleton height={100} />
                  <Skeleton height={100} />
                </View>
              ) : (
                <Text style={[type.heading, { color: colors.text }]}>
                  Topic accuracy
                </Text>
              )}
            </View>
          </View>
        }
        ListEmptyComponent={
          loading || loadError ? undefined : (
            <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
              <EmptyState
                actionLabel="Take a quiz"
                icon="stats-chart-outline"
                message="Topic progress appears after your notes are processed and quiz attempts are recorded."
                onAction={() =>
                  subjectId
                    ? router.push({
                        pathname: '/quiz',
                        params: { subject_id: subjectId },
                      })
                    : router.back()
                }
                title="Progress starts with a quiz"
              />
            </View>
          )
        }
        renderItem={({ item: topic }) => (
          <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
            <Card style={{ marginBottom: spacing.sm }}>
              <View style={{ gap: spacing.sm }}>
                <View style={styles.topicHeader}>
                  <Text
                    style={[
                      type.body,
                      styles.topicName,
                      { color: colors.text },
                    ]}
                  >
                    {topic.topic}
                  </Text>
                  <Chip
                    label={formatStatus(topic.status)}
                    tone={toneForStatus(topic.status)}
                  />
                </View>
                <ProgressBar value={topic.accuracy} />
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {topic.attempts} attempts · {topic.accuracy}% accuracy
                </Text>
              </View>
            </Card>
          </View>
        )}
        ListFooterComponent={
          loading ? undefined : (
            <View style={[styles.page, styles.footer, { gap: spacing.md, padding: spacing.md }]}>
              <View style={[styles.section, { gap: spacing.sm }]}>
                <View style={styles.weakHeading}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Needs attention
                  </Text>
                  <Chip
                    label={`${weakTopics.length}`}
                    variant="highlight"
                  />
                </View>
                {weakTopics.length ? (
                  <View style={[styles.weakTopics, { gap: spacing.xs }]}>
                    {weakTopics.map((topic) => (
                      <Chip
                        key={topic.topic_id}
                        label={`${topic.topic} · ${topic.accuracy}%`}
                        onPress={() =>
                          subjectId &&
                          router.push({
                            pathname: '/quiz',
                            params: {
                              subject_id: subjectId,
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
                      No weak topics yet. Keep practicing to build a reliable progress picture.
                    </Text>
                  </Card>
                )}
              </View>
            </View>
          )
        }
      />
      <SubjectTabBar activeTab="Quiz" subjectId={subjectId} />
    </SafeAreaView>
  );
}

function toneForStatus(
  status: TopicProgress['status'],
): 'danger' | 'warning' | 'success' | 'muted' {
  if (status === 'weak') {
    return 'danger';
  }
  if (status === 'average') {
    return 'warning';
  }
  if (status === 'strong') {
    return 'success';
  }
  return 'muted';
}

function formatStatus(status: TopicProgress['status']): string {
  return status.replace(/_/g, ' ');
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
    width: '100%',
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
  stats: {
    width: '100%',
  },
  topicColumns: {
    width: '100%',
  },
  section: {
    width: '100%',
  },
  topicHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
  },
  topicName: {
    flex: 1,
  },
  weakHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  weakTopics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  footer: {
    alignSelf: 'center',
  },
});
