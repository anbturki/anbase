import type { PartOwner, RenderedParts, RootContribution } from "../adapter";
import type { TreeFiles } from "../parts";
import type { EnvironmentPlan, TerraformPlan } from "../plan";
import type { TerraformSettings } from "../settings";

/** How a pooler reaches an environment's database: Terraform expressions for each origin field. */
export interface DatabaseOrigin {
  readonly scheme: string;
  readonly host: string;
  /** undefined: the pooler's default for the scheme. */
  readonly port: number | undefined;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  /** The login owns the schema: a runtime connecting as it can change the schema. */
  readonly asOwner: boolean;
}

export interface DatabaseRoot extends RootContribution {
  /** undefined: nothing for a pooler to connect to. */
  readonly origin: DatabaseOrigin | undefined;
}

/** Who hosts each environment's Postgres. */
export interface DatabaseAdapter extends PartOwner {
  /** What choosing this adapter adds, for the answer's description. */
  readonly summary: string;
  environmentRoot(
    settings: TerraformSettings,
    plan: TerraformPlan,
    environment: EnvironmentPlan,
  ): DatabaseRoot;
  /** Child modules for the parts the roots render, by path relative to the Terraform directory. */
  modules(settings: TerraformSettings, rendered: RenderedParts): TreeFiles;
}
