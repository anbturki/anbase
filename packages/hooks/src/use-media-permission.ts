"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { browserMediaPermission } from "./browser-media-permission";
import type {
  MediaPermissionKind,
  MediaPermissionPort,
  MediaPermissionState,
} from "./media-permission-port";

export interface UseMediaPermissionOptions {
  /** Defaults to `browserMediaPermission()`. Swapped in tests, or on RN. */
  port?: MediaPermissionPort;
}

export interface UseMediaPermissionResult {
  state: MediaPermissionState;
  request: () => void;
  isRequesting: boolean;
  /** `prompt` / `no-device` / `failed` - the states where asking can change something. */
  canRequest: boolean;
}

const REQUESTABLE_STATES: readonly MediaPermissionState[] = [
  "prompt",
  "no-device",
  "failed",
];

export function useMediaPermission(
  kind: MediaPermissionKind,
  options?: UseMediaPermissionOptions,
): UseMediaPermissionResult {
  const defaultPortRef = useRef<MediaPermissionPort | null>(null);
  if (!options?.port && defaultPortRef.current === null) {
    defaultPortRef.current = browserMediaPermission();
  }
  const port = options?.port ?? (defaultPortRef.current as MediaPermissionPort);

  const [state, setState] = useState<MediaPermissionState>("checking");
  const [isRequesting, setIsRequesting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unwatch: (() => void) | undefined;

    port.read(kind).then((nextState) => {
      if (!cancelled) {
        setState(nextState);
      }
    });

    port
      .watch(kind, (nextState) => {
        if (!cancelled) {
          setState(nextState);
        }
      })
      .then((cleanup) => {
        if (cancelled) {
          cleanup();
        } else {
          unwatch = cleanup;
        }
      });

    return () => {
      cancelled = true;
      unwatch?.();
    };
  }, [port, kind]);

  const request = useCallback(() => {
    setIsRequesting(true);
    port.request(kind).then((nextState) => {
      setState(nextState);
      setIsRequesting(false);
    });
  }, [port, kind]);

  return {
    state,
    request,
    isRequesting,
    canRequest: REQUESTABLE_STATES.includes(state),
  };
}
