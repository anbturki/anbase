import {
  type Answers,
  CTX_TARGET,
  type Ctx,
  type SiblingEvent,
} from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { deleteGenerated, syncGeneratedFiles } from "../generated";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { type GithubActionsAnswers, githubActionsAnswerSpecs } from "./answers";
import { GITHUB_ACTIONS_MODULE_ID } from "./constants";
import { type CiRender, renderCi } from "./render";
import { projectPathWarning } from "./repository-root";
import {
  GITHUB_ACTIONS_OBSERVES,
  isObserved,
  type SiblingChange,
  siblingAnswers,
} from "./siblings";

const MODULE_VERSION = "0.3.0";

function recordedAnswers(ctx: Ctx): Answers | undefined {
  return ctx.manifest.modules[GITHUB_ACTIONS_MODULE_ID]?.answers;
}

function render(ctx: Ctx, answers: Answers, change?: SiblingChange): CiRender {
  return renderCi(ctx.appName, answers, siblingAnswers(ctx.manifest, change));
}

const NOTHING_RENDERED: CiRender = { files: new Map(), warnings: [] };

// What anbase wrote last time, so only files still reading exactly that are
// rewritten. Answers that no longer render leave it unknown, and then no
// existing file is rewritten.
function previousRender(
  ctx: Ctx,
  answers: Answers | undefined,
  change?: SiblingChange,
): CiRender {
  if (answers === undefined) return NOTHING_RENDERED;
  try {
    return render(ctx, answers, change);
  } catch {
    return NOTHING_RENDERED;
  }
}

// The apply and each sibling hook render the same warnings, so a command
// reports each once. An upgrade renders partial and recorded states, so only
// a run on the project reports them.
const reported = new WeakMap<Ctx, Set<string>>();

function report(ctx: Ctx, warnings: readonly string[]): void {
  if (ctx.target !== CTX_TARGET.disk) return;
  const seen = reported.get(ctx) ?? new Set<string>();
  reported.set(ctx, seen);
  for (const warning of warnings) {
    if (seen.has(warning)) continue;
    seen.add(warning);
    warn(ctx, MODULE_WARNING_CODE.WORKFLOW_REVIEW, warning);
  }
}

async function sync(
  ctx: Ctx,
  next: CiRender,
  previous: CiRender,
): Promise<void> {
  report(ctx, next.warnings);
  await syncGeneratedFiles(ctx, next.files, previous.files);
}

// Only the project on disk sits in a repository; a render's scratch dir does not.
function warnOnProjectPath(ctx: Ctx, answers: GithubActionsAnswers): void {
  if (ctx.target !== CTX_TARGET.disk) return;
  const recorded = answers.projectPath;
  const projectPath =
    recorded === undefined || recorded === "" ? undefined : recorded;
  const warning = projectPathWarning(ctx.cwd, projectPath);
  if (warning !== undefined) report(ctx, [warning]);
}

const githubActionsModule: BuiltInModule<GithubActionsAnswers> = {
  id: GITHUB_ACTIONS_MODULE_ID,
  name: "GitHub Actions",
  description:
    "GitHub Actions workflows for the modules present: ci (lint, typecheck, test and build, with a Postgres service and migrations for db, and a check that bun.lock can install from the runner), tf-plan (a read-only plan per Terraform environment on every pull request), tf-apply (a manual apply behind a GitHub environment with reviewers), and deploy (each Workers module's deploy script per environment, gated by a repository variable, after migrating the database). Actions are pinned to full commit SHAs, every workflow starts with no token permissions, and a gh script creates the environments and sets the secrets and variables. Nothing is pushed or set on GitHub by the CLI.",
  category: "devops",
  version: MODULE_VERSION,
  requires: ["base"],
  observes: GITHUB_ACTIONS_OBSERVES,
  defaultEnabled: false,
  answerSpecs: githubActionsAnswerSpecs,
  // Every workflow comes out of the render, and one left behind keeps
  // running on GitHub, so a template change that drops one deletes it too.
  dropsUnrendered: true,

  // The apply and hooks tolerate a previous render that fails; only the new
  // one must render.
  checkRender({ after }: RenderCheck) {
    const entry = after.manifest.modules[GITHUB_ACTIONS_MODULE_ID];
    if (entry === undefined) return;
    renderCi(
      after.appName,
      entry.answers ?? {},
      siblingAnswers(after.manifest),
    );
  },

  async apply(ctx: Ctx, answers: GithubActionsAnswers) {
    warnOnProjectPath(ctx, answers);
    await sync(
      ctx,
      render(ctx, answers),
      previousRender(ctx, recordedAnswers(ctx)),
    );
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (!isObserved(sibling.id)) return;
    const answers = recordedAnswers(ctx) ?? {};
    const before: SiblingChange = {
      id: sibling.id,
      answers: sibling.previousAnswers,
    };
    await sync(ctx, render(ctx, answers), previousRender(ctx, answers, before));
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (!isObserved(sibling.id)) return;
    const answers = recordedAnswers(ctx) ?? {};
    const without: SiblingChange = { id: sibling.id, answers: undefined };
    await sync(
      ctx,
      render(ctx, answers, without),
      previousRender(ctx, answers),
    );
  },

  async revert(ctx: Ctx, answers: GithubActionsAnswers) {
    const { files } = previousRender(ctx, answers);
    for (const [path, content] of files) {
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
};

export default githubActionsModule;
