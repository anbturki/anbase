import type { ProjectView, RefreshedFiles } from "@anbase/scaffold";
import { MODULE_WARNING_CODE, type ModuleWarningCode, warn } from "../warnings";
import {
  AGENT_RULES_MARKERS,
  AGENTS_FILE,
  CLAUDE_FILE,
  hasAgentsImport,
  hasBrokenBlock,
  removeBlock,
  upsertBlock,
  withAgentsImport,
  withoutAgentsImport,
  withoutLegacySection,
  wrapBlock,
} from "./agent-rules";
import { AGENT_INSTRUCTION, type AnbasePlan } from "./answers";
import { agentRulesBody } from "./guidelines";
import { LANDING_KIND, type Landing, landingOf, sameFile } from "./links";
import { AgentFilesUnreachableError } from "./unreachable-error";

/**
 * The real, project-relative files behind the two names. Everything below
 * reads, writes and deletes these paths, never a name that is a link, so a
 * link in either direction (or a chain) touches only the file it leads to.
 */
export interface AgentPaths {
  readonly agents: string;
  readonly claude: string;
}

type FileMap = Map<string, string | null>;

type Unreachable = Exclude<Landing["kind"], typeof LANDING_KIND.inside>;

const LEFT_ALONE = `so anbase left ${AGENTS_FILE} and ${CLAUDE_FILE} alone`;
const NOT_REMOVED = `so anbase could not take its block out of ${AGENTS_FILE} and ${CLAUDE_FILE} and stays applied`;

/** What is wrong with a link that cannot be followed, and how to fix it. */
interface Refusal {
  readonly problem: (name: string) => string;
  readonly fix: string;
}

const REFUSALS: Record<Unreachable, Refusal> = {
  [LANDING_KIND.loop]: {
    problem: (name) => `${name} is a link loop`,
    fix: "Replace the loop with a file.",
  },
  [LANDING_KIND.outside]: {
    problem: (name) => `${name} leads outside the project`,
    fix: "Replace the link with a file, or keep anbase's block in the file it leads to by hand.",
  },
  [LANDING_KIND.noDirectory]: {
    problem: (name) => `${name} leads into a directory that does not exist`,
    fix: "Create the directory the link leads into, or replace the link with a file.",
  },
};

const UNREACHABLE_CODES: Record<Unreachable, ModuleWarningCode> = {
  [LANDING_KIND.loop]: MODULE_WARNING_CODE.AGENTS_MD_LINK_LOOP,
  [LANDING_KIND.outside]: MODULE_WARNING_CODE.AGENTS_MD_LINK_OUTSIDE,
  [LANDING_KIND.noDirectory]: MODULE_WARNING_CODE.AGENTS_MD_LINK_NO_DIRECTORY,
};

interface Blocked {
  readonly name: string;
  readonly kind: Unreachable;
}

async function followAgentPaths(
  project: ProjectView,
): Promise<AgentPaths | Blocked> {
  const agents = await landingOf(project.cwd, AGENTS_FILE);
  if (agents.kind !== LANDING_KIND.inside) {
    return { name: AGENTS_FILE, kind: agents.kind };
  }
  const claude = await landingOf(project.cwd, CLAUDE_FILE);
  if (claude.kind !== LANDING_KIND.inside) {
    return { name: CLAUDE_FILE, kind: claude.kind };
  }
  const shared = await sameFile(project.cwd, agents.path, claude.path);
  return { agents: agents.path, claude: shared ? agents.path : claude.path };
}

function refusalMessage(found: Blocked, consequence: string): string {
  const refusal = REFUSALS[found.kind];
  return `${refusal.problem(found.name)}, ${consequence}. ${refusal.fix}`;
}

function isBlocked(found: AgentPaths | Blocked): found is Blocked {
  return "kind" in found;
}

/** The real paths of AGENTS.md and CLAUDE.md, or undefined (with a warning) when one cannot be followed inside the project. */
export async function agentPaths(
  project: ProjectView,
): Promise<AgentPaths | undefined> {
  const found = await followAgentPaths(project);
  if (!isBlocked(found)) return found;
  warn(
    project,
    UNREACHABLE_CODES[found.kind],
    refusalMessage(found, LEFT_ALONE),
  );
  return undefined;
}

/** The real paths of AGENTS.md and CLAUDE.md; throws when one cannot be followed, so a removal leaves the module applied. */
export async function requireAgentPaths(
  project: ProjectView,
): Promise<AgentPaths> {
  const found = await followAgentPaths(project);
  if (!isBlocked(found)) return found;
  throw new AgentFilesUnreachableError(
    UNREACHABLE_CODES[found.kind],
    refusalMessage(found, NOT_REMOVED),
  );
}

async function readOrNull(
  project: Pick<ProjectView, "exists" | "read">,
  path: string,
): Promise<string | null> {
  return (await project.exists(path)) ? project.read(path) : null;
}

function warnLinked(project: ProjectView, path: string): void {
  warn(
    project,
    MODULE_WARNING_CODE.AGENTS_MD_LINKED,
    `${CLAUDE_FILE} and ${AGENTS_FILE} are one file through a link (${path}), so anbase changes only that file and leaves the links as they are.`,
  );
}

function warnBroken(project: ProjectView, path: string): void {
  warn(
    project,
    MODULE_WARNING_CODE.AGENTS_MD_BROKEN_MARKER,
    `${path} has ${AGENT_RULES_MARKERS.begin} with no ${AGENT_RULES_MARKERS.end} after it; anbase left the file alone. Restore the end marker, or delete the begin marker.`,
  );
}

function emptyAsNull(text: string | null): string | null {
  return text === "" ? null : text;
}

/** The shared file without what only a separate CLAUDE.md needs: the 0.1.0 section and an import of itself. */
function withoutClaudeParts(text: string | null): string | null {
  if (text === null) return null;
  return withoutAgentsImport(withoutLegacySection(text));
}

async function withAgentsMd(
  project: ProjectView,
  plan: AnbasePlan,
  paths: AgentPaths,
  files: FileMap,
): Promise<void> {
  const agents = await readOrNull(project, paths.agents);
  if (agents !== null && hasBrokenBlock(agents)) {
    warnBroken(project, paths.agents);
    return;
  }
  const block = wrapBlock(await agentRulesBody(project, plan));
  if (paths.agents === paths.claude) {
    warnLinked(project, paths.agents);
    files.set(paths.agents, upsertBlock(withoutClaudeParts(agents), block));
    return;
  }
  files.set(paths.agents, upsertBlock(agents, block));
  const claude = await readOrNull(project, paths.claude);
  if (claude === null && !plan.claudeImport) return;
  const migrated = claude === null ? null : withoutLegacySection(claude);
  const next = plan.claudeImport ? withAgentsImport(migrated) : migrated;
  files.set(paths.claude, emptyAsNull(next));
}

/** One file's text with anbase's block out; `blockRemoved` says whether there was one to take. */
interface Stripped {
  readonly before: string | null;
  readonly after: string | null;
  readonly blockRemoved: boolean;
}

function stripBlock(text: string | null): Stripped {
  if (text === null || hasBrokenBlock(text)) {
    return { before: text, after: text, blockRemoved: false };
  }
  const after = removeBlock(text);
  return { before: text, after, blockRemoved: after !== text };
}

function withoutLinkedAgentsMd(
  project: ProjectView,
  path: string,
  agents: Stripped,
  keepLegacy: boolean,
  files: FileMap,
): void {
  if (agents.before === null) return;
  let next = agents.after;
  if (next !== null && !keepLegacy) next = withoutLegacySection(next);
  if (next !== null && agents.blockRemoved) next = withoutAgentsImport(next);
  next = emptyAsNull(next);
  if (next === agents.before) return;
  warnLinked(project, path);
  files.set(path, next);
}

/**
 * Takes anbase's block out of AGENTS.md and, with `keepLegacy` false, the
 * 0.1.0 section out of CLAUDE.md. The import goes only when this removes
 * the block and leaves no AGENTS.md: a block on disk is what shows anbase
 * wrote the import, so a project that never ran agents-md keeps its own.
 */
export async function withoutAgentsMd(
  project: ProjectView,
  paths: AgentPaths,
  keepLegacy: boolean,
): Promise<RefreshedFiles> {
  const files: FileMap = new Map();
  const agentsText = await readOrNull(project, paths.agents);
  if (agentsText !== null && hasBrokenBlock(agentsText)) {
    warnBroken(project, paths.agents);
  }
  const agents = stripBlock(agentsText);
  if (paths.agents === paths.claude) {
    withoutLinkedAgentsMd(project, paths.agents, agents, keepLegacy, files);
    return files;
  }
  if (agents.before !== null) files.set(paths.agents, agents.after);
  const claude = await readOrNull(project, paths.claude);
  if (claude === null) return files;
  const importLeftDangling = agents.blockRemoved && agents.after === null;
  let next: string | null = keepLegacy ? claude : withoutLegacySection(claude);
  if (importLeftDangling && next !== null && hasAgentsImport(next)) {
    next = withoutAgentsImport(next);
  }
  files.set(paths.claude, emptyAsNull(next));
  return files;
}

/** What the anbase module's refresh wants AGENTS.md and CLAUDE.md to hold, keyed by their real paths. */
export async function refreshedAgentFiles(
  project: ProjectView,
  plan: AnbasePlan,
): Promise<RefreshedFiles> {
  const paths = await agentPaths(project);
  if (paths === undefined) return new Map();
  const instructions = plan.agentInstructions;
  if (instructions !== AGENT_INSTRUCTION.agentsMd) {
    const keepLegacy = instructions === AGENT_INSTRUCTION.claudeMd;
    return withoutAgentsMd(project, paths, keepLegacy);
  }
  const files: FileMap = new Map();
  await withAgentsMd(project, plan, paths, files);
  return files;
}
