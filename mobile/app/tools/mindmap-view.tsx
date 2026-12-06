import { Ionicons } from '@expo/vector-icons';
import { hierarchy, tree } from 'd3-hierarchy';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, {
  Defs,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import ViewShot, {
  captureRef,
  type ViewShotRef,
} from 'react-native-view-shot';

import {
  Button,
  Card,
  Chip,
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../../components/ui';
import { ToolStatusChip } from '../../components/tools/ToolStatusChip';
import { saveCapturedPng } from '../../lib/tool-download';
import {
  toolErrorMessage,
  type MindMapContent,
  type MindMapNode,
  type ToolCitation,
} from '../../lib/tools-types';
import { useStudyAsset } from '../../lib/use-study-asset';
import { useTheme } from '../../theme/ThemeProvider';

type LayoutNodeData = {
  id: string;
  label: string;
  note: string;
  citations?: ToolCitation[];
  children: LayoutNodeData[];
};

type PositionedNode = {
  data: LayoutNodeData;
  depth: number;
  x: number;
  y: number;
  parent: PositionedNode | null;
};

export default function MindMapViewScreen() {
  const { asset_id: assetIdParam } = useLocalSearchParams<{
    asset_id?: string;
  }>();
  const assetId = Array.isArray(assetIdParam) ? assetIdParam[0] : assetIdParam;
  const router = useRouter();
  const { asset, loading, error, refresh } = useStudyAsset(assetId);
  const { colors, gradient, spacing, type } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const [selectedNode, setSelectedNode] = useState<MindMapNode | null>(null);
  const [showOutline, setShowOutline] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const viewShotRef = useRef<ViewShotRef>(null);
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const content = readMindMapContent(asset?.content);

  const layout = useMemo(() => {
    if (!content) {
      return null;
    }
    const rootData: LayoutNodeData = {
      id: 'root',
      label: content.title,
      note: '',
      children: content.children,
    };
    const root = hierarchy<LayoutNodeData>(
      rootData,
      (node) => node.children,
    );
    tree<LayoutNodeData>().nodeSize([92, 210])(root);
    const hierarchyNodes = root.descendants();
    const minX = Math.min(...hierarchyNodes.map((node) => node.x ?? 0));
    const maxX = Math.max(...hierarchyNodes.map((node) => node.x ?? 0));
    const maxY = Math.max(...hierarchyNodes.map((node) => node.y ?? 0));
    const nodes: PositionedNode[] = hierarchyNodes.map((node) => {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const parentX = node.parent?.x ?? 0;
      const parentY = node.parent?.y ?? 0;
      return {
        data: node.data,
        depth: node.depth,
        x: y + 120,
        y: x - minX + 60,
        parent: node.parent
          ? {
              data: node.parent.data,
              depth: node.parent.depth,
              x: parentY + 120,
              y: parentX - minX + 60,
              parent: null,
            }
          : null,
      };
    });
    return {
      nodes,
      width: maxY + 380,
      height: maxX - minX + 120,
      maxDepth: Math.max(...hierarchyNodes.map((node) => node.depth), 1),
    };
  }, [content]);

  const pan = Gesture.Pan()
    .onBegin(() => {
      startX.value = translateX.value;
      startY.value = translateY.value;
    })
    .onUpdate((event) => {
      translateX.value = startX.value + event.translationX;
      translateY.value = startY.value + event.translationY;
    });
  const pinch = Gesture.Pinch()
    .onBegin(() => {
      startScale.value = scale.value;
    })
    .onUpdate((event) => {
      scale.value = Math.min(1.8, Math.max(0.45, startScale.value * event.scale));
    });
  const gesture = Gesture.Simultaneous(pan, pinch);
  const animatedTransform = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));
  const viewportWidth = Math.min(screenWidth - 32, 688);

  async function exportMindMap() {
    if (!viewShotRef.current || exporting) {
      return;
    }
    setExporting(true);
    setExportMessage(null);
    setExportError(null);
    try {
      const uri = await captureRef(viewShotRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      });
      await saveCapturedPng(uri, `${safeFileName(content?.title ?? 'mind-map')}.png`);
      setExportMessage(
        'PNG is ready to download or save and share.',
      );
    } catch (captureError) {
      setExportError(
        toolErrorMessage(captureError, 'Unable to export this mind map.'),
      );
    } finally {
      setExporting(false);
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
            subtitle="Pinch to zoom, drag to explore, tap any node for details."
            title={asset?.title || 'Mind map'}
          >
            {asset ? <ToolStatusChip status={asset.status} /> : null}
          </GradientHeader>
          <View style={[styles.content, { gap: spacing.lg }]}>
            {loading ? (
              <>
                <Skeleton height={400} />
                <Skeleton height={70} />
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
                        'Mind map generation failed.',
                      )
                    : 'Mind map generation failed. Please try again.'
                }
                onRetry={() => router.back()}
                onUpload={() => openUpload(router, asset.subject_id)}
              />
            ) : asset?.status === 'queued' || asset?.status === 'processing' ? (
              <Card style={styles.jobCard}>
                <Ionicons color={colors.accent} name="hourglass-outline" size={30} />
                <Text style={[type.heading, { color: colors.text }]}>
                  {asset.status === 'queued'
                    ? 'Your mind map is in the queue'
                    : 'Organizing ideas from your notes'}
                </Text>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  This page will update when the map is ready.
                </Text>
              </Card>
            ) : asset?.status === 'ready' && content && layout ? (
              <>
                <View style={styles.toolbar}>
                  <Chip
                    label={showOutline ? 'Map view' : 'Outline'}
                    onPress={() => setShowOutline((current) => !current)}
                  />
                  <Button
                    loading={exporting}
                    onPress={() => void exportMindMap()}
                    title="Export PNG"
                    variant="secondary"
                    style={styles.exportButton}
                  />
                </View>
                {exportMessage ? (
                  <Text style={[type.caption, { color: colors.success }]}>
                    {exportMessage}
                  </Text>
                ) : null}
                {exportError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[type.caption, { color: colors.danger }]}
                  >
                    {exportError}
                  </Text>
                ) : null}
                {showOutline ? (
                  <View style={{ gap: spacing.sm }}>
                    {content.children.map((node) => (
                      <OutlineNode
                        key={node.id}
                        node={node}
                        onSelect={setSelectedNode}
                      />
                    ))}
                  </View>
                ) : (
                  <View
                    style={[
                      styles.mapViewport,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        width: viewportWidth,
                      },
                    ]}
                  >
                    <GestureDetector gesture={gesture}>
                      <Animated.View style={[styles.canvas, animatedTransform]}>
                        <ViewShot
                          ref={viewShotRef}
                          style={[
                            styles.captureCanvas,
                            {
                              backgroundColor: colors.surface,
                              height: layout.height,
                              width: layout.width,
                            },
                          ]}
                        >
                          <Svg
                            height={layout.height}
                            width={layout.width}
                            viewBox={`0 0 ${layout.width} ${layout.height}`}
                          >
                            <Defs>
                              <SvgLinearGradient
                                id="mindMapGradient"
                                x1="0%"
                                x2="100%"
                                y1="0%"
                                y2="100%"
                              >
                                <Stop
                                  offset="0%"
                                  stopColor={gradient.colors[0]}
                                />
                                <Stop
                                  offset="100%"
                                  stopColor={gradient.colors[1]}
                                />
                              </SvgLinearGradient>
                            </Defs>
                            {layout.nodes.map((node) =>
                              node.parent ? (
                                <Path
                                  d={linkPath(node.parent, node)}
                                  fill="none"
                                  key={`link-${node.data.id}`}
                                  stroke={colors.border}
                                  strokeWidth={2}
                                />
                              ) : null,
                            )}
                            {layout.nodes.map((node) => {
                              const nodeWidth =
                                node.depth === 0
                                  ? 210
                                  : Math.min(
                                      180,
                                      Math.max(110, node.data.label.length * 8 + 30),
                                    );
                              const nodeHeight = node.depth === 0 ? 54 : 48;
                              const nodeColor =
                                node.depth === 0
                                  ? 'url(#mindMapGradient)'
                                  : colorAtDepth(
                                      gradient.colors[0],
                                      gradient.colors[1],
                                      node.depth / layout.maxDepth,
                                    );
                              return (
                                <G
                                  key={node.data.id}
                                  onPress={() => {
                                    if (node.depth > 0) {
                                      const selected = findMindMapNode(
                                        content.children,
                                        node.data.id,
                                      );
                                      if (selected) {
                                        setSelectedNode(selected);
                                      }
                                    }
                                  }}
                                >
                                  <Rect
                                    fill={nodeColor}
                                    height={nodeHeight}
                                    rx={nodeHeight / 2}
                                    width={nodeWidth}
                                    x={node.x - nodeWidth / 2}
                                    y={node.y - nodeHeight / 2}
                                  />
                                  <SvgText
                                    fill={gradient.text}
                                    fontFamily={type.body.fontFamily}
                                    fontSize={node.depth === 0 ? 15 : 13}
                                    fontWeight="700"
                                    textAnchor="middle"
                                    x={node.x}
                                    y={node.y + 4}
                                  >
                                    {truncate(node.data.label, node.depth === 0 ? 24 : 22)}
                                  </SvgText>
                                </G>
                              );
                            })}
                          </Svg>
                        </ViewShot>
                      </Animated.View>
                    </GestureDetector>
                    <View style={styles.zoomHint}>
                      <Text style={[type.caption, { color: colors.textMuted }]}>
                        Drag to pan · pinch to zoom
                      </Text>
                    </View>
                  </View>
                )}
              </>
            ) : (
              <ToolError
                message="The mind map could not be read. Refresh the asset or return to Tools."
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

      <Modal
        animationType="slide"
        onRequestClose={() => setSelectedNode(null)}
        transparent
        visible={selectedNode !== null}
      >
        <View style={styles.sheetRoot}>
          <Pressable
            accessibilityLabel="Close node details"
            onPress={() => setSelectedNode(null)}
            style={[styles.backdrop, { backgroundColor: colors.text }]}
          />
          <View
            style={[
              styles.nodeSheet,
              {
                backgroundColor: colors.bg,
                borderColor: colors.border,
              },
            ]}
          >
            <ScrollView contentContainerStyle={{ gap: spacing.md, padding: 20 }}>
              <Text style={[type.title, { color: colors.text }]}>
                {selectedNode?.label}
              </Text>
              <Text style={[type.body, { color: colors.textMuted }]}>
                {selectedNode?.note}
              </Text>
              <Text style={[type.heading, { color: colors.text }]}>
                Citations
              </Text>
              {selectedNode?.citations?.length ? (
                selectedNode.citations.map((citation, index) => (
                  <CitationRow
                    citation={citation}
                    key={`${citation.chunk_id}-${index}`}
                  />
                ))
              ) : (
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  No citations are available for this node.
                </Text>
              )}
              <Button
                onPress={() => {
                  if (asset?.subject_id && selectedNode) {
                    router.push({
                      pathname: '/chat',
                      params: {
                        subject_id: asset.subject_id,
                        question: `Explain "${selectedNode.label}" based only on my notes.`,
                      },
                    });
                    setSelectedNode(null);
                  }
                }}
                title="Ask about this"
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function OutlineNode({
  node,
  onSelect,
  depth = 0,
}: {
  node: MindMapNode;
  onSelect: (node: MindMapNode) => void;
  depth?: number;
}) {
  const { colors, spacing, type } = useTheme();
  return (
    <View style={{ gap: spacing.sm, marginLeft: depth * spacing.lg }}>
      <Pressable accessibilityRole="button" onPress={() => onSelect(node)}>
        <Card style={{ gap: spacing.xs }}>
          <Text style={[type.heading, { color: colors.text }]}>{node.label}</Text>
          <Text style={[type.body, { color: colors.textMuted }]}>{node.note}</Text>
          {node.citations?.map((citation, index) => (
            <CitationRow
              citation={citation}
              key={`${citation.chunk_id}-${index}`}
            />
          ))}
        </Card>
      </Pressable>
      {node.children.map((child) => (
        <OutlineNode
          depth={depth + 1}
          key={child.id}
          node={child}
          onSelect={onSelect}
        />
      ))}
    </View>
  );
}

function CitationRow({ citation }: { citation: ToolCitation }) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.citationRow}>
      <Ionicons color={colors.accent} name="document-text-outline" size={16} />
      <Text style={[type.caption, { color: colors.textMuted }]}>
        {citation.file_name}
        {citation.page === null ? '' : ` · p.${citation.page}`}
        {citation.topic ? ` · ${citation.topic}` : ''}
      </Text>
    </View>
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

function readMindMapContent(
  value: Record<string, unknown> | null | undefined,
): MindMapContent | null {
  if (!value || typeof value.title !== 'string' || !Array.isArray(value.children)) {
    return null;
  }
  const children = value.children.filter(isMindMapNode);
  return children.length ? { title: value.title, children } : null;
}

function isMindMapNode(value: unknown): value is MindMapNode {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !('label' in value) ||
    typeof value.label !== 'string' ||
    !('note' in value) ||
    typeof value.note !== 'string' ||
    !('chunk_ids' in value) ||
    !Array.isArray(value.chunk_ids) ||
    !value.chunk_ids.every((chunkId) => typeof chunkId === 'string') ||
    !('children' in value) ||
    !Array.isArray(value.children)
  ) {
    return false;
  }
  if ('citations' in value && value.citations !== undefined) {
    if (
      !Array.isArray(value.citations) ||
      !value.citations.every(isToolCitation)
    ) {
      return false;
    }
  }
  return value.children.every(isMindMapNode);
}

function isToolCitation(value: unknown): value is ToolCitation {
  return (
    typeof value === 'object' &&
    value !== null &&
    'chunk_id' in value &&
    typeof value.chunk_id === 'string' &&
    'source_id' in value &&
    typeof value.source_id === 'string' &&
    'file_name' in value &&
    typeof value.file_name === 'string' &&
    'page' in value &&
    (typeof value.page === 'number' || value.page === null) &&
    'topic' in value &&
    (typeof value.topic === 'string' || value.topic === null)
  );
}

function findMindMapNode(
  nodes: MindMapNode[],
  id: string,
): MindMapNode | null {
  for (const node of nodes) {
    if (node.id === id) {
      return node;
    }
    const nested = findMindMapNode(node.children, id);
    if (nested) {
      return nested;
    }
  }
  return null;
}

function linkPath(from: PositionedNode, to: PositionedNode): string {
  const startX = from.x + 105;
  const endX = to.x - 95;
  const bend = (endX - startX) / 2;
  return `M ${startX} ${from.y} C ${startX + bend} ${from.y}, ${endX - bend} ${to.y}, ${endX} ${to.y}`;
}

function colorAtDepth(first: string, last: string, amount: number): string {
  const start = hexToRgb(first);
  const end = hexToRgb(last);
  const mix = (a: number, b: number) =>
    Math.round(a + (b - a) * Math.max(0, Math.min(1, amount)));
  return `#${[mix(start.r, end.r), mix(start.g, end.g), mix(start.b, end.b)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

function hexToRgb(value: string): { r: number; g: number; b: number } {
  const hex = value.replace('#', '');
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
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
    .slice(0, 80) || 'mind-map';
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
  toolbar: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
  },
  exportButton: {
    minWidth: 140,
  },
  mapViewport: {
    alignSelf: 'center',
    borderRadius: 20,
    borderWidth: 1,
    height: 460,
    overflow: 'hidden',
  },
  canvas: {
    alignSelf: 'flex-start',
  },
  captureCanvas: {
    overflow: 'hidden',
  },
  zoomHint: {
    bottom: 8,
    left: 0,
    position: 'absolute',
    right: 0,
    alignItems: 'center',
  },
  citationRow: {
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
  sheetRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    opacity: 0.42,
  },
  nodeSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    maxHeight: '75%',
    overflow: 'hidden',
  },
});
