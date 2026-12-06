import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { ApiError, apiFetch } from '../lib/api';
import type {
  QuizQuestion,
  QuizResults,
  QuizSubmissionResult,
  RevisionPlan,
  Subject,
  TopicProgress,
} from '../lib/study-types';
import { useTheme } from '../theme/ThemeProvider';

type QuizPhase = 'setup' | 'taking' | 'complete';
type TopicFilter = 'all' | 'weak';

export default function QuizScreen() {
  const {
    subject_id: subjectIdParam,
    topic_id: topicIdParam,
  } = useLocalSearchParams<{
    subject_id?: string;
    topic_id?: string;
  }>();
  const subjectId = Array.isArray(subjectIdParam)
    ? subjectIdParam[0]
    : subjectIdParam;
  const initialTopicId = Array.isArray(topicIdParam)
    ? topicIdParam[0]
    : topicIdParam;
  const router = useRouter();
  const { isDesktop } = useBreakpoint();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [topics, setTopics] = useState<TopicProgress[]>([]);
  const [weakTopics, setWeakTopics] = useState<TopicProgress[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [topicFilter, setTopicFilter] = useState<TopicFilter>('all');
  const [questionCount, setQuestionCount] = useState<5 | 10>(5);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [phase, setPhase] = useState<QuizPhase>('setup');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<QuizSubmissionResult | null>(null);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [sessionAnswered, setSessionAnswered] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [quizResults, setQuizResults] = useState<QuizResults | null>(null);
  const [resultsError, setResultsError] = useState<string | null>(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsReloadKey, setResultsReloadKey] = useState(0);
  const [planBuilderVisible, setPlanBuilderVisible] = useState(false);
  const [planExamDate, setPlanExamDate] = useState('');
  const [planDailyMinutes, setPlanDailyMinutes] = useState('60');
  const [planError, setPlanError] = useState<string | null>(null);
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [createdPlan, setCreatedPlan] = useState<RevisionPlan | null>(null);

  const currentQuestion = questions[questionIndex];

  useEffect(() => {
    let active = true;
    if (!subjectId) {
      setLoadError('This quiz is missing a subject.');
      setLoading(false);
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setLoadError(null);
    void Promise.allSettled([
      apiFetch<Subject>(`/subjects/${encodeURIComponent(subjectId)}`),
      apiFetch<TopicProgress[]>(
        `/progress/topics?subject_id=${encodeURIComponent(subjectId)}`,
      ),
      apiFetch<TopicProgress[]>(
        `/progress/weak-topics?subject_id=${encodeURIComponent(subjectId)}`,
      ),
    ]).then(([subjectResult, topicResult, weakResult]) => {
      if (!active) {
        return;
      }

      const errors: string[] = [];
      if (subjectResult.status === 'fulfilled') {
        setSubject(subjectResult.value);
        setPlanExamDate(subjectResult.value.exam_date ?? '');
      } else {
        errors.push(errorMessage(subjectResult.reason, 'Unable to load the subject.'));
      }
      if (topicResult.status === 'fulfilled') {
        setTopics(topicResult.value);
        if (
          initialTopicId &&
          topicResult.value.some((topic) => topic.topic_id === initialTopicId)
        ) {
          setSelectedTopicId(initialTopicId);
          setTopicFilter('all');
        }
      } else {
        errors.push(errorMessage(topicResult.reason, 'Unable to load topics.'));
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
  }, [initialTopicId, reloadKey, subjectId]);

  useEffect(() => {
    if (phase !== 'taking' || !currentQuestion || feedback || submitting) {
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((current) => current + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [currentQuestion, feedback, phase, submitting]);

  useEffect(() => {
    if (phase !== 'complete' || !subjectId) {
      return;
    }

    let active = true;
    setResultsLoading(true);
    setResultsError(null);
    void Promise.allSettled([
      apiFetch<QuizResults>(
        `/quiz/results?subject_id=${encodeURIComponent(subjectId)}`,
      ),
      apiFetch<TopicProgress[]>(
        `/progress/weak-topics?subject_id=${encodeURIComponent(subjectId)}`,
      ),
    ]).then(([resultsResult, weakResult]) => {
      if (!active) {
        return;
      }
      const errors: string[] = [];
      if (resultsResult.status === 'fulfilled') {
        setQuizResults(resultsResult.value);
      } else {
        errors.push(errorMessage(resultsResult.reason, 'Unable to load quiz results.'));
      }
      if (weakResult.status === 'fulfilled') {
        setWeakTopics(weakResult.value);
      } else {
        errors.push(errorMessage(weakResult.reason, 'Unable to refresh weak topics.'));
      }
      setResultsError(errors.length ? errors.join(' ') : null);
      setResultsLoading(false);
    });

    return () => {
      active = false;
    };
  }, [phase, resultsReloadKey, subjectId]);

  async function generateQuiz() {
    if (!subjectId || generating) {
      return;
    }
    setSetupError(null);
    if (topicFilter === 'weak' && !weakTopics.some((topic) => topic.topic_id === selectedTopicId)) {
      setSetupError('Choose a weak topic to retry.');
      return;
    }

    setGenerating(true);
    setSetupError(null);
    try {
      const response = await apiFetch<{ questions: QuizQuestion[] }>(
        '/quiz/generate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject_id: subjectId,
            topic_id: selectedTopicId,
            n: questionCount,
          }),
        },
      );
      if (!response.questions.length) {
        setSetupError(
          'No questions could be generated from the available notes. Try another topic or upload more notes.',
        );
        return;
      }
      setQuestions(response.questions);
      setQuestionIndex(0);
      setFeedback(null);
      setSelectedAnswer(null);
      setSubmitError(null);
      setElapsedSeconds(0);
      setSessionCorrect(0);
      setSessionAnswered(0);
      setQuizResults(null);
      setResultsError(null);
      setPhase('taking');
    } catch (error) {
      setSetupError(
        error instanceof ApiError && error.status === 429
          ? 'Quiz generation is limited to 10 times per hour. Please try again later.'
          : errorMessage(error, 'Unable to generate a quiz. Please try again.'),
      );
    } finally {
      setGenerating(false);
    }
  }

  async function submitAnswer(answer: string) {
    if (!currentQuestion || feedback || submitting) {
      return;
    }

    setSelectedAnswer(answer);
    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await apiFetch<QuizSubmissionResult>('/quiz/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question_id: currentQuestion.id,
          selected_answer: answer,
          time_taken_seconds: elapsedSeconds,
        }),
      });
      setFeedback(result);
      setSessionAnswered((count) => count + 1);
      if (result.is_correct) {
        setSessionCorrect((count) => count + 1);
      }
    } catch (error) {
      setSelectedAnswer(null);
      setSubmitError(
        error instanceof ApiError && error.status === 429
          ? 'Too many requests. Wait a moment, then choose your answer again.'
          : errorMessage(error, 'Unable to submit your answer. Please try again.'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  function nextQuestion() {
    if (!feedback) {
      return;
    }
    setFeedback(null);
    setSelectedAnswer(null);
    setSubmitError(null);
    if (questionIndex + 1 >= questions.length) {
      setPhase('complete');
      return;
    }
    setQuestionIndex((index) => index + 1);
    setElapsedSeconds(0);
  }

  function retryWeakTopics() {
    if (!weakTopics.length) {
      return;
    }
    setTopicFilter('weak');
    setSelectedTopicId(weakTopics[0].topic_id);
    setQuestionCount(5);
    setSetupError(null);
    setSetupError(null);
    setPhase('setup');
  }

  function openPlanBuilder() {
    setPlanError(null);
    setCreatedPlan(null);
    setPlanExamDate(subject?.exam_date ?? '');
    setPlanDailyMinutes('60');
    setPlanBuilderVisible(true);
  }

  async function createRevisionPlan() {
    if (!subjectId) {
      setPlanError('This plan is missing a subject.');
      return;
    }
    const examDate = planExamDate.trim();
    const dailyMinutesValue = planDailyMinutes.trim();
    const dailyMinutes = Number(dailyMinutesValue);
    if (!isValidIsoDate(examDate)) {
      setPlanError('Enter a valid exam date in YYYY-MM-DD format.');
      return;
    }
    if (!/^\d+$/.test(dailyMinutesValue) || !Number.isSafeInteger(dailyMinutes) || dailyMinutes < 1) {
      setPlanError('Daily study time must be a positive whole number of minutes.');
      return;
    }

    setPlanError(null);
    setCreatingPlan(true);
    try {
      const plan = await apiFetch<RevisionPlan>('/plan/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: subjectId,
          exam_date: examDate,
          daily_minutes: dailyMinutes,
        }),
      });
      setCreatedPlan(plan);
    } catch (error) {
      setPlanError(errorMessage(error, 'Unable to create the revision plan.'));
    } finally {
      setCreatingPlan(false);
    }
  }

  const availableTopics =
    topicFilter === 'weak' ? weakTopics : topics;
  const topicNameById = new Map(topics.map((topic) => [topic.topic_id, topic.topic]));
  const weakTopicIds = new Set(weakTopics.map((topic) => topic.topic_id));
  const sessionAccuracy = sessionAnswered
    ? Math.round((sessionCorrect / sessionAnswered) * 100)
    : 0;

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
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
            subtitle={subject?.name ?? 'Practice with your notes.'}
            title={phase === 'complete' ? 'Quiz complete' : 'Take a quiz'}
          >
            {phase === 'complete' ? (
              <View style={[styles.scoreStats, { gap: spacing.sm }]}>
                <StatTile
                  value={`${sessionAccuracy}%`}
                  caption={`${sessionCorrect} of ${sessionAnswered} correct`}
                />
                <StatTile
                  value={
                    quizResults ? `${quizResults.accuracy}%` : '—'
                  }
                  caption="Overall accuracy"
                />
              </View>
            ) : null}
          </GradientHeader>

          <View style={[styles.content, { gap: spacing.lg, padding: spacing.md }]}>
            {phase === 'setup' ? (
              <>
                {loadError ? (
                  <ErrorCard
                    message={loadError}
                    onRetry={() => setReloadKey((key) => key + 1)}
                  />
                ) : null}
                {setupError ? (
                  <ErrorCard message={setupError} />
                ) : null}
                {loading ? (
                  <View style={{ gap: spacing.sm }}>
                    <Skeleton height={104} />
                    <Skeleton height={104} />
                    <Skeleton height={52} />
                  </View>
                ) : (
                  <>
                    <Card>
                      <View style={{ gap: spacing.md }}>
                        <Text style={[type.heading, { color: colors.text }]}>
                          {topicFilter === 'weak'
                            ? 'Choose a weak topic'
                            : 'Choose a topic'}
                        </Text>
                        {topicFilter === 'weak' ? (
                          <View style={[styles.chips, { gap: spacing.xs }]}>
                            <Chip
                              label="All topics"
                              onPress={() => {
                                setTopicFilter('all');
                                setSelectedTopicId(null);
                              }}
                            />
                          </View>
                        ) : null}
                        {topicFilter === 'all' ? (
                          <View style={[styles.chips, { gap: spacing.xs }]}>
                            <Chip
                              label="All topics"
                              onPress={() => setSelectedTopicId(null)}
                              variant={selectedTopicId === null ? 'selected' : 'default'}
                            />
                            {topics.map((topic) => (
                              <Chip
                                key={topic.topic_id}
                                label={topic.topic}
                                onPress={() => setSelectedTopicId(topic.topic_id)}
                                variant={
                                  selectedTopicId === topic.topic_id
                                    ? 'selected'
                                    : 'default'
                                }
                              />
                            ))}
                          </View>
                        ) : availableTopics.length ? (
                          <View style={[styles.chips, { gap: spacing.xs }]}>
                            {availableTopics.map((topic) => (
                              <Chip
                                key={topic.topic_id}
                                label={topic.topic}
                                onPress={() => setSelectedTopicId(topic.topic_id)}
                                variant={
                                  selectedTopicId === topic.topic_id
                                    ? 'selected'
                                    : 'default'
                                }
                              />
                            ))}
                          </View>
                        ) : (
                          <Text style={[type.caption, { color: colors.textMuted }]}>
                            There are no weak topics to retry right now.
                          </Text>
                        )}
                        {topicFilter === 'all' && weakTopics.length > 0 ? (
                          <Button
                            onPress={() => {
                              setTopicFilter('weak');
                              setSelectedTopicId(weakTopics[0].topic_id);
                            }}
                            title="Focus on weak topics"
                            variant="ghost"
                          />
                        ) : null}
                      </View>
                    </Card>

                    <Card>
                      <View style={{ gap: spacing.md }}>
                        <Text style={[type.heading, { color: colors.text }]}>
                          Number of questions
                        </Text>
                        <View style={[styles.chips, { gap: spacing.xs }]}>
                          {([5, 10] as const).map((count) => (
                            <Chip
                              key={count}
                              label={`${count} questions`}
                              onPress={() => setQuestionCount(count)}
                              variant={questionCount === count ? 'selected' : 'default'}
                            />
                          ))}
                        </View>
                      </View>
                    </Card>

                    {topics.length === 0 ? (
                      <EmptyState
                        actionLabel="Upload notes"
                        icon="documents-outline"
                        message="Add notes and wait for topic processing before generating a quiz."
                        onAction={() =>
                          subjectId &&
                          router.push({
                            pathname: '/upload',
                            params: { subject_id: subjectId },
                          })
                        }
                        title="No quiz topics yet"
                      />
                    ) : null}
                    <Button
                      disabled={topics.length === 0 || generating || !!loadError}
                      loading={generating}
                      onPress={() => void generateQuiz()}
                      title="Generate quiz"
                    />
                  </>
                )}
              </>
            ) : null}

            {phase === 'taking' && currentQuestion ? (
              <Row gap="lg" style={styles.takingLayout}>
                <Col lg={9} sm={12} style={styles.questionColumn} xl={9}>
                <View style={{ gap: spacing.md }}>
                <ProgressBar
                  value={((questionIndex + 1) / questions.length) * 100}
                  height={12}
                />
                <Card>
                  <View style={[styles.questionHeader, { gap: spacing.sm }]}>
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      Question {questionIndex + 1} of {questions.length}
                    </Text>
                    <Chip
                      label={formatSeconds(elapsedSeconds)}
                      variant="highlight"
                    />
                  </View>
                  <Text style={[type.heading, styles.questionText, { color: colors.text }]}>
                    {currentQuestion.question_text}
                  </Text>
                  {currentQuestion.topic_id ? (
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      {topicNameById.get(currentQuestion.topic_id) ?? 'Topic'}
                    </Text>
                  ) : null}
                </Card>

                <View style={{ gap: spacing.sm }}>
                  {currentQuestion.options.map((option, index) => {
                    const isCorrectOption =
                      feedback?.correct_answer === option;
                    const isWrongSelection =
                      !!feedback &&
                      selectedAnswer === option &&
                      !feedback.is_correct;
                    const optionColor = isCorrectOption
                      ? colors.success
                      : isWrongSelection
                        ? colors.danger
                        : selectedAnswer === option
                          ? colors.accent
                          : colors.border;
                    return (
                      <Pressable
                        accessibilityRole="button"
                        disabled={!!feedback || submitting}
                        key={`${currentQuestion.id}-${index}`}
                        onPress={() => void submitAnswer(option)}
                        style={[
                          styles.option,
                          {
                            backgroundColor:
                              colors.surface,
                            borderColor: optionColor,
                            borderRadius: radius.button,
                            gap: spacing.sm,
                            padding: spacing.md,
                            opacity: submitting && selectedAnswer !== option ? 0.65 : 1,
                          },
                        ]}
                      >
                        {isCorrectOption || isWrongSelection ? (
                          <View
                            pointerEvents="none"
                            style={[
                              StyleSheet.absoluteFill,
                              {
                                backgroundColor: isCorrectOption
                                  ? colors.success
                                  : colors.danger,
                                borderRadius: radius.button,
                                opacity: 0.12,
                              },
                            ]}
                          />
                        ) : null}
                        <View
                          style={[
                            styles.optionLetter,
                            {
                              backgroundColor: colors.track,
                              borderRadius: radius.chip,
                              height: 32,
                              width: 32,
                            },
                          ]}
                        >
                          <Text style={[type.caption, { color: colors.accent }]}>
                            {String.fromCharCode(65 + index)}
                          </Text>
                        </View>
                        <Text style={[type.body, styles.optionText, { color: colors.text }]}>
                          {option}
                        </Text>
                        {isCorrectOption ? (
                          <Ionicons color={colors.success} name="checkmark-circle" size={20} />
                        ) : isWrongSelection ? (
                          <Ionicons color={colors.danger} name="close-circle" size={20} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>

                {submitting ? (
                  <View style={[styles.loadingRow, { gap: spacing.sm }]}>
                    <ActivityIndicator color={colors.accent} />
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      Checking your answer...
                    </Text>
                  </View>
                ) : null}
                {submitError ? (
                  <ErrorCard message={submitError} />
                ) : null}
                {feedback ? (
                  <Card>
                    <View style={{ gap: spacing.sm }}>
                      <Text
                        style={[
                          type.heading,
                          {
                            color: feedback.is_correct
                              ? colors.success
                              : colors.danger,
                          },
                        ]}
                      >
                        {feedback.is_correct ? 'Correct!' : 'Not quite'}
                      </Text>
                      <Text style={[type.body, { color: colors.text }]}>
                        {feedback.is_correct
                          ? 'You chose the correct answer.'
                          : `Correct answer: ${feedback.correct_answer}`}
                      </Text>
                      <Text style={[type.body, { color: colors.textMuted }]}>
                        {feedback.explanation}
                      </Text>
                      <Button
                        onPress={nextQuestion}
                        title={
                          questionIndex + 1 === questions.length
                            ? 'See results'
                            : 'Next question'
                        }
                      />
                    </View>
                  </Card>
                ) : null}
                </View>
                </Col>
                {isDesktop ? (
                  <Col lg={3} sm={12} xl={3}>
                    <Card>
                      <View style={{ gap: spacing.md }}>
                        <Text style={[type.heading, { color: colors.text }]}>
                          Quiz progress
                        </Text>
                        <ProgressBar
                          value={((questionIndex + 1) / questions.length) * 100}
                          height={12}
                        />
                        <Text style={[type.caption, { color: colors.textMuted }]}>
                          Question {questionIndex + 1} of {questions.length}
                        </Text>
                        <Chip
                          label={`${questions.length - questionIndex - (feedback ? 1 : 0)} remaining`}
                          variant="highlight"
                        />
                      </View>
                    </Card>
                  </Col>
                ) : null}
              </Row>
            ) : null}

            {phase === 'complete' ? (
              <View style={{ gap: spacing.md }}>
                <Card>
                  <View style={{ gap: spacing.xs }}>
                    <Text style={[type.heading, { color: colors.text }]}>
                      Subject progress
                    </Text>
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      {quizResults
                        ? `${quizResults.attempts} saved attempts · ${quizResults.accuracy}% overall accuracy`
                        : 'Your saved subject results are loading.'}
                    </Text>
                  </View>
                </Card>

                {resultsError ? (
                  <ErrorCard
                    message={resultsError}
                    onRetry={() => setResultsReloadKey((key) => key + 1)}
                  />
                ) : null}
                {resultsLoading ? (
                  <View style={{ gap: spacing.sm }}>
                    <Skeleton height={80} />
                    <Skeleton height={80} />
                  </View>
                ) : (
                  <Card>
                    <View style={{ gap: spacing.sm }}>
                      <Text style={[type.heading, { color: colors.text }]}>
                        Topic breakdown
                      </Text>
                      <Text style={[type.caption, { color: colors.textMuted }]}>
                        Based on all saved attempts for this subject.
                      </Text>
                      {quizResults?.topics.length ? (
                        quizResults.topics.map((topic) => {
                          const isWeak =
                            topic.topic_id !== null &&
                            weakTopicIds.has(topic.topic_id);
                          return (
                            <View
                              key={topic.topic_id ?? topic.topic}
                              style={[
                                styles.topicResult,
                                {
                                  backgroundColor: colors.surface,
                                  borderColor: isWeak ? colors.danger : colors.border,
                                  borderRadius: radius.button,
                                  borderWidth: isWeak ? 2 : 1,
                                  gap: spacing.xs,
                                  padding: spacing.sm,
                                },
                              ]}
                            >
                              <View style={styles.topicResultHeader}>
                                <Text
                                  style={[
                                    type.body,
                                    styles.topicResultName,
                                    { color: colors.text },
                                  ]}
                                >
                                  {topic.topic}
                                </Text>
                                {isWeak ? (
                                  <Chip label="Weak" variant="highlight" />
                                ) : null}
                              </View>
                              <Text style={[type.caption, { color: colors.textMuted }]}>
                                {topic.correct}/{topic.attempts} correct · {topic.accuracy}%
                              </Text>
                              <ProgressBar value={topic.accuracy} />
                            </View>
                          );
                        })
                      ) : (
                        <Text style={[type.caption, { color: colors.textMuted }]}>
                          Topic results will appear after answered questions are saved.
                        </Text>
                      )}
                    </View>
                  </Card>
                )}

                <View style={[styles.endActions, { gap: spacing.sm }]}>
                  <Button
                    disabled={weakTopics.length === 0}
                    onPress={retryWeakTopics}
                    title="Retry weak topics"
                    variant="secondary"
                  />
                  <Button
                    onPress={openPlanBuilder}
                    title="Make revision plan"
                  />
                  <Button
                    onPress={() => {
                      if (subjectId) {
                        router.push({
                          pathname: '/progress',
                          params: { subject_id: subjectId },
                        });
                      }
                    }}
                    title="View progress"
                    variant="secondary"
                  />
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
      <SubjectTabBar activeTab="Quiz" subjectId={subjectId} />

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!creatingPlan) {
            setPlanBuilderVisible(false);
            setPlanError(null);
          }
        }}
        transparent
        visible={planBuilderVisible}
      >
        <View style={styles.modalRoot}>
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.bg, opacity: 0.88 },
            ]}
          />
          <Card style={styles.planCard}>
            {createdPlan ? (
              <View style={{ gap: spacing.md }}>
                <Text style={[type.heading, { color: colors.success }]}>
                  Revision plan created
                </Text>
                <Text style={[type.body, { color: colors.text }]}>
                  {createdPlan.plan_json.length} days · {createdPlan.daily_minutes} minutes per day
                </Text>
                {createdPlan.plan_json.slice(0, 2).map((day) => (
                  <View key={day.date} style={{ gap: spacing.xs }}>
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      {formatDate(day.date)}
                    </Text>
                    {day.tasks.slice(0, 3).map((task) => (
                      <Text
                        key={task.id}
                        style={[type.caption, { color: colors.text }]}
                      >
                        {task.topic} · {task.minutes} min · {task.type}
                      </Text>
                    ))}
                  </View>
                ))}
                <Button
                  onPress={() => {
                    if (subjectId) {
                      setPlanBuilderVisible(false);
                      router.push({
                        pathname: '/plan',
                        params: { subject_id: subjectId },
                      });
                    }
                  }}
                  title="View full plan"
                  variant="secondary"
                />
                <Button
                  onPress={() => setPlanBuilderVisible(false)}
                  title="Done"
                />
              </View>
            ) : (
              <View style={{ gap: spacing.md }}>
                <Text style={[type.heading, { color: colors.text }]}>
                  Build a revision plan
                </Text>
                <PlanField
                  label="Exam date"
                  onChangeText={setPlanExamDate}
                  placeholder="YYYY-MM-DD"
                  value={planExamDate}
                />
                <PlanField
                  keyboardType="number-pad"
                  label="Study minutes per day"
                  onChangeText={setPlanDailyMinutes}
                  placeholder="60"
                  value={planDailyMinutes}
                />
                {planError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[type.caption, { color: colors.danger }]}
                  >
                    {planError}
                  </Text>
                ) : null}
                <View style={[styles.endActions, { gap: spacing.sm }]}>
                  <Button
                    disabled={creatingPlan}
                    onPress={() => setPlanBuilderVisible(false)}
                    title="Cancel"
                    variant="ghost"
                  />
                  <Button
                    loading={creatingPlan}
                    onPress={() => void createRevisionPlan()}
                    title="Create plan"
                  />
                </View>
              </View>
            )}
          </Card>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function PlanField({
  keyboardType,
  label,
  onChangeText,
  placeholder,
  value,
}: {
  keyboardType?: 'default' | 'number-pad';
  label: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  value: string;
}) {
  const { colors, radius, spacing, type } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.caption, { color: colors.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType ?? 'default'}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.planInput,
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
  onRetry?: () => void;
}) {
  const { colors, spacing, type } = useTheme();
  return (
    <Card>
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>
          {message}
        </Text>
        {onRetry ? (
          <Button onPress={onRetry} title="Try again" variant="secondary" />
        ) : null}
      </View>
    </Card>
  );
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function formatSeconds(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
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
  scrollContent: {
    alignItems: 'center',
    flexGrow: 1,
  },
  page: {
    maxWidth: '100%',
    width: '100%',
  },
  content: {
    width: '100%',
  },
  takingLayout: {
    minWidth: 0,
    width: '100%',
  },
  questionColumn: {
    minWidth: 0,
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  chips: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  questionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  questionText: {
    paddingVertical: 16,
  },
  option: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 64,
  },
  optionLetter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    flex: 1,
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    overflow: 'hidden',
  },
  scoreStats: {
    flexDirection: 'row',
  },
  topicResult: {
    borderWidth: 1,
  },
  topicResultHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  topicResultName: {
    flex: 1,
  },
  endActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  modalRoot: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  planCard: {
    maxWidth: 480,
    width: '100%',
  },
  planInput: {
    borderWidth: 1,
    minHeight: 48,
  },
});
