import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { captureRef, type ViewShotRef } from 'react-native-view-shot';

import {
  Button,
  Card,
  Chip,
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../../components/ui';
import { InfographicCard } from '../../components/tools/InfographicCard';
import { ToolStatusChip } from '../../components/tools/ToolStatusChip';
import { apiFetch } from '../../lib/api';
import { downloadSignedFile, saveCapturedPng } from '../../lib/tool-download';
import {
  toolErrorMessage,
  type InfographicSpec,
  type StudyToolAsset,
  type ToolCitation,
} from '../../lib/tools-types';
import { useStudyAsset } from '../../lib/use-study-asset';
import { useTheme } from '../../theme/ThemeProvider';

type ViewMode = 'card' | 'ai';

export default function InfographicViewScreen() {
  const { asset_id: assetIdParam } = useLocalSearchParams<{
    asset_id?: string;
  }>();
  const assetId = Array.isArray(assetIdParam) ? assetIdParam[0] : assetIdParam;
  const router = useRouter();
  const { asset, loading, error, refresh } = useStudyAsset(assetId);
  const { colors, spacing, type } = useTheme();
  const [viewMode, setViewMode] = useState<ViewMode>('card');
  const [exporting, setExporting] = useState(false);
  const [downloadingImage, setDownloadingImage] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [aiAssetId, setAiAssetId] = useState<string | undefined>();
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const cardRef = useRef<ViewShotRef>(null);
  const spec = readInfographicSpec(asset?.content);
  const citations = readCitations(asset?.citations);
  const { asset: aiAsset } = useStudyAsset(aiAssetId);

  async function saveCard() {
    if (!cardRef.current || exporting) {
      return;
    }
    setExporting(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const uri = await captureRef(cardRef, {
        format: 'png',
        quality: 1,
        result: Platform.OS === 'web' ? 'data-uri' : 'tmpfile',
      });
      await saveCapturedPng(
        uri,
        `${safeFileName(spec?.title ?? 'infographic')}.png`,
      );
      setActionMessage(
        Platform.OS === 'web'
          ? 'PNG download started.'
          : 'PNG is ready to save or share.',
      );
    } catch (captureError) {
      setActionError(
        toolErrorMessage(captureError, 'Unable to export this infographic.'),
      );
    } finally {
      setExporting(false);
    }
  }

  async function generateAiImage() {
    if (!asset || !asset.ai_image_enabled || generatingImage) {
      return;
    }
    setGeneratingImage(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const image = await apiFetch<StudyToolAsset>('/tools/infographic-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asset_id: asset.id }),
      });
      setAiAssetId(image.id);
      setViewMode('ai');
    } catch (imageError) {
      setActionError(
        toolErrorMessage(
          imageError,
          'Unable to generate an AI image version.',
        ),
      );
    } finally {
      setGeneratingImage(false);
    }
  }

  async function saveAiImage() {
    if (!asset?.signed_url || downloadingImage) {
      return;
    }
    setDownloadingImage(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await downloadSignedFile(
        asset.signed_url,
        `${safeFileName(asset.title || 'ai-infographic')}.png`,
        'image/png',
      );
      setActionMessage(
        Platform.OS === 'web'
          ? 'Image download started.'
          : 'Image is ready to save or share.',
      );
    } catch (downloadError) {
      setActionError(
        toolErrorMessage(downloadError, 'Unable to download this image.'),
      );
    } finally {
      setDownloadingImage(false);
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
            subtitle="A designed card with facts and citations from your notes."
            title={asset?.title || 'Infographic'}
          >
            {asset ? <ToolStatusChip status={asset.status} /> : null}
          </GradientHeader>
          <View style={[styles.content, { gap: spacing.lg }]}>
            {loading ? (
              <>
                <Skeleton height={440} />
                <Skeleton height={60} />
              </>
            ) : error ? (
              <ToolError
                message={error}
                onRetry={() => void refresh()}
                onUpload={() => openUpload(router, asset?.subject_id)}
              />
            ) : asset?.status === 'failed' ? (
              <ToolError
                message={
                  asset.error_message
                    ? toolErrorMessage(
                        new Error(asset.error_message),
                        'Infographic generation failed.',
                      )
                    : 'Infographic generation failed. Please try again.'
                }
                onRetry={() => router.back()}
                onUpload={() => openUpload(router, asset.subject_id)}
              />
            ) : asset?.status === 'queued' || asset?.status === 'processing' ? (
              <Card style={styles.jobCard}>
                <Ionicons color={colors.accent} name="hourglass-outline" size={30} />
                <Text style={[type.heading, { color: colors.text }]}>
                  {asset.status === 'queued'
                    ? 'Your infographic is in the queue'
                    : 'Designing your study card'}
                </Text>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  This page will update as soon as the validated facts are ready.
                </Text>
              </Card>
            ) : asset?.kind === 'infographic_image' &&
              asset.status === 'ready' &&
              asset.signed_url ? (
              <>
                <View style={styles.aiImageWrap}>
                  <Image
                    contentFit="contain"
                    source={{ uri: asset.signed_url }}
                    style={[
                      styles.aiImage,
                      { backgroundColor: colors.surface },
                    ]}
                  />
                  <Card style={styles.warningCard}>
                    <Ionicons
                      color={colors.warning}
                      name="warning-outline"
                      size={20}
                    />
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      AI-drawn text can contain mistakes. Check against the designed card.
                    </Text>
                  </Card>
                </View>
                <Button
                  loading={downloadingImage}
                  onPress={() => void saveAiImage()}
                  title={Platform.OS === 'web' ? 'Download image' : 'Save / share image'}
                  variant="secondary"
                />
                {actionError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[type.caption, { color: colors.danger }]}
                  >
                    {actionError}
                  </Text>
                ) : null}
              </>
            ) : asset?.status === 'ready' && spec ? (
              <>
                {asset.ai_image_enabled ? (
                  <View style={styles.viewTabs}>
                    <Chip
                      label="Designed card"
                      onPress={() => setViewMode('card')}
                      variant={viewMode === 'card' ? 'selected' : 'default'}
                    />
                    {aiAsset ? (
                      <Chip
                        label="AI image"
                        onPress={() => setViewMode('ai')}
                        variant={viewMode === 'ai' ? 'selected' : 'default'}
                      />
                    ) : null}
                  </View>
                ) : null}
                {viewMode === 'card' || !asset.ai_image_enabled ? (
                  <InfographicCard
                    captureRef={cardRef}
                    citations={citations}
                    spec={spec}
                  />
                ) : aiAsset?.status === 'ready' && aiAsset.signed_url ? (
                  <View style={styles.aiImageWrap}>
                    <Image
                      contentFit="contain"
                      source={{ uri: aiAsset.signed_url }}
                      style={[
                        styles.aiImage,
                        { backgroundColor: colors.surface },
                      ]}
                    />
                    <Card style={styles.warningCard}>
                      <Ionicons
                        color={colors.warning}
                        name="warning-outline"
                        size={20}
                      />
                      <Text style={[type.caption, { color: colors.textMuted }]}>
                        AI-drawn text can contain mistakes. Check against the designed card.
                      </Text>
                    </Card>
                  </View>
                ) : aiAsset &&
                  (aiAsset.status === 'queued' ||
                    aiAsset.status === 'processing') ? (
                  <Card style={styles.jobCard}>
                    <Ionicons
                      color={colors.accent}
                      name="hourglass-outline"
                      size={28}
                    />
                    <Text style={[type.body, { color: colors.text }]}>
                      Generating the optional AI image…
                    </Text>
                  </Card>
                ) : (
                  <Card style={styles.jobCard}>
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      {aiAsset?.status === 'failed'
                        ? aiAsset.error_message || 'AI image generation failed.'
                        : 'No AI image is available yet.'}
                    </Text>
                  </Card>
                )}

                <View style={styles.actions}>
                  <Button
                    loading={exporting}
                    onPress={() => void saveCard()}
                    title={
                      Platform.OS === 'web'
                        ? 'Save PNG'
                        : 'Save / share PNG'
                    }
                    variant="secondary"
                    style={styles.actionButton}
                  />
                  {asset.ai_image_enabled && !aiAsset ? (
                    <Button
                      loading={generatingImage}
                      onPress={() => void generateAiImage()}
                      title="Generate AI image version"
                      style={styles.actionButton}
                    />
                  ) : null}
                </View>
                {actionMessage ? (
                  <Text style={[type.caption, { color: colors.success }]}>
                    {actionMessage}
                  </Text>
                ) : null}
                {actionError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[type.caption, { color: colors.danger }]}
                  >
                    {actionError}
                  </Text>
                ) : null}
                <Card style={{ gap: spacing.sm }}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Sources
                  </Text>
                  {citations.length ? (
                    citations.map((citation, index) => (
                      <Text
                        key={`${citation.chunk_id}-${index}`}
                        style={[type.caption, { color: colors.textMuted }]}
                      >
                        {citation.file_name}
                        {citation.page === null ? '' : ` · p.${citation.page}`}
                        {citation.topic ? ` · ${citation.topic}` : ''}
                      </Text>
                    ))
                  ) : (
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      Source citations are not available.
                    </Text>
                  )}
                </Card>
              </>
            ) : (
              <ToolError
                message="The infographic data could not be read. Refresh the asset or return to Tools."
                onRetry={() => void refresh()}
                onUpload={() => openUpload(router, asset?.subject_id)}
              />
            )}
          </View>
        </View>
      </ScrollView>
      {asset?.subject_id ? (
        <SubjectTabBar activeTab="Tools" subjectId={asset.subject_id} />
      ) : null}
    </SafeAreaView>
  );
}

function ToolError({
  message,
  onRetry,
  onUpload,
}: {
  message: string;
  onRetry: () => void;
  onUpload: () => void;
}) {
  const { colors, spacing, type } = useTheme();
  return (
    <Card style={{ gap: spacing.sm }}>
      <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>
        {message}
      </Text>
      <View style={styles.actions}>
        <Button
          onPress={onRetry}
          title="Back / retry"
          variant="secondary"
          style={styles.actionButton}
        />
        <Button
          onPress={onUpload}
          title="Upload notes"
          style={styles.actionButton}
        />
      </View>
    </Card>
  );
}

function readInfographicSpec(
  value: Record<string, unknown> | null | undefined,
): InfographicSpec | null {
  const templates = ['key_points', 'process', 'compare'] as const;
  const icons = [
    'book',
    'formula',
    'warning',
    'idea',
    'check',
    'link',
    'clock',
    'star',
  ] as const;
  if (
    !value ||
    typeof value.title !== 'string' ||
    typeof value.subtitle !== 'string' ||
    !templates.includes(value.template as (typeof templates)[number]) ||
    !Array.isArray(value.key_points) ||
    !Array.isArray(value.formulas) ||
    !Array.isArray(value.chunk_ids_used)
  ) {
    return null;
  }
  const keyPoints = value.key_points.filter(
    (point): point is InfographicSpec['key_points'][number] =>
      typeof point === 'object' &&
      point !== null &&
      'heading' in point &&
      typeof point.heading === 'string' &&
      'text' in point &&
      typeof point.text === 'string' &&
      'icon' in point &&
      typeof point.icon === 'string' &&
      icons.includes(point.icon as (typeof icons)[number]),
  );
  const formulas = value.formulas.filter(
    (formula): formula is string => typeof formula === 'string',
  );
  const chunkIdsUsed = value.chunk_ids_used.filter(
    (chunkId): chunkId is string => typeof chunkId === 'string',
  );
  const template = value.template as InfographicSpec['template'];
  const rawSteps = Array.isArray(value.steps) ? value.steps : undefined;
  const steps = rawSteps?.filter(
    (step): step is NonNullable<InfographicSpec['steps']>[number] =>
      typeof step === 'object' &&
      step !== null &&
      'n' in step &&
      typeof step.n === 'number' &&
      'text' in step &&
      typeof step.text === 'string',
  );
  const rawCompare = value.compare;
  const compare =
    typeof rawCompare === 'object' &&
    rawCompare !== null &&
    'left' in rawCompare &&
    typeof rawCompare.left === 'string' &&
    'right' in rawCompare &&
    typeof rawCompare.right === 'string' &&
    'rows' in rawCompare &&
    Array.isArray(rawCompare.rows)
      ? {
          left: rawCompare.left,
          right: rawCompare.right,
          rows: rawCompare.rows.filter(
            (row): row is NonNullable<InfographicSpec['compare']>['rows'][number] =>
              typeof row === 'object' &&
              row !== null &&
              'label' in row &&
              typeof row.label === 'string' &&
              'left' in row &&
              typeof row.left === 'string' &&
              'right' in row &&
              typeof row.right === 'string',
          ),
        }
      : undefined;
  if (
    keyPoints.length < 4 ||
    formulas.length !== value.formulas.length ||
    chunkIdsUsed.length === 0 ||
    (template === 'process' &&
      (!steps || steps.length < 3 || steps.length > 6)) ||
    (template === 'compare' && !compare) ||
    (template === 'key_points' && (steps?.length || compare))
  ) {
    return null;
  }
  const examTip =
    typeof value.exam_tip === 'string' ? value.exam_tip : undefined;
  return {
    title: value.title,
    subtitle: value.subtitle,
    template,
    key_points: keyPoints,
    formulas,
    steps: template === 'process' ? steps : undefined,
    compare: template === 'compare' ? compare : undefined,
    exam_tip: examTip,
    chunk_ids_used: chunkIdsUsed,
  };
}

function readCitations(value: ToolCitation[] | undefined): ToolCitation[] {
  return Array.isArray(value)
    ? value.filter(
        (citation) =>
          typeof citation.file_name === 'string' &&
          (typeof citation.page === 'number' || citation.page === null),
      )
    : [];
}

function openUpload(
  router: ReturnType<typeof useRouter>,
  subjectId: string | undefined,
): void {
  if (subjectId) {
    router.push({ pathname: '/upload', params: { subject_id: subjectId } });
  } else {
    router.push('/subjects');
  }
}

function safeFileName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'infographic';
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingBottom: 20,
  },
  page: {
    maxWidth: 720,
    width: '100%',
  },
  content: {
    padding: 16,
  },
  jobCard: {
    alignItems: 'flex-start',
    gap: 12,
  },
  viewTabs: {
    flexDirection: 'row',
    gap: 8,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    flex: 1,
    minWidth: 150,
  },
  aiImageWrap: {
    gap: 12,
    width: '100%',
  },
  aiImage: {
    aspectRatio: 3 / 4,
    borderRadius: 20,
    width: '100%',
  },
  warningCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
});
