import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import {
  Button,
  Card,
  Chip,
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../components/ui';
import { Col, Row } from '../components/layout';
import { apiFetch } from '../lib/api';
import type { Source, Subject, TopicProgress } from '../lib/study-types';
import {
  isToolPending,
  toolErrorMessage,
  type StudyToolAsset,
  type StudyToolKind,
} from '../lib/tools-types';
import { useTheme } from '../theme/ThemeProvider';

type ToolConfig = {
  kind: StudyToolKind;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
};

const toolConfigs: ToolConfig[] = [
  {
    kind: 'audio',
    title: 'Audio overview',
    description: 'Listen to a narrated recap of your notes.',
    icon: 'headset-outline',
  },
  {
    kind: 'mindmap',
    title: 'Mind map',
    description: 'Explore how the main ideas connect.',
    icon: 'git-network-outline',
  },
  {
    kind: 'infographic_card',
    title: 'Infographic',
    description: 'Turn key facts into a crisp study card.',
    icon: 'albums-outline',
  },
];

const audioLanguages = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'gu-IN', label: 'Gujarati' },
  { code: 'kn-IN', label: 'Kannada' },
  { code: 'ml-IN', label: 'Malayalam' },
  { code: 'mr-IN', label: 'Marathi' },
  { code: 'od-IN', label: 'Odia' },
  { code: 'pa-IN', label: 'Punjabi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'te-IN', label: 'Telugu' },
] as const;

const audioLengths = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'long', label: 'Long' },
] as const;

const infographicTemplates = [
  { value: 'auto', label: 'Auto' },
  { value: 'key_points', label: 'Key points' },
  { value: 'process', label: 'Process' },
  { value: 'compare', label: 'Compare' },
] as const;

export default function ToolsScreen() {
  const { subject_id: subjectIdParam } = useLocalSearchParams<{
    subject_id?: string;
  }>();
  const requestedSubjectId = Array.isArray(subjectIdParam)
    ? subjectIdParam[0]
    : subjectIdParam;
  const router = useRouter();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectId, setSubjectId] = useState(requestedSubjectId ?? '');
  const [sources, setSources] = useState<Source[]>([]);
  const [topics, setTopics] = useState<TopicProgress[]>([]);
  const [assets, setAssets] = useState<StudyToolAsset[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [configKind, setConfigKind] = useState<StudyToolKind | null>(null);
  const [scope, setScope] = useState<'subject' | 'topic'>('subject');
  const [topicId, setTopicId] = useState('');
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const [language, setLanguage] = useState<(typeof audioLanguages)[number]['code']>('en-IN');
  const [audioStyle, setAudioStyle] = useState<'narrator' | 'friends'>('narrator');
  const [audioLength, setAudioLength] = useState<'short' | 'medium' | 'long'>('short');
  const [infographicTemplate, setInfographicTemplate] =
    useState<(typeof infographicTemplates)[number]['value']>('auto');
  const [creating, setCreating] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<StudyToolAsset | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedSubject = useMemo(
    () => subjects.find((subject) => subject.id === subjectId) ?? null,
    [subjectId, subjects],
  );
  const readySources = useMemo(
    () => sources.filter((source) => source.status === 'ready'),
    [sources],
  );
  const selectedConfig = toolConfigs.find(
    (tool) => tool.kind === configKind,
  );
  const hasPendingAssets = assets.some((asset) =>
    isToolPending(asset.status),
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoadingSubjects(true);
      void apiFetch<Subject[]>('/subjects')
        .then((items) => {
          if (!active) {
            return;
          }
          setSubjects(items);
          setSubjectId((current: string) => {
            if (items.some((item) => item.id === requestedSubjectId)) {
              return requestedSubjectId ?? '';
            }
            return items.some((item) => item.id === current)
              ? current
              : (items[0]?.id ?? '');
          });
        })
        .catch((error: unknown) => {
          if (active) {
            setLoadError(
              toolErrorMessage(error, 'Unable to load your subjects.'),
            );
          }
        })
        .finally(() => {
          if (active) {
            setLoadingSubjects(false);
          }
        });
      return () => {
        active = false;
      };
    }, [requestedSubjectId]),
  );

  useEffect(() => {
    if (!subjectId) {
      setSources([]);
      setTopics([]);
      setAssets([]);
      setLoadingData(false);
      return;
    }

    let active = true;
    setLoadingData(true);
    setLoadError(null);
    void Promise.allSettled([
      apiFetch<Source[]>(
        `/sources?subject_id=${encodeURIComponent(subjectId)}`,
      ),
      apiFetch<TopicProgress[]>(
        `/progress/topics?subject_id=${encodeURIComponent(subjectId)}`,
      ),
      apiFetch<StudyToolAsset[]>(
        `/tools/assets?subject_id=${encodeURIComponent(subjectId)}`,
      ),
    ]).then(([sourceResult, topicResult, assetResult]) => {
      if (!active) {
        return;
      }
      const failures: string[] = [];
      if (sourceResult.status === 'fulfilled') {
        const ready = sourceResult.value.filter(
          (source) => source.status === 'ready',
        );
        setSources(sourceResult.value);
        setSourceIds((current) => {
          const readySet = new Set(ready.map((source) => source.id));
          const remaining = current.filter((id) => readySet.has(id));
          return remaining.length ? remaining : ready.map((source) => source.id);
        });
      } else {
        failures.push(
          toolErrorMessage(sourceResult.reason, 'Unable to load sources.'),
        );
      }
      if (topicResult.status === 'fulfilled') {
        setTopics(topicResult.value);
      } else {
        failures.push(
          toolErrorMessage(topicResult.reason, 'Unable to load topics.'),
        );
      }
      if (assetResult.status === 'fulfilled') {
        setAssets(assetResult.value);
      } else {
        failures.push(
          toolErrorMessage(assetResult.reason, 'Unable to load tool history.'),
        );
      }
      setLoadError(failures.length ? failures.join(' ') : null);
      setLoadingData(false);
    });

    return () => {
      active = false;
    };
  }, [reloadKey, subjectId]);

  useEffect(() => {
    if (!hasPendingAssets || !subjectId) {
      return;
    }
    const timer = setInterval(
      () => setReloadKey((current) => current + 1),
      3000,
    );
    return () => clearInterval(timer);
  }, [hasPendingAssets, subjectId]);

  function openConfig(kind: StudyToolKind) {
    setConfigKind(kind);
    setScope('subject');
    setTopicId('');
    setSourceIds(readySources.map((source) => source.id));
    setConfigError(null);
    setNotice(null);
  }

  function toggleSource(id: string) {
    setSourceIds((current) =>
      current.includes(id)
        ? current.filter((sourceId) => sourceId !== id)
        : [...current, id],
    );
  }

  async function createAsset() {
    if (!configKind || !subjectId || creating) {
      return;
    }
    setConfigError(null);
    if (!readySources.length) {
      setConfigError('Upload and process notes before creating a study tool.');
      return;
    }
    if (!sourceIds.length) {
      setConfigError('Choose at least one ready source.');
      return;
    }
    if (scope === 'topic' && !topicId) {
      setConfigError('Choose a topic or switch to the whole subject.');
      return;
    }

    setCreating(true);
    try {
      const body: Record<string, unknown> = {
        subject_id: subjectId,
        source_ids: sourceIds,
      };
      if (scope === 'topic') {
        body.topic_id = topicId;
      }
      let endpoint = '/tools/mindmap';
      if (configKind === 'audio') {
        endpoint = '/tools/audio';
        body.language_code = language;
        body.style = audioStyle;
        body.length = audioLength;
      } else if (configKind === 'infographic_card') {
        endpoint = '/tools/infographic';
        if (infographicTemplate !== 'auto') {
          body.template = infographicTemplate;
        }
      }

      const asset = await apiFetch<StudyToolAsset>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setConfigKind(null);
      setAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
      if (asset.kind === 'audio') {
        router.push({
          pathname: '/tools/audio-player',
          params: { asset_id: asset.id },
        });
      } else if (asset.kind === 'mindmap') {
        router.push({
          pathname: '/tools/mindmap-view',
          params: { asset_id: asset.id },
        });
      } else {
        router.push({
          pathname: '/tools/infographic-view',
          params: { asset_id: asset.id },
        });
      }
    } catch (error) {
      setConfigError(
        toolErrorMessage(error, 'Unable to create this study tool.'),
      );
    } finally {
      setCreating(false);
    }
  }

  async function deleteAsset() {
    if (!assetToDelete || deleting) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch<void>(
        `/tools/assets/${encodeURIComponent(assetToDelete.id)}`,
        { method: 'DELETE' },
      );
      setAssets((current) =>
        current.filter((asset) => asset.id !== assetToDelete.id),
      );
      setAssetToDelete(null);
      setNotice('Study tool deleted.');
    } catch (error) {
      setDeleteError(toolErrorMessage(error, 'Unable to delete this tool.'));
    } finally {
      setDeleting(false);
    }
  }

  function openAsset(asset: StudyToolAsset) {
    if (asset.kind === 'audio') {
      router.push({
        pathname: '/tools/audio-player',
        params: { asset_id: asset.id },
      });
    } else if (asset.kind === 'mindmap') {
      router.push({
        pathname: '/tools/mindmap-view',
        params: { asset_id: asset.id },
      });
    } else if (asset.kind === 'infographic_card') {
      router.push({
        pathname: '/tools/infographic-view',
        params: { asset_id: asset.id },
      });
    } else if (asset.kind === 'infographic_image') {
      router.push({
        pathname: '/tools/infographic-view',
        params: { asset_id: asset.id },
      });
    }
  }

  function uploadNotes() {
    if (subjectId) {
      router.push({
        pathname: '/upload',
        params: { subject_id: subjectId },
      });
    } else {
      router.push('/subjects');
    }
  }

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <FlatList
        contentContainerStyle={styles.listContent}
        data={assets}
        keyExtractor={(asset) => asset.id}
        style={styles.list}
        ListEmptyComponent={
          loadingSubjects || loadingData ? undefined : (
            <Card>
              <Text style={[type.heading, { color: colors.text }]}>
                No study tools yet
              </Text>
              <Text style={[type.body, { color: colors.textMuted }]}>
                Create an audio overview, mind map or infographic from your ready notes.
              </Text>
            </Card>
          )
        }
        ListFooterComponent={
          loadingData ? (
            <View style={styles.skeletonList}>
              <Skeleton height={86} />
              <Skeleton height={86} />
            </View>
          ) : undefined
        }
        ListHeaderComponent={
          <View style={[styles.page, { gap: spacing.lg }]}>
            <GradientHeader
              right={
                selectedSubject ? (
                  <Chip label={selectedSubject.name} variant="selected" />
                ) : undefined
              }
              subtitle="Make your notes easier to hear, see and remember."
              title="Study tools"
            />
            {subjects.length > 1 ? (
              <ScrollView
                contentContainerStyle={styles.chipRow}
                horizontal
                showsHorizontalScrollIndicator={false}
              >
                {subjects.map((subject) => (
                  <Chip
                    key={subject.id}
                    label={subject.name}
                    onPress={() => setSubjectId(subject.id)}
                    variant={subject.id === subjectId ? 'selected' : 'default'}
                  />
                ))}
              </ScrollView>
            ) : null}
            {loadingSubjects ? (
              <Skeleton height={84} />
            ) : subjects.length === 0 ? (
              <Card>
                <Text style={[type.heading, { color: colors.text }]}>
                  Add a subject to get started
                </Text>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  Study tools are created from notes saved in a subject.
                </Text>
                <Button
                  onPress={() => router.push('/subjects')}
                  title="View subjects"
                />
              </Card>
            ) : null}
            {loadError ? (
              <View style={styles.errorBlock}>
                <Text
                  accessibilityRole="alert"
                  style={[type.body, { color: colors.danger }]}
                >
                  {loadError}
                </Text>
                <Button
                  onPress={() => setReloadKey((current) => current + 1)}
                  title="Retry"
                  variant="secondary"
                />
              </View>
            ) : null}
            {notice ? (
              <Text style={[type.caption, { color: colors.success }]}>
                {notice}
              </Text>
            ) : null}
            <Row gap="md" style={styles.toolGrid}>
              {toolConfigs.map((tool) => (
                <Col key={tool.kind} lg={4} md={6} sm={12} xl={4}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !selectedSubject }}
                    disabled={!selectedSubject}
                    onPress={() => openConfig(tool.kind)}
                    style={({ pressed }) => [
                      styles.toolCard,
                      {
                        borderRadius: radius.card,
                        opacity: !selectedSubject ? 0.55 : pressed ? 0.9 : 1,
                      },
                    ]}
                  >
                    <LinearGradient
                      colors={[...gradient.colors]}
                      end={gradient.end}
                      start={gradient.start}
                      style={[
                        styles.toolCardFill,
                        { borderRadius: radius.card, padding: spacing.lg },
                      ]}
                    >
                      <Ionicons
                        color={gradient.text}
                        name={tool.icon}
                        size={28}
                      />
                      <Text style={[type.heading, { color: gradient.text }]}>
                        {tool.title}
                      </Text>
                      <Text style={[type.caption, { color: gradient.text }]}>
                        {tool.description}
                      </Text>
                      <View style={styles.cardAction}>
                        <Text style={[type.caption, { color: gradient.text }]}>
                          Configure
                        </Text>
                        <Ionicons
                          color={gradient.text}
                          name="arrow-forward"
                          size={18}
                        />
                      </View>
                    </LinearGradient>
                  </Pressable>
                </Col>
              ))}
            </Row>
            <Text style={[type.heading, { color: colors.text }]}>
              Recent tools
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.assetRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => openAsset(item)}
              style={styles.assetOpen}
            >
              <Card style={styles.assetCard}>
                <View style={styles.assetInfo}>
                  <Text
                    numberOfLines={1}
                    style={[type.body, { color: colors.text }]}
                  >
                    {item.title || labelForKind(item.kind)}
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    {labelForKind(item.kind)} · {formatDate(item.created_at)}
                  </Text>
                  <StatusChip status={item.status} />
                  {item.status === 'failed' && item.error_message ? (
                    <Text
                      numberOfLines={2}
                      style={[type.caption, { color: colors.danger }]}
                    >
                      {item.error_message}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  color={colors.accent}
                  name="chevron-forward"
                  size={20}
                />
              </Card>
            </Pressable>
            <Pressable
              accessibilityLabel={`Delete ${item.title || labelForKind(item.kind)}`}
              accessibilityRole="button"
              onPress={() => {
                setAssetToDelete(item);
                setDeleteError(null);
              }}
              style={[
                styles.deleteButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Ionicons color={colors.danger} name="trash-outline" size={20} />
            </Pressable>
          </View>
        )}
        showsVerticalScrollIndicator={false}
      />
      {subjectId ? (
        <SubjectTabBar activeTab="Tools" subjectId={subjectId} />
      ) : null}

      <Modal
        animationType="slide"
        onRequestClose={() => {
          if (!creating) {
            setConfigKind(null);
          }
        }}
        transparent
        visible={configKind !== null}
      >
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="Close tool settings"
            onPress={() => {
              if (!creating) {
                setConfigKind(null);
              }
            }}
            style={[
              styles.backdrop,
              { backgroundColor: colors.text, opacity: 0.42 },
            ]}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.bg,
                borderColor: colors.border,
                borderTopLeftRadius: radius.header,
                borderTopRightRadius: radius.header,
              },
            ]}
          >
            <ScrollView
              contentContainerStyle={[styles.sheetContent, { gap: spacing.lg }]}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.sheetTitle}>
                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Text style={[type.title, { color: colors.text }]}>
                    {selectedConfig?.title ?? 'Configure tool'}
                  </Text>
                  <Text style={[type.body, { color: colors.textMuted }]}>
                    Choose the notes to use.
                  </Text>
                </View>
                <Pressable
                  accessibilityLabel="Close"
                  disabled={creating}
                  onPress={() => setConfigKind(null)}
                  style={styles.closeButton}
                >
                  <Ionicons color={colors.textMuted} name="close" size={24} />
                </Pressable>
              </View>

              <View style={{ gap: spacing.sm }}>
                <Text style={[type.heading, { color: colors.text }]}>
                  Scope
                </Text>
                <View style={styles.chipRow}>
                  <Chip
                    label="Whole subject"
                    onPress={() => setScope('subject')}
                    variant={scope === 'subject' ? 'selected' : 'default'}
                  />
                  <Chip
                    label="One topic"
                    onPress={() => setScope('topic')}
                    variant={scope === 'topic' ? 'selected' : 'default'}
                  />
                </View>
                {scope === 'topic' ? (
                  <View style={styles.chipRow}>
                    {topics.length ? (
                      topics.map((topic) => (
                        <Chip
                          key={topic.topic_id}
                          label={topic.topic}
                          onPress={() => setTopicId(topic.topic_id)}
                          variant={
                            topicId === topic.topic_id ? 'selected' : 'default'
                          }
                        />
                      ))
                    ) : (
                      <Text style={[type.caption, { color: colors.textMuted }]}>
                        No topics are available yet. Upload notes and wait for processing.
                      </Text>
                    )}
                  </View>
                ) : null}
              </View>

              <View style={{ gap: spacing.sm }}>
                <View style={styles.sourceTitle}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Ready sources
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>
                    {sourceIds.length} selected
                  </Text>
                </View>
                {readySources.length ? (
                  <View style={[styles.sourceList, { gap: spacing.sm }]}>
                    {readySources.map((source) => (
                      <Chip
                        key={source.id}
                        label={`${sourceIds.includes(source.id) ? '✓ ' : ''}${source.file_name}`}
                        onPress={() => toggleSource(source.id)}
                        variant={
                          sourceIds.includes(source.id) ? 'selected' : 'default'
                        }
                      />
                    ))}
                  </View>
                ) : (
                  <Card>
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      No ready notes are available for this subject.
                    </Text>
                    <Button onPress={uploadNotes} title="Upload notes" />
                  </Card>
                )}
              </View>

              {configKind === 'audio' ? (
                <>
                  <OptionGroup
                    label="Language"
                    options={audioLanguages.map(({ code, label }) => ({
                      value: code,
                      label,
                    }))}
                    selected={language}
                    onSelect={(value) =>
                      setLanguage(value as (typeof audioLanguages)[number]['code'])
                    }
                  />
                  <OptionGroup
                    label="Style"
                    options={[
                      { value: 'narrator', label: 'Narrator' },
                      { value: 'friends', label: 'Friends' },
                    ]}
                    selected={audioStyle}
                    onSelect={(value) =>
                      setAudioStyle(value as 'narrator' | 'friends')
                    }
                  />
                  <OptionGroup
                    label="Length"
                    options={audioLengths.map(({ value, label }) => ({
                      value,
                      label,
                    }))}
                    selected={audioLength}
                    onSelect={(value) =>
                      setAudioLength(value as 'short' | 'medium' | 'long')
                    }
                  />
                </>
              ) : null}

              {configKind === 'infographic_card' ? (
                <OptionGroup
                  label="Template"
                  options={infographicTemplates.map(({ value, label }) => ({
                    value,
                    label,
                  }))}
                  selected={infographicTemplate}
                  onSelect={(value) =>
                    setInfographicTemplate(
                      value as (typeof infographicTemplates)[number]['value'],
                    )
                  }
                />
              ) : null}

              {configError ? (
                <View style={styles.errorBlock}>
                  <Text
                    accessibilityRole="alert"
                    style={[type.body, { color: colors.danger }]}
                  >
                    {configError}
                  </Text>
                  {configError.toLowerCase().includes('notes') ? (
                    <Button onPress={uploadNotes} title="Upload notes" />
                  ) : null}
                </View>
              ) : null}
              <Button
                disabled={
                  loadingData ||
                  !readySources.length ||
                  !sourceIds.length ||
                  (scope === 'topic' && !topicId)
                }
                loading={creating}
                onPress={() => void createAsset()}
                title="Create study tool"
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) {
            setAssetToDelete(null);
          }
        }}
        transparent
        visible={assetToDelete !== null}
      >
        <View style={styles.confirmBackdrop}>
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.text, opacity: 0.42 },
            ]}
          />
          <Card style={styles.confirmCard}>
            <Text style={[type.heading, { color: colors.text }]}>
              Delete this study tool?
            </Text>
            <Text style={[type.body, { color: colors.textMuted }]}>
              This removes it from your history.
            </Text>
            {deleteError ? (
              <Text
                accessibilityRole="alert"
                style={[type.caption, { color: colors.danger }]}
              >
                {deleteError}
              </Text>
            ) : null}
            <View style={styles.actionRow}>
              <Button
                disabled={deleting}
                onPress={() => setAssetToDelete(null)}
                title="Cancel"
                variant="secondary"
                style={styles.actionButton}
              />
              <Button
                loading={deleting}
                onPress={() => void deleteAsset()}
                title="Delete"
                style={styles.actionButton}
              />
            </View>
          </Card>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function OptionGroup({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  const { colors, spacing, type } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[type.heading, { color: colors.text }]}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            onPress={() => onSelect(option.value)}
            variant={selected === option.value ? 'selected' : 'default'}
          />
        ))}
      </View>
    </View>
  );
}

function StatusChip({ status }: { status: StudyToolAsset['status'] }) {
  const tone =
    status === 'ready'
      ? 'success'
      : status === 'failed'
        ? 'danger'
        : status === 'queued'
          ? 'muted'
          : 'warning';
  return (
    <Chip
      label={
        status === 'stale'
          ? 'Notes changed'
          : status === 'queued'
            ? 'Queued'
            : capitalize(status)
      }
      tone={tone}
      style={styles.statusChip}
    />
  );
}

function labelForKind(kind: StudyToolAsset['kind']): string {
  if (kind === 'audio') {
    return 'Audio overview';
  }
  if (kind === 'mindmap') {
    return 'Mind map';
  }
  return kind === 'infographic_image' ? 'AI infographic' : 'Infographic';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Recently created'
    : date.toLocaleDateString();
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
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
    padding: 16,
    width: '100%',
  },
  chipRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toolGrid: {
    width: '100%',
  },
  toolCard: {
    overflow: 'hidden',
  },
  toolCardFill: {
    gap: 8,
    minHeight: 150,
  },
  cardAction: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 'auto',
  },
  assetRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    maxWidth: '100%',
    paddingHorizontal: 16,
    paddingVertical: 5,
    width: '100%',
  },
  assetOpen: {
    flex: 1,
  },
  assetCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  assetInfo: {
    flex: 1,
    gap: 4,
  },
  deleteButton: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  statusChip: {
    alignSelf: 'flex-start',
  },
  skeletonList: {
    gap: 10,
    maxWidth: 720,
    padding: 16,
    width: '100%',
  },
  errorBlock: {
    gap: 8,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderWidth: 1,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  sheetContent: {
    padding: 20,
  },
  sheetTitle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
  },
  closeButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  sourceTitle: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sourceList: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  confirmBackdrop: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  confirmCard: {
    gap: 12,
    maxWidth: 460,
    width: '100%',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    flex: 1,
  },
});
