import { join } from "node:path";
import { exists, type Manifest } from "@anbase/scaffold";
import {
  RESOURCE_ANSWER_KEYS,
  RESOURCE_ANSWER_SPECS,
  RESOURCE_LAYOUTS,
} from "./answers";
import { resourceNames } from "./names";
import { resourcePaths } from "./plan";

/** A resource the manifest records, and its generated files that are gone. */
export interface RecordedResource {
  readonly name: string;
  readonly generator: string;
  readonly version: string;
  /** The table and routes files it was generated with, when either no longer exists. */
  readonly missing?: readonly string[];
}

function textAnswer(
  answers: Readonly<Record<string, unknown>>,
  key: string,
  fallback: string,
): string {
  const value = answers[key];
  return typeof value === "string" ? value : fallback;
}

/** Every recorded resource, checked for its table and routes files on disk. */
export async function recordedResources(
  cwd: string,
  manifest: Manifest,
): Promise<RecordedResource[]> {
  const reports: RecordedResource[] = [];
  for (const [name, entry] of Object.entries(manifest.resources ?? {})) {
    const { answers } = entry;
    const plural = textAnswer(answers, RESOURCE_ANSWER_KEYS.plural, `${name}s`);
    const dir = textAnswer(
      answers,
      RESOURCE_ANSWER_KEYS.dir,
      RESOURCE_ANSWER_SPECS.dir.default,
    );
    const layout =
      RESOURCE_LAYOUTS.find(
        (kind) => kind === answers[RESOURCE_ANSWER_KEYS.layout],
      ) ?? RESOURCE_ANSWER_SPECS.layout.default;
    const paths = resourcePaths(resourceNames(name, plural), dir, layout);
    const missing: string[] = [];
    for (const path of [paths.tableFile, paths.routesFile]) {
      if (!(await exists(join(cwd, path)))) missing.push(path);
    }
    reports.push({
      name,
      generator: entry.generator,
      version: entry.version,
      missing: missing.length ? missing : undefined,
    });
  }
  return reports;
}
