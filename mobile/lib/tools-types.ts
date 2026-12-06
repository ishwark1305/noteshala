import { ApiError, apiFetch } from './api';

export type StudyToolKind = 'audio' | 'mindmap' | 'infographic_card';
export type StudyToolStatus = 'queued' | 'processing' | 'ready' | 'failed' | 'stale';

export type ToolCitation = {
  chunk_id: string;
  source_id: string;
  file_name: string;
  page: number | null;
  topic: string | null;
};

export type AudioTurn = {
  speaker: 'A' | 'B';
  text: string;
};

export type AudioContent = {
  title: string;
  turns: AudioTurn[];
  citations: ToolCitation[];
};

export type MindMapNode = {
  id: string;
  label: string;
  note: string;
  chunk_ids: string[];
  citations?: ToolCitation[];
  children: MindMapNode[];
};

export type MindMapContent = {
  title: string;
  children: MindMapNode[];
};

export type InfographicSpec = {
  title: string;
  subtitle: string;
  template: 'key_points' | 'process' | 'compare';
  key_points: {
    heading: string;
    text: string;
    icon: 'book' | 'formula' | 'warning' | 'idea' | 'check' | 'link' | 'clock' | 'star';
  }[];
  formulas: string[];
  steps?: { n: number; text: string }[];
  compare?: {
    left: string;
    right: string;
    rows: { label: string; left: string; right: string }[];
  };
  exam_tip?: string;
  chunk_ids_used: string[];
};

export type StudyToolAsset = {
  id: string;
  user_id?: string;
  subject_id: string;
  kind: StudyToolKind | 'infographic_image';
  title: string;
  status: StudyToolStatus;
  error_message: string | null;
  created_at: string;
  content: Record<string, unknown> | null;
  chunk_ids?: string[];
  source_ids?: string[] | null;
  storage_path?: string | null;
  signed_url?: string | null;
  citations?: ToolCitation[];
  ai_generated?: boolean;
  ai_image_enabled?: boolean;
};

export function isToolPending(status: StudyToolStatus | undefined): boolean {
  return status === 'queued' || status === 'processing';
}

export function toolErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  if (message.includes('Not enough notes on this topic.')) {
    return 'Not enough notes on this topic. Try a broader scope or upload more notes.';
  }
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return message;
    }
    if (error.status === 404) {
      return 'This study tool or one of its sources could not be found. Refresh and try again.';
    }
    if (error.status === 429) {
      return 'You have reached the study-tool generation limit. Please try again later.';
    }
  }
  return message || fallback;
}

export async function fetchStudyAsset(assetId: string): Promise<StudyToolAsset> {
  return apiFetch<StudyToolAsset>(
    `/tools/assets/${encodeURIComponent(assetId)}`,
  );
}
