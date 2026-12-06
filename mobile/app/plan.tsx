import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  FlatList,
  Pressable,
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
  Skeleton,
  StatTile,
  SubjectTabBar,
} from '../components/ui';
import { ApiError, apiFetch } from '../lib/api';
import type {
  RevisionPlan,
  RevisionPlanDay,
  RevisionPlanTask,
  Subject,
  TopicProgress,
} from '../lib/study-types';
import { useTheme } from '../theme/ThemeProvider';

export default function PlanScreen() {
  const {
    subject_id: subjectIdParam,
  } = useLocalSearchParams<{ subject_id?: string }>();
  const subjectId = Array.isArray(subjectIdParam)
    ? subjectIdParam[0]
    : subjectIdParam;
  const router = useRouter();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [plan, setPlan] = useState<RevisionPlan | null>(null);
  const [topics, setTopics] = useState<TopicProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [topicError, setTopicError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [formVisible, setFormVisible] = useState(true);
  const [examDate, setExamDate] = useState('');
  const [dailyMinutes, setDailyMinutes] = useState('60');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [updatingTaskIds, setUpdatingTaskIds] = useState<string[]>([]);
  const [expandedDayDate, setExpandedDayDate] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!subjectId) {
        setLoadError('This revision plan is missing a subject.');
        setLoading(false);
        return () => {
          active = false;
        };
      }

      setLoading(true);
      setLoadError(null);
      setTopicError(null);
      void Promise.allSettled([
        apiFetch<Subject>(`/subjects/${encodeURIComponent(subjectId)}`),
        apiFetch<RevisionPlan>(
          `/plan?subject_id=${encodeURIComponent(subjectId)}`,
        ),
        apiFetch<TopicProgress[]>(
          `/progress/topics?subject_id=${encodeURIComponent(subjectId)}`,
        ),
      ]).then(([subjectResult, planResult, topicResult]) => {
        if (!active) {
          return;
        }

        const errors: string[] = [];
        let subjectExamDate = '';
        if (subjectResult.status === 'fulfilled') {
          setSubject(subjectResult.value);
          subjectExamDate = subjectResult.value.exam_date ?? '';
        } else {
          errors.push(errorMessage(subjectResult.reason, 'Unable to load the subject.'));
        }

        if (planResult.status === 'fulfilled') {
          setPlan(planResult.value);
          setExamDate(planResult.value.exam_date);
          setDailyMinutes(String(planResult.value.daily_minutes));
          setFormVisible(false);
        } else if (
          planResult.reason instanceof ApiError &&
          planResult.reason.status === 404
        ) {
          setPlan(null);
          setExamDate(subjectExamDate);
          setDailyMinutes('60');
          setFormVisible(true);
        } else {
          errors.push(errorMessage(planResult.reason, 'Unable to load the revision plan.'));
        }

        if (topicResult.status === 'fulfilled') {
          setTopics(topicResult.value);
          setTopicError(null);
        } else {
          setTopicError(errorMessage(topicResult.reason, 'Unable to load topics for quiz tasks.'));
        }
        setLoadError(errors.length ? errors.join(' ') : null);
        setLoading(false);
      });

      return () => {
        active = false;
      };
    }, [reloadKey, subjectId]),
  );

  async function savePlan() {
    if (!subjectId) {
      setFormError('This plan is missing a subject.');
      return;
    }

    const trimmedDate = examDate.trim();
    const trimmedMinutes = dailyMinutes.trim();
    const minuteValue = Number(trimmedMinutes);
    if (!isFutureIsoDate(trimmedDate)) {
      setFormError('Enter an exam date in YYYY-MM-DD format that is in the future.');
      return;
    }
    if (
      !/^\d+$/.test(trimmedMinutes) ||
      !Number.isSafeInteger(minuteValue) ||
      minuteValue < 15 ||
      minuteValue > 480
    ) {
      setFormError('Daily study time must be between 15 and 480 whole minutes.');
      return;
    }

    setFormError(null);
    setSavingPlan(true);
    try {
      const saved = await apiFetch<RevisionPlan>('/plan/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: subjectId,
          exam_date: trimmedDate,
          daily_minutes: minuteValue,
        }),
      });
      setPlan(saved);
      setExamDate(saved.exam_date);
      setDailyMinutes(String(saved.daily_minutes));
      setFormVisible(false);
      setTaskError(null);
    } catch (error) {
      setFormError(errorMessage(error, 'Unable to save the revision plan.'));
    } finally {
      setSavingPlan(false);
    }
  }

  async function markTask(planValue: RevisionPlan, task: RevisionPlanTask) {
    if (updatingTaskIds.includes(task.id)) {
      return;
    }
    setTaskError(null);
    setUpdatingTaskIds((current) => [...current, task.id]);
    try {
      const updated = await apiFetch<RevisionPlan>(
        `/plan/${encodeURIComponent(planValue.id)}/task`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task_id: task.id, done: !task.done }),
        },
      );
      setPlan(updated);
    } catch (error) {
      setTaskError(errorMessage(error, 'Unable to update this task.'));
    } finally {
      setUpdatingTaskIds((current) =>
        current.filter((taskId) => taskId !== task.id),
      );
    }
  }

  function openQuizForTask(task: RevisionPlanTask) {
    if (!subjectId) {
      return;
    }
    const normalizedTaskTopic = task.topic.trim().toLowerCase();
    const isMixedQuiz =
      normalizedTaskTopic === 'all topics' ||
      normalizedTaskTopic.includes('mixed quiz');
    const topic = topics.find(
      (item) => item.topic.trim().toLowerCase() === normalizedTaskTopic,
    );
    if (!topic && !isMixedQuiz) {
      setTaskError(`Could not find the topic "${task.topic}" for this quiz task.`);
      return;
    }
    setTaskError(null);
    if (topic) {
      router.push({
        pathname: '/quiz',
        params: { subject_id: subjectId, topic_id: topic.topic_id },
      });
    } else {
      router.push({
        pathname: '/quiz',
        params: { subject_id: subjectId },
      });
    }
  }

  function showUpdateForm() {
    if (!formVisible && plan) {
      setExamDate(plan.exam_date);
      setDailyMinutes(String(plan.daily_minutes));
    }
    setFormError(null);
    setFormVisible((visible) => !visible);
  }

  const today = localDateString(new Date());
  const todayPlanDay = plan?.plan_json.find((day) => day.date === today);
  const upcomingDays =
    plan?.plan_json.filter((day) => day.date > today) ?? [];
  const daysLeft = plan ? daysUntilExam(plan.exam_date, today) : null;

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <FlatList
        contentContainerStyle={styles.listContent}
        data={loading ? [] : upcomingDays}
        keyExtractor={(day) => day.date}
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
              subtitle={subject?.name ?? 'Your day-by-day study schedule.'}
              title={daysLeft === null ? 'Revision plan' : `${daysLeft} days left`}
            >
              {plan ? (
                <View style={[styles.stats, { gap: spacing.sm }]}>
                  <StatTile
                    value={plan.daily_minutes}
                    caption="Minutes per day"
                  />
                  <StatTile
                    value={formatDate(plan.exam_date)}
                    caption="Exam date"
                  />
                </View>
              ) : null}
            </GradientHeader>

            <View style={[styles.content, { gap: spacing.md, padding: spacing.md }]}>
              {loadError ? (
                <ErrorCard
                  message={loadError}
                  onRetry={() => setReloadKey((key) => key + 1)}
                />
              ) : null}

              {loading ? (
                <View style={{ gap: spacing.sm }}>
                  <Skeleton height={120} />
                  <Skeleton height={90} />
                </View>
              ) : null}

              {!loading && plan ? (
                <Card
                  style={[
                    styles.todayCard,
                    { borderColor: colors.accent, borderRadius: radius.card },
                  ]}
                >
                  <View style={{ gap: spacing.md }}>
                    <View style={styles.todayHeader}>
                      <View style={{ gap: spacing.xs }}>
                        <Text style={[type.heading, { color: colors.text }]}>
                          Today
                        </Text>
                        <Text style={[type.caption, { color: colors.textMuted }]}>
                          {formatDate(today)}
                        </Text>
                      </View>
                      <Chip
                        label={
                          todayPlanDay
                            ? `${todayPlanDay.tasks.filter((task) => task.done).length}/${todayPlanDay.tasks.length} done`
                            : 'No tasks'
                        }
                        variant="selected"
                      />
                    </View>
                    {todayPlanDay?.tasks.length ? (
                      <View style={{ gap: spacing.sm }}>
                        {todayPlanDay.tasks.map((task) => (
                          <TaskRow
                            key={task.id}
                            disabled={updatingTaskIds.includes(task.id)}
                            onOpenQuiz={
                              task.type === 'quiz'
                                ? () => openQuizForTask(task)
                                : undefined
                            }
                            onToggle={() => void markTask(plan, task)}
                            task={task}
                          />
                        ))}
                      </View>
                    ) : (
                      <Text style={[type.body, { color: colors.textMuted }]}>
                        No tasks are scheduled for today.
                      </Text>
                    )}
                  </View>
                </Card>
              ) : null}

              {!loading && plan ? (
                <View style={[styles.planHeader, { gap: spacing.sm }]}>
                  <View style={{ flex: 1, gap: spacing.xs }}>
                    <Text style={[type.heading, { color: colors.text }]}>
                      Upcoming days
                    </Text>
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      Tap a day to see its study blocks.
                    </Text>
                  </View>
                  <Button
                    onPress={showUpdateForm}
                    title={formVisible ? 'Close form' : 'Update plan'}
                    variant="secondary"
                  />
                </View>
              ) : null}

              {!loading && !plan ? (
                <Card>
                  <View style={{ gap: spacing.xs }}>
                    <Text style={[type.heading, { color: colors.text }]}>
                      Create your first plan
                    </Text>
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      Set your exam date and daily study time to build a schedule.
                    </Text>
                  </View>
                </Card>
              ) : null}

              {formVisible && !loading ? (
                <Card>
                  <View style={{ gap: spacing.md }}>
                    <Text style={[type.heading, { color: colors.text }]}>
                      {plan ? 'Update plan settings' : 'Plan settings'}
                    </Text>
                    <PlanField
                      label="Exam date"
                      onChangeText={setExamDate}
                      placeholder="YYYY-MM-DD"
                      value={examDate}
                    />
                    <PlanField
                      keyboardType="number-pad"
                      label="Daily study minutes (15-480)"
                      onChangeText={setDailyMinutes}
                      placeholder="60"
                      value={dailyMinutes}
                    />
                    {formError ? (
                      <Text
                        accessibilityRole="alert"
                        style={[type.caption, { color: colors.danger }]}
                      >
                        {formError}
                      </Text>
                    ) : null}
                    <View style={[styles.formActions, { gap: spacing.sm }]}>
                      {plan ? (
                        <Button
                          disabled={savingPlan}
                          onPress={() => setFormVisible(false)}
                          title="Cancel"
                          variant="ghost"
                        />
                      ) : null}
                      <Button
                        loading={savingPlan}
                        onPress={() => void savePlan()}
                        title={plan ? 'Update plan' : 'Create plan'}
                      />
                    </View>
                  </View>
                </Card>
              ) : null}

              {topicError ? (
                <Text
                  accessibilityRole="alert"
                  style={[type.caption, { color: colors.warning }]}
                >
                  {topicError} Topic-specific quiz tasks may be unavailable until topics load.
                </Text>
              ) : null}
              {taskError ? (
                <Text
                  accessibilityRole="alert"
                  style={[type.caption, { color: colors.danger }]}
                >
                  {taskError}
                </Text>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          loading || !plan ? undefined : (
            <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
              <EmptyState
                actionLabel="Update plan"
                icon="calendar-outline"
                message="There are no upcoming study days left in this plan."
                onAction={showUpdateForm}
                title="You're up to date"
              />
            </View>
          )
        }
        renderItem={({ item: day }) => (
          <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
            <PlanDayCard
              day={day}
              expanded={expandedDayDate === day.date}
              onOpenQuiz={openQuizForTask}
              onToggleExpand={() =>
                setExpandedDayDate((current) =>
                  current === day.date ? null : day.date,
                )
              }
              onToggleTask={(task) => {
                if (plan) {
                  void markTask(plan, task);
                }
              }}
              isTaskUpdating={(task) => updatingTaskIds.includes(task.id)}
            />
          </View>
        )}
      />
      <SubjectTabBar activeTab="Tools" subjectId={subjectId} />
    </SafeAreaView>
  );
}

function PlanDayCard({
  day,
  expanded,
  onOpenQuiz,
  onToggleExpand,
  onToggleTask,
  isTaskUpdating,
}: {
  day: RevisionPlanDay;
  expanded: boolean;
  onOpenQuiz: (task: RevisionPlanTask) => void;
  onToggleExpand: () => void;
  onToggleTask: (task: RevisionPlanTask) => void;
  isTaskUpdating: (task: RevisionPlanTask) => boolean;
}) {
  const { colors, radius, spacing, type } = useTheme();
  return (
    <Card style={[styles.dayCard, { borderRadius: radius.card }]}>
      <View style={{ gap: spacing.md }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={onToggleExpand}
          style={styles.dayHeader}
        >
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={[type.body, { color: colors.text }]}>
              {formatDate(day.date)}
            </Text>
            <Text style={[type.caption, { color: colors.textMuted }]}>
              {day.tasks.filter((task) => task.done).length}/{day.tasks.length} tasks complete
            </Text>
          </View>
          {day.done ? (
            <Chip label="Done" tone="success" />
          ) : null}
          <Ionicons
            color={colors.accent}
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={20}
          />
        </Pressable>
        {expanded && day.tasks.length ? (
          <View style={{ gap: spacing.sm }}>
            {day.tasks.map((task) => (
              <TaskRow
                key={task.id}
                disabled={isTaskUpdating(task)}
                onOpenQuiz={
                  task.type === 'quiz' ? () => onOpenQuiz(task) : undefined
                }
                onToggle={() => onToggleTask(task)}
                task={task}
              />
            ))}
          </View>
        ) : expanded ? (
          <Text style={[type.caption, { color: colors.textMuted }]}>
            No tasks scheduled.
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function TaskRow({
  task,
  disabled,
  onToggle,
  onOpenQuiz,
}: {
  task: RevisionPlanTask;
  disabled: boolean;
  onToggle: () => void;
  onOpenQuiz?: () => void;
}) {
  const { colors, radius, spacing, type } = useTheme();
  const typeColor = taskTypeColor(task.type, colors);
  const content = (
    <View style={[styles.taskContent, { gap: spacing.sm }]}>
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Text
          style={[
            type.body,
            { color: task.done ? colors.textMuted : colors.text },
          ]}
        >
          {task.topic}
        </Text>
        <Text style={[type.caption, { color: colors.textMuted }]}>
          {task.minutes} min
        </Text>
      </View>
      <TaskTypeChip color={typeColor} label={task.type} />
    </View>
  );

  return (
    <View style={[styles.taskRow, { gap: spacing.sm }]}>
      <Pressable
        accessibilityLabel={
          task.done
            ? `Mark ${task.topic} incomplete`
            : `Mark ${task.topic} complete`
        }
        accessibilityRole="checkbox"
        accessibilityState={{ checked: task.done, disabled }}
        disabled={disabled}
        onPress={onToggle}
        style={[
          styles.checkbox,
          {
            borderColor: task.done ? colors.success : colors.border,
            borderRadius: radius.button / 3,
            opacity: disabled ? 0.6 : 1,
          },
        ]}
      >
        {task.done ? (
          <Ionicons color={colors.success} name="checkmark" size={18} />
        ) : null}
      </Pressable>
      {onOpenQuiz ? (
        <Pressable
          accessibilityLabel={`Open quiz for ${task.topic}`}
          accessibilityRole="button"
          disabled={disabled}
          onPress={onOpenQuiz}
          style={[
            styles.taskMain,
            {
              borderBottomColor: colors.border,
              opacity: disabled ? 0.6 : 1,
            },
          ]}
        >
          {content}
        </Pressable>
      ) : (
        <View style={[styles.taskMain, { borderBottomColor: colors.border }]}>
          {content}
        </View>
      )}
    </View>
  );
}

function TaskTypeChip({ color, label }: { color: string; label: string }) {
  const { radius, spacing, type } = useTheme();
  return (
    <View
      style={[
        styles.typeChip,
        {
          borderColor: color,
          borderRadius: radius.chip,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
        },
      ]}
    >
      <Text style={[type.caption, { color }]}>{label}</Text>
    </View>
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
        <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>
          {message}
        </Text>
        <Button onPress={onRetry} title="Try again" variant="secondary" />
      </View>
    </Card>
  );
}

function taskTypeColor(
  taskType: RevisionPlanTask['type'],
  colors: ReturnType<typeof useTheme>['colors'],
): string {
  if (taskType === 'review') {
    return colors.warning;
  }
  if (taskType === 'quiz') {
    return colors.success;
  }
  return colors.accent;
}

function isFutureIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }
  return value > localDateString(new Date());
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function daysUntilExam(examDate: string, today: string): number {
  const examTime = Date.parse(`${examDate}T00:00:00Z`);
  const todayTime = Date.parse(`${today}T00:00:00Z`);
  return Math.max(0, Math.ceil((examTime - todayTime) / 86_400_000));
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
  stats: {
    flexDirection: 'row',
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  todayCard: {
    borderWidth: 2,
  },
  todayHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  planHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  formActions: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  dayCard: {
    borderWidth: 1,
  },
  dayHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  taskRow: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 48,
  },
  checkbox: {
    alignItems: 'center',
    borderWidth: 2,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  taskMain: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  taskContent: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  typeChip: {
    alignItems: 'center',
    borderWidth: 1,
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    minHeight: 48,
  },
});
