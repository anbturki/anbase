export const MEDIA_PERMISSION_KINDS = ["microphone", "camera"] as const;
export type MediaPermissionKind = (typeof MEDIA_PERMISSION_KINDS)[number];

export const MEDIA_PERMISSION_STATES = [
  "checking",
  "prompt",
  "granted",
  "denied",
  "no-device",
  "unavailable",
  "failed",
] as const;
export type MediaPermissionState = (typeof MEDIA_PERMISSION_STATES)[number];

/**
 * Deliberately not the spec's own `PermissionState` ("granted" | "denied" |
 * "prompt"): `no-device`, `unavailable` and `failed` come from `getUserMedia`
 * itself, not the Permissions API, and collapsing them onto `denied` would
 * put "allow the microphone" copy in front of someone on a machine that has
 * none.
 */
export interface MediaPermissionPort {
  read(kind: MediaPermissionKind): Promise<MediaPermissionState>;
  request(kind: MediaPermissionKind): Promise<MediaPermissionState>;
  watch(
    kind: MediaPermissionKind,
    onChange: (state: MediaPermissionState) => void,
  ): Promise<() => void>;
}
