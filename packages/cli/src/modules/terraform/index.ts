import { posix } from "node:path";
import {
  type Answers,
  CTX_TARGET,
  type Ctx,
  type ProjectView,
  readManifest,
  type SiblingEvent,
} from "@anbase/scaffold";
import { AnswerError, type RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { deleteGenerated, replaceGenerated } from "../generated";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { type TerraformAnswers, terraformAnswerSpecs } from "./answers";
import { TERRAFORM_MODULE_ID } from "./constants";
import { checkNewDestroys, ownerNotes } from "./guards";
import {
  droppedParts,
  droppedStateBuckets,
  KEPT_ANSWERS,
  keptEntries,
  recordKept,
  recordRetainedState,
  renderedAgain,
  splitEntry,
  stateBucketsBack,
  tidyKept,
} from "./kept";
import {
  isObserved,
  type SiblingAnswers,
  type SiblingChange,
  siblingAnswers,
  TERRAFORM_OBSERVES,
} from "./siblings";
import { partAddress, renderTree, type TerraformTree } from "./tree";

const MODULE_VERSION = "0.3.1";

const NOTHING_RENDERED: TerraformTree = {
  files: new Map(),
  roots: new Set(),
  environmentRoots: new Map(),
  bootstrapRoot: undefined,
  remoteState: false,
  stateInBootstrap: false,
  rendered: new Map(),
  retained: new Map(),
  destroying: new Map(),
  stateBuckets: new Set(),
  retainedState: new Set(),
  synced: [],
  warnings: [],
};

/** What anbase wrote last time; `unreadable` when the recorded answers no longer render. */
interface PreviousTree {
  readonly tree: TerraformTree;
  readonly unreadable: boolean;
}

// Only files still reading exactly what anbase wrote are rewritten, so a tree
// that no longer renders leaves every existing file as it is.
function renderedBefore(
  appName: string,
  answers: Answers | undefined,
  siblings: SiblingAnswers,
): PreviousTree {
  if (answers === undefined)
    return { tree: NOTHING_RENDERED, unreadable: false };
  try {
    return { tree: renderTree(appName, answers, siblings), unreadable: false };
  } catch {
    return { tree: NOTHING_RENDERED, unreadable: true };
  }
}

// The sibling answers terraform last rendered with in this run. When terraform
// is applied after its siblings, the runner has it react to each one with no
// previous answers, as for a newcomer, though its own apply already rendered
// them; without this record the "before" tree would drop a sibling it had.
const renderedSiblings = new WeakMap<Ctx, SiblingAnswers>();

function previousRender(
  ctx: Ctx,
  answers: Answers | undefined,
  change?: SiblingChange,
): PreviousTree {
  const siblings =
    renderedSiblings.get(ctx) ?? siblingAnswers(ctx.manifest, change);
  return renderedBefore(ctx.appName, answers, siblings);
}

const UNREADABLE = `${TERRAFORM_MODULE_ID}: the tree the recorded answers describe no longer renders, so anbase cannot tell which resources leave a root`;
const UNREADABLE_FIX = `${UNREADABLE}. Fix the terraform answers first (anbase add ${TERRAFORM_MODULE_ID} --force --answer ...), then re-run this command.`;

function comesBackWarning(next: TerraformTree, entry: string): string {
  const [environment, part] = splitEntry(entry);
  const root = next.environmentRoots.get(environment) ?? environment;
  return `${TERRAFORM_MODULE_ID}: ${root} manages ${partAddress(part)} (${part}) again. If an apply already ran with its removed block, terraform no longer tracks those resources: import them (bash <dir>/bin/tf -chdir=${root} import ...) before the next apply, or it creates new ones.`;
}

interface KeptTree {
  readonly tree: TerraformTree;
  /** A copy of the answers with `retained` and `release` brought up to date. */
  readonly answers: Answers;
  /** The parts that came back, and so left `retained`. */
  readonly back: readonly string[];
}

// A part whose resources leave a root is recorded in `retained`: the root
// keeps its provider configuration and a removed block, since terraform needs
// both to let go of what is still in state. A part that comes back is
// forgotten, release included, so a later departure starts guarded again.
function keptTree(
  appName: string,
  recorded: Readonly<Answers>,
  previous: TerraformTree,
  siblings: SiblingAnswers,
): KeptTree {
  const answers: Answers = { ...recorded };
  tidyKept(answers);
  const next = renderTree(appName, answers, siblings);
  const dropped = droppedParts(previous, next);
  const back = renderedAgain(answers, next);
  const droppedState = droppedStateBuckets(previous, next);
  const stateBack = stateBucketsBack(answers, next);
  const unchanged =
    !dropped.length &&
    !back.length &&
    !droppedState.length &&
    !stateBack.length;
  if (unchanged) return { tree: next, answers, back };
  recordKept(answers, dropped, back);
  recordRetainedState(answers, droppedState, stateBack);
  return { tree: renderTree(appName, answers, siblings), answers, back };
}

// Updates `answers` in place: the runner records the object it passed.
function keepDropped(
  ctx: Ctx,
  answers: Answers,
  previous: TerraformTree,
  change?: SiblingChange,
): TerraformTree {
  const siblings = siblingAnswers(ctx.manifest, change);
  const kept = keptTree(ctx.appName, answers, previous, siblings);
  for (const key of Object.values(KEPT_ANSWERS)) {
    answers[key] = kept.answers[key];
  }
  const { tree, back } = kept;
  renderedSiblings.set(ctx, siblings);
  if (ctx.target === CTX_TARGET.disk) {
    for (const entry of back) {
      warn(
        ctx,
        MODULE_WARNING_CODE.TERRAFORM_IMPORT_REQUIRED,
        comesBackWarning(tree, entry),
      );
    }
  }
  return tree;
}

// One command re-renders once per observed sibling, so a warning is printed
// once per run. An upgrade renders partial module sets in a scratch dir, whose
// warnings describe states the project never has, so only a disk run reports.
const reported = new WeakMap<Ctx, Set<string>>();

function reportWarnings(
  ctx: Ctx,
  next: TerraformTree,
  previous: TerraformTree,
): void {
  if (ctx.target !== CTX_TARGET.disk) return;
  const seen = reported.get(ctx) ?? new Set<string>();
  reported.set(ctx, seen);
  const warnings = [...next.warnings, ...rootWarnings(next, previous)];
  for (const warning of warnings) {
    if (previous.warnings.includes(warning) || seen.has(warning)) continue;
    seen.add(warning);
    warn(ctx, MODULE_WARNING_CODE.TERRAFORM_REVIEW, warning);
  }
}

function droppedRoots(
  next: TerraformTree,
  previous: TerraformTree,
): Set<string> {
  return new Set([...previous.roots].filter((root) => !next.roots.has(root)));
}

/** Where a root that is no longer generated went, when it only moved (a `dir` or `envsDir` change). */
function movedTo(
  root: string,
  next: TerraformTree,
  previous: TerraformTree,
): { readonly to: string; readonly localState: boolean } | undefined {
  if (root === previous.bootstrapRoot && next.bootstrapRoot !== undefined) {
    return { to: next.bootstrapRoot, localState: true };
  }
  for (const [environment, path] of previous.environmentRoots) {
    const to = next.environmentRoots.get(environment);
    if (path === root && to !== undefined) {
      return { to, localState: !next.remoteState };
    }
  }
  return undefined;
}

function rootWarning(
  root: string,
  next: TerraformTree,
  previous: TerraformTree,
): string {
  const moved = movedTo(root, next, previous);
  if (moved === undefined) {
    return `${root} is no longer generated and was left in place, with the shared modules and scripts it uses: run terraform destroy there if its resources should go, then delete the directory.`;
  }
  if (moved.localState) {
    return `${root} moved to ${moved.to}. Its state is the terraform.tfstate in ${root}: move that file into ${moved.to} before running terraform there, then delete ${root}. Never run terraform in both.`;
  }
  return `${root} moved to ${moved.to}, which uses the same remote state: never run terraform in ${root} (a destroy there destroys what ${moved.to} manages). Initialise ${moved.to} with bin/tf -chdir=${moved.to} init, then delete ${root}.`;
}

function rootWarnings(next: TerraformTree, previous: TerraformTree): string[] {
  const warnings = [...droppedRoots(next, previous)].map((root) =>
    rootWarning(root, next, previous),
  );
  const bucketLeft =
    previous.stateInBootstrap &&
    !next.stateInBootstrap &&
    next.bootstrapRoot !== undefined;
  if (bucketLeft) {
    warnings.push(
      `${TERRAFORM_MODULE_ID}: ${next.bootstrapRoot} no longer manages the state bucket: its removed block lets go of it (destroyed only while preventDestroy leaves the state bucket unguarded). Move the state of every root off it before running that apply.`,
    );
  }
  return warnings;
}

// While a root it no longer generates is kept, that root still sources the
// shared modules and runs the scripts, so nothing outside the roots that are
// still generated is deleted.
function deletable(
  path: string,
  next: TerraformTree,
  dropped: ReadonlySet<string>,
): boolean {
  if (next.files.has(path)) return false;
  if (!dropped.size) return true;
  return next.roots.has(posix.dirname(path));
}

// An existing file is rewritten only while it still reads what anbase wrote
// last time. State, lock files and anything else in the directory stay.
async function syncTree(
  ctx: Ctx,
  next: TerraformTree,
  previous: TerraformTree,
): Promise<void> {
  reportWarnings(ctx, next, previous);
  for (const [path, content] of next.files) {
    if (!(await ctx.exists(path))) {
      await ctx.write(path, content);
      continue;
    }
    const before = previous.files.get(path);
    await replaceGenerated(
      ctx,
      path,
      before === undefined ? [] : [before],
      content,
    );
  }
  const dropped = droppedRoots(next, previous);
  for (const [path, content] of previous.files) {
    if (!deletable(path, next, dropped)) continue;
    await deleteGenerated(ctx, path, content);
  }
}

async function syncWithSibling(
  ctx: Ctx,
  previous: PreviousTree,
  change?: SiblingChange,
): Promise<void> {
  const entry = ctx.manifest.modules[TERRAFORM_MODULE_ID];
  if (entry === undefined) return;
  if (previous.unreadable) throw new Error(UNREADABLE_FIX);
  entry.answers ??= {};
  const next = keepDropped(ctx, entry.answers, previous.tree, change);
  await syncTree(ctx, next, previous.tree);
}

async function planUpgrade(
  project: ProjectView,
  answers: Answers,
): Promise<readonly string[]> {
  const recorded = await readManifest(project.cwd);
  const entry = recorded?.modules[TERRAFORM_MODULE_ID];
  if (recorded === null || entry === undefined) return [];
  const previous = renderedBefore(
    project.appName,
    entry.answers ?? {},
    siblingAnswers(recorded),
  );
  if (previous.unreadable) {
    return [`${UNREADABLE}; check each root's terraform plan for destroys.`];
  }
  const next = renderTree(
    project.appName,
    answers,
    siblingAnswers(project.manifest),
  );
  checkStateBuckets(previous.tree, next, answers);
  const dropped = droppedParts(previous.tree, next);
  if (!dropped.length) {
    checkNewDestroys(previous.tree, next, answers);
    return ownerNotes(project.appName, entry.answers, answers);
  }
  const retained = [
    ...new Set([...keptEntries(answers, KEPT_ANSWERS.retained), ...dropped]),
  ].join(",");
  throw new Error(
    `${TERRAFORM_MODULE_ID}: this upgrade takes ${dropped.join(", ")} out of their roots' config. Pass --answer ${TERRAFORM_MODULE_ID}.${KEPT_ANSWERS.retained}=${retained} in the same run: those roots then keep the provider configuration and a removed block, so the next apply stops managing the resources and leaves them in place (to destroy one instead, also pass ${TERRAFORM_MODULE_ID}.${KEPT_ANSWERS.release}=<env>:<part>).`,
  );
}

function checkStateBuckets(
  previous: TerraformTree,
  next: TerraformTree,
  answers: Answers,
): void {
  const dropped = droppedStateBuckets(previous, next);
  if (!dropped.length) return;
  const retainedState = [
    ...new Set([
      ...keptEntries(answers, KEPT_ANSWERS.retainedState),
      ...dropped,
    ]),
  ].join(",");
  throw new AnswerError(
    `${TERRAFORM_MODULE_ID}: this upgrade takes the state bucket of ${dropped.join(", ")} out of bootstrap, whose next apply would destroy it with the state in it. Pass --answer ${TERRAFORM_MODULE_ID}.${KEPT_ANSWERS.retainedState}=${retainedState} in the same run: bootstrap then keeps a removed block, so its apply lets go of the bucket and leaves it in place. Move that state first (state pull, then state push once the root reads its new bucket).`,
  );
}

function pendingForgetsWarning(answers: Answers): string | undefined {
  const pending = keptEntries(answers, KEPT_ANSWERS.retained);
  if (!pending.length) return undefined;
  return `${TERRAFORM_MODULE_ID}: ${pending.join(", ")} still had removed blocks waiting for an apply; without them those resources stay in each root's state, and a root rebuilt later would destroy them. Run each root's apply before removing the module, or re-add it and keep terraform.${KEPT_ANSWERS.retained}.`;
}

// A sibling hook refuses when the tree anbase wrote last no longer renders;
// an apply of terraform itself only warns.
function checkRender({ before, after, applying }: RenderCheck): void {
  const entry = after.manifest.modules[TERRAFORM_MODULE_ID];
  if (entry === undefined) return;
  const previous = renderedBefore(
    before.appName,
    before.manifest.modules[TERRAFORM_MODULE_ID]?.answers,
    siblingAnswers(before.manifest),
  );
  if (previous.unreadable && !applying) throw new AnswerError(UNREADABLE_FIX);
  const kept = keptTree(
    after.appName,
    entry.answers ?? {},
    previous.tree,
    siblingAnswers(after.manifest),
  );
  checkNewDestroys(previous.tree, kept.tree, kept.answers);
}

const terraformModule: BuiltInModule<TerraformAnswers> = {
  id: TERRAFORM_MODULE_ID,
  name: "Terraform",
  description:
    "A Terraform tree for the project's cloud resources: one root per environment with its own state (R2, S3 or local), a bootstrap root that creates the state bucket and issues one scoped Cloudflare token per job, a Neon project per environment with the app role created through SQL, and Worker shells, a Hyperdrive and an R2 bucket for the Workers modules present. Scripts load credentials from a keys dir and record each environment's Hyperdrive id and bucket as db and storage answers. Nothing is applied: terraform apply stays the owner's step.",
  category: "devops",
  version: MODULE_VERSION,
  requires: ["base"],
  observes: TERRAFORM_OBSERVES,
  defaultEnabled: false,
  answerSpecs: terraformAnswerSpecs,
  checkRender,

  async apply(ctx: Ctx, answers: TerraformAnswers) {
    const previous = previousRender(
      ctx,
      ctx.manifest.modules[TERRAFORM_MODULE_ID]?.answers,
    );
    if (previous.unreadable && ctx.target === CTX_TARGET.disk) {
      warn(
        ctx,
        MODULE_WARNING_CODE.TERRAFORM_REVIEW,
        `${UNREADABLE}; check each root's terraform plan for destroys.`,
      );
    }
    // The runner records this same object, so a part kept here is recorded.
    const next = keepDropped(ctx, answers, previous.tree);
    if (!previous.unreadable && ctx.target === CTX_TARGET.disk) {
      const recorded = ctx.manifest.modules[TERRAFORM_MODULE_ID]?.answers;
      for (const note of ownerNotes(ctx.appName, recorded, answers)) {
        warn(ctx, MODULE_WARNING_CODE.TERRAFORM_OWNER_STEP, note);
      }
    }
    await syncTree(ctx, next, previous.tree);
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (!isObserved(sibling.id)) return;
    const answers = ctx.manifest.modules[TERRAFORM_MODULE_ID]?.answers;
    const before = { id: sibling.id, answers: sibling.previousAnswers };
    await syncWithSibling(ctx, previousRender(ctx, answers, before));
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (!isObserved(sibling.id)) return;
    const answers = ctx.manifest.modules[TERRAFORM_MODULE_ID]?.answers;
    await syncWithSibling(ctx, previousRender(ctx, answers), {
      id: sibling.id,
      answers: undefined,
    });
  },

  async revert(ctx: Ctx, answers: TerraformAnswers) {
    const { tree } = previousRender(ctx, answers);
    warn(
      ctx,
      MODULE_WARNING_CODE.DATA_KEPT,
      `${TERRAFORM_MODULE_ID}: removing the generated files destroys no resource, and each root's state and .terraform directory stay; run terraform destroy in ${[...tree.roots].join(", ")} first if the resources should go.`,
    );
    const pending = pendingForgetsWarning(answers);
    if (pending !== undefined) {
      warn(ctx, MODULE_WARNING_CODE.TERRAFORM_STATE_PENDING, pending);
    }
    for (const [path, content] of tree.files) {
      if (!(await ctx.exists(path))) continue;
      if (!(await deleteGenerated(ctx, path, content))) {
        warn(
          ctx,
          MODULE_WARNING_CODE.REMOVED_FILE_KEPT,
          `${path} has local changes; leaving it in place.`,
        );
      }
    }
  },

  upgrade: {
    plan: planUpgrade,
    apply: async () => {},
  },

  // A root the answers stop generating may still hold live resources in its
  // state, so its files and the shared modules and scripts it uses stay.
  retainsDropped: () => true,
};

export default terraformModule;
