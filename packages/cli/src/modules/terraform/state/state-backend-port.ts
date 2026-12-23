import type { BootstrapContribution, ProviderSpecs } from "../adapter";
import type { HclBlock } from "../hcl";
import type { RootParts } from "../parts";
import type { TerraformSettings } from "../settings";

/** The keys-dir names of one state key's two halves. */
export interface StateKeyNames {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** A root's read-only and read-write state keys, by keys-dir name. */
export interface StateKeyPair {
  readonly ro: StateKeyNames;
  readonly rw: StateKeyNames;
}

/** Where the environment roots keep their state, and how the scripts reach it. */
export interface StateBackendAdapter {
  /** What choosing this adapter adds, for the answer's description. */
  readonly summary: string;
  /** It can give an environment a state bucket and keys of its own (stateScope=environment). */
  readonly ownBuckets: boolean;
  readonly providers: ProviderSpecs;
  /** The values the `state:<region>` answer takes; undefined: any region id. */
  readonly regionValues: readonly string[] | undefined;
  /** An environment root's `backend` block; undefined keeps state in a local file. */
  backendBlock(
    settings: TerraformSettings,
    environment: string,
  ): HclBlock | undefined;
  /** What bootstrap creates so the roots have somewhere to keep state; undefined when nothing. */
  bootstrap(settings: TerraformSettings): BootstrapContribution | undefined;
  /** What bootstrap keeps while another backend is selected, so a resource this one created is let go of, not destroyed; undefined when it created none. */
  released(settings: TerraformSettings): RootParts | undefined;
  /** bash snippets `bin/tf` runs before terraform, using its `key`/`has_key`/`require_key` helpers; a snippet two adapters share is run once. */
  tfEnvironment(settings: TerraformSettings): readonly string[];
  /** The keys-dir state keys an environment root reads; undefined when the state credentials come from elsewhere. */
  stateKeys(
    settings: TerraformSettings,
    environment: string,
  ): StateKeyPair | undefined;
}
