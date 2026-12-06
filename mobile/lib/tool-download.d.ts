export function downloadSignedFile(
  url: string,
  filename: string,
  mimeType: string,
): Promise<void>;

export function saveCapturedPng(
  uri: string,
  filename: string,
): Promise<void>;
