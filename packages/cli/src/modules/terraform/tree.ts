import type { Answers } from "@anbase/scaffold";
import type {
  BootstrapContribution,
  PartOwner,
  RenderedParts,
  SyncedOutput,
} from "./adapter";
import { edgeOwner, partOwner } from "./catalog";
import { ROOT_DIRS, TERRAFORM_MODULE_ID } from "./constants";
import { DATABASE_ADAPTERS } from "./database";
import { EDGE_ADAPTERS, type EdgeAdapter } from "./edge";
import { attr, block, expr } from "./hcl";
import {
  IMPORT_ANSWERS,
  type ImportTarget,
  importItems,
  rootImports,
} from "./imports";
import {
  mergeParts,
  NO_PARTS,
  type RootParts,
  rootFiles,
  type TreeFiles,
} from "./parts";
import { valueIn } from "./per-environment";
import {
  type EnvironmentPlan,
  type TerraformPlan,
  terraformPlan,
} from "./plan";
import {
  ciKeysScript,
  gitignore,
  SCRIPT_NAMES,
  type SyncedAnswer,
  syncAnswersScript,
  tfScript,
  writeTokenKeysScript,
} from "./scripts";
import { resolveTerraformSettings, type TerraformSettings } from "./settings";
import { type SiblingAnswers, siblingFacts } from "./siblings";
import { STATE_BACKEND_ADAPTERS } from "./state";
import { isolatedStateEnvironments } from "./state-scope";

export interface TerraformTree {
  /** Contents by path from the project root. */
  readonly files: ReadonlyMap<string, string>;
  /** Each root's directory from the project root: bootstrap and every environment. */
  readonly roots: ReadonlySet<string>;
  /** The root directory of each environment, from the project root. */
  readonly environmentRoots: ReadonlyMap<string, string>;
  /** The bootstrap root's directory, when there is one. */
  readonly bootstrapRoot: string | undefined;
  /** Environment roots keep their state outside their directory. */
  readonly remoteState: boolean;
  /** Bootstrap's config holds the state bucket. */
  readonly stateInBootstrap: boolean;
  /** The parts each environment renders. */
  readonly rendered: RenderedParts;
  /** The parts each environment keeps provider configuration for without rendering them. */
  readonly retained: RenderedParts;
  /** The kept parts whose removed block destroys them on the next apply. */
  readonly destroying: RenderedParts;
  /** Environments whose own state bucket bootstrap creates. */
  readonly stateBuckets: ReadonlySet<string>;
  /** Environments whose own state bucket bootstrap lets go of. */
  readonly retainedState: ReadonlySet<string>;
  /** Root outputs other modules' answers take, as bin/sync-answers records them. */
  readonly synced: readonly SyncedAnswer[];
  readonly warnings: readonly string[];
}

export function environmentRootDir(
  settings: TerraformSettings,
  environment: string,
): string {
  return `${settings.envsDir}/${environment}`;
}

interface EnvironmentRoots {
  readonly files: TreeFiles;
  readonly rendered: Map<string, Set<string>>;
  readonly retained: Map<string, Set<string>>;
  readonly destroying: Map<string, Set<string>>;
  readonly synced: ReadonlyMap<string, SyncedAnswer>;
  readonly warnings: readonly string[];
}

function ownerOf(part: string): PartOwner {
  const owner = partOwner(part);
  if (owner === undefined) {
    throw new Error(`${TERRAFORM_MODULE_ID}: no adapter renders ${part}.`);
  }
  return owner;
}

function addSynced(
  synced: Map<string, SyncedAnswer>,
  environment: EnvironmentPlan,
  outputs: readonly SyncedOutput[],
): void {
  for (const { answer, output } of outputs) {
    const known = synced.get(answer);
    const roots = [...(known?.roots ?? []), environment];
    synced.set(answer, { answer, output, roots });
  }
}

// Losing a guard is never a side effect: a kept part is destroyed only when
// release names it or its environment is unguarded already, and only when
// its owner can still reach it from what the root renders.
function destroysKept(
  settings: TerraformSettings,
  environment: string,
  part: string,
  rendered: ReadonlySet<string>,
): boolean {
  if (!ownerOf(part).destroyable(part, rendered)) return false;
  const released = settings.release.get(environment)?.has(part) === true;
  return released || !valueIn(settings.preventDestroy, environment);
}

/** The module address a part lives at. */
export function partAddress(part: string): string {
  return `module.${ownerOf(part).moduleOf(part)}`;
}

function keptPart(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
  part: string,
  rendered: ReadonlySet<string>,
): RootParts {
  const owner = ownerOf(part);
  const removed = block(
    "removed",
    [],
    [
      attr("from", expr(partAddress(part))),
      block(
        "lifecycle",
        [],
        [
          attr(
            "destroy",
            destroysKept(settings, environment.environment, part, rendered),
          ),
        ],
      ),
    ],
  );
  return mergeParts(owner.retained(settings, environment, part, rendered), {
    ...NO_PARTS,
    main: [removed],
  });
}

function keptWarning(
  settings: TerraformSettings,
  environment: string,
  part: string,
  rendered: ReadonlySet<string>,
): string {
  const root = `${settings.dir}/${environmentRootDir(settings, environment)}`;
  const module = partAddress(part);
  const entry = `${environment}:${part}`;
  const retire = `Once that apply has run, drop ${entry} from ${TERRAFORM_MODULE_ID}.retained.`;
  if (destroysKept(settings, environment, part, rendered)) {
    return `${TERRAFORM_MODULE_ID}: the next apply in ${root} destroys ${module} (${part}), since ${TERRAFORM_MODULE_ID}.release names it or preventDestroy is off for ${environment}. ${retire}`;
  }
  return `${TERRAFORM_MODULE_ID}: ${root} no longer manages ${module} (${part}): the next apply stops tracking it and leaves it in place. ${retire} To destroy it instead, add ${entry} to ${TERRAFORM_MODULE_ID}.release first.`;
}

function environmentRoots(
  settings: TerraformSettings,
  plan: TerraformPlan,
): EnvironmentRoots {
  const database = DATABASE_ADAPTERS[settings.database];
  const edge = EDGE_ADAPTERS[settings.edge];
  const state = STATE_BACKEND_ADAPTERS[settings.stateBackend];
  const out = {
    files: new Map<string, string>(),
    rendered: new Map<string, Set<string>>(),
    retained: new Map<string, Set<string>>(),
    destroying: new Map<string, Set<string>>(),
    synced: new Map<string, SyncedAnswer>(),
    warnings: [] as string[],
  } satisfies EnvironmentRoots;
  for (const environment of plan.environments) {
    const name = environment.environment;
    const databaseRoot = database.environmentRoot(settings, plan, environment);
    const edgeRoot = edge.environmentRoot(
      settings,
      environment,
      databaseRoot.origin,
    );
    const rendered = new Set([...databaseRoot.rendered, ...edgeRoot.rendered]);
    const kept = [...(settings.retained.get(name) ?? [])].filter(
      (part) => !rendered.has(part),
    );
    const keptParts = kept.map((part) =>
      keptPart(settings, environment, part, rendered),
    );
    const imports = rootImports(
      settings.imports.filter((entry) => entry.environment === name),
      rendered,
      (part, id) => ownerOf(part).importTarget(plan, environment, part, id),
      (part) => `${name}:${part}`,
    );
    const root = rootFiles(
      settings,
      environmentRootDir(settings, name),
      mergeParts(
        databaseRoot.parts,
        edgeRoot.parts,
        ...keptParts,
        importParts(imports.targets),
      ),
      state.backendBlock(settings, name),
    );
    for (const [path, content] of root) out.files.set(path, content);
    out.rendered.set(name, rendered);
    out.retained.set(name, new Set(kept));
    out.destroying.set(
      name,
      new Set(
        kept.filter((part) => destroysKept(settings, name, part, rendered)),
      ),
    );
    out.warnings.push(
      ...databaseRoot.warnings,
      ...edgeRoot.warnings,
      ...kept.map((part) => keptWarning(settings, name, part, rendered)),
      ...imports.warnings,
    );
    addSynced(out.synced, environment, edgeRoot.synced);
  }
  return out;
}

// The selected edge adapter is always asked, so it checks its token answers.
function edgeUses(
  settings: TerraformSettings,
  roots: EnvironmentRoots,
): Map<EdgeAdapter, Set<string>> {
  const uses = new Map<EdgeAdapter, Set<string>>([
    [EDGE_ADAPTERS[settings.edge], new Set()],
  ]);
  for (const parts of [
    ...roots.rendered.values(),
    ...roots.retained.values(),
  ]) {
    for (const part of parts) {
      const owner = edgeOwner(part);
      if (owner === undefined) continue;
      const used = uses.get(owner) ?? new Set<string>();
      used.add(part);
      uses.set(owner, used);
    }
  }
  return uses;
}

function bootstrapContributions(
  settings: TerraformSettings,
  roots: EnvironmentRoots,
): BootstrapContribution[] {
  const contributions: (BootstrapContribution | undefined)[] = [
    STATE_BACKEND_ADAPTERS[settings.stateBackend].bootstrap(settings),
  ];
  for (const [edge, used] of edgeUses(settings, roots)) {
    contributions.push(edge.bootstrap(settings, used));
  }
  return contributions.filter(
    (contribution): contribution is BootstrapContribution =>
      contribution !== undefined,
  );
}

function credentialOwners(
  settings: TerraformSettings,
  roots: EnvironmentRoots,
): { tfEnvironment(settings: TerraformSettings): readonly string[] }[] {
  const owners: PartOwner[] = [
    EDGE_ADAPTERS[settings.edge],
    DATABASE_ADAPTERS[settings.database],
  ];
  for (const parts of roots.retained.values()) {
    for (const part of parts) {
      const owner = ownerOf(part);
      if (!owners.includes(owner)) owners.push(owner);
    }
  }
  return [STATE_BACKEND_ADAPTERS[settings.stateBackend], ...owners];
}

function scriptFiles(
  settings: TerraformSettings,
  roots: EnvironmentRoots,
  bootstrap: readonly BootstrapContribution[],
): TreeFiles {
  const snippets = new Set(
    credentialOwners(settings, roots).flatMap((owner) =>
      owner.tfEnvironment(settings),
    ),
  );
  const bin = (name: string) => `${ROOT_DIRS.bin}/${name}`;
  const files: TreeFiles = new Map([
    [bin(SCRIPT_NAMES.tf), tfScript(settings, [...snippets])],
    [bin(SCRIPT_NAMES.ciKeys), ciKeysScript(settings)],
  ]);
  const keys = writeTokenKeysScript(settings, bootstrap);
  if (keys !== undefined) files.set(bin(SCRIPT_NAMES.writeTokenKeys), keys);
  const sync = syncAnswersScript(settings, [...roots.synced.values()]);
  if (sync !== undefined) files.set(bin(SCRIPT_NAMES.syncAnswers), sync);
  return files;
}

// A backend no longer selected still lets go of what it created, as long as
// bootstrap can reach it with the providers it already configures.
function withReleasedState(
  settings: TerraformSettings,
  bootstrap: RootParts,
): RootParts {
  const released: RootParts[] = [];
  for (const [backend, adapter] of Object.entries(STATE_BACKEND_ADAPTERS)) {
    if (backend === settings.stateBackend) continue;
    const parts = adapter.released(settings);
    const reachable = parts?.providers.every((provider) =>
      bootstrap.providers.includes(provider),
    );
    if (parts !== undefined && reachable) released.push(parts);
  }
  return mergeParts(bootstrap, ...released);
}

const IMPORTS_FILE = "imports.tf";

function importParts(targets: readonly ImportTarget[]): RootParts {
  if (!targets.length) return NO_PARTS;
  return { ...NO_PARTS, files: { [IMPORTS_FILE]: importItems(targets) } };
}

/** Bootstrap's import blocks, from every contribution, and a warning for each entry none of them creates. */
function bootstrapImports(
  settings: TerraformSettings,
  bootstrap: readonly BootstrapContribution[],
): { readonly parts: RootParts; readonly warnings: string[] } {
  const claimed = new Map(
    bootstrap.flatMap((contribution) => [...contribution.imports]),
  );
  const warnings = settings.bootstrapImports
    .filter(({ item }) => !claimed.has(item))
    .map(
      ({ item }) =>
        `${TERRAFORM_MODULE_ID}: ${IMPORT_ANSWERS.bootstrap} names ${item}, which bootstrap does not create, so nothing imports it; drop the entry.`,
    );
  return { parts: importParts([...claimed.values()]), warnings };
}

// A hand-kept root sits beside the generated ones, never on top of one.
function checkExtraRoots(settings: TerraformSettings): void {
  const generated = [
    ROOT_DIRS.bootstrap,
    ...settings.environments.map((environment) =>
      environmentRootDir(settings, environment),
    ),
  ];
  const reserved: readonly string[] = Object.values(ROOT_DIRS);
  for (const root of settings.extraRoots) {
    const [first = ""] = root.path.split("/");
    const clash = generated.includes(root.path) || reserved.includes(first);
    if (clash) {
      throw new Error(
        `${TERRAFORM_MODULE_ID}: extraRoots puts ${root.name} at ${root.path}, which the generated tree uses; pick a directory of its own.`,
      );
    }
  }
}

function checkSomethingToManage(settings: TerraformSettings): void {
  const nothing =
    !EDGE_ADAPTERS[settings.edge].parts.length &&
    !DATABASE_ADAPTERS[settings.database].parts.length;
  if (nothing) {
    throw new Error(
      `${TERRAFORM_MODULE_ID}: edge ${settings.edge} and database ${settings.database} manage nothing, so Terraform has nothing to do; set ${TERRAFORM_MODULE_ID}.edge or ${TERRAFORM_MODULE_ID}.database.`,
    );
  }
}

/** Every file the module generates, from its answers and the observed modules' answers. Throws on an invalid answer. */
export function renderTree(
  appName: string,
  answers: Answers,
  siblings: SiblingAnswers,
): TerraformTree {
  const settings = resolveTerraformSettings(appName, answers);
  checkSomethingToManage(settings);
  checkExtraRoots(settings);
  const plan = terraformPlan(settings, siblingFacts(appName, siblings));
  const roots = environmentRoots(settings, plan);
  const bootstrap = bootstrapContributions(settings, roots);
  const adopted = bootstrapImports(settings, bootstrap);
  const bootstrapParts = withReleasedState(
    settings,
    mergeParts(
      ...bootstrap.map((contribution) => contribution.parts),
      adopted.parts,
    ),
  );
  const bootstrapRoot: TreeFiles = bootstrap.length
    ? rootFiles(settings, ROOT_DIRS.bootstrap, bootstrapParts, undefined)
    : new Map();
  const relative: TreeFiles = new Map([
    [".gitignore", gitignore()],
    ...bootstrapRoot,
    ...roots.files,
    ...DATABASE_ADAPTERS[settings.database].modules(settings, roots.rendered),
    ...EDGE_ADAPTERS[settings.edge].modules(settings, roots.rendered),
    ...scriptFiles(settings, roots, bootstrap),
  ]);
  const files = new Map<string, string>();
  for (const [path, content] of relative) {
    files.set(`${settings.dir}/${path}`, content);
  }
  const rootDirs = settings.environments.map((environment) =>
    environmentRootDir(settings, environment),
  );
  if (bootstrap.length) rootDirs.unshift(ROOT_DIRS.bootstrap);
  return {
    files,
    roots: new Set(rootDirs.map((root) => `${settings.dir}/${root}`)),
    environmentRoots: new Map(
      settings.environments.map((environment) => [
        environment,
        `${settings.dir}/${environmentRootDir(settings, environment)}`,
      ]),
    ),
    bootstrapRoot: bootstrap.length
      ? `${settings.dir}/${ROOT_DIRS.bootstrap}`
      : undefined,
    remoteState:
      STATE_BACKEND_ADAPTERS[settings.stateBackend].backendBlock(
        settings,
        settings.environments[0] ?? "",
      ) !== undefined,
    stateInBootstrap:
      STATE_BACKEND_ADAPTERS[settings.stateBackend].bootstrap(settings) !==
      undefined,
    rendered: roots.rendered,
    retained: roots.retained,
    destroying: roots.destroying,
    stateBuckets: new Set(
      STATE_BACKEND_ADAPTERS[settings.stateBackend].ownBuckets
        ? isolatedStateEnvironments(settings)
        : [],
    ),
    retainedState: new Set(settings.retainedState),
    synced: [...roots.synced.values()],
    warnings: [
      ...new Set([...plan.warnings, ...roots.warnings, ...adopted.warnings]),
    ],
  };
}
