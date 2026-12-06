import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export async function downloadSignedFile(
  url: string,
  filename: string,
  mimeType: string,
): Promise<void> {
  if (Platform.OS === 'web') {
    triggerBrowserDownload(url, filename);
    return;
  }

  const file = await File.downloadFileAsync(
    url,
    new File(Paths.cache, filename),
  );
  await shareLocalFile(file.uri, filename, mimeType);
}

export async function saveCapturedPng(
  uri: string,
  filename: string,
): Promise<void> {
  if (Platform.OS === 'web') {
    triggerBrowserDownload(uri, filename);
    return;
  }
  await shareLocalFile(uri, filename, 'image/png');
}

async function shareLocalFile(
  uri: string,
  filename: string,
  mimeType: string,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, {
    dialogTitle: `Save or share ${filename}`,
    mimeType,
    UTI: mimeType === 'image/png' ? 'public.png' : 'public.wav',
  });
}

function triggerBrowserDownload(uri: string, filename: string): void {
  if (typeof document === 'undefined') {
    throw new Error('Downloads are not available in this browser.');
  }
  const link = document.createElement('a');
  link.href = uri;
  link.download = filename;
  link.rel = 'noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
