"use client";

import { useCallback, useEffect, useState } from "react";

type SetLocalStorageState<T> = (value: T | ((previous: T) => T)) => void;

function readStoredValue<T>(key: string, initialValue: T): T {
  if (typeof window === "undefined") {
    return initialValue;
  }

  try {
    const storedItem = window.localStorage.getItem(key);
    return storedItem === null ? initialValue : (JSON.parse(storedItem) as T);
  } catch {
    return initialValue;
  }
}

export function useLocalStorageState<T>(
  key: string,
  initialValue: T,
): [T, SetLocalStorageState<T>] {
  const [state, setState] = useState<T>(initialValue);

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialValue is read once per key, like useState's initializer, so a fresh literal each render must not re-trigger the sync
  useEffect(() => {
    setState(readStoredValue(key, initialValue));
  }, [key]);

  const setValue = useCallback<SetLocalStorageState<T>>(
    (value) => {
      setState((previous) => {
        const nextValue = value instanceof Function ? value(previous) : value;

        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(key, JSON.stringify(nextValue));
          } catch {
            // localStorage write failures (quota, private mode) are non-fatal
          }
        }

        return nextValue;
      });
    },
    [key],
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleStorage = (event: StorageEvent): void => {
      if (event.key !== key) {
        return;
      }

      setState(
        event.newValue === null
          ? initialValue
          : (JSON.parse(event.newValue) as T),
      );
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, [key, initialValue]);

  return [state, setValue];
}
