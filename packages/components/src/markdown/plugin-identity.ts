import type { StreamdownProps } from "streamdown";

export type MarkdownPluginList = NonNullable<StreamdownProps["rehypePlugins"]>;
type MarkdownPlugin = MarkdownPluginList[number];

const identities = new WeakMap<object, number>();
let nextIdentity = 0;

function identityOf(value: object): number {
  const known = identities.get(value);
  if (known !== undefined) return known;
  nextIdentity += 1;
  identities.set(value, nextIdentity);
  return nextIdentity;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function childrenOf(value: object): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (isPlainObject(value)) return Object.values(value);
  return null;
}

// The values JSON cannot tell apart: functions (dropped) and objects that are
// not plain data (a RegExp or a Map both serialise as `{}`).
export function opaqueValuesOf(value: unknown): object[] {
  if (typeof value === "function") return [value];
  if (typeof value !== "object" || value === null) return [];
  const children = childrenOf(value);
  if (children === null) return [value];
  return children.flatMap(opaqueValuesOf);
}

function entryIdentity(entry: MarkdownPlugin): number[] {
  if (!Array.isArray(entry)) return [identityOf(entry)];
  const [attacher, ...options] = entry;
  return [attacher, ...options.flatMap(opaqueValuesOf)].map(identityOf);
}

function markdownPluginIdentity() {}

// streamdown caches a processor under each plugin's function name plus its
// JSON options, so two anonymous plugins, or two option objects differing
// only by a function or RegExp, would share one. This no-op entry adds their
// identities to that key.
export function withPluginIdentity(
  plugins: MarkdownPluginList,
): MarkdownPluginList {
  if (!plugins.length) return plugins;
  const ids = plugins.map(entryIdentity);
  return [...plugins, [markdownPluginIdentity, { ids }]];
}
