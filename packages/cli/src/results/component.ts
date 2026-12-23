/** One registry component and the paths it writes, relative to the project. */
export type ComponentEntry = {
  id: string;
  files: readonly string[];
  /** Added because a requested component imports it. */
  prerequisite?: boolean;
};

/** `component add`: what it writes (or would write), and what it leaves alone. */
export type ComponentData = {
  components: ComponentEntry[];
  /** Prerequisites already present, left as they are. */
  skipped?: readonly string[];
  /** Files already present that block the run without --force. */
  existing?: readonly string[];
  /** npm packages installed into the write root (with noInstall: the ones it would install). */
  dependencies?: readonly string[];
  /** Packages the write root already declares, left at their own range. */
  declared?: readonly string[];
  /** `--dependency` specs that replaced the registry's own. */
  overrides?: readonly string[];
  /** `--no-install`: nothing was installed. */
  noInstall?: boolean;
  dryRun?: boolean;
  applied?: boolean;
};
