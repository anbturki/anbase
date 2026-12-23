import {
  type FramingOptions,
  framingRules,
  type HeaderRule,
} from "./frame-headers";

export type NextConfigLike = Record<string, unknown>;

export const NEXT_CONFIG_PRESET = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
} as const;

export interface PresetOptions {
  /** Frame headers for rendered routes; `false` sends none. Default: deny every frame. */
  readonly framing?: FramingOptions;
}

// The project's own rule type (Next's `Header`), kept so the result still
// satisfies NextConfig.
type ProjectRule<TConfig> = TConfig extends {
  headers?: () => infer TResult;
}
  ? Awaited<TResult> extends readonly (infer TRule)[]
    ? TRule
    : never
  : never;

type PresetRules<TConfig> = (HeaderRule | ProjectRule<TConfig>)[];

// framing: false keeps the project's own headers() as it was, which may be
// synchronous.
export type PresetConfig<TConfig extends NextConfigLike> = Omit<
  TConfig,
  "headers"
> &
  typeof NEXT_CONFIG_PRESET & {
    headers?: () => Promise<PresetRules<TConfig>> | PresetRules<TConfig>;
  };

type HeadersFn<TRule> = () => Promise<readonly TRule[]> | readonly TRule[];

// Next types `headers` as a function returning the rule list; anything else
// under that key is not a headers function and is left as it is.
function isHeadersFn<TRule>(value: unknown): value is HeadersFn<TRule> {
  return typeof value === "function";
}

const STATIC_EXPORT = "export";

// A static export has no server to send headers, and Next.js warns about any
// headers() it is given (guides/static-exports, "Unsupported Features").
function isStaticExport(config: NextConfigLike): boolean {
  return config.output === STATIC_EXPORT;
}

// Next.js applies every matching rule in order and the last one setting a key
// wins (next-config-js/headers, "Header Overriding Behavior"), so the
// project's own rules go after the preset's and override it on the same key.
export function withPreset<TConfig extends NextConfigLike>(
  config: TConfig,
  options: PresetOptions = {},
): PresetConfig<TConfig> {
  const merged = { ...NEXT_CONFIG_PRESET, ...config };
  const framing = options.framing ?? {};
  if (framing === false || isStaticExport(config)) return merged;
  const presetRules = framingRules(framing);
  const own = config.headers;
  const projectHeaders = isHeadersFn<ProjectRule<TConfig>>(own)
    ? own
    : undefined;
  return {
    ...merged,
    async headers() {
      const projectRules = projectHeaders ? await projectHeaders() : [];
      return [...presetRules, ...projectRules];
    },
  };
}
