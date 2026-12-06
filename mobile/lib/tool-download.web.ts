export async function downloadSignedFile(
  url: string,
  filename: string,
  _mimeType: string,
): Promise<void> {
  triggerBrowserDownload(url, filename);
}

export async function saveCapturedPng(
  uri: string,
  filename: string,
): Promise<void> {
  triggerBrowserDownload(uri, filename);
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
