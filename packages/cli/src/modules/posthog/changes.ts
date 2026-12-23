import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";

export const POSTHOG_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.2.0",
    summary:
      "posthog-js starts from src/instrumentation-client.ts, before the app is interactive, so short visits are recorded",
    steps: [
      "In apps/client, move posthog.init out of the provider's useEffect into src/lib/posthog-client.ts and import it from src/instrumentation-client.ts (Next.js 15.3+)",
      'Drop the posthog.__loaded guard, which is not public posthog-js API; pass defaults (e.g. "2026-05-30") and ui_host (e.g. "https://us.posthog.com")',
      "Keep the provider as <PostHogProvider client={posthog}> only, which never starts posthog-js",
    ],
  },
];
