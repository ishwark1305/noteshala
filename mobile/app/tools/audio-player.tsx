import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useRef, useState } from 'react';
import {
  NativeSyntheticEvent,
  NativeTouchEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Button,
  Card,
  Chip,
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../../components/ui';
import { ToolStatusChip } from '../../components/tools/ToolStatusChip';
import { toolErrorMessage, type AudioContent } from '../../lib/tools-types';
import { useStudyAsset } from '../../lib/use-study-asset';
import { downloadSignedFile } from '../../lib/tool-download';
import { useTheme } from '../../theme/ThemeProvider';

type AudioTab = 'player' | 'script';
const speeds = [1, 1.25, 1.5] as const;

export default function AudioPlayerScreen() {
  const { asset_id: assetIdParam } = useLocalSearchParams<{
    asset_id?: string;
  }>();
  const assetId = Array.isArray(assetIdParam) ? assetIdParam[0] : assetIdParam;
  const router = useRouter();
  const { asset, loading, error, refresh } = useStudyAsset(assetId);
  const { colors, gradient, spacing, type } = useTheme();
  const player = useAudioPlayer(
    asset?.status === 'ready' ? asset.signed_url ?? null : null,
    { updateInterval: 500 },
  );
  const playerStatus = useAudioPlayerStatus(player);
  const [activeTab, setActiveTab] = useState<AudioTab>('player');
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(1);
  const [downloading, setDownloading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const content = readAudioContent(asset?.content);
  const subjectId = asset?.subject_id;
  const duration = Number.isFinite(playerStatus.duration)
    ? playerStatus.duration
    : 0;
  const currentTime = Math.min(playerStatus.currentTime || 0, duration || 0);

  function seekFromTouch(
    event: NativeSyntheticEvent<NativeTouchEvent>,
  ): void {
    if (!duration || !trackWidth) {
      return;
    }
    const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / trackWidth));
    void player.seekTo(ratio * duration);
  }

  async function saveAudio() {
    if (!asset?.signed_url || downloading) {
      return;
    }
    setActionError(null);
    setActionMessage(null);
    setDownloading(true);
    try {
      await downloadSignedFile(
        asset.signed_url,
        `${safeFileName(asset.title || 'audio-overview')}.wav`,
        'audio/wav',
      );
      setActionMessage(
        Platform.OS === 'web'
          ? 'Audio download started.'
          : 'Audio is ready to save or share.',
      );
    } catch (downloadError) {
      setActionError(
        toolErrorMessage(downloadError, 'Unable to download this audio.'),
      );
    } finally {
      setDownloading(false);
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
            subtitle="Listen, follow along and save a copy."
            title={asset?.title || 'Audio overview'}
          >
            {asset ? <ToolStatusChip status={asset.status} /> : null}
          </GradientHeader>
          <View style={[styles.content, { gap: spacing.lg }]}>
            {loading ? (
              <>
                <Skeleton height={170} />
                <Skeleton height={110} />
              </>
            ) : error ? (
              <ToolError
                message={error}
                onRetry={() => void refresh()}
                onUpload={() => openUpload(router, subjectId)}
              />
            ) : asset?.status === 'failed' ? (
              <ToolError
                message={
                  asset.error_message
                    ? toolErrorMessage(
                        new Error(asset.error_message),
                        'Audio generation failed.',
                      )
                    : 'Audio generation failed. Please try again.'
                }
                onRetry={() => router.back()}
                onUpload={() => openUpload(router, subjectId)}
              />
            ) : asset?.status === 'queued' || asset?.status === 'processing' ? (
              <Card style={styles.jobCard}>
                <Ionicons color={colors.accent} name="hourglass-outline" size={30} />
                <Text style={[type.heading, { color: colors.text }]}>
                  {asset.status === 'queued'
                    ? 'Your audio is in the queue'
                    : 'Creating your audio overview'}
                </Text>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  We’re preparing a grounded script and voice recording from your selected notes. This page updates automatically.
                </Text>
              </Card>
            ) : asset?.status === 'ready' ? (
              content ? (
                <>
                  <View style={styles.tabs}>
                    <Chip
                      label="Player"
                      onPress={() => setActiveTab('player')}
                      variant={activeTab === 'player' ? 'selected' : 'default'}
                    />
                    <Chip
                      label="Script"
                      onPress={() => setActiveTab('script')}
                      variant={activeTab === 'script' ? 'selected' : 'default'}
                    />
                  </View>
                  {activeTab === 'player' ? (
                    <Card style={styles.playerCard}>
                      <View
                        style={[
                          styles.artwork,
                          { backgroundColor: colors.chipBg },
                        ]}
                      >
                        <Ionicons color={colors.accent} name="headset" size={44} />
                      </View>
                      <Text style={[type.heading, { color: colors.text }]}>
                        {content.title}
                      </Text>
                      <Text style={[type.caption, { color: colors.textMuted }]}>
                        Audio overview · {content.turns.length} script lines
                      </Text>
                      {asset.signed_url ? (
                        <>
                          <View style={styles.seekBlock}>
                            <Pressable
                              accessibilityLabel="Seek in audio"
                              onLayout={(event) =>
                                setTrackWidth(event.nativeEvent.layout.width)
                              }
                              onMoveShouldSetResponder={() => true}
                              onResponderGrant={seekFromTouch}
                              onResponderMove={seekFromTouch}
                              onResponderRelease={seekFromTouch}
                              onStartShouldSetResponder={() => true}
                              style={[
                                styles.seekTrack,
                                { backgroundColor: colors.track },
                              ]}
                            >
                              <View
                                style={[
                                  styles.seekProgress,
                                  {
                                    backgroundColor: colors.accent,
                                    width: `${duration ? (currentTime / duration) * 100 : 0}%`,
                                  },
                                ]}
                              />
                            </Pressable>
                            <View style={styles.timeRow}>
                              <Text style={[type.caption, { color: colors.textMuted }]}>
                                {formatTime(currentTime)}
                              </Text>
                              <Text style={[type.caption, { color: colors.textMuted }]}>
                                {formatTime(duration)}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.playerControls}>
                            <Pressable
                              accessibilityLabel="Back 15 seconds"
                              disabled={!duration}
                              onPress={() =>
                                void player.seekTo(Math.max(0, currentTime - 15))
                              }
                              style={styles.skipButton}
                            >
                              <Ionicons
                                color={colors.text}
                                name="play-back"
                                size={22}
                              />
                              <Text style={[type.caption, { color: colors.text }]}>
                                15
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityLabel={
                                playerStatus.playing ? 'Pause audio' : 'Play audio'
                              }
                              accessibilityRole="button"
                              disabled={!playerStatus.isLoaded}
                              onPress={() =>
                                playerStatus.playing ? player.pause() : player.play()
                              }
                              style={[
                                styles.playButton,
                                { backgroundColor: colors.accent },
                              ]}
                            >
                              <Ionicons
                                color={gradient.text}
                                name={playerStatus.playing ? 'pause' : 'play'}
                                size={28}
                              />
                            </Pressable>
                            <Pressable
                              accessibilityLabel="Forward 15 seconds"
                              disabled={!duration}
                              onPress={() =>
                                void player.seekTo(
                                  Math.min(duration, currentTime + 15),
                                )
                              }
                              style={styles.skipButton}
                            >
                              <Ionicons
                                color={colors.text}
                                name="play-forward"
                                size={22}
                              />
                              <Text style={[type.caption, { color: colors.text }]}>
                                15
                              </Text>
                            </Pressable>
                          </View>
                          <View style={styles.speedRow}>
                            <Text style={[type.caption, { color: colors.textMuted }]}>
                              Playback speed
                            </Text>
                            {speeds.map((item) => (
                              <Chip
                                key={item}
                                label={`${item}x`}
                                onPress={() => {
                                  setSpeed(item);
                                  player.setPlaybackRate(item);
                                }}
                                variant={speed === item ? 'selected' : 'default'}
                              />
                            ))}
                          </View>
                          {!playerStatus.isLoaded ? (
                            <Text style={[type.caption, { color: colors.textMuted }]}>
                              Loading audio…
                            </Text>
                          ) : null}
                        </>
                      ) : (
                        <Text
                          accessibilityRole="alert"
                          style={[type.body, { color: colors.danger }]}
                        >
                          The audio file is not available. Try refreshing this page.
                        </Text>
                      )}
                      <Button
                        loading={downloading}
                        onPress={() => void saveAudio()}
                        title={Platform.OS === 'web' ? 'Download audio' : 'Save / share audio'}
                        variant="secondary"
                      />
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
                    </Card>
                  ) : (
                    <View style={{ gap: spacing.sm }}>
                      {content.turns.map((turn, index) => (
                        <Card key={`${index}-${turn.speaker}`}>
                          <Text style={[type.caption, { color: colors.accent }]}>
                            {speakerLabel(content.turns, turn.speaker)}
                          </Text>
                          <Text style={[type.body, { color: colors.text }]}>
                            {turn.text}
                          </Text>
                        </Card>
                      ))}
                    </View>
                  )}
                  <Card style={{ gap: spacing.sm }}>
                    <Text style={[type.heading, { color: colors.text }]}>
                      Sources
                    </Text>
                    {content.citations.length ? (
                      content.citations.map((citation, index) => (
                        <View
                          key={`${citation.chunk_id}-${index}`}
                          style={styles.sourceRow}
                        >
                          <Ionicons
                            color={colors.accent}
                            name="document-text-outline"
                            size={18}
                          />
                          <Text style={[type.caption, { color: colors.text }]}>
                            {citation.file_name}
                            {citation.page === null ? '' : ` · p.${citation.page}`}
                          </Text>
                        </View>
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
                  message="The audio script could not be read. Refresh the asset or return to Tools."
                  onRetry={() => void refresh()}
                  onUpload={() => openUpload(router, subjectId)}
                />
              )
            ) : (
              <Card>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  Audio overview not found.
                </Text>
                <Button onPress={() => router.back()} title="Back to tools" />
              </Card>
            )}
          </View>
        </View>
      </ScrollView>
      {subjectId ? (
        <SubjectTabBar activeTab="Tools" subjectId={subjectId} />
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
      <View style={styles.actionRow}>
        <Button onPress={onRetry} title="Back / retry" variant="secondary" style={styles.actionButton} />
        <Button onPress={onUpload} title="Upload notes" style={styles.actionButton} />
      </View>
    </Card>
  );
}

function readAudioContent(value: Record<string, unknown> | null | undefined): AudioContent | null {
  if (
    !value ||
    typeof value.title !== 'string' ||
    !Array.isArray(value.turns) ||
    !Array.isArray(value.citations)
  ) {
    return null;
  }
  const turns = value.turns.filter(
    (turn): turn is AudioContent['turns'][number] =>
      typeof turn === 'object' &&
      turn !== null &&
      'speaker' in turn &&
      (turn.speaker === 'A' || turn.speaker === 'B') &&
      'text' in turn &&
      typeof turn.text === 'string',
  );
  const citations = value.citations.filter(
    (citation): citation is AudioContent['citations'][number] =>
      typeof citation === 'object' &&
      citation !== null &&
      'chunk_id' in citation &&
      typeof citation.chunk_id === 'string' &&
      'file_name' in citation &&
      typeof citation.file_name === 'string' &&
      'source_id' in citation &&
      typeof citation.source_id === 'string' &&
      'page' in citation &&
      (typeof citation.page === 'number' || citation.page === null) &&
      'topic' in citation &&
      (typeof citation.topic === 'string' || citation.topic === null),
  );
  return turns.length
    ? { title: value.title, turns, citations }
    : null;
}

function speakerLabel(turns: AudioContent['turns'], speaker: 'A' | 'B'): string {
  return new Set(turns.map((turn) => turn.speaker)).size > 1
    ? `Speaker ${speaker}`
    : 'Narrator';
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

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function safeFileName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'audio-overview';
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
  tabs: {
    flexDirection: 'row',
    gap: 8,
  },
  playerCard: {
    alignItems: 'center',
    gap: 14,
  },
  artwork: {
    alignItems: 'center',
    aspectRatio: 1,
    borderRadius: 24,
    justifyContent: 'center',
    maxWidth: 180,
    width: '60%',
  },
  seekBlock: {
    alignSelf: 'stretch',
    gap: 6,
  },
  seekTrack: {
    borderRadius: 999,
    height: 12,
    overflow: 'hidden',
    width: '100%',
  },
  seekProgress: {
    borderRadius: 999,
    height: '100%',
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  playerControls: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 28,
    justifyContent: 'center',
  },
  skipButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
    minHeight: 44,
    minWidth: 56,
  },
  playButton: {
    alignItems: 'center',
    borderRadius: 999,
    height: 64,
    justifyContent: 'center',
    width: 64,
  },
  speedRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },
  sourceRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    flex: 1,
    minWidth: 140,
  },
});
