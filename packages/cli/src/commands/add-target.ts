import type { Module } from "@anbase/scaffold";
import type { CliError } from "../contract/cli-error";
import type { CommandIo } from "../contract/command-outcome";
import { unknownModuleFailure } from "./add-failures";
import {
  resolveThirdPartyTarget,
  THIRD_PARTY_STATUS,
  type ThirdPartyTarget,
} from "./add-third-party";

export type FoundTarget =
  | {
      target: Module;
      /** Set when the target is an installed package, not a loaded module. */
      thirdParty?: ThirdPartyTarget;
    }
  | { target?: undefined; failure: CliError };

export interface TargetRequest {
  moduleId: string;
  cwd: string;
  yes: boolean;
  loaded: readonly Module[];
}

/**
 * A loaded module (bundled or from `anbase.config.ts`) by id, else an
 * installed keyword package by name, imported only after the user trusts it.
 */
export async function findTarget(
  request: TargetRequest,
  io: CommandIo,
): Promise<FoundTarget> {
  const { moduleId, cwd, yes, loaded } = request;
  const target = loaded.find((m) => m.id === moduleId);
  if (target) return { target };
  const lookup = await resolveThirdPartyTarget({
    packageName: moduleId,
    cwd,
    yes,
    known: loaded,
    io,
  });
  switch (lookup.status) {
    case THIRD_PARTY_STATUS.found:
      return { target: lookup.target.module, thirdParty: lookup.target };
    case THIRD_PARTY_STATUS.unknown:
      return {
        failure: unknownModuleFailure(
          { moduleId, loaded, unregistered: lookup.unregistered, cwd },
          io,
        ),
      };
    case THIRD_PARTY_STATUS.stopped:
      return { failure: lookup.failure };
  }
}
