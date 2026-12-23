import {
  type Answers,
  MANIFEST_PATH,
  type ProjectView,
} from "@anbase/scaffold";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * A module's answers as `.anbase/manifest.json` records them on disk: what
 * the files were rendered with. While `anbase upgrade` plans,
 * `project.manifest` already holds the answers it is about to record.
 */
export async function recordedAnswersOnDisk(
  project: ProjectView,
  moduleId: string,
): Promise<Answers | undefined> {
  if (!(await project.exists(MANIFEST_PATH))) return undefined;
  const manifest: unknown = JSON.parse(await project.read(MANIFEST_PATH));
  const modules = isRecord(manifest) ? manifest.modules : undefined;
  const entry = isRecord(modules) ? modules[moduleId] : undefined;
  const answers = isRecord(entry) ? entry.answers : undefined;
  return isRecord(answers) ? answers : undefined;
}
