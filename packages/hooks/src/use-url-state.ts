"use client";

import { useCallback, useEffect, useState } from "react";

function readUrlParam<T extends string>(key: string, defaultValue: T): T {
  if (typeof window === "undefined") {
    return defaultValue;
  }

  const params = new URLSearchParams(window.location.search);
  const paramValue = params.get(key);
  return paramValue === null ? defaultValue : (paramValue as T);
}

export function useUrlState<T extends string>(
  key: string,
  defaultValue: T,
): [T, (value: T) => void] {
  const [state, setState] = useState<T>(defaultValue);

  // biome-ignore lint/correctness/useExhaustiveDependencies: defaultValue is read once per key, like useState's initializer, so a fresh literal each render must not re-trigger the sync
  useEffect(() => {
    setState(readUrlParam(key, defaultValue));
  }, [key]);

  const setValue = useCallback(
    (value: T) => {
      setState(value);

      if (typeof window === "undefined") {
        return;
      }

      const params = new URLSearchParams(window.location.search);
      params.set(key, value);
      const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
    },
    [key],
  );

  return [state, setValue];
}
