import type {
  DEPENDENCY_FIELDS,
  LinkStrategy,
  PackageJson,
  WorkspaceManager,
} from "@anbase/scaffold";
import type { PackageEdits } from "../package-json";

export type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

/** A workspace (`.` for the root) that declares a package, and the group declaring it. */
export interface Declaration {
  workspace: string;
  field: DependencyField;
  spec: string;
}

export interface InstalledPackage {
  version: string;
  /** The tarball's integrity, when the lockfile records one. */
  integrity?: string;
  /** The installed package.json, ranges resolved as published. */
  manifest: PackageJson;
}

export const RESOLUTION_STATUSES = ["linked", "split", "missing"] as const;
export type ResolutionStatus = (typeof RESOLUTION_STATUSES)[number];
export const RESOLUTION_STATUS = {
  linked: "linked",
  split: "split",
  missing: "missing",
} as const satisfies Record<string, ResolutionStatus>;

export interface Dependent {
  /** The dependent's real directory, relative to the project root (`""` for the root). */
  dir: string;
  status: ResolutionStatus;
  /** The directory it resolves the package to, relative to the project root (split only). */
  resolved?: string;
}

export interface DetachRequest {
  name: string;
  /** The declarations pointing at the copy. */
  declarations: readonly Declaration[];
  /** The registry spec each declaration gets back. */
  specFor(declaration: Declaration): string;
  /** A registry range the root link entry holds until it is removed. */
  linkRange: string;
  link: LinkStrategy;
  /** Deletes the copy, at the point in the sequence the manager needs it gone. */
  removeCopy(): Promise<void>;
}

/** Everything eject, upstream, reattach and doctor ask of the project's package manager. */
export interface WorkspaceManagerPort {
  readonly kind: WorkspaceManager;
  /** The lockfile an install rewrites, relative to the project root. */
  readonly lockfile: string;
  /** The one version the lockfile installs, with its installed package.json. */
  installed(name: string): Promise<InstalledPackage>;
  /** Whether the manager links a package placed in `dir` as a workspace member. */
  covers(dir: string): Promise<boolean>;
  /** Every workspace directory, relative to the project root, `.` (the root) first. Reads files only. */
  workspaces(): Promise<string[]>;
  /**
   * The directory `workspace` resolves `name` to, relative to the project
   * root and as linked (symlinks not followed); `undefined` when it has none
   * installed or `name` is not a package name. Never looks above the root;
   * reads files only.
   */
  resolve(name: string, workspace: string): Promise<string | undefined>;
  /** Every workspace declaring `name`, apart from `except`. */
  declarations(name: string, except?: string): Promise<Declaration[]>;
  /** Edits the package.json in `dir`, absolute. */
  editPackage(dir: string, edits: PackageEdits): Promise<void>;
  /** The spec that points a dependency at the workspace copy, as this manager writes it (`workspace:*` for Bun). */
  linkSpec(): string;
  /** Whether a declaration points at the workspace copy. */
  isLinked(declaration: Declaration): boolean;
  /** Whether the root package.json already has a `link` entry for `name`. */
  hasLink(name: string, link: LinkStrategy): Promise<boolean>;
  /** Points every declaration at the workspace copy and adds the root `link` entry. */
  attach(
    name: string,
    declarations: readonly Declaration[],
    link: LinkStrategy,
  ): Promise<void>;
  /** Puts back what `attach` changed, with the declarations' recorded specs. */
  restore(
    name: string,
    declarations: readonly Declaration[],
    link: LinkStrategy,
  ): Promise<void>;
  install(): Promise<void>;
  /** Moves every declaration to the published range and removes the copy, installing in the order the manager needs. */
  detach(request: DetachRequest): Promise<void>;
  /** The newest version the project's registry serves. */
  latestPublished(name: string): Promise<string>;
  /** Every installed package or workspace that declares `name`, and where it resolves it. */
  dependents(name: string, copyDir: string): Promise<Dependent[]>;
}
