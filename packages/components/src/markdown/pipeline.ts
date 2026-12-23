import {
  defaultRehypePlugins,
  defaultRemarkPlugins,
  type StreamdownProps,
} from "streamdown";
import type { MarkdownBlockPolicy, MarkdownLabels } from "./constants";
import { isRecord } from "./guards";
import { rehypeDropEmptyFootnotes, rehypeLowercaseSchemes } from "./hast";
import { type MarkdownPluginList, withPluginIdentity } from "./plugin-identity";
import { rehypeRecordPathHrefs, rehypeRestorePathHrefs } from "./relative-href";
import {
  imageProtocolsOf,
  normalizeProtocols,
  RELATIVE_BASE_ORIGIN,
} from "./url";

type MarkdownPlugin = MarkdownPluginList[number];

// rehype-sanitize treats an empty protocol list as "allow every protocol".
const NO_PROTOCOL = "x-no-protocol";
const STREAMDOWN_GFM_KEY = "gfm";
const STREAMDOWN_SANITIZE_KEY = "sanitize";
const STREAMDOWN_HARDEN_KEY = "harden";

export interface MarkdownSecurityOptions {
  linkProtocols: readonly string[];
  linkOrigins: readonly string[];
  relativeLinks: boolean;
  blockedLinks: MarkdownBlockPolicy;
  imageOrigins: readonly string[];
  imageProtocols: readonly string[];
  blockedImages: MarkdownBlockPolicy;
  idPrefix: string;
}

function defaultTuple(name: string) {
  const entry = defaultRehypePlugins[name];
  if (!Array.isArray(entry)) {
    throw new Error(
      `streamdown's default "${name}" rehype plugin changed shape`,
    );
  }
  const [plugin, options]: [MarkdownPlugin, unknown] = [entry[0], entry[1]];
  return { plugin, options };
}

function orNone(protocols: string[]): string[] {
  return protocols.length ? protocols : [NO_PROTOCOL];
}

function sanitizeStep(options: MarkdownSecurityOptions): MarkdownPlugin {
  const { plugin, options: base } = defaultTuple(STREAMDOWN_SANITIZE_KEY);
  if (!isRecord(base)) {
    throw new Error("streamdown's default sanitize schema changed shape");
  }
  const baseProtocols = isRecord(base.protocols) ? base.protocols : {};
  const schema = {
    ...base,
    clobberPrefix: options.idPrefix,
    protocols: {
      ...baseProtocols,
      href: orNone(normalizeProtocols(options.linkProtocols)),
      src: orNone(imageProtocolsOf(options.imageProtocols)),
    },
  };
  return [plugin, schema];
}

function hardenStep(options: MarkdownSecurityOptions): MarkdownPlugin {
  const { plugin } = defaultTuple(STREAMDOWN_HARDEN_KEY);
  const linkPrefixes = options.relativeLinks
    ? [...options.linkOrigins, RELATIVE_BASE_ORIGIN]
    : [...options.linkOrigins];
  const protocols = [
    ...normalizeProtocols(options.linkProtocols),
    ...imageProtocolsOf(options.imageProtocols),
  ];
  return [
    plugin,
    {
      defaultOrigin: RELATIVE_BASE_ORIGIN,
      allowedLinkPrefixes: linkPrefixes,
      allowedImagePrefixes: [...options.imageOrigins],
      allowDataImages: false,
      allowedProtocols: protocols.map((protocol) => `${protocol}:`),
      linkBlockPolicy: options.blockedLinks,
      imageBlockPolicy: options.blockedImages,
    },
  ];
}

// Consumer plugins run first; sanitize and harden always run last.
export function buildRehypePlugins(
  extra: MarkdownPluginList,
  options: MarkdownSecurityOptions,
): MarkdownPluginList {
  return [
    ...withPluginIdentity(extra),
    rehypeDropEmptyFootnotes,
    rehypeLowercaseSchemes,
    sanitizeStep(options),
    rehypeRecordPathHrefs,
    hardenStep(options),
    rehypeRestorePathHrefs,
  ];
}

export function buildRemarkPlugins(
  gfm: boolean,
  extra: MarkdownPluginList,
): MarkdownPluginList {
  const base = Object.entries(defaultRemarkPlugins)
    .filter(([key]) => gfm || key !== STREAMDOWN_GFM_KEY)
    .map(([, plugin]) => plugin);
  return [...base, ...withPluginIdentity(extra)];
}

// Footnote ids are left bare here so sanitize adds `idPrefix` exactly once.
// Labels are strings, not functions: streamdown caches processors by a JSON
// key, which would drop a function and share one processor between labels.
export function buildRemarkRehypeOptions(
  labels: Pick<MarkdownLabels, "footnotes" | "footnoteBack">,
): NonNullable<StreamdownProps["remarkRehypeOptions"]> {
  return {
    clobberPrefix: "",
    footnoteLabel: labels.footnotes,
    footnoteBackLabel: labels.footnoteBack,
  };
}
