import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { assertInsideProject } from "@anbase/scaffold";
import { UPSTREAM_DELIVERY, UPSTREAM_STEP } from "../../constants";
import type { UpstreamConfig } from "../config";
import type { UpstreamDeliveryPort } from "../port";

/** Writes the patch into the project; apply it in anbase with `git apply <file>`. */
export function patchFileDelivery(
  config: UpstreamConfig,
): UpstreamDeliveryPort {
  const relative = join(config.patchDir, config.patchFile);
  return {
    kind: UPSTREAM_DELIVERY.patchFile,
    target: { delivery: UPSTREAM_DELIVERY.patchFile, path: relative },
    plan: () => [
      { step: UPSTREAM_STEP.writePatch, command: `write ${relative}` },
    ],
    async deliver(change) {
      await assertInsideProject(config.cwd, relative);
      await mkdir(join(config.cwd, config.patchDir), { recursive: true });
      await Bun.write(join(config.cwd, relative), change.patch);
      return relative;
    },
  };
}
