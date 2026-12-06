import { useCallback, useEffect, useRef, useState } from 'react';

import {
  fetchStudyAsset,
  isToolPending,
  toolErrorMessage,
  type StudyToolAsset,
} from './tools-types';

export function useStudyAsset(assetId: string | undefined) {
  const [asset, setAsset] = useState<StudyToolAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestInFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!assetId || requestInFlight.current) {
      return;
    }
    requestInFlight.current = true;
    try {
      const result = await fetchStudyAsset(assetId);
      setAsset(result);
      setError(null);
    } catch (requestError) {
      setError(
        toolErrorMessage(requestError, 'Unable to load this study tool.'),
      );
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    setAsset(null);
    setLoading(true);
    setError(null);
    if (!assetId) {
      setError('This study tool is missing its asset ID.');
      setLoading(false);
      return;
    }
    void refresh();
  }, [assetId, refresh]);

  useEffect(() => {
    if (!isToolPending(asset?.status) || error) {
      return;
    }
    const timer = setInterval(() => {
      void refresh();
    }, 2500);
    return () => clearInterval(timer);
  }, [asset?.status, error, refresh]);

  return { asset, loading, error, refresh };
}
