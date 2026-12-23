import type { SentLinkForward } from "./forward-modes";

/** One path sent out of the product, and the internal endpoint it stands for. */
export interface SentLink {
  /** The path the recipient sees, on the web origin. Permanent once sent. */
  readonly published: string;
  /** The endpoint a request to `published` forwards to, or null for a page the web app renders itself. */
  readonly internal: string | null;
  /** The query parameter a page reads its id from. Carried as data; nothing here reads it. */
  readonly query?: string;
  /** How a forwarded entry reaches `internal` (default `as-requested`); a page takes none. */
  readonly forward?: SentLinkForward;
}

/** The internal URL a published request forwards to, and how. */
export interface SentLinkTarget {
  readonly internalUrl: string;
  readonly forward: SentLinkForward;
}

export type SentLinkTable = Readonly<Record<string, SentLink>>;

type TableKey<T extends SentLinkTable> = keyof T & string;

/** Keys whose entry forwards to an internal endpoint. */
export type ForwardedKey<T extends SentLinkTable> = {
  [K in TableKey<T>]: T[K]["internal"] extends null ? never : K;
}[TableKey<T>];

/** Keys whose entry is a page the web app renders itself. */
export type PageKey<T extends SentLinkTable> = {
  [K in TableKey<T>]: T[K]["internal"] extends string ? never : K;
}[TableKey<T>];

export interface SentLinks<T extends SentLinkTable> {
  readonly table: T;
  /** The published form of an internal URL, on `origin`. Throws on an unmapped key or path, and on a page. */
  readonly publishedUrl: (
    key: ForwardedKey<T>,
    internalUrl: string,
    origin: string,
  ) => string;
  /** A page the web app renders itself, on `origin`. Throws on an unmapped key or a forwarded link. */
  readonly pageUrl: (key: PageKey<T>, origin: string) => string;
  /** The internal URL a published request forwards to, or null when nothing is published there. */
  readonly internalUrlFor: (
    requestUrl: string,
    apiOrigin: string,
  ) => string | null;
  /** `internalUrlFor` plus the entry's forward mode, or null when nothing is published there. */
  readonly targetFor: (
    requestUrl: string,
    apiOrigin: string,
  ) => SentLinkTarget | null;
  /**
   * A redirect the api answered, as an absolute URL on `webOrigin`. A relative
   * one or one on any of `apiOrigins` moves there, an internal path in the
   * table becoming its published path; any other origin passes through. A
   * relative one resolves against `base` (default `webOrigin`): pass the
   * internal URL the api answered, per RFC 9110 section 10.2.2.
   */
  readonly publishedLocation: (
    location: string,
    apiOrigins: readonly string[],
    webOrigin: string,
    base?: string,
  ) => string;
}
