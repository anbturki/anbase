import { buildForwardRequestInit } from "@anbase/reverse-proxy";

export const FORM_METHOD = "POST";
const GET_METHOD = "GET";
const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";
const SAME_ORIGIN = "same-origin";
const BODY_HEADERS = ["content-type", "content-length"] as const;

/** Why a `form-as-query` request was refused before it reached the api. */
export const FORM_REFUSAL = {
  crossSite: "cross-site",
  unsupportedType: "unsupported-type",
  tooLarge: "too-large",
} as const;

export type FormRefusal = (typeof FORM_REFUSAL)[keyof typeof FORM_REFUSAL];

export const FORM_REFUSALS: readonly FormRefusal[] =
  Object.values(FORM_REFUSAL);

/** The default answer to each refusal. */
export const FORM_REFUSAL_STATUS = {
  [FORM_REFUSAL.crossSite]: 403,
  [FORM_REFUSAL.unsupportedType]: 415,
  [FORM_REFUSAL.tooLarge]: 413,
} as const satisfies Record<FormRefusal, number>;

/**
 * A same-origin form, by Fetch Metadata when the browser sends it, else by
 * Origin; neither header is refused, as OWASP's CSRF cheat sheet recommends
 * for a sensitive endpoint. It stops another site posting its own token to
 * sign the visitor in (login CSRF).
 */
export function isSameOriginForm(request: Request, webOrigin: string): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null) return fetchSite === SAME_ORIGIN;
  return request.headers.get("origin") === webOrigin;
}

export function isUrlencodedForm(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return type.split(";")[0]?.trim().toLowerCase() === FORM_CONTENT_TYPE;
}

/** The body as text, or null once it passes `maxBytes`: a declared length is not trusted. */
export async function readLimited(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** A GET of `internalUrl` with the form's fields added to its query, carrying the request's cookies. */
export function formAsGet(
  request: Request,
  internalUrl: string,
  form: string,
): Request {
  const url = new URL(internalUrl);
  for (const [name, value] of new URLSearchParams(form)) {
    url.searchParams.append(name, value);
  }
  const bodyless = new Request(request.url, {
    method: GET_METHOD,
    headers: request.headers,
    signal: request.signal,
  });
  const init = buildForwardRequestInit(bodyless);
  const headers = new Headers(init.headers);
  for (const name of BODY_HEADERS) headers.delete(name);
  return new Request(url, { ...init, headers });
}
