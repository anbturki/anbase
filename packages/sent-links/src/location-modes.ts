/**
 * What the forwarder does with an upstream `Location`: `rewrite-to-web` moves
 * a relative one, or one on an api origin, onto the web origin (internal paths
 * becoming published ones); `pass-through` relays it unchanged.
 */
export const SENT_LINK_LOCATION_MODE = {
  rewriteToWeb: "rewrite-to-web",
  passThrough: "pass-through",
} as const;

export const SENT_LINK_LOCATION_MODES = [
  SENT_LINK_LOCATION_MODE.rewriteToWeb,
  SENT_LINK_LOCATION_MODE.passThrough,
] as const;

export type SentLinkLocationMode = (typeof SENT_LINK_LOCATION_MODES)[number];

export function isSentLinkLocationMode(
  value: string,
): value is SentLinkLocationMode {
  return SENT_LINK_LOCATION_MODES.some((mode) => mode === value);
}
