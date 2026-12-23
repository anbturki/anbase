import { POSTHOG_INIT_LOCATION, type PosthogSettings } from "./answers";

export const CLIENT_INIT_FILE = "posthog-client";

/** Every variable the generated code reads, for the templates and .env.example alike. */
export const POSTHOG_ENV = {
  browserKey: "NEXT_PUBLIC_POSTHOG_KEY",
  browserHost: "NEXT_PUBLIC_POSTHOG_HOST",
  serverKey: "POSTHOG_API_KEY",
  serverHost: "POSTHOG_HOST",
} as const;

/** The line `src/instrumentation-client.ts` starts posthog-js with. */
export const INSTRUMENTATION_IMPORT = `import "./lib/${CLIENT_INIT_FILE}";`;

function initOptions(settings: PosthogSettings): string {
  const uiHost =
    settings.uiHost === undefined ? "" : `\n    ui_host: "${settings.uiHost}",`;
  return `{
    api_host: process.env.${POSTHOG_ENV.browserHost} ?? "${settings.apiHost}",${uiHost}
    defaults: "${settings.defaults}",
    // The App Router navigates through the history API, so page-load capture
    // alone would only ever record the first screen.
    capture_pageview: "history_change",
    capture_pageleave: true,
    person_profiles: "${settings.personProfiles}",
  }`;
}

export function clientInitSource(settings: PosthogSettings): string {
  const startNow =
    settings.initLocation === POSTHOG_INIT_LOCATION.instrumentationClient
      ? "\nstartPostHog();\n"
      : "";
  return `import posthog from "posthog-js";

let started = false;

export function startPostHog(): void {
  if (started) return;
  started = true;
  const key = process.env.${POSTHOG_ENV.browserKey};
  if (key === undefined || key === "") return;
  posthog.init(key, ${initOptions(settings)});
}
${startNow}`;
}

const PROVIDER_CONTEXT_ONLY = `"use client";

import posthog from "posthog-js";
import { PostHogProvider as PostHogReactProvider } from "posthog-js/react";
import type { ReactNode } from "react";

export function PostHogProvider({ children }: { children: ReactNode }) {
  return <PostHogReactProvider client={posthog}>{children}</PostHogReactProvider>;
}
`;

const PROVIDER_STARTS_POSTHOG = `"use client";

import posthog from "posthog-js";
import { PostHogProvider as PostHogReactProvider } from "posthog-js/react";
import { type ReactNode, useEffect } from "react";
import { startPostHog } from "@/lib/${CLIENT_INIT_FILE}";

export function PostHogProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    startPostHog();
  }, []);

  return <PostHogReactProvider client={posthog}>{children}</PostHogReactProvider>;
}
`;

export function providerSource(settings: PosthogSettings): string {
  return settings.initLocation === POSTHOG_INIT_LOCATION.provider
    ? PROVIDER_STARTS_POSTHOG
    : PROVIDER_CONTEXT_ONLY;
}

export function serverSource(settings: PosthogSettings): string {
  return `import { PostHog } from "posthog-node";
import { loadEnv } from "@anbase/env";
import { z } from "zod";

const env = loadEnv(
  z.object({
    ${POSTHOG_ENV.serverKey}: z.string().default(""),
    ${POSTHOG_ENV.serverHost}: z.string().default("${settings.apiHost}"),
  }),
);

let client: PostHog | undefined;

// Null when unconfigured rather than throwing: analytics must never be the
// reason a request fails.
export function getPostHog(): PostHog | null {
  if (env.${POSTHOG_ENV.serverKey} === "") return null;
  client ??= new PostHog(env.${POSTHOG_ENV.serverKey}, { host: env.${POSTHOG_ENV.serverHost} });
  return client;
}

export async function shutdownPostHog(): Promise<void> {
  if (!client) return;
  await client.shutdown();
  client = undefined;
}
`;
}
