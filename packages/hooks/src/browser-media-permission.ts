import type {
  MediaPermissionKind,
  MediaPermissionPort,
  MediaPermissionState,
} from "./media-permission-port";

export interface BrowserMediaPermissionOptions {
  /**
   * Re-read when the tab becomes visible. On by default, and the only way a
   * grant made in Safari's site settings is ever noticed - `change` does not
   * fire there (WebKit bug 259432).
   */
  recheckOnVisible?: boolean;
}

function hasMediaDevices(): boolean {
  return typeof navigator !== "undefined" && navigator.mediaDevices != null;
}

function constraintsFor(kind: MediaPermissionKind): MediaStreamConstraints {
  return kind === "microphone" ? { audio: true } : { video: true };
}

function toPermissionState(state: PermissionState): MediaPermissionState {
  return state === "granted" || state === "denied" ? state : "prompt";
}

/**
 * Every `permissions.query` rejection - an unsupported name, a missing
 * Permissions API - is answered as `prompt`, never thrown or `unavailable`.
 * The probe is a courtesy; `getUserMedia` (via `request`) is the authority,
 * and a browser that will not answer the courtesy should still be offered
 * the button.
 */
async function queryPermissionState(
  kind: MediaPermissionKind,
): Promise<MediaPermissionState> {
  if (typeof navigator === "undefined" || !navigator.permissions) {
    return "prompt";
  }
  try {
    const status = await navigator.permissions.query({ name: kind });
    return toPermissionState(status.state);
  } catch {
    return "prompt";
  }
}

function stateForError(error: unknown): MediaPermissionState {
  if (!(error instanceof DOMException)) {
    return "failed";
  }
  switch (error.name) {
    case "NotAllowedError":
      return "denied";
    case "NotFoundError":
      return "no-device";
    default:
      return "failed";
  }
}

/**
 * `getUserMedia` is the only source of `no-device`/`failed` - the
 * Permissions API can say "denied" but never "there is no microphone".
 * Stops every returned track immediately: without it, the browser's
 * recording indicator stays lit over a page recording nothing (spec's own
 * garbage-collection note).
 */
async function requestViaGetUserMedia(
  kind: MediaPermissionKind,
): Promise<MediaPermissionState> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      constraintsFor(kind),
    );
    for (const track of stream.getTracks()) {
      track.stop();
    }
    return "granted";
  } catch (error) {
    return stateForError(error);
  }
}

export function browserMediaPermission(
  options?: BrowserMediaPermissionOptions,
): MediaPermissionPort {
  const recheckOnVisible = options?.recheckOnVisible ?? true;

  return {
    async read(kind) {
      return hasMediaDevices() ? queryPermissionState(kind) : "unavailable";
    },

    async request(kind) {
      return hasMediaDevices() ? requestViaGetUserMedia(kind) : "unavailable";
    },

    async watch(kind, onChange) {
      if (!hasMediaDevices() || !navigator.permissions) {
        return () => {};
      }

      let status: PermissionStatus;
      try {
        status = await navigator.permissions.query({ name: kind });
      } catch {
        return () => {};
      }

      const handleChange = () => {
        onChange(toPermissionState(status.state));
      };
      status.addEventListener("change", handleChange);

      const handleVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          queryPermissionState(kind).then(onChange);
        }
      };
      if (recheckOnVisible) {
        document.addEventListener("visibilitychange", handleVisibilityChange);
      }

      return () => {
        status.removeEventListener("change", handleChange);
        if (recheckOnVisible) {
          document.removeEventListener(
            "visibilitychange",
            handleVisibilityChange,
          );
        }
      };
    },
  };
}
