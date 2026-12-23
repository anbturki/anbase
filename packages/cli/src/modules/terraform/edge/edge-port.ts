import type {
  BootstrapContribution,
  PartOwner,
  RenderedParts,
  RootContribution,
  SyncedOutput,
} from "../adapter";
import type { DatabaseOrigin } from "../database/database-port";
import type { TreeFiles } from "../parts";
import type { EnvironmentPlan } from "../plan";
import type { TerraformSettings } from "../settings";

export interface EdgeRoot extends RootContribution {
  /** Outputs of this root that other modules' answers take. */
  readonly synced: readonly SyncedOutput[];
}

/** Where the Workers run, with the resources they bind. */
export interface EdgeAdapter extends PartOwner {
  /** What choosing this adapter adds, for the answer's description. */
  readonly summary: string;
  /** The token jobs the `tokens` answer can name for this adapter. */
  readonly tokenJobs: readonly string[];
  environmentRoot(
    settings: TerraformSettings,
    environment: EnvironmentPlan,
    origin: DatabaseOrigin | undefined,
  ): EdgeRoot;
  /** Child modules for the parts the roots render, by path relative to the Terraform directory. */
  modules(settings: TerraformSettings, rendered: RenderedParts): TreeFiles;
  /**
   * What bootstrap creates for the roots and CI, given every part of this
   * adapter a root renders or keeps. Throws on answers it cannot meet.
   */
  bootstrap(
    settings: TerraformSettings,
    used: ReadonlySet<string>,
  ): BootstrapContribution | undefined;
}
