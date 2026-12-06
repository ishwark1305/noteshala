import { Platform } from 'react-native';

export type UploadFile = {
  uri: string;
  name: string;
  mimeType?: string | null;
  file?: Blob | null;
};

type NativeFilePart = {
  uri: string;
  name: string;
  type: string;
};

export function createSourceUploadFormData(
  subjectId: string,
  file: UploadFile,
): FormData {
  const formData = new FormData();
  formData.append('subject_id', subjectId);

  if (Platform.OS === 'web') {
    if (typeof Blob === 'undefined' || !(file.file instanceof Blob)) {
      throw new Error('Unable to read the selected file. Please choose it again.');
    }
    formData.append('file', file.file, file.name);
    return formData;
  }

  const nativeFile: NativeFilePart = {
    uri: file.uri,
    name: file.name,
    type: file.mimeType || mimeTypeForName(file.name),
  };
  const nativeFormData = formData as FormData & {
    append(name: string, value: NativeFilePart): void;
  };
  nativeFormData.append('file', nativeFile);
  return formData;
}

export function mimeTypeForName(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  switch (extension) {
    case 'pdf':
      return 'application/pdf';
    case 'txt':
      return 'text/plain';
    case 'md':
      return 'text/markdown';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    default:
      return 'application/octet-stream';
  }
}
