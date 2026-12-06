import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Bubble,
  Button,
  Card,
  Chip,
  CitationPill,
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../components/ui';
import { Col, Row } from '../components/layout';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { ApiError, apiFetch } from '../lib/api';
import type { Source, Subject } from '../lib/study-types';
import { useTheme } from '../theme/ThemeProvider';

const REFUSAL_TEXT = 'I could not find this in your selected notes.';
const MAX_QUESTION_LENGTH = 8000;

const answerStyles = [
  { value: 'default', label: 'Default' },
  { value: '2_marks', label: '2 marks' },
  { value: '5_marks', label: '5 marks' },
  { value: '10_marks', label: '10 marks' },
] as const;

type AnswerFormat = (typeof answerStyles)[number]['value'];
type ChatRole = 'user' | 'assistant';

type Citation = {
  source_id: string;
  file_name: string;
  page_number: number | null;
  topic: string | null;
};

type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  answerable: boolean;
  citations: Citation[];
  followUpQuestions: string[];
};

type ChatResponse = {
  answer: string;
  answerable: boolean;
  confidence: 'high' | 'medium' | 'low';
  sources: Citation[];
  follow_up_questions: string[];
};

type ChatHistoryEntry = {
  id: string;
  role: ChatRole;
  content: string;
  citations: unknown;
};

export default function ChatScreen() {
  const {
    subject_id: subjectIdParam,
    question: questionParam,
  } = useLocalSearchParams<{
    subject_id?: string;
    question?: string;
  }>();
  const subjectId = Array.isArray(subjectIdParam)
    ? subjectIdParam[0]
    : subjectIdParam;
  const question = Array.isArray(questionParam)
    ? questionParam[0]
    : questionParam;
  const router = useRouter();
  const { isDesktop } = useBreakpoint();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [answerFormat, setAnswerFormat] = useState<AnswerFormat>('default');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearDialogVisible, setClearDialogVisible] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<{
    messageId: string;
    label: string;
  } | null>(null);
  const selectionInitialized = useRef(false);
  const selectionTouched = useRef(false);
  const inputRef = useRef<TextInputInstance>(null);
  const messagesRef = useRef<FlatList<ChatMessage>>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (question) {
      setDraft(question);
    }
  }, [question]);

  useEffect(
    () => () => {
      if (copyTimer.current) {
        clearTimeout(copyTimer.current);
      }
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!subjectId) {
        setSourcesError('This chat is missing a subject.');
        setHistoryError('This chat is missing a subject.');
        setLoading(false);
        return () => {
          active = false;
        };
      }

      setLoading(true);
      setSourcesError(null);
      setHistoryError(null);

      const requests = Promise.allSettled([
        apiFetch<Subject>(`/subjects/${encodeURIComponent(subjectId)}`),
        apiFetch<Source[]>(
          `/sources?subject_id=${encodeURIComponent(subjectId)}`,
        ),
        apiFetch<ChatHistoryEntry[]>(
          `/chat/history?subject_id=${encodeURIComponent(subjectId)}`,
        ),
      ]);

      void requests.then(([subjectResult, sourcesResult, historyResult]) => {
        if (!active) {
          return;
        }

        if (subjectResult.status === 'fulfilled') {
          setSubject(subjectResult.value);
        } else {
          setSourcesError(errorMessage(subjectResult.reason, 'Unable to load this subject.'));
        }

        if (sourcesResult.status === 'fulfilled') {
          const readySources = sourcesResult.value.filter(
            (source) => source.status === 'ready',
          );
          setSources(sourcesResult.value);
          setSelectedSourceIds((current) => {
            if (
              !selectionInitialized.current ||
              (!selectionTouched.current && current.length === 0)
            ) {
              selectionInitialized.current = true;
              return readySources.map((source) => source.id);
            }
            const readyIds = new Set(readySources.map((source) => source.id));
            return current.filter((sourceId) => readyIds.has(sourceId));
          });
        } else {
          setSourcesError(errorMessage(sourcesResult.reason, 'Unable to load your sources.'));
        }

        if (historyResult.status === 'fulfilled') {
          try {
            setMessages(normalizeHistory(historyResult.value));
          } catch (error) {
            setHistoryError(errorMessage(error, 'Unable to read chat history.'));
          }
        } else {
          setHistoryError(errorMessage(historyResult.reason, 'Unable to load chat history.'));
        }
        setLoading(false);
      });

      return () => {
        active = false;
      };
    }, [reloadKey, subjectId]),
  );

  const readySources = sources.filter((source) => source.status === 'ready');
  const allReadySelected =
    readySources.length > 0 &&
    readySources.every((source) => selectedSourceIds.includes(source.id));

  function toggleAllSources() {
    setSendError(null);
    selectionTouched.current = true;
    setSelectedSourceIds(
      allReadySelected ? [] : readySources.map((source) => source.id),
    );
  }

  function toggleSource(sourceId: string) {
    setSendError(null);
    selectionTouched.current = true;
    setSelectedSourceIds((current) =>
      current.includes(sourceId)
        ? current.filter((id) => id !== sourceId)
        : [...current, sourceId],
    );
  }

  async function sendMessage() {
    const question = draft.trim();
    if (!subjectId || !question || sending) {
      return;
    }
    if (selectedSourceIds.length === 0) {
      setSendError('Select at least one ready source before asking a question.');
      return;
    }

    setSendError(null);
    setSending(true);
    const userMessageId = `user-${Date.now()}-${Math.random()}`;
    const userMessage: ChatMessage = {
      id: userMessageId,
      role: 'user',
      content: question,
      answerable: true,
      citations: [],
      followUpQuestions: [],
    };
    setMessages((current) => [...current, userMessage]);

    try {
      const response = await apiFetch<ChatResponse>('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: subjectId,
          question,
          source_ids: selectedSourceIds,
          answer_format: answerFormat,
        }),
      });
      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}-${Math.random()}`,
          role: 'assistant',
          content: response.answer,
          answerable: response.answerable,
          citations: normalizeCitations(response.sources),
          followUpQuestions: response.follow_up_questions,
        },
      ]);
      setDraft('');
    } catch (error) {
      setMessages((current) =>
        current.filter((message) => message.id !== userMessageId),
      );
      setSendError(sendErrorMessage(error));
    } finally {
      setSending(false);
    }
  }

  async function clearChat() {
    if (!subjectId) {
      return;
    }

    setClearError(null);
    setClearing(true);
    try {
      const result = await apiFetch<{ cleared: boolean }>('/chat/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject_id: subjectId }),
      });
      if (!result.cleared) {
        throw new Error('The server did not confirm that chat history was cleared.');
      }
      setMessages([]);
      setClearDialogVisible(false);
    } catch (error) {
      setClearError(errorMessage(error, 'Unable to clear chat history.'));
    } finally {
      setClearing(false);
    }
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await Clipboard.setStringAsync(message.content);
      setCopyState({ messageId: message.id, label: 'Copied' });
      if (copyTimer.current) {
        clearTimeout(copyTimer.current);
      }
      copyTimer.current = setTimeout(() => {
        setCopyState((current) =>
          current?.messageId === message.id ? null : current,
        );
      }, 1600);
    } catch {
      setCopyState({ messageId: message.id, label: 'Copy unavailable' });
    }
  }

  function selectFollowUp(question: string) {
    setDraft(question);
    inputRef.current?.focus();
  }

  function openUploadNotes() {
    if (subjectId) {
      router.push({
        pathname: '/upload',
        params: { subject_id: subjectId },
      });
    }
  }

  const controlsPanel = (
    <View style={[styles.controls, { gap: spacing.sm }]}>
      <Card>
        <View style={{ gap: spacing.sm }}>
          <Text style={[type.heading, { color: colors.text }]}>Sources</Text>
          {sourcesError ? (
            <View style={{ gap: spacing.sm }}>
              <Text
                accessibilityRole="alert"
                style={[type.caption, { color: colors.danger }]}
              >
                {sourcesError}
              </Text>
              <Button
                disabled={loading || sending}
                onPress={() => setReloadKey((key) => key + 1)}
                title="Retry"
                variant="secondary"
              />
            </View>
          ) : loading ? (
            <Skeleton height={44} />
          ) : readySources.length === 0 ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={[type.caption, { color: colors.textMuted }]}>
                No ready notes yet. Upload notes and wait for processing to finish.
              </Text>
              <Button
                onPress={openUploadNotes}
                title="Upload notes"
                variant="secondary"
              />
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={[styles.sourceChoices, { gap: spacing.xs }]}
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
            >
              <Chip
                label="All ready"
                onPress={sending ? undefined : toggleAllSources}
                variant={allReadySelected ? 'selected' : 'default'}
              />
              {readySources.map((source) => (
                <Chip
                  key={source.id}
                  label={source.file_name}
                  onPress={
                    sending ? undefined : () => toggleSource(source.id)
                  }
                  variant={
                    selectedSourceIds.includes(source.id)
                      ? 'selected'
                      : 'default'
                  }
                />
              ))}
            </ScrollView>
          )}
        </View>
      </Card>
      <Card>
        <View style={{ gap: spacing.sm }}>
          <Text style={[type.heading, { color: colors.text }]}>Answer style</Text>
          <View style={[styles.answerChoices, { gap: spacing.xs }]}>
            {answerStyles.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                onPress={sending ? undefined : () => setAnswerFormat(option.value)}
                variant={
                  answerFormat === option.value ? 'selected' : 'default'
                }
              />
            ))}
          </View>
        </View>
      </Card>
    </View>
  );

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.safeArea, { backgroundColor: colors.bg }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardAvoiding}
      >
        <View style={styles.page}>
          <GradientHeader
            right={
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityLabel="Back to subject"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => router.back()}
                  style={styles.iconButton}
                >
                  <Ionicons color={gradient.text} name="arrow-back" size={22} />
                </Pressable>
                <Pressable
                  accessibilityLabel="Clear chat"
                  accessibilityRole="button"
                  disabled={messages.length === 0 || clearing || sending}
                  hitSlop={8}
                  onPress={() => {
                    setClearError(null);
                    setClearDialogVisible(true);
                  }}
                  style={[
                    styles.clearButton,
                    {
                      opacity:
                        messages.length === 0 || clearing || sending ? 0.5 : 1,
                    },
                  ]}
                >
                  <Ionicons color={gradient.text} name="trash-outline" size={20} />
                  <Text style={[type.caption, { color: gradient.text }]}>
                    Clear
                  </Text>
                </Pressable>
              </View>
            }
            subtitle={subject?.name ?? 'Answers grounded in your selected notes.'}
            title="Ask your notes"
          >
            <Chip
              label={`${selectedSourceIds.length} ${selectedSourceIds.length === 1 ? 'source' : 'sources'} selected`}
              variant="selected"
            />
          </GradientHeader>

          {!isDesktop ? controlsPanel : null}
          <Row gap="lg" style={styles.chatLayout}>
            <Col lg={8} sm={12} style={styles.chatColumn} xl={8}>

          {historyError ? (
            <View style={[styles.historyError, { paddingHorizontal: spacing.md }]}>
              <Text
                accessibilityRole="alert"
                style={[type.caption, { color: colors.danger }]}
              >
                {historyError}
              </Text>
              <Button
                disabled={loading || sending}
                onPress={() => setReloadKey((key) => key + 1)}
                title="Retry"
                variant="secondary"
              />
            </View>
          ) : null}
          {sendError ? (
            <Text
              accessibilityRole="alert"
              style={[
                type.caption,
                styles.inlineError,
                { color: colors.danger, paddingHorizontal: spacing.md },
              ]}
            >
              {sendError}
            </Text>
          ) : null}

          <FlatList
            ref={messagesRef}
            data={messages}
            keyExtractor={(message) => message.id}
            renderItem={({ item: message }) => (
              <MessageItem
                message={message}
                copyLabel={
                  copyState?.messageId === message.id
                    ? copyState.label
                    : 'Copy'
                }
                onCopy={() => void copyMessage(message)}
                onFollowUp={selectFollowUp}
                onUploadNotes={openUploadNotes}
              />
            )}
            ListEmptyComponent={
              loading ? (
                <View style={{ gap: spacing.md }}>
                  <Skeleton height={74} />
                  <Skeleton height={96} />
                </View>
              ) : (
                <View style={styles.emptyMessages}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Start with a question
                  </Text>
                  <Text style={[type.body, { color: colors.textMuted }]}>
                    Choose the notes you want to use, then ask about their content.
                  </Text>
                </View>
              )
            }
            ListFooterComponent={
              sending ? (
                <Bubble role="assistant">
                  <View style={[styles.typing, { gap: spacing.sm }]}>
                    <ActivityIndicator color={colors.accent} />
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      Looking through your notes...
                    </Text>
                  </View>
                </Bubble>
              ) : undefined
            }
            contentContainerStyle={[
              styles.messages,
              { gap: spacing.lg, padding: spacing.md },
            ]}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() =>
              messagesRef.current?.scrollToEnd({ animated: true })
            }
            style={styles.messageScroll}
          />

          <View
            style={[
              styles.composer,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.chip,
                gap: spacing.sm,
                marginHorizontal: spacing.md,
                marginBottom: spacing.sm,
                padding: spacing.sm,
              },
            ]}
          >
            <TextInput
              accessibilityLabel="Ask a question about your notes"
              editable={!sending && !loading}
              maxLength={MAX_QUESTION_LENGTH}
              multiline
              onChangeText={(value) => {
                setDraft(value);
                setSendError(null);
              }}
              onSubmitEditing={() => void sendMessage()}
              placeholder="Ask a question..."
              placeholderTextColor={colors.textMuted}
              ref={inputRef}
              selectionColor={colors.accent}
              style={[
                styles.input,
                {
                  color: colors.text,
                  maxHeight: 120,
                  paddingHorizontal: spacing.sm,
                  paddingVertical: spacing.xs,
                },
                type.body,
              ]}
              value={draft}
            />
            <Button
              disabled={
                !draft.trim() ||
                sending ||
                loading ||
                selectedSourceIds.length === 0
              }
              loading={sending}
              onPress={() => void sendMessage()}
              style={styles.sendButton}
              title="Send"
            />
          </View>
            </Col>
            {isDesktop ? (
              <Col lg={4} sm={12} xl={4}>
                {controlsPanel}
              </Col>
            ) : null}
          </Row>
        </View>
      </KeyboardAvoidingView>
      <SubjectTabBar activeTab="Chat" subjectId={subjectId} />

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!clearing) {
            setClearDialogVisible(false);
            setClearError(null);
          }
        }}
        transparent
        visible={clearDialogVisible}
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
            <View style={{ gap: spacing.md }}>
              <Text style={[type.heading, { color: colors.text }]}>
                Clear this chat?
              </Text>
              <Text style={[type.body, { color: colors.textMuted }]}>
                All messages for this subject will be deleted.
              </Text>
              {clearError ? (
                <Text
                  accessibilityRole="alert"
                  style={[type.caption, { color: colors.danger }]}
                >
                  {clearError}
                </Text>
              ) : null}
              <View style={[styles.confirmActions, { gap: spacing.sm }]}>
                <Button
                  disabled={clearing}
                  onPress={() => {
                    setClearDialogVisible(false);
                    setClearError(null);
                  }}
                  title="Cancel"
                  variant="ghost"
                />
                <Button
                  loading={clearing}
                  onPress={() => void clearChat()}
                  title="Clear chat"
                  variant="secondary"
                />
              </View>
            </View>
          </Card>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function MessageItem({
  message,
  copyLabel,
  onCopy,
  onFollowUp,
  onUploadNotes,
}: {
  message: ChatMessage;
  copyLabel: string;
  onCopy: () => void;
  onFollowUp: (question: string) => void;
  onUploadNotes: () => void;
}) {
  const { colors, spacing, type } = useTheme();
  const isUser = message.role === 'user';
  const isRefusal = !isUser && !message.answerable;

  return (
    <View
      style={[
        styles.messageItem,
        isUser ? styles.userMessage : styles.assistantMessage,
      ]}
    >
      {isRefusal ? (
        <Card style={styles.refusalCard}>
          <View style={[styles.refusalContent, { gap: spacing.sm }]}>
            <Ionicons
              color={colors.textMuted}
              name="document-text-outline"
              size={24}
            />
            <Text style={[type.heading, { color: colors.text }]}>
              Not found in your notes
            </Text>
            <Text style={[type.body, { color: colors.textMuted }]}>
              {message.content || REFUSAL_TEXT}
            </Text>
            <Text style={[type.caption, { color: colors.textMuted }]}>
              Try selecting other sources or upload more notes.
            </Text>
            <Button
              onPress={onUploadNotes}
              title="Upload notes"
              variant="secondary"
            />
          </View>
        </Card>
      ) : (
        <Bubble role={message.role}>
          {isUser ? (
            message.content
          ) : (
            <View style={{ gap: spacing.xs }}>
              {renderMarkdown(message.content, type.body, type.heading.fontFamily, colors.text, spacing.sm)}
            </View>
          )}
        </Bubble>
      )}

      {!isUser ? (
        <View style={[styles.messageExtras, { gap: spacing.sm }]}>
          <Pressable
            accessibilityRole="button"
            onPress={onCopy}
            style={styles.copyButton}
          >
            <Ionicons color={colors.accent} name="copy-outline" size={16} />
            <Text style={[type.caption, { color: colors.accent }]}>
              {copyLabel}
            </Text>
          </Pressable>

          {message.citations.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <Text style={[type.caption, { color: colors.textMuted }]}>
                Citations
              </Text>
              {message.citations.map((citation, index) => (
                <CitationRow
                  citation={citation}
                  key={`${citation.source_id}-${index}`}
                />
              ))}
            </View>
          ) : null}

          {message.followUpQuestions.length > 0 ? (
            <View style={[styles.followUps, { gap: spacing.xs }]}>
              {message.followUpQuestions.map((question, index) => (
                <Chip
                  key={`${question}-${index}`}
                  label={question}
                  onPress={() => onFollowUp(question)}
                  variant="highlight"
                />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function CitationRow({ citation }: { citation: Citation }) {
  return (
    <CitationPill
      fileName={citation.file_name}
      pageNumber={citation.page_number}
      topic={citation.topic}
    />
  );
}

function renderMarkdown(
  content: string,
  bodyType: ReturnType<typeof useTheme>['type']['body'],
  boldFontFamily: string,
  textColor: string,
  paragraphSpacing: number,
) {
  return content.split(/\r?\n/).map((line, index) => {
    const bullet = line.match(/^\s*[-*]\s+/);
    const text = bullet ? line.slice(bullet[0].length) : line;
    if (!text.trim()) {
      return <View key={`blank-${index}`} style={{ height: paragraphSpacing }} />;
    }

    const inlineParts = text.split(/(\*\*[^*]+\*\*)/g);
    return (
      <View
        key={`line-${index}`}
        style={[styles.markdownLine, bullet ? styles.bulletLine : null]}
      >
        {bullet ? (
          <Text style={[bodyType, { color: textColor }]}>• </Text>
        ) : null}
        <Text style={[bodyType, styles.markdownText, { color: textColor }]}>
          {inlineParts.map((part, partIndex) => {
            const bold = part.startsWith('**') && part.endsWith('**');
            return bold ? (
              <Text
                key={`part-${partIndex}`}
                style={{ fontFamily: boldFontFamily }}
              >
                {part.slice(2, -2)}
              </Text>
            ) : (
              part
            );
          })}
        </Text>
      </View>
    );
  });
}

function normalizeHistory(entries: ChatHistoryEntry[]): ChatMessage[] {
  if (!Array.isArray(entries)) {
    throw new Error('Chat history response was not a list.');
  }

  return entries.map((entry) => {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      (entry.role !== 'user' && entry.role !== 'assistant') ||
      typeof entry.content !== 'string'
    ) {
      throw new Error('Chat history contained an invalid message.');
    }
    return {
      id: entry.id,
      role: entry.role,
      content: entry.content,
      answerable: !(
        entry.role === 'assistant' &&
        entry.content.trim() === REFUSAL_TEXT
      ),
      citations: normalizeCitations(entry.citations),
      followUpQuestions: [],
    };
  });
}

function normalizeCitations(value: unknown): Citation[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item): Citation[] => {
    if (!item || typeof item !== 'object') {
      return [];
    }
    const record = item as Record<string, unknown>;
    if (typeof record.file_name !== 'string') {
      return [];
    }
    return [
      {
        source_id: typeof record.source_id === 'string' ? record.source_id : '',
        file_name: record.file_name,
        page_number:
          typeof record.page_number === 'number' ? record.page_number : null,
        topic: typeof record.topic === 'string' ? record.topic : null,
      },
    ];
  });
}

function sendErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 400) {
    return 'That message was blocked. Rephrase it as a question about your selected notes.';
  }
  if (error instanceof ApiError && error.status === 429) {
    return 'You have reached the chat rate limit. Wait a minute before sending another question.';
  }
  return errorMessage(error, 'Unable to send your question. Please try again.');
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  keyboardAvoiding: {
    flex: 1,
  },
  page: {
    alignSelf: 'center',
    flex: 1,
    maxWidth: '100%',
    width: '100%',
  },
  chatLayout: {
    flex: 1,
    minWidth: 0,
  },
  chatColumn: {
    minHeight: 0,
    minWidth: 0,
  },
  headerActions: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  clearButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 8,
  },
  controls: {
    width: '100%',
  },
  sourceChoices: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  answerChoices: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  inlineError: {
    paddingBottom: 4,
  },
  historyError: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  messageScroll: {
    flex: 1,
    minWidth: 0,
    width: '100%',
  },
  messages: {
    flexGrow: 1,
  },
  emptyMessages: {
    alignItems: 'center',
    flex: 1,
    gap: 8,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  messageItem: {
    maxWidth: '100%',
  },
  userMessage: {
    alignSelf: 'flex-end',
  },
  assistantMessage: {
    alignSelf: 'flex-start',
  },
  typing: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  refusalContent: {
    maxWidth: 420,
  },
  refusalCard: {
    maxWidth: '90%',
  },
  messageExtras: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
    paddingTop: 4,
  },
  copyButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 4,
  },
  followUps: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  markdownLine: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
  bulletLine: {
    paddingLeft: 4,
  },
  markdownText: {
    flex: 1,
  },
  composer: {
    alignItems: 'flex-end',
    borderWidth: 1,
    flexDirection: 'row',
  },
  input: {
    flex: 1,
    minHeight: 44,
    textAlignVertical: 'center',
  },
  sendButton: {
    minWidth: 88,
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
  confirmActions: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
