// Both sides are manifests read out of a tarball, so the only asymmetry is the
// `private: true` guard that scripts/publish.sh strips for the duration of a
// publish and that never reaches the registry.
const UNPUBLISHED_KEYS = ["private"] as const;

// A published package's devDependencies are never installed downstream - npm
// installs them only at the package's own root or via `npm link` - so drift
// there cannot reach a consumer. Reported, but it must not fail the check, or
// bumping any dev-only sibling (@anbase/config is one for all 27) turns every
// other package red for a difference nobody can observe.
const INERT_KEYS = ["devDependencies"] as const;

export interface ManifestDiff {
  readonly key: string;
  readonly local: string;
  readonly published: string;
  readonly inert: boolean;
}

export function diffManifests(
  local: Record<string, unknown>,
  published: Record<string, unknown>,
): ManifestDiff[] {
  const localFields = omit(local, UNPUBLISHED_KEYS);
  const publishedFields = omit(published, UNPUBLISHED_KEYS);

  const keys = new Set([
    ...Object.keys(localFields),
    ...Object.keys(publishedFields),
  ]);

  const diffs: ManifestDiff[] = [];
  for (const key of [...keys].sort()) {
    const localValue = canonical(localFields[key]);
    const publishedValue = canonical(publishedFields[key]);
    if (localValue !== publishedValue) {
      diffs.push({
        key,
        local: localValue,
        published: publishedValue,
        inert: (INERT_KEYS as readonly string[]).includes(key),
      });
    }
  }
  return diffs;
}

function omit(
  manifest: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const dropped = new Set<string>(keys);
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(manifest)) {
    if (!dropped.has(key)) {
      kept[key] = value;
    }
  }
  return kept;
}

// Key order carries no meaning in a manifest, so compare a canonical rendering
// rather than the value itself - otherwise a reordered package.json reads as a
// packaging change.
function canonical(value: unknown): string {
  if (value === undefined) {
    return "undefined";
  }
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  const entries = Object.entries(value).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  const rendered = entries.map(
    ([key, nested]) => `${JSON.stringify(key)}:${canonical(nested)}`,
  );
  return `{${rendered.join(",")}}`;
}
