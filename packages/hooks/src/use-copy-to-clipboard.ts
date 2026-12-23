"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export const DEFAULT_COPY_RESET_MS = 1200;

export interface UseCopyToClipboardResult {
  copied: boolean;
  copy: (text: string) => void;
}

/**
 * navigator.clipboard is undefined in non-secure contexts (http on a
 * non-localhost host), so copy() is a silent no-op there rather than
 * throwing on click.
 */
export function useCopyToClipboard(
  resetMs: number = DEFAULT_COPY_RESET_MS,
): UseCopyToClipboardResult {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    return () => clearTimeout(timeoutRef.current);
  }, []);

  const copy = useCallback(
    (text: string) => {
      if (typeof navigator === "undefined" || !navigator.clipboard) {
        return;
      }
      navigator.clipboard.writeText(text).then(
        () => {
          setCopied(true);
          clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(() => setCopied(false), resetMs);
        },
        () => undefined,
      );
    },
    [resetMs],
  );

  return { copied, copy };
}
