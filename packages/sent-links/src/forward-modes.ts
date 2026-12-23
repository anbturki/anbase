/**
 * How a forwarded entry reaches its internal endpoint: `as-requested` sends
 * the request's own method, query and body; `form-as-query` takes only a
 * same-origin POST of an urlencoded form and sends its fields as the query of
 * a GET, so a link that spends a one-time token can sit behind a page the
 * recipient must submit.
 */
export const SENT_LINK_FORWARD = {
  asRequested: "as-requested",
  formAsQuery: "form-as-query",
} as const;

export const SENT_LINK_FORWARDS = [
  SENT_LINK_FORWARD.asRequested,
  SENT_LINK_FORWARD.formAsQuery,
] as const;

export type SentLinkForward = (typeof SENT_LINK_FORWARDS)[number];

export function isSentLinkForward(value: string): value is SentLinkForward {
  return SENT_LINK_FORWARDS.some((mode) => mode === value);
}
