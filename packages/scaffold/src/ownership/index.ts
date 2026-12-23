import type { Manifest } from "../manifest";
import { createOnceOwnership } from "./adapters/create-once";
import { managedOwnership } from "./adapters/managed";
import { OWNERSHIP_MODE, type OwnershipMode, ownershipOf } from "./modes";
import type { OwnershipPolicy } from "./port";

export type { CreateOnceConversion } from "./convert";
export { convertToCreateOnce, planCreateOnceConversion } from "./convert";
export * from "./modes";
export type { OwnershipPolicy, SeededLookup } from "./port";

export function ownershipPolicy(mode: OwnershipMode): OwnershipPolicy {
  switch (mode) {
    case OWNERSHIP_MODE.createOnce:
      return createOnceOwnership;
    case OWNERSHIP_MODE.managed:
      return managedOwnership;
  }
}

export function ownershipPolicyOf(
  manifest: Pick<Manifest, "ownership">,
): OwnershipPolicy {
  return ownershipPolicy(ownershipOf(manifest));
}
