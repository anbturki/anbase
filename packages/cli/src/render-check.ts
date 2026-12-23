import {
  type Answers,
  createLogger,
  createProjectView,
  type DeepReadonly,
  type FileDefaults,
  type FileOptionsByPath,
  type Manifest,
  type Module,
  type ProjectView,
  recordModule,
} from "@anbase/scaffold";
import {
  type AnswerableModule,
  AnswerError,
  checkRecordedAnswers,
  type RenderCheck,
} from "./answers";

export interface RenderCheckPlan {
  readonly cwd: string;
  readonly manifest: Manifest;
  /** Every loaded module. */
  readonly modules: readonly AnswerableModule[];
  /** The modules this run applies, in the order it applies them. */
  readonly applying?: readonly Module[];
  /** The answers each module in `applying` applies with. */
  readonly answers?: Readonly<Record<string, Answers>>;
  /** The module this run removes. */
  readonly removing?: string;
  /** The project's `anbase.config.ts` upgrade options, so a view lays files out as the run writes them. */
  readonly files?: FileOptionsByPath;
  readonly fileDefaults?: FileDefaults;
}

/** The modules `manifest` records that observe any of `ids`: the ones whose sibling hooks a change to them runs. */
export function observersOf(
  modules: readonly AnswerableModule[],
  manifest: DeepReadonly<Manifest>,
  ids: readonly string[],
): AnswerableModule[] {
  return modules.filter((module) => {
    if (manifest.modules[module.id] === undefined) return false;
    return module.observes?.some((id) => ids.includes(id)) ?? false;
  });
}

/** One module applied or removed, as the runner does it: its apply or revert, then its observers' hooks. */
interface Step {
  readonly moduleId: string;
  readonly applying: boolean;
  readonly before: Manifest;
  readonly after: Manifest;
}

function stepsOf(plan: RenderCheckPlan): Step[] {
  const steps: Step[] = [];
  let before = plan.manifest;
  for (const module of plan.applying ?? []) {
    const after = structuredClone(before);
    const answers = structuredClone(plan.answers?.[module.id] ?? {});
    recordModule(after, module.id, module.version, answers);
    steps.push({ moduleId: module.id, applying: true, before, after });
    before = after;
  }
  if (plan.removing !== undefined) {
    const after = structuredClone(before);
    delete after.modules[plan.removing];
    steps.push({ moduleId: plan.removing, applying: false, before, after });
  }
  return steps;
}

function checkedIn(
  plan: RenderCheckPlan,
  step: Step,
  observers: readonly AnswerableModule[],
): AnswerableModule[] {
  const own = plan.modules.filter(
    (module) => step.applying && module.id === step.moduleId,
  );
  return [...own, ...observers].filter(
    (module) => module.checkRender !== undefined,
  );
}

// Everything a step's apply and hooks read: the module applied, its
// observers, and every module either of them observes, since a hook reads
// its observed siblings' answers whether or not it declares checkRender.
function readIds(
  plan: RenderCheckPlan,
  step: Step,
  observers: readonly AnswerableModule[],
): string[] {
  const applied = plan.modules.filter(
    (module) => step.applying && module.id === step.moduleId,
  );
  const participants = [...applied, ...observers];
  const observed = participants.flatMap((module) => module.observes ?? []);
  return [...participants.map((module) => module.id), ...observed];
}

// A spec `check` reads other modules' answers, so its verdict can change
// from one step's manifest to the next; only check-free answers are
// validated once.
function readsManifest(module: AnswerableModule | undefined): boolean {
  const specs = Object.values(module?.answerSpecs ?? {});
  return specs.some((spec) => "check" in spec && spec.check !== undefined);
}

/** A module's `checkRender` refused a step; `moduleId` names it. */
export class RenderRefusedError extends AnswerError {
  constructor(
    readonly moduleId: string,
    message: string,
  ) {
    super(message);
  }
}

async function runCheck(
  module: AnswerableModule,
  check: RenderCheck,
): Promise<void> {
  try {
    await module.checkRender?.(check);
  } catch (err) {
    if (err instanceof AnswerError) {
      throw new RenderRefusedError(module.id, err.message);
    }
    const reason = err instanceof Error ? err.message : String(err);
    throw new RenderRefusedError(module.id, `${module.id}: ${reason}`);
  }
}

/**
 * Refuses, before anything is written, what the run's applies and sibling
 * hooks would refuse: one step per module applied or removed, in run order,
 * checking the recorded answers those hooks read, then each module's
 * `checkRender` against the manifest before and after that step.
 */
export async function checkModuleRenders(plan: RenderCheckPlan): Promise<void> {
  const views = new Map<Manifest, Promise<ProjectView>>();
  const viewOf = (manifest: Manifest): Promise<ProjectView> => {
    const cached = views.get(manifest);
    if (cached !== undefined) return cached;
    const view = createProjectView({
      cwd: plan.cwd,
      manifest,
      log: createLogger({ quiet: true }),
      files: plan.files,
      fileDefaults: plan.fileDefaults,
    });
    views.set(manifest, view);
    return view;
  };
  if (plan.removing !== undefined) {
    checkRecordedAnswers(plan.modules, plan.manifest, [plan.removing]);
  }
  const byId = new Map(plan.modules.map((module) => [module.id, module]));
  const validated = new Set<string>();
  for (const step of stepsOf(plan)) {
    const observers = observersOf(plan.modules, step.after, [step.moduleId]);
    const checked = checkedIn(plan, step, observers);
    const unread = readIds(plan, step, observers).filter(
      (id) => !validated.has(id),
    );
    checkRecordedAnswers(plan.modules, step.after, unread);
    for (const id of unread) {
      const recorded = step.after.modules[id] !== undefined;
      if (recorded && !readsManifest(byId.get(id))) validated.add(id);
    }
    if (!checked.length) continue;
    const before = await viewOf(step.before);
    const after = await viewOf(step.after);
    for (const module of checked) {
      const applying = step.applying && module.id === step.moduleId;
      await runCheck(module, { before, after, applying });
    }
  }
}
