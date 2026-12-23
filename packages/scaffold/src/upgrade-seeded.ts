import { join } from "node:path";
import { read } from "./files";
import { FILE_KIND, type Manifest } from "./manifest";
import type { Render } from "./render";

/**
 * - `present`: the project has the file; it is never compared or written.
 * - `new`: the render seeds a file the project never had; `--apply` writes it once.
 * - `missing`: the manifest records it but the project deleted it; left deleted.
 */
export const SEEDED_STATUSES = ["present", "new", "missing"] as const;
export type SeededStatus = (typeof SEEDED_STATUSES)[number];
export const SEEDED_STATUS = {
  present: "present",
  new: "new",
  missing: "missing",
} as const satisfies Record<SeededStatus, SeededStatus>;

export interface SeededFile {
  path: string;
  module: string;
  status: SeededStatus;
  /** The seed `--apply` writes, for `new`. */
  write?: string;
  /** `present` at a path the manifest does not record: the project's own file, adopted on `--apply`. */
  adopted: boolean;
}

export async function planSeeded(
  path: string,
  module: string,
  local: string | null,
  render: Render,
  manifest: Manifest,
): Promise<SeededFile> {
  const recorded = manifest.files[path];
  if (local !== null) {
    const adopted = recorded === undefined;
    return { path, module, status: SEEDED_STATUS.present, adopted };
  }
  if (recorded?.kind === FILE_KIND.seeded) {
    return { path, module, status: SEEDED_STATUS.missing, adopted: false };
  }
  const write = await read(join(render.dir, path));
  return { path, module, status: SEEDED_STATUS.new, write, adopted: false };
}
