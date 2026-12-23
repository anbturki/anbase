import type { AnswerSpecs } from "../../answers";

/**
 * Where posthog-js starts. `instrumentation-client`: Next's
 * `src/instrumentation-client.ts`, which runs before the app is interactive
 * (Next.js 15.3+). `provider`: inside the provider's effect, after
 * hydration, for an app on an older Next.js.
 */
export const POSTHOG_INIT_LOCATION = {
  instrumentationClient: "instrumentation-client",
  provider: "provider",
} as const;
export const POSTHOG_INIT_LOCATIONS = Object.values(POSTHOG_INIT_LOCATION);
export type PosthogInitLocation =
  (typeof POSTHOG_INIT_LOCATION)[keyof typeof POSTHOG_INIT_LOCATION];

/** PostHog Cloud's regions. */
export const POSTHOG_REGIONS = ["us", "eu"] as const;
export type PosthogRegion = (typeof POSTHOG_REGIONS)[number];

// "Public endpoints" (capture) and "private endpoints" (the app) per cloud
// (posthog.com/docs/api); ui_host is the app (posthog.com/docs/advanced/proxy).
const REGION_HOSTS: Readonly<
  Record<PosthogRegion, { readonly api: string; readonly ui: string }>
> = {
  us: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
  eu: { api: "https://eu.i.posthog.com", ui: "https://eu.posthog.com" },
};

/** posthog-js's `person_profiles` values (`@posthog/types` PostHogConfig). */
export const POSTHOG_PERSON_PROFILES = [
  "identified_only",
  "always",
  "never",
] as const;
export type PosthogPersonProfiles = (typeof POSTHOG_PERSON_PROFILES)[number];

/** posthog-js's `defaults` snapshot that turns every dated default off. */
export const POSTHOG_DEFAULTS_UNSET = "unset";

/** The uiHost answer that leaves `ui_host` out. */
export const POSTHOG_UI_HOST_NONE = "none";

/** Empty host answers follow the region. */
const DERIVED = "";

export interface PosthogSettings {
  readonly initLocation: PosthogInitLocation;
  readonly region: PosthogRegion;
  readonly apiHost: string;
  /** undefined: no ui_host. */
  readonly uiHost: string | undefined;
  readonly defaults: string;
  readonly personProfiles: PosthogPersonProfiles;
}

export const POSTHOG_DEFAULTS = {
  initLocation: POSTHOG_INIT_LOCATION.instrumentationClient,
  region: "us",
  apiHost: DERIVED,
  uiHost: DERIVED,
  // The snapshot PostHog's Next.js guide initializes with
  // (posthog.com/docs/libraries/next-js).
  defaults: "2026-05-30",
  personProfiles: "identified_only",
} as const satisfies Record<string, string>;

export interface PosthogAnswers extends Record<string, unknown> {
  initLocation?: PosthogInitLocation;
  region?: PosthogRegion;
  apiHost?: string;
  uiHost?: string;
  defaults?: string;
  personProfiles?: PosthogPersonProfiles;
}

// Written into a TypeScript string literal and .env.example, so no quote,
// backslash, `$` or whitespace can reach them.
const HOST = "https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~-]+)*";
const DERIVED_OR_HOST = new RegExp(`^(${HOST})?$`);
const UI_HOST = new RegExp(`^(${HOST}|${POSTHOG_UI_HOST_NONE})?$`);
const DEFAULTS_DATE = new RegExp(
  `^([0-9]{4}-[0-9]{2}-[0-9]{2}|${POSTHOG_DEFAULTS_UNSET})$`,
);
const HOST_FORMAT = "an http(s) URL with no trailing slash";

export const POSTHOG_ANSWER_SPECS: AnswerSpecs = {
  initLocation: {
    kind: "choice",
    values: POSTHOG_INIT_LOCATIONS,
    description: `Where posthog-js starts: instrumentation-client (src/instrumentation-client.ts, before the app is interactive; Next.js 15.3+) or provider (the provider's effect, after hydration, for older Next.js) (default: ${POSTHOG_DEFAULTS.initLocation}).`,
    default: POSTHOG_DEFAULTS.initLocation,
  },
  region: {
    kind: "choice",
    values: POSTHOG_REGIONS,
    description: `The PostHog Cloud region apiHost and uiHost follow: us (${REGION_HOSTS.us.api}, ${REGION_HOSTS.us.ui}) or eu (${REGION_HOSTS.eu.api}, ${REGION_HOSTS.eu.ui}) (default: ${POSTHOG_DEFAULTS.region}).`,
    default: POSTHOG_DEFAULTS.region,
  },
  apiHost: {
    kind: "text",
    pattern: DERIVED_OR_HOST,
    format: `empty (the region's) or ${HOST_FORMAT}, e.g. https://ph.example.com/ingest`,
    description:
      "Ingestion host the browser and server clients fall back to, and the value .env.example gives NEXT_PUBLIC_POSTHOG_HOST and POSTHOG_HOST, e.g. a reverse proxy (default: the region's).",
    default: POSTHOG_DEFAULTS.apiHost,
  },
  uiHost: {
    kind: "text",
    pattern: UI_HOST,
    format: `empty (the region's), ${POSTHOG_UI_HOST_NONE} (no ui_host) or ${HOST_FORMAT}`,
    description:
      "posthog-js's ui_host, PostHog's own app, so toolbar and replay links work when the ingestion host is a reverse proxy (default: the region's).",
    default: POSTHOG_DEFAULTS.uiHost,
  },
  defaults: {
    kind: "text",
    pattern: DEFAULTS_DATE,
    format: `a posthog-js defaults date (YYYY-MM-DD) or ${POSTHOG_DEFAULTS_UNSET}`,
    description: `posthog-js's defaults snapshot: which dated SDK defaults the project takes (default: ${POSTHOG_DEFAULTS.defaults}).`,
    default: POSTHOG_DEFAULTS.defaults,
  },
  personProfiles: {
    kind: "choice",
    values: POSTHOG_PERSON_PROFILES,
    description: `posthog-js's person_profiles (default: ${POSTHOG_DEFAULTS.personProfiles}).`,
    default: POSTHOG_DEFAULTS.personProfiles,
  },
};

function orDerived(value: string | undefined, derived: string): string {
  return value === undefined || value === DERIVED ? derived : value;
}

function uiHost(answer: string | undefined, region: PosthogRegion) {
  if (answer === POSTHOG_UI_HOST_NONE) return undefined;
  return orDerived(answer, REGION_HOSTS[region].ui);
}

export function resolvePosthogSettings(
  answers: PosthogAnswers,
): PosthogSettings {
  const region = answers.region ?? POSTHOG_DEFAULTS.region;
  return {
    initLocation: answers.initLocation ?? POSTHOG_DEFAULTS.initLocation,
    region,
    apiHost: orDerived(answers.apiHost, REGION_HOSTS[region].api),
    uiHost: uiHost(answers.uiHost, region),
    defaults: answers.defaults ?? POSTHOG_DEFAULTS.defaults,
    personProfiles: answers.personProfiles ?? POSTHOG_DEFAULTS.personProfiles,
  };
}
