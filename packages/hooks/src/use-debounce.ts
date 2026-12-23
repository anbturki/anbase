"use client";

import { useEffect, useState } from "react";

export const DEFAULT_DEBOUNCE_DELAY_MS = 300;

export function useDebounce<T>(
  value: T,
  delayMs: number = DEFAULT_DEBOUNCE_DELAY_MS,
): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [value, delayMs]);

  return debouncedValue;
}
