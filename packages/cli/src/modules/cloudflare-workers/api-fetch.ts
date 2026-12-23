import type { Ctx } from "@anbase/scaffold";
import { upgradeApplyLine } from "../answer-flag";
import { CLIENT_DIR, OPENNEXT_PACKAGE, REVERSE_PROXY_PACKAGE } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { isRecord } from "../workers";
import { CLOUDFLARE_WORKERS_MODULE_ID } from "../workers/module-id";
import { WRANGLER_CONFIG } from "./files";

export const API_FETCH_PATH = `${CLIENT_DIR}/src/lib/api-fetch.ts`;

export const NO_API_BINDING = "";

function bindsService(config: unknown, binding: string): boolean {
  if (!isRecord(config) || !Array.isArray(config.services)) return false;
  return config.services.some(
    (entry) => isRecord(entry) && entry.binding === binding,
  );
}

/**
 * wrangler.jsonc is written once, so an apply over an existing one leaves
 * out a service the answers now name; apiFetch would then throw at runtime.
 */
export async function warnUnboundApiService(
  ctx: Ctx,
  binding: string | undefined,
): Promise<void> {
  if (binding === undefined) return;
  const config: unknown = Bun.JSONC.parse(await ctx.read(WRANGLER_CONFIG));
  if (bindsService(config, binding)) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.MANUAL_STEP,
    `${WRANGLER_CONFIG} was left as it is and has no ${binding} service binding, which ${API_FETCH_PATH} uses; run ${upgradeApplyLine(CLOUDFLARE_WORKERS_MODULE_ID)} to write it.`,
    `Run ${upgradeApplyLine(CLOUDFLARE_WORKERS_MODULE_ID)} to write it.`,
  );
}

/** The apiFetch helper file for `binding`; none without one. */
export function apiFetchFiles(
  binding: string | undefined,
): ReadonlyMap<string, string> {
  if (binding === undefined) return new Map();
  return new Map([[API_FETCH_PATH, apiFetchSource(binding)]]);
}

/** Read leniently: a hand-edited recorded answer must not block a re-apply or removal. */
export function answeredApiBinding(
  answers: Readonly<Record<string, unknown>>,
): string | undefined {
  const raw = answers.apiBinding;
  if (typeof raw !== "string" || raw === NO_API_BINDING) return undefined;
  return raw;
}

/** `apps/client/src/lib/api-fetch.ts`: server-side fetch for the API, over its service binding on Workers. */
function apiFetchSource(binding: string): string {
  return `import { type ServiceBindingFetcher, serviceBindingFetch } from "${REVERSE_PROXY_PACKAGE}";
import { getCloudflareContext } from "${OPENNEXT_PACKAGE}";

const API_BINDING = "${binding}";

function isServiceBinding(value: unknown): value is ServiceBindingFetcher {
  return (
    typeof value === "object" &&
    value !== null &&
    "fetch" in value &&
    typeof value.fetch === "function"
  );
}

/**
 * fetch for the API from server code. On Workers it goes through the
 * API_BINDING service binding: a Worker's fetch cannot reach a route on its
 * own zone. Under next dev the API runs outside wrangler, where the
 * binding answers 503, so it goes over the network. Either way a redirect
 * comes back as it is unless init sets another redirect mode.
 */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const withDefaults: RequestInit = { redirect: "manual", ...init };
  if (process.env.NODE_ENV === "development") return fetch(input, withDefaults);
  const { env } = await getCloudflareContext({ async: true });
  const binding: unknown = Reflect.get(env, API_BINDING);
  if (!isServiceBinding(binding)) {
    throw new Error(\`wrangler.jsonc has no \${API_BINDING} service binding for this environment.\`);
  }
  return serviceBindingFetch(binding)(input, withDefaults);
}
`;
}
