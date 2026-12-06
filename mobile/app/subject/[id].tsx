import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  FlatList,
  Modal,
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
  Skeleton,
  SubjectTabBar,
} from '../../components/ui';
import { Col, Row } from '../../components/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { ApiError, apiFetch } from '../../lib/api';
import type { Source, Subject } from '../../lib/study-types';
import { useTheme } from '../../theme/ThemeProvider';

const quickActions = [
  { label: 'Upload Notes', icon: 'cloud-upload-outline' },
  { label: 'Ask Notes', icon: 'chatbubble-ellipses-outline' },
  { label: 'Take Quiz', icon: 'help-circle-outline' },
  { label: 'Revision Plan', icon: 'calendar-outline' },
  { label: 'Progress', icon: 'stats-chart-outline' },
] as const;

type QuickAction = (typeof quickActions)[number]['label'];

export default function SubjectHubScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const subjectId = Array.isArray(id) ? id[0] : id;
  const router = useRouter();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const { isDesktop } = useBreakpoint();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [sourcePollError, setSourcePollError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [sourceToDelete, setSourceToDelete] = useState<Source | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!subjectId) {
        setLoadError('Subject not found.');
        setLoading(false);
        return () => {
          active = false;
        };
      }

      setLoading(true);
      setLoadError(null);

      void Promise.all([
        apiFetch<Subject>(`/subjects/${encodeURIComponent(subjectId)}`),
        apiFetch<Source[]>(
          `/sources?subject_id=${encodeURIComponent(subjectId)}`,
        ),
      ])
        .then(([subjectData, sourceData]) => {
          if (active) {
            setSubject(subjectData);
            setSources(sourceData);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setLoadError(errorMessage(error, 'Unable to load this subject.'));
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
    }, [reloadKey, subjectId]),
  );

  const pendingSourceIds = sources
    .filter((source) => isPending(source.status))
    .map((source) => source.id)
    .sort()
    .join(',');

  useEffect(() => {
    if (!subjectId || !pendingSourceIds) {
      return;
    }

    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const sourceIds = pendingSourceIds.split(',');

    async function pollStatuses() {
      const results = await Promise.allSettled(
        sourceIds.map((sourceId) =>
          apiFetch<Source>(`/sources/${encodeURIComponent(sourceId)}/status`),
        ),
      );
      if (!active) {
        return;
      }

      const updatedSources = new Map<string, Source>();
      const missingSourceIds = new Set<string>();
      let hasPollError = false;
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          updatedSources.set(sourceIds[index], result.value);
        } else if (
          result.reason instanceof ApiError &&
          result.reason.status === 404
        ) {
          missingSourceIds.add(sourceIds[index]);
        } else {
          hasPollError = true;
        }
      });

      setSources((current) =>
        current
          .filter((source) => !missingSourceIds.has(source.id))
          .map((source) => updatedSources.get(source.id) ?? source),
      );
      setSourcePollError(
        hasPollError
          ? 'Unable to refresh some source statuses. Retrying automatically.'
          : null,
      );
      timer = setTimeout(() => {
        void pollStatuses();
      }, 3000);
    }

    timer = setTimeout(() => {
      void pollStatuses();
    }, 3000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pendingSourceIds, subjectId]);

  async function handleQuickAction(action: QuickAction) {
    setActionNotice(null);

    if (action === 'Upload Notes' && subjectId) {
      router.push({
        pathname: '/upload',
        params: { subject_id: subjectId },
      });
      return;
    }
    if (action === 'Ask Notes' && subjectId) {
      router.push({
        pathname: '/chat',
        params: { subject_id: subjectId },
      });
      return;
    }
    if (action === 'Take Quiz' && subjectId) {
      router.push({
        pathname: '/quiz',
        params: { subject_id: subjectId },
      });
      return;
    }
    if (action === 'Progress' && subjectId) {
      router.push({
        pathname: '/progress',
        params: { subject_id: subjectId },
      });
      return;
    }
    if (action === 'Revision Plan' && subjectId) {
      router.push({
        pathname: '/plan',
        params: { subject_id: subjectId },
      });
      return;
    }
    setActionNotice(`${action} will be available soon.`);
  }

  async function confirmDeleteSource() {
    if (!sourceToDelete) {
      return;
    }

    setDeleteError(null);
    setDeleting(true);
    try {
      await apiFetch<void>(`/sources/${encodeURIComponent(sourceToDelete.id)}`, {
        method: 'DELETE',
      });
      setSources((current) =>
        current.filter((source) => source.id !== sourceToDelete.id),
      );
      setSourceToDelete(null);
    } catch (error) {
      setDeleteError(errorMessage(error, 'Unable to delete this source.'));
    } finally {
      setDeleting(false);
    }
  }

  const onUploadNotes = () => {
    void handleQuickAction('Upload Notes');
  };

  const sourceList = (
    <FlatList
        contentContainerStyle={styles.listContent}
        data={loading || loadError ? [] : sources}
        keyExtractor={(source) => source.id}
        style={styles.list}
        ListEmptyComponent={
          loading || loadError ? undefined : (
            <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
              <EmptyState
                actionLabel="Upload notes"
                icon="documents-outline"
                message="Upload your first notes to ask questions and build study tools."
                onAction={onUploadNotes}
                title="No notes yet"
              />
            </View>
          )
        }
        ListHeaderComponent={
          <View style={styles.page}>
            <GradientHeader
              right={
                <Pressable
                  accessibilityLabel="Back to subjects"
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => router.back()}
                  style={styles.iconButton}
                >
                  <Ionicons
                    color={gradient.text}
                    name="arrow-back"
                    size={22}
                  />
                </Pressable>
              }
              subtitle="Your notes and study tools."
              title={subject?.name ?? 'Subject hub'}
            >
              <Chip
                label={`${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`}
                variant="selected"
              />
            </GradientHeader>

            <View style={[styles.content, { gap: spacing.lg, padding: spacing.md }]}>
              {loadError ? (
                <ErrorCard
                  message={loadError}
                  onRetry={() => setReloadKey((key) => key + 1)}
                />
              ) : null}

              <View style={[styles.section, { gap: spacing.sm }]}>
                <Text style={[type.heading, { color: colors.text }]}>
                  Quick actions
                </Text>
                <View style={[styles.actionGrid, { gap: spacing.sm }]}>
                  {quickActions.map((action) => (
                    <Pressable
                      accessibilityRole="button"
                      key={action.label}
                      onPress={() => void handleQuickAction(action.label)}
                      style={styles.actionItem}
                    >
                      <Card style={styles.actionCard}>
                        <Ionicons
                          color={colors.accent}
                          name={action.icon}
                          size={24}
                        />
                        <Text
                          style={[
                            type.caption,
                            styles.actionLabel,
                            { color: colors.text },
                          ]}
                        >
                          {action.label}
                        </Text>
                      </Card>
                    </Pressable>
                  ))}
                </View>
              </View>

              {actionNotice ? (
                <Card>
                  <Text
                    accessibilityRole="status"
                    style={[type.body, { color: colors.textMuted }]}
                  >
                    {actionNotice}
                  </Text>
                </Card>
              ) : null}

              <View style={[styles.section, { gap: spacing.sm }]}>
                <View style={styles.sourcesHeader}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Your notes
                  </Text>
                  {subject?.exam_date ? (
                    <Chip label={`Exam ${formatDate(subject.exam_date)}`} />
                  ) : null}
                </View>
                {sourcePollError ? (
                  <Text
                    accessibilityRole="status"
                    style={[type.caption, { color: colors.warning }]}
                  >
                    {sourcePollError}
                  </Text>
                ) : null}
                {loading ? (
                  <View style={{ gap: spacing.sm }}>
                    <Skeleton height={76} />
                    <Skeleton height={76} />
                  </View>
                ) : null}
              </View>
            </View>
          </View>
        }
        renderItem={({ item: source }) => (
          <View style={[styles.page, { paddingHorizontal: spacing.md }]}>
            <Card style={{ marginBottom: spacing.sm }}>
              <View style={[styles.sourceRow, { gap: spacing.sm }]}>
                <View style={styles.sourceDetails}>
                  <Text
                    numberOfLines={1}
                    style={[type.body, { color: colors.text }]}
                  >
                    {source.file_name}
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    {source.file_type.toUpperCase()}
                    {source.page_count ? ` · ${source.page_count} pages` : ''}
                  </Text>
                  {source.status === 'failed' && source.error_message ? (
                    <Text style={[type.caption, { color: colors.danger }]}>
                      {source.error_message}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.sourceActions}>
                  <StatusBadge status={source.status} />
                  <Pressable
                    accessibilityLabel={`Delete ${source.file_name}`}
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => {
                      setDeleteError(null);
                      setSourceToDelete(source);
                    }}
                    style={styles.deleteIcon}
                  >
                    <Ionicons
                      color={colors.danger}
                      name="trash-outline"
                      size={20}
                    />
                  </Pressable>
                </View>
              </View>
            </Card>
          </View>
        )}
      />
  );

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      {isDesktop ? (
        <Row gap="lg" style={styles.desktopSourceLayout}>
          <Col lg={8} style={styles.sourceListColumn} xl={8}>
            {sourceList}
          </Col>
          <Col lg={4} sm={12} xl={4}>
            <Card>
              <View style={{ gap: spacing.md }}>
                <Ionicons color={colors.accent} name="cloud-upload-outline" size={28} />
                <Text style={[type.heading, { color: colors.text }]}>
                  Add more notes
                </Text>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  Upload files or paste notes to keep this subject up to date.
                </Text>
                <Button onPress={onUploadNotes} title="Upload notes" />
              </View>
            </Card>
          </Col>
        </Row>
      ) : (
        sourceList
      )}
      <SubjectTabBar activeTab="Notes" subjectId={subjectId} />

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) {
            setSourceToDelete(null);
            setDeleteError(null);
          }
        }}
        transparent
        visible={sourceToDelete !== null}
      >
        <View style={styles.modalRoot}>
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.bg, opacity: 0.88 },
            ]}
          />
          <Card style={styles.confirmCard}>
            <View style={[styles.confirmContent, { gap: spacing.md }]}>
              <Text style={[type.heading, { color: colors.text }]}>
                Delete this source?
              </Text>
              <Text style={[type.body, { color: colors.textMuted }]}>
                {sourceToDelete?.file_name} and its study chunks will be
                permanently removed.
              </Text>
              {deleteError ? (
                <Text
                  accessibilityRole="alert"
                  style={[type.caption, { color: colors.danger }]}
                >
                  {deleteError}
                </Text>
              ) : null}
              <View style={[styles.confirmActions, { gap: spacing.sm }]}>
                <Button
                  disabled={deleting}
                  onPress={() => {
                    setSourceToDelete(null);
                    setDeleteError(null);
                  }}
                  title="Cancel"
                  variant="ghost"
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={deleting}
                  onPress={() => void confirmDeleteSource()}
                  style={[
                    styles.confirmDeleteButton,
                    {
                      backgroundColor: colors.danger,
                      borderRadius: radius.button,
                      opacity: deleting ? 0.6 : 1,
                      paddingHorizontal: spacing.md,
                    },
                  ]}
                >
                  {deleting ? (
                    <Text style={[type.body, { color: colors.bg }]}>
                      Deleting...
                    </Text>
                  ) : (
                    <Text style={[type.body, { color: colors.bg }]}>
                      Delete
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          </Card>
        </View>
      </Modal>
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

function StatusBadge({ status }: { status: Source['status'] }) {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.statusBadge, { gap: spacing.xs }]}>
      {status === 'processing' ? (
        <ActivityIndicator color={colors.warning} size="small" />
      ) : null}
      <Chip
        label={status}
        tone={
          status === 'ready'
            ? 'success'
            : status === 'failed'
              ? 'danger'
              : 'warning'
        }
      />
    </View>
  );
}

function isPending(status: Source['status']): boolean {
  return status === 'uploaded' || status === 'processing';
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
    flex: 1,
    minWidth: 0,
    width: '100%',
  },
  page: {
    maxWidth: '100%',
    width: '100%',
  },
  desktopSourceLayout: {
    flex: 1,
    minWidth: 0,
  },
  sourceListColumn: {
    minWidth: 0,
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
  section: {
    width: '100%',
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  actionItem: {
    flexBasis: '31%',
    flexGrow: 1,
    minWidth: 136,
  },
  actionCard: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 88,
    padding: 12,
  },
  actionLabel: {
    textAlign: 'center',
  },
  sourcesHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sourceRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sourceDetails: {
    flex: 1,
    gap: 4,
  },
  sourceActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  statusBadge: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  deleteIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  modalRoot: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    alignSelf: 'center',
    maxWidth: 480,
    width: '100%',
  },
  confirmContent: {
    width: '100%',
  },
  confirmActions: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  confirmDeleteButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
});
