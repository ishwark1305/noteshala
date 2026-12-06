import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function downloadSignedFile(
  url: string,
  filename: string,
  mimeType: string,
): Promise<void> {
  const file = await File.downloadFileAsync(url, new File(Paths.cache, filename));
  await shareLocalFile(file.uri, filename, mimeType);
}

export async function saveCapturedPng(
  uri: string,
  filename: string,
): Promise<void> {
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
