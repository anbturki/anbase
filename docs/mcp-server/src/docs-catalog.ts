import { resolve } from "node:path";
import { BadRequestError } from "@anbase/errors";
import type { Logger } from "@anbase/logger";
import {
  createDocsSource,
  type DocsSource,
  type DocsSourceOptions,
} from "./docs-source";
import { layerProviders, type ResolvedSource } from "./sources";
import { isDirectory } from "./sources/files";

export interface DocsCatalogConfig extends DocsSourceOptions {
  /** Sources in the order they are consulted; the first with a page serves it. */
  sources: readonly ResolvedSource[];
  /** The project read when a call names none. */
  defaultProjectDir: string;
  /** Project directories kept loaded at once; the least recently used is dropped past it. */
  maxProjects: number;
}

export interface DocsCatalog {
  /** The docs for the project at `projectDir` (relative to the default project), or the default one. */
  forProject(projectDir?: string): DocsSource;
}

export const PROJECT_DIR_ERROR_CODE = "project_dir_not_found";

/** `projectDir` resolved against the default project; an error naming the fix when it is not a directory. */
export function projectDirectory(
  defaultProjectDir: string,
  projectDir: string | undefined,
): string {
  const dir = resolve(defaultProjectDir, projectDir ?? ".");
  if (!isDirectory(dir)) {
    throw new BadRequestError(
      `projectDir ${dir} is not a directory. Pass the absolute path of the project, or of the workspace member whose imports the docs should match, or leave it out to read ${defaultProjectDir}.`,
      { projectDir: dir },
      PROJECT_DIR_ERROR_CODE,
    );
  }
  return dir;
}

export function createDocsCatalog(
  config: DocsCatalogConfig,
  logger: Logger,
): DocsCatalog {
  const byProject = new Map<string, DocsSource>();

  function load(projectDir: string): DocsSource {
    const providers = config.sources.map((source) => source.create(projectDir));
    return createDocsSource(layerProviders(providers), config, logger);
  }

  return {
    forProject(projectDir) {
      const dir = projectDirectory(config.defaultProjectDir, projectDir);
      const source = byProject.get(dir) ?? load(dir);
      byProject.delete(dir);
      byProject.set(dir, source);
      const oldest = byProject.keys().next().value;
      if (byProject.size > config.maxProjects && oldest !== undefined) {
        byProject.delete(oldest);
      }
      return source;
    },
  };
}
