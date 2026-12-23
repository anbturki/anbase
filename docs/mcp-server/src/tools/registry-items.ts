import { relative } from "node:path";
import { NotFoundError } from "@anbase/errors";
import type { Logger } from "@anbase/logger";
import { defineTool } from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import { z } from "zod";
import type { ToolSettings } from "../config";
import { projectDirectory } from "../docs-catalog";
import {
  locateShadcnRegistry,
  readShadcnCatalog,
  readShadcnItem,
  SHADCN_CLI_VERSION,
  SHADCN_ITEM_CATEGORIES,
  SHADCN_ITEM_NAME,
  SHADCN_REGISTRY_DEFAULTS,
  SHADCN_REGISTRY_SOURCES,
  type ShadcnCatalogItem,
  type ShadcnRegistryLocation,
  shadcnItemFile,
} from "../shadcn-registry";
import { boundedText, projectDirInput } from "./shared";

export const REGISTRY_LIST_LIMITS = { default: 50, max: 200 } as const;

const REGISTRY_MISSING_CODE = "shadcn_registry_not_found";
const RUNNER = "bunx";
const ADD = "add";
const CURSOR = /^\d+$/;
const SHELL_SAFE = /^[A-Za-z0-9_./@:=+-]+$/;

export interface RegistryToolsConfig {
  readonly defaultProjectDir: string;
}

export interface AddCommand {
  readonly command: string;
  readonly args: readonly string[];
  /** The same command as one shell line, each argument quoted where it needs it. */
  readonly display: string;
}

const locationShape = {
  source: z
    .enum(SHADCN_REGISTRY_SOURCES)
    .describe(
      "installed: the project's own @anbase/cli; checkout: the anbase repo's, when the project has none.",
    ),
  version: z
    .string()
    .nullable()
    .describe("The @anbase/cli version it came from."),
};

const addCommandShape = z
  .object({
    command: z.string(),
    args: z.array(z.string()),
    display: z.string(),
  })
  .describe(
    "Installs the item and the items its files import, run from projectDir.",
  );

async function locate(
  scope: string,
  config: RegistryToolsConfig,
  projectDir: string | undefined,
): Promise<{ location: ShadcnRegistryLocation; dir: string }> {
  const dir = projectDirectory(config.defaultProjectDir, projectDir);
  const location = await locateShadcnRegistry(dir, scope);
  if (!location) {
    throw new NotFoundError(
      `No ${scope}/cli with a shadcn registry under ${dir}. Add it at the project root: bun add -d ${scope}/cli.`,
      { projectDir: dir },
      REGISTRY_MISSING_CODE,
    );
  }
  return { location, dir };
}

function shellQuoted(arg: string): string {
  if (SHELL_SAFE.test(arg)) return arg;
  return `'${arg.replaceAll("'", `'\\''`)}'`;
}

/** `shadcn add` for the item and, first, every item its files import. */
export function addCommand(
  location: ShadcnRegistryLocation,
  projectDir: string,
  names: readonly string[],
): AddCommand {
  const paths = names.map((name) =>
    relative(projectDir, shadcnItemFile(location, name)),
  );
  const args = [`shadcn@${SHADCN_CLI_VERSION}`, ADD, ...paths];
  const display = [RUNNER, ...args].map(shellQuoted).join(" ");
  return { command: RUNNER, args, display };
}

function requiresOf(meta: unknown): string[] {
  if (typeof meta !== "object" || meta === null) return [];
  if (!("anbaseRequires" in meta)) return [];
  const { anbaseRequires } = meta;
  if (!Array.isArray(anbaseRequires)) return [];
  return anbaseRequires.filter((id): id is string => typeof id === "string");
}

function matches(item: ShadcnCatalogItem, needle: string | undefined) {
  if (needle === undefined) return true;
  const text = [item.name, item.title, item.description].join(" ");
  return text.toLowerCase().includes(needle);
}

function registerList(
  server: McpServer,
  logger: Logger,
  settings: ToolSettings,
  config: RegistryToolsConfig,
): void {
  defineTool(
    server,
    logger,
    {
      name: "list_registry_items",
      title: "List anbase shadcn registry items",
      description: `Lists the items of the shadcn-format registry ${settings.scope}/cli ships, at the version the project installs: copy-source components (shadcn add copies their files) and package items (what ${settings.scope}/components exports; shadcn add copies nothing). Each comes with the shadcn add command, run from projectDir (the directory holding components.json). Filter with category and query (matched against name, title and description). Pages of up to ${REGISTRY_LIST_LIMITS.max} items (default ${REGISTRY_LIST_LIMITS.default}); pass nextCursor back as cursor for the next page.`,
      input: z.object({
        category: z.enum(SHADCN_ITEM_CATEGORIES).optional(),
        query: boundedText(settings).optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(REGISTRY_LIST_LIMITS.max)
          .default(REGISTRY_LIST_LIMITS.default),
        cursor: z.string().regex(CURSOR).optional(),
        projectDir: projectDirInput(),
      }),
      output: z.object({
        ...locationShape,
        total: z.number().int().nonnegative(),
        nextCursor: z.string().nullable(),
        items: z.array(
          z.object({
            name: z.string(),
            type: z.string(),
            title: z.string().optional(),
            description: z.string().optional(),
            categories: z.array(z.string()).optional(),
            requires: z.array(z.string()),
            add: addCommandShape,
          }),
        ),
      }),
    },
    async () => {},
    async ({ category, query, limit, cursor, projectDir }) => {
      const { location, dir } = await locate(
        settings.scope,
        config,
        projectDir,
      );
      const catalog = await readShadcnCatalog(location);
      const needle = query?.toLowerCase();
      const found = catalog.items
        .filter((item) => !category || item.categories?.includes(category))
        .filter((item) => matches(item, needle));
      const start = Number(cursor ?? 0);
      const end = start + limit;
      const items = found.slice(start, end).map((item) => {
        const requires = requiresOf(item.meta);
        return {
          name: item.name,
          type: item.type,
          title: item.title,
          description: item.description,
          categories: item.categories,
          requires,
          add: addCommand(location, dir, [...requires, item.name]),
        };
      });
      const nextCursor = end < found.length ? String(end) : null;
      return {
        source: location.source,
        version: location.version,
        total: found.length,
        nextCursor,
        items,
      };
    },
  );
}

function registerGet(
  server: McpServer,
  logger: Logger,
  settings: ToolSettings,
  config: RegistryToolsConfig,
): void {
  defineTool(
    server,
    logger,
    {
      name: "get_registry_item",
      title: "Get an anbase shadcn registry item",
      description: `Returns one item of the shadcn-format registry ${settings.scope}/cli ships, as shadcn reads it: files with their contents and targets, dependencies, docs and meta (the anbase modules to apply, the items to add with it), plus the shadcn add command that installs it with those items.`,
      input: z.object({
        name: z
          .string()
          .regex(SHADCN_ITEM_NAME)
          .max(settings.inputMaxChars)
          .refine((name) => name !== SHADCN_REGISTRY_DEFAULTS.catalogName, {
            message: `"${SHADCN_REGISTRY_DEFAULTS.catalogName}" is the catalog; use list_registry_items.`,
          })
          .describe("An item name from list_registry_items, e.g. combobox."),
        projectDir: projectDirInput(),
      }),
      output: z.discriminatedUnion("found", [
        z.object({
          found: z.literal(true),
          ...locationShape,
          add: addCommandShape,
          item: z.record(z.string(), z.unknown()),
        }),
        z.object({ found: z.literal(false), name: z.string() }),
      ]),
    },
    async () => {},
    async ({ name, projectDir }) => {
      const { location, dir } = await locate(
        settings.scope,
        config,
        projectDir,
      );
      const item = await readShadcnItem(location, name);
      if (!item) return { found: false as const, name };
      const requires = requiresOf(item.meta);
      return {
        found: true as const,
        source: location.source,
        version: location.version,
        add: addCommand(location, dir, [...requires, name]),
        item,
      };
    },
  );
}

export function registerRegistryTools(
  server: McpServer,
  logger: Logger,
  settings: ToolSettings,
  config: RegistryToolsConfig,
): void {
  registerList(server, logger, settings, config);
  registerGet(server, logger, settings, config);
}
