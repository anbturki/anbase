import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { MANIFEST_PATH, type ProjectView } from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../../argv";
import { CLI_COMMAND } from "../../contract/commands";
import { CLI_BIN, cliLine, flagSpelling } from "../../contract/spelling";
import { MCP_DEFAULTS } from "../../mcp/config";
import {
  type ProjectPackageDocs,
  projectPackageDocs,
} from "../../mcp/project-docs";
import { recordedDevMcp } from "../dev-mcp/answers";
import { DEV_MCP_GATE } from "../dev-mcp/paths";
import { resolveMcp } from "../mcp/answers";
import { MCP_MODULE_ID } from "../mcp/module-id";
import { MCP_SEEDS, seedPath } from "../mcp/sources";
import {
  OPENAPI_UI,
  openapiGateNote,
  recordedOpenapi,
} from "../openapi/answers";
import { localUrl, projectPorts } from "../ports";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  AGENT_RULES_MARKERS,
  AGENTS_FILE,
  LEGACY_HEADING,
} from "./agent-rules";
import type { AnbasePlan } from "./answers";
import { isMissingTarget } from "./links";

const GUIDELINE_EXTENSION = ".md";
const POSIX_SEPARATOR = "/";
const PARENT = "..";
const ROOT_WORKSPACE = ".";
const HTML_COMMENT = /<!--|-->/g;
const LINE_BREAKS = /\s+/g;

/** One `.md` file of the project's guidelines directory, by its path inside it. */
interface GuidelineFile {
  readonly name: string;
  readonly text: string;
}

/** A guideline found by the walk: its name inside the directory and the checked real path it is read from. */
interface FoundGuideline {
  readonly name: string;
  readonly real: string;
}

function oneLine(text: string): string {
  return text.replace(HTML_COMMENT, "").replace(LINE_BREAKS, " ").trim();
}

function holdsMarker(text: string): boolean {
  return (
    text.includes(AGENT_RULES_MARKERS.begin) ||
    text.includes(AGENT_RULES_MARKERS.end)
  );
}

function isInside(root: string, real: string): boolean {
  const rel = relative(root, real);
  const climbs = rel === PARENT || rel.startsWith(`${PARENT}${sep}`);
  return !climbs && !isAbsolute(rel);
}

/** The real path of `path` when it resolves inside `root`; undefined for a link that leads out or nowhere. */
async function realInside(
  root: string,
  path: string,
): Promise<string | undefined> {
  let real: string;
  try {
    real = await realpath(path);
  } catch (err) {
    if (isMissingTarget(err)) return undefined;
    throw err;
  }
  return isInside(root, real) ? real : undefined;
}

/**
 * Every `.md` file under `dir`, walked one level at a time so a symlinked
 * directory is never entered (Bun's recursive readdir follows them). A file
 * is kept only when its real path is inside the guidelines directory itself:
 * a link to `.env` elsewhere in the project would otherwise reach a committed
 * AGENTS.md.
 */
async function walkGuidelines(
  project: ProjectView,
  guidelinesRoot: string,
  dir: string,
  prefix: string,
  found: FoundGuideline[],
): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name =
      prefix === "" ? entry.name : `${prefix}${POSIX_SEPARATOR}${entry.name}`;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkGuidelines(project, guidelinesRoot, path, name, found);
      continue;
    }
    const candidate = entry.isFile() || entry.isSymbolicLink();
    if (!candidate || !entry.name.endsWith(GUIDELINE_EXTENSION)) continue;
    const real = await realInside(guidelinesRoot, path);
    if (real === undefined) {
      warn(
        project,
        MODULE_WARNING_CODE.GUIDELINE_SKIPPED,
        `anbase: ${name} in the guidelines directory links outside it (or to nothing), so ${AGENTS_FILE} leaves it out.`,
      );
      continue;
    }
    if ((await stat(real)).isFile()) found.push({ name, real });
  }
}

async function guidelineFiles(
  project: ProjectView,
  dir: string,
): Promise<GuidelineFile[]> {
  if (dir === "" || !(await project.exists(dir))) return [];
  const projectRoot = await realpath(project.cwd);
  const top = await realInside(projectRoot, project.resolve(dir));
  if (top === undefined || !(await stat(top)).isDirectory()) return [];
  const found: FoundGuideline[] = [];
  await walkGuidelines(project, top, top, "", found);
  const files: GuidelineFile[] = [];
  for (const { name, real } of found) {
    const text = await readFile(real, "utf8");
    if (holdsMarker(text)) {
      warn(
        project,
        MODULE_WARNING_CODE.GUIDELINE_SKIPPED,
        `anbase: ${dir}/${name} holds an anbase-agent-rules marker, so ${AGENTS_FILE} leaves it out.`,
      );
      continue;
    }
    files.push({ name, text: text.trim() });
  }
  return files.sort((a, b) => (a.name < b.name ? -1 : 1));
}

function overrideName(name: string): string {
  return `${name}${GUIDELINE_EXTENSION}`;
}

function isPackageOverride(name: string, scopes: readonly string[]): boolean {
  return scopes.some((scope) => name.startsWith(`${scope}${POSIX_SEPARATOR}`));
}

function workspacesOf(entry: ProjectPackageDocs): string {
  return entry.workspaces
    .map((workspace) => (workspace === ROOT_WORKSPACE ? "root" : workspace))
    .join(", ");
}

function packageLine(entry: ProjectPackageDocs): string {
  const head = `- \`${entry.name}\` (${workspacesOf(entry)})`;
  if (entry.version === undefined) {
    return `${head}: not installed yet; run \`bun install\`.`;
  }
  const summary = entry.description ? ` ${oneLine(entry.description)}` : "";
  const docs = entry.docs ? ` Docs: \`${entry.docs}\`.` : "";
  return `${head}:${summary}${docs}`;
}

function packageSection(
  packages: readonly ProjectPackageDocs[],
  overrides: ReadonlyMap<string, string>,
): string[] {
  const lines: string[] = [];
  for (const entry of packages) {
    const override = overrides.get(overrideName(entry.name));
    if (override === "") continue;
    lines.push(override ?? packageLine(entry));
  }
  return lines;
}

function apiLines(project: ProjectView): string[] {
  const { manifest } = project;
  const origin = localUrl(project, projectPorts(project).api);
  const lines: string[] = [];
  const openapi = recordedOpenapi(manifest, project.appName);
  if (openapi) {
    lines.push(
      `- OpenAPI document of every route: \`GET ${origin}${openapi.specPath}\` (${openapiGateNote(openapi)}). Read it before calling or changing the API.`,
    );
    if (openapi.ui !== OPENAPI_UI.none) {
      lines.push(`- API reference page: \`${origin}${openapi.path}\`.`);
    }
  }
  const devMcp = recordedDevMcp(manifest);
  if (devMcp) {
    lines.push(
      `- Dev MCP endpoint for this project's coding agent: \`${origin}${devMcp.path}\` (Streamable HTTP, local runs only, where ${devMcp.enableEnv}=${DEV_MCP_GATE.enabledValue}): ${devMcp.tools.join(", ")}.`,
    );
  }
  const mcpAnswers = manifest.modules[MCP_MODULE_ID]?.answers;
  if (mcpAnswers) {
    try {
      const mcp = resolveMcp(mcpAnswers, manifest);
      lines.push(
        `- MCP endpoint: \`${origin}${mcp.path}\`; its tools are in \`${seedPath(mcp.dir, MCP_SEEDS.tools.file)}\`.`,
      );
    } catch {
      // The mcp module refuses these answers itself, on its next apply.
    }
  }
  return lines;
}

/**
 * The block's own text a guideline file at `<guidelinesDir>/<part>`
 * replaces; an empty file drops it (a dropped heading leaves its section's
 * lines in place).
 */
export const BLOCK_PARTS = {
  heading: "anbase/heading.md",
  intro: "anbase/intro.md",
  modules: "anbase/modules.md",
  apiHeading: "anbase/api-heading.md",
  guidelinesHeading: "anbase/guidelines-heading.md",
  footer: "anbase/footer.md",
} as const;
type BlockPart = keyof typeof BLOCK_PARTS;

const BLOCK_PART_FILES: readonly string[] = Object.values(BLOCK_PARTS);

const DRY_RUN = flagSpelling(BOOLEAN_FLAG.dryRun);
const APPLY = flagSpelling(BOOLEAN_FLAG.apply);

function introText(plan: AnbasePlan): string {
  return `This project is built on \`${plan.guidelineScopes.join("`, `")}\` packages shared across projects. Before writing logging, error handling, auth, caching, rate limiting, MCP, durable jobs, object storage, email, or UI, forms, tables and data fetching, use the package that covers it. Each one ships the docs of its installed version: open its \`llms.txt\`, then read the section of \`index.md\` beside it that the index points to.`;
}

function modulesText(): string {
  const commands = [
    cliLine(CLI_COMMAND.list),
    cliLine(CLI_COMMAND.add, "<module>", DRY_RUN),
    cliLine(CLI_COMMAND.doctor),
  ];
  return `Change the project's modules through the ${CLI_BIN} MCP server's tools or the \`${CLI_BIN}\` CLI (\`${commands.join("`, `")}\`), never by editing \`${MANIFEST_PATH}\`. Keep this project's own vocabulary out of ${CLI_BIN} packages: a need they do not cover is a feature request to ${CLI_BIN}, not a fork.`;
}

function footerText(plan: AnbasePlan): string {
  const where =
    plan.guidelinesDir === ""
      ? ""
      : `, or add guidelines under \`${plan.guidelinesDir}/\``;
  return `${CLI_BIN} writes this block and \`${cliLine(CLI_COMMAND.upgrade, APPLY)}\` keeps it current: edit outside the markers${where}.`;
}

function defaultParts(plan: AnbasePlan): Readonly<Record<BlockPart, string>> {
  return {
    heading: LEGACY_HEADING,
    intro: introText(plan),
    modules: modulesText(),
    apiHeading: "### API",
    guidelinesHeading: "### Project guidelines",
    footer: footerText(plan),
  };
}

function section(heading: string, body: string): string {
  return heading === "" ? body : `${heading}\n\n${body}`;
}

/** The text between the AGENTS.md markers, from the installed packages, the project's API and its guidelines. */
export async function agentRulesBody(
  project: ProjectView,
  plan: AnbasePlan,
): Promise<string> {
  const packages = await projectPackageDocs(project.packagesRoot, {
    docsScopes: plan.guidelineScopes,
    docsByScope: plan.docsByScope,
    workspaceManager: MCP_DEFAULTS.workspaceManager,
  });
  const files =
    plan.guidelinesDir === ""
      ? []
      : await guidelineFiles(project, plan.guidelinesDir);
  const isOverride = (name: string) =>
    BLOCK_PART_FILES.includes(name) ||
    isPackageOverride(name, plan.guidelineScopes);
  const overrides = new Map(
    files
      .filter((file) => isOverride(file.name))
      .map((file) => [file.name, file.text]),
  );
  const own = files.filter((file) => !isOverride(file.name) && file.text);
  const defaults = defaultParts(plan);
  const part = (name: BlockPart) =>
    overrides.get(BLOCK_PARTS[name]) ?? defaults[name];
  const sections = [
    part("heading"),
    part("intro"),
    packageSection(packages, overrides).join("\n"),
    part("modules"),
  ];
  const api = apiLines(project);
  if (api.length) sections.push(section(part("apiHeading"), api.join("\n")));
  if (own.length) {
    const texts = own.map((file) => file.text).join("\n\n");
    sections.push(section(part("guidelinesHeading"), texts));
  }
  sections.push(part("footer"));
  return sections.filter((text) => text !== "").join("\n\n");
}
