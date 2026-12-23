import { seededFilesOf } from "../../manifest";
import { renderProject } from "../../render";
import { OWNERSHIP_MODE } from "../modes";
import type { OwnershipPolicy } from "../port";

/**
 * Nothing is recorded per file and no base is stored. With no record, a
 * module's seeded paths come from a render of the manifest, and every one is
 * kept: anbase cannot tell a file it seeded from one the project had there.
 */
export const createOnceOwnership: OwnershipPolicy = {
  mode: OWNERSHIP_MODE.createOnce,

  record() {},

  async syncBases() {},

  async seededPaths(lookup) {
    const render = await renderProject({
      manifest: lookup.manifest,
      modules: lookup.modules,
      projectDir: lookup.cwd,
      files: lookup.files,
      fileDefaults: lookup.fileDefaults,
    });
    try {
      return {
        deletable: [],
        kept: seededFilesOf(render.ctx.manifest, lookup.moduleId),
      };
    } finally {
      await render.dispose();
    }
  },
};
