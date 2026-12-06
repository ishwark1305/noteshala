import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Platform,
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
  GradientHeader,
  Skeleton,
  SubjectTabBar,
} from '../components/ui';
import { apiFetch } from '../lib/api';
import type { Source, Subject } from '../lib/study-types';
import {
  createSourceUploadFormData,
  mimeTypeForName,
  type UploadFile,
} from '../lib/upload';
import { useTheme } from '../theme/ThemeProvider';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PASTE_CHARS = 200_000;
const ACCEPTED_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'image/jpeg',
  'image/png',
];
const MIME_TYPES_BY_EXTENSION: Record<string, string[]> = {
  pdf: ['application/pdf'],
  txt: ['text/plain'],
  md: ['text/markdown', 'text/plain'],
  jpg: ['image/jpeg', 'image/jpg'],
  jpeg: ['image/jpeg', 'image/jpg'],
  png: ['image/png'],
};

type UploadTab = 'file' | 'paste';
type PickedFile = {
  asset: UploadFile;
  name: string;
  size: number;
};

export default function UploadScreen() {
  const { subject_id: subjectIdParam } = useLocalSearchParams<{
    subject_id?: string;
  }>();
  const subjectId = Array.isArray(subjectIdParam)
    ? subjectIdParam[0]
    : subjectIdParam;
  const router = useRouter();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [subjectLoading, setSubjectLoading] = useState(true);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [subjectReloadKey, setSubjectReloadKey] = useState(0);
  const [tab, setTab] = useState<UploadTab>('file');
  const [pickedFile, setPickedFile] = useState<PickedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [title, setTitle] = useState('Pasted notes');
  const [text, setText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    if (!subjectId) {
      setSubjectError('This upload is missing a subject.');
      setSubjectLoading(false);
      return () => {
        active = false;
      };
    }

    setSubjectLoading(true);
    setSubjectError(null);
    void apiFetch<Subject>(`/subjects/${encodeURIComponent(subjectId)}`)
      .then((result) => {
        if (active) {
          setSubject(result);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setSubjectError(errorMessage(error, 'Unable to load this subject.'));
        }
      })
      .finally(() => {
        if (active) {
          setSubjectLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [subjectId, subjectReloadKey]);

  async function pickFile() {
    setFileError(null);
    setIsPicking(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ACCEPTED_MIME_TYPES,
        copyToCacheDirectory: true,
        base64: false,
      });
      if (result.canceled) {
        return;
      }

      const asset = result.assets[0];
      if (!asset) {
        setFileError('No file was selected. Please choose a file and try again.');
        return;
      }
      const validationError = validatePickedFile(asset);
      if (validationError) {
        setPickedFile(null);
        setFileError(validationError);
        return;
      }

      setPickedFile({
        asset,
        name: asset.name,
        size: asset.size ?? asset.file?.size ?? 0,
      });
    } catch (error) {
      setFileError(errorMessage(error, 'Unable to open the file picker.'));
    } finally {
      setIsPicking(false);
    }
  }

  async function pickPhoto(source: 'camera' | 'gallery') {
    setFileError(null);
    setIsPicking(true);
    try {
      if (source === 'camera') {
        let permission = await ImagePicker.getCameraPermissionsAsync();
        if (!permission.granted) {
          permission = await ImagePicker.requestCameraPermissionsAsync();
        }
        if (!permission.granted) {
          setFileError(
            'Camera permission was denied. Allow camera access in your device settings to photograph notes.',
          );
          return;
        }
      } else {
        let permission = await ImagePicker.getMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        }
        if (!permission.granted) {
          setFileError(
            'Photo access was denied. Allow photo access in your device settings, or choose a photo using Browse files.',
          );
          return;
        }
      }

      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.9,
      };
      if (source === 'gallery') {
        options.preferredAssetRepresentationMode =
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible;
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets[0]) {
        return;
      }

      const image = result.assets[0];
      const mimeType = image.mimeType || 'image/jpeg';
      const extension = mimeType === 'image/png' ? 'png' : 'jpg';
      const name =
        image.fileName && /\.(jpe?g|png)$/i.test(image.fileName)
          ? image.fileName
          : `note-photo-${Date.now()}.${extension}`;
      const asset: UploadFile & { size?: number } = {
        uri: image.uri,
        name,
        mimeType,
        file: image.file,
        size: image.fileSize ?? image.file?.size ?? new File(image.uri).size,
      };
      const validationError = validatePickedFile(asset);
      if (validationError) {
        setPickedFile(null);
        setFileError(validationError);
        return;
      }
      setPickedFile({
        asset,
        name,
        size: asset.size ?? 0,
      });
    } catch (error) {
      setFileError(
        errorMessage(
          error,
          source === 'camera'
            ? 'Unable to open the camera.'
            : 'Unable to open your photos.',
        ),
      );
    } finally {
      setIsPicking(false);
    }
  }

  async function uploadFile() {
    if (!subjectId || !pickedFile) {
      setFileError('Choose a supported file before uploading.');
      return;
    }

    setFileError(null);
    setIsSubmitting(true);
    try {
      const formData = createSourceUploadFormData(
        subjectId,
        pickedFile.asset,
      );
      await apiFetch<Source>('/sources/upload', {
        method: 'POST',
        body: formData,
      });
      returnToSubject();
    } catch (error) {
      setFileError(errorMessage(error, 'Unable to upload this file.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function pasteNotes() {
    if (!subjectId) {
      setPasteError('This upload is missing a subject.');
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedText = text.trim();
    if (!trimmedTitle) {
      setPasteError('Enter a title for these notes.');
      return;
    }
    if (!trimmedText) {
      setPasteError('Paste some notes before submitting.');
      return;
    }
    if (trimmedTitle.length > 255) {
      setPasteError('Titles must be 255 characters or fewer.');
      return;
    }
    if (trimmedText.length > MAX_PASTE_CHARS) {
      setPasteError('Pasted notes must be 200,000 characters or fewer.');
      return;
    }

    setPasteError(null);
    setIsSubmitting(true);
    try {
      await apiFetch<Source>('/sources/paste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: subjectId,
          title: trimmedTitle,
          text: trimmedText,
        }),
      });
      returnToSubject();
    } catch (error) {
      setPasteError(errorMessage(error, 'Unable to save these notes.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  function returnToSubject() {
    if (subjectId) {
      router.replace({
        pathname: '/subject/[id]',
        params: { id: subjectId },
      });
    } else {
      router.back();
    }
  }

  const tabs: { value: UploadTab; label: string }[] = [
    { value: 'file', label: 'Choose a file' },
    { value: 'paste', label: 'Paste notes' },
  ];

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
                hitSlop={10}
                onPress={returnToSubject}
                style={styles.iconButton}
              >
                <Ionicons color={gradient.text} name="arrow-back" size={22} />
              </Pressable>
            }
            subtitle={
              subjectLoading
                ? 'Preparing your upload...'
                : subject?.name ?? 'Add files or paste notes.'
            }
            title="Upload notes"
          />

          <View style={[styles.content, { gap: spacing.lg, padding: spacing.md }]}>
            {subjectLoading ? (
              <Skeleton height={52} />
            ) : subjectError ? (
              <ErrorCard
                message={subjectError}
                onRetry={
                  subjectId
                    ? () => setSubjectReloadKey((key) => key + 1)
                    : undefined
                }
              />
            ) : null}

            <View
              accessibilityRole="tablist"
              style={[
                styles.tabs,
                {
                  backgroundColor: colors.track,
                  borderRadius: radius.button,
                  gap: spacing.xs,
                  padding: spacing.xs,
                },
              ]}
            >
              {tabs.map((item) => (
                <Chip
                  key={item.value}
                  label={item.label}
                  onPress={() => {
                    setTab(item.value);
                    setFileError(null);
                    setPasteError(null);
                  }}
                  variant={tab === item.value ? 'selected' : 'default'}
                />
              ))}
            </View>

            {tab === 'file' ? (
              <Card
                style={[
                  styles.dropZone,
                  { borderColor: colors.accent, borderRadius: radius.card },
                ]}
              >
                <View style={[styles.form, { gap: spacing.md }]}>
                  <View style={[styles.dropMessage, { gap: spacing.sm }]}>
                    <Ionicons
                      color={colors.accent}
                      name="cloud-upload-outline"
                      size={42}
                    />
                    <Text
                      style={[
                        type.heading,
                        styles.centerText,
                        { color: colors.text },
                      ]}
                    >
                      Upload PDF, photo or paste notes
                    </Text>
                    <Text
                      style={[
                        type.caption,
                        styles.centerText,
                        { color: colors.textMuted },
                      ]}
                    >
                      PDF, TXT, MD, JPG, or PNG · up to 20 MB
                    </Text>
                  </View>
                  <Button
                    disabled={
                      subjectLoading ||
                      isPicking ||
                      isSubmitting ||
                      !!subjectError
                    }
                    loading={isPicking}
                    onPress={() => void pickFile()}
                    title="Browse files"
                    variant="secondary"
                  />
                  {Platform.OS !== 'web' ? (
                    <View style={[styles.photoActions, { gap: spacing.sm }]}>
                      <Button
                        disabled={
                          subjectLoading ||
                          isPicking ||
                          isSubmitting ||
                          !!subjectError
                        }
                        onPress={() => void pickPhoto('camera')}
                        title="Take photo"
                        variant="secondary"
                      />
                      <Button
                        disabled={
                          subjectLoading ||
                          isPicking ||
                          isSubmitting ||
                          !!subjectError
                        }
                        onPress={() => void pickPhoto('gallery')}
                        title="Choose photo"
                        variant="secondary"
                      />
                    </View>
                  ) : null}
                  {pickedFile ? (
                    <View
                      style={[
                        styles.filePreview,
                        {
                          backgroundColor: colors.bg,
                          borderColor: colors.border,
                          borderRadius: radius.button,
                          gap: spacing.sm,
                          padding: spacing.md,
                        },
                      ]}
                    >
                      <Ionicons
                        color={colors.accent}
                        name="document-text-outline"
                        size={22}
                      />
                      <View style={styles.fileDetails}>
                        <Text
                          numberOfLines={1}
                          style={[type.body, { color: colors.text }]}
                        >
                          {pickedFile.name}
                        </Text>
                        <Text style={[type.caption, { color: colors.textMuted }]}>
                          {formatFileSize(pickedFile.size)}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                  {fileError ? <ErrorMessage>{fileError}</ErrorMessage> : null}
                  <Button
                    disabled={
                      !pickedFile ||
                      subjectLoading ||
                      isPicking ||
                      isSubmitting ||
                      !!subjectError
                    }
                    loading={isSubmitting}
                    onPress={() => void uploadFile()}
                    title="Upload file"
                  />
                </View>
              </Card>
            ) : (
              <Card>
                <View style={[styles.form, { gap: spacing.md }]}>
                  <Text style={[type.heading, { color: colors.text }]}>
                    Paste notes
                  </Text>
                  <FormField
                    label="Title"
                    maxLength={255}
                    onChangeText={setTitle}
                    placeholder="e.g. Lecture 1"
                    value={title}
                  />
                  <View style={[styles.field, { gap: spacing.xs }]}>
                    <Text style={[type.caption, { color: colors.text }]}>
                      Notes
                    </Text>
                    <TextInput
                      accessibilityLabel="Notes"
                      maxLength={MAX_PASTE_CHARS}
                      multiline
                      onChangeText={setText}
                      placeholder="Paste your study material here..."
                      placeholderTextColor={colors.textMuted}
                      selectionColor={colors.accent}
                      style={[
                        styles.textArea,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderRadius: radius.button,
                          color: colors.text,
                          padding: spacing.md,
                        },
                        type.body,
                      ]}
                      textAlignVertical="top"
                      value={text}
                    />
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      {text.length.toLocaleString()} / 200,000 characters
                    </Text>
                  </View>
                  {pasteError ? <ErrorMessage>{pasteError}</ErrorMessage> : null}
                  <Button
                    disabled={
                      !text.trim() ||
                      subjectLoading ||
                      isSubmitting ||
                      !!subjectError
                    }
                    loading={isSubmitting}
                    onPress={() => void pasteNotes()}
                    title="Save notes"
                  />
                </View>
              </Card>
            )}
          </View>
        </View>
      </ScrollView>
      <SubjectTabBar activeTab="Notes" subjectId={subjectId} />
    </SafeAreaView>
  );
}

function FormField({
  label,
  maxLength,
  onChangeText,
  placeholder,
  value,
}: {
  label: string;
  maxLength: number;
  onChangeText: (value: string) => void;
  placeholder: string;
  value: string;
}) {
  const { colors, radius, spacing, type } = useTheme();

  return (
    <View style={[styles.field, { gap: spacing.xs }]}>
      <Text style={[type.caption, { color: colors.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        maxLength={maxLength}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.accent}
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
  onRetry?: () => void;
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
        {onRetry ? (
          <Button
            onPress={onRetry}
            title="Try again"
            variant="secondary"
          />
        ) : null}
      </View>
    </Card>
  );
}

function ErrorMessage({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return (
    <Text accessibilityRole="alert" style={[type.caption, { color: colors.danger }]}>
      {children}
    </Text>
  );
}

function validatePickedFile(
  asset: UploadFile & { size?: number },
): string | null {
  const extension = asset.name.split('.').pop()?.toLowerCase() ?? '';
  const validMimeTypes = MIME_TYPES_BY_EXTENSION[extension];
  if (!validMimeTypes) {
    return 'Choose a PDF, TXT, MD, JPG, or PNG file.';
  }

  const providedMime = asset.mimeType?.toLowerCase();
  if (
    providedMime &&
    providedMime !== 'application/octet-stream' &&
    !validMimeTypes.includes(providedMime)
  ) {
    return 'The selected file type does not match its filename.';
  }

  const size = asset.size ?? asset.file?.size;
  if (size === undefined || !Number.isFinite(size)) {
    return 'Could not determine the file size. Please choose a local file.';
  }
  if (size <= 0) {
    return 'Choose a file that is not empty.';
  }
  if (size > MAX_FILE_BYTES) {
    return 'Files must be 20 MB or smaller.';
  }
  return null;
}

function formatFileSize(size: number): string {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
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
    maxWidth: 720,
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
  tabs: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
  },
  form: {
    width: '100%',
  },
  photoActions: {
    flexDirection: 'row',
  },
  dropZone: {
    borderStyle: 'dashed',
    borderWidth: 2,
  },
  dropMessage: {
    alignItems: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  field: {
    width: '100%',
  },
  input: {
    borderWidth: 1,
    minHeight: 48,
  },
  textArea: {
    borderWidth: 1,
    minHeight: 200,
  },
  filePreview: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
  },
  fileDetails: {
    flex: 1,
    gap: 4,
  },
});
