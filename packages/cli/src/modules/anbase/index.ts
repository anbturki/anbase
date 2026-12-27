import type { Ctx, ProjectView, RefreshedFiles } from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { declaredNames } from "../external-packages";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { syncAgentConfig } from "./agent-config";
import {
  agentPaths,
  refreshedAgentFiles,
  requireAgentPaths,
  withoutAgentsMd,
} from "./agent-files";
import {
  LEGACY_CLAUDE_SECTION,
  LEGACY_HEADING,
  withLegacySection,
} from "./agent-rules";
import {
  AGENT_INSTRUCTION,
  ANBASE_MODULE_ID,
  type AnbaseAnswers,
  type AnbaseRegistry,
  anbaseAnswerSpecs,
  LOCAL_REGISTRY,
  recordedPlan,
  renderedAnswers,
  resolveAnbase,
} from "./answers";
import { ANBASE_CHANGES } from "./changes";
import {
  addSetupScript,
  CLI_PACKAGE,
  declaresOlderCli,
  dropSetupScript,
  warnNoSetup,
} from "./setup-script";

export {
  ANBASE_MODULE_ID,
  ANBASE_REGISTRIES,
  type AnbaseAnswers,
  type AnbaseRegistry,
  LOCAL_REGISTRY,
} from "./answers";

const MODULE_VERSION = "0.3.0";

/** The local Verdaccio's host, which bunfig.toml and every URL bun.lock records carry. */
export const VERDACCIO_HOST = "127.0.0.1:4873";

const BUNFIG_FILE = "bunfig.toml";
const ANBASE_SCOPE_KEY = '"@anbase"';
const ROOT_WORKSPACE = ".";

/** npm is Bun's own default registry, so it needs no bunfig.toml entry. */
const BUNFIG_BY_REGISTRY: Record<AnbaseRegistry, string | undefined> = {
  npm: undefined,
  verdaccio: `[install.scopes]
"@anbase" = "http://${VERDACCIO_HOST}/"
`,
};

async function writeBunfig(ctx: Ctx, registry: AnbaseRegistry): Promise<void> {
  const bunfig = BUNFIG_BY_REGISTRY[registry];
  if (bunfig === undefined) return;
  if (!(await ctx.exists(BUNFIG_FILE))) {
    await ctx.write(BUNFIG_FILE, bunfig);
    return;
  }
  const current = await ctx.read(BUNFIG_FILE);
  if (current.includes(ANBASE_SCOPE_KEY)) return;
  const sep = current.endsWith("\n") ? "\n" : "\n\n";
  await ctx.write(BUNFIG_FILE, `${current}${sep}${bunfig}`, {
    overwrite: true,
  });
}

/** bunfig.toml without the local registry block a project recorded on npm still carries, or null when nothing else is in it. */
async function refreshedBunfig(
  project: ProjectView,
  registry: AnbaseRegistry,
): Promise<RefreshedFiles> {
  const block = BUNFIG_BY_REGISTRY[LOCAL_REGISTRY];
  const isStale =
    registry !== LOCAL_REGISTRY &&
    block !== undefined &&
    (await project.exists(BUNFIG_FILE)) &&
    (await project.read(BUNFIG_FILE)).includes(block);
  if (!isStale) return new Map();
  const rest = withoutBlock(await project.read(BUNFIG_FILE), block);
  return new Map([[BUNFIG_FILE, rest]]);
}

/** The text with `block` cut out, or null when nothing else is in it. */
function withoutBlock(text: string, block: string): string | null {
  const rest = text.replace(block, "").replace(/\n{3,}/g, "\n\n");
  return rest.trim() === "" ? null : rest;
}

/** The setup script and `.mcp.json` run the project's own CLI, so it is pinned as a root devDependency unless the project already declares it. */
async function pinCli(ctx: Ctx): Promise<void> {
  const declared = await declaredNames(ctx, ROOT_WORKSPACE);
  if (declared.has(CLI_PACKAGE)) return;
  await ctx.bunAddDev(ROOT_WORKSPACE, [anbaseSpec(CLI_PACKAGE)]);
}

/** Appends the 0.1.0 section to CLAUDE.md, through its real path when it is a link. */
async function writeLegacySection(ctx: Ctx): Promise<void> {
  const paths = await agentPaths(ctx);
  if (paths === undefined) return;
  const claude = (await ctx.exists(paths.claude))
    ? await ctx.read(paths.claude)
    : null;
  const next = withLegacySection(claude);
  if (next !== claude) {
    await ctx.write(paths.claude, next, { overwrite: true });
  }
}

async function writeFiles(ctx: Ctx, files: RefreshedFiles): Promise<void> {
  for (const [path, text] of files) {
    if (text === null) await ctx.deleteFile(path);
    else await ctx.write(path, text, { overwrite: true });
  }
}

const anbaseModule: BuiltInModule<AnbaseAnswers> = {
  id: ANBASE_MODULE_ID,
  name: "anbase registry and agent wiring",
  description:
    "Installs @anbase/* from npm (or a local Verdaccio via the registry answer, for testing unpublished builds), keeps a marked block in AGENTS.md current (the installed @anbase/* packages and their version-matched docs, the project's API, its own guidelines) with CLAUDE.md importing it, and enables the anbase-kit Claude Code plugin in .claude/settings.json (or writes the anbase MCP server into .mcp.json).",
  category: "devops",
  version: MODULE_VERSION,
  changes: ANBASE_CHANGES,
  requires: ["base"],
  defaultEnabled: true,
  answerSpecs: anbaseAnswerSpecs,

  checkRender({ after }: RenderCheck) {
    const answers = after.manifest.modules[ANBASE_MODULE_ID]?.answers;
    if (answers !== undefined) {
      resolveAnbase(renderedAnswers(after.manifest, answers));
    }
  },

  async apply(ctx: Ctx, answers: AnbaseAnswers) {
    const plan = resolveAnbase(renderedAnswers(ctx.manifest, answers));
    await writeBunfig(ctx, plan.registry);
    if (plan.agentInstructions === AGENT_INSTRUCTION.claudeMd) {
      await writeLegacySection(ctx);
    }
    await syncAgentConfig(ctx, plan, recordedPlan(ctx));
    if (await declaresOlderCli(ctx)) {
      warnNoSetup(ctx);
      return;
    }
    await pinCli(ctx);
    await addSetupScript(ctx);
  },

  async refresh(project: ProjectView, answers: AnbaseAnswers) {
    const plan = resolveAnbase(renderedAnswers(project.manifest, answers));
    return new Map([
      ...(await refreshedAgentFiles(project, plan)),
      ...(await refreshedBunfig(project, plan.registry)),
    ]);
  },

  async revert(ctx: Ctx, answers: AnbaseAnswers) {
    // bunfig.toml and CLAUDE.md are shared with the project, so only what
    // this module wrote goes: an exact-match file is deleted, an appended
    // block is cut back out, anything else is left with a warning. An
    // unreachable AGENTS.md or CLAUDE.md throws before any write, so the
    // module stays applied and a re-run removes its block once fixed.
    const plan = resolveAnbase(renderedAnswers(ctx.manifest, answers));
    const paths = await requireAgentPaths(ctx);
    const bunfig = BUNFIG_BY_REGISTRY[plan.registry];
    if (bunfig !== undefined) {
      await removeOwnedBlock(ctx, BUNFIG_FILE, bunfig, (text) =>
        text.includes(ANBASE_SCOPE_KEY),
      );
    }
    await removeOwnedBlock(ctx, paths.claude, LEGACY_CLAUDE_SECTION, (text) =>
      text.includes(LEGACY_HEADING),
    );
    await writeFiles(ctx, await withoutAgentsMd(ctx, paths, false));
    await syncAgentConfig(ctx, undefined, plan);
    await dropSetupScript(ctx);
  },
};

/** Cuts `block` back out of a file shared with the project; `present` says whether an edited copy is still there. */
async function removeOwnedBlock(
  ctx: Ctx,
  path: string,
  block: string,
  present: (text: string) => boolean,
): Promise<void> {
  if (!(await ctx.exists(path))) return;
  const current = await ctx.read(path);
  if (current === block) {
    await ctx.deleteFile(path);
    return;
  }
  if (current.includes(block)) {
    const next = current.replace(block, "").replace(/\n{3,}/g, "\n\n");
    await ctx.write(path, next, { overwrite: true });
    return;
  }
  if (!present(current)) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.MANUAL_STEP,
    `${path} was edited since apply; remove the anbase section manually.`,
  );
}

export default anbaseModule;
