/** `component registry`: the shadcn registry files it writes (or would write), relative to the project. */
export type ComponentRegistryData = {
  out: string;
  files: readonly string[];
  /** The resolved catalog options, defaults filled in. */
  options: {
    namespace: string;
    name: string;
    homepage: string;
    url?: string;
  };
  /** With `--url`: the `components.json` entry that points the namespace at it. */
  componentsJson?: { registries: Record<string, string> };
  /** Files already in `out` with other content, which block the run without --force. */
  existing?: readonly string[];
  dryRun?: boolean;
  applied?: boolean;
};
