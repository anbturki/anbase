import type { AddressClass } from "./classify-address";

export const ADDRESS_POLICIES = ["public_only", "any"] as const;

export type AddressPolicy = (typeof ADDRESS_POLICIES)[number];

export function isAllowedByPolicy(
  addressClass: AddressClass,
  policy: AddressPolicy,
): boolean {
  if (policy === "any") return true;
  return addressClass === "public";
}
