import { useEffect, useState } from 'react';
import { getMediaBlob } from '../db/database';

export function useBlobUrl(blobId: string | null | undefined, fallbackUrl?: string): string | null {
  const [url, setUrl] = useState<string | null>(fallbackUrl ?? null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (!blobId) {
      setUrl(fallbackUrl ?? null);
      return;
    }

    getMediaBlob(blobId).then((blob) => {
      if (!active) return;
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } else {
        setUrl(fallbackUrl ?? null);
      }
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [blobId, fallbackUrl]);

  return url;
}
