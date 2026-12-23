import type { z } from "zod";

/** What a confirmation is bound to: the tool, its exact arguments, the project and the plan the caller was shown. */
export interface ConfirmationBinding {
  tool: string;
  args: Readonly<Record<string, unknown>>;
  projectDir: string;
  plan: unknown;
}

/** Why a presented confirmation was refused, so the error can say what to do. */
export const CONFIRMATION_REFUSALS = [
  "malformed",
  "expired",
  "mismatch",
  "reused",
] as const;
export type ConfirmationRefusal = (typeof CONFIRMATION_REFUSALS)[number];
export const CONFIRMATION_REFUSAL = {
  malformed: "malformed",
  expired: "expired",
  mismatch: "mismatch",
  reused: "reused",
} as const satisfies Record<ConfirmationRefusal, ConfirmationRefusal>;

/** How a destructive call proves it follows a preview; one adapter per kind. */
export const CONFIRMATION_KINDS = ["token"] as const;
export type ConfirmationKind = (typeof CONFIRMATION_KINDS)[number];
export const CONFIRMATION_KIND = {
  token: "token",
} as const satisfies Record<ConfirmationKind, ConfirmationKind>;

/** Which apply calls need a confirmation: each tool's own rule, every one, or none. */
export const CONFIRM_POLICIES = ["default", "always", "never"] as const;
export type ConfirmPolicy = (typeof CONFIRM_POLICIES)[number];
export const CONFIRM_POLICY = {
  default: "default",
  always: "always",
  never: "never",
} as const satisfies Record<ConfirmPolicy, ConfirmPolicy>;

export interface ConfirmationGate {
  /** The arguments that carry a proof, added to every apply tool's input; they are not part of what a proof is bound to. */
  readonly proofShape: Readonly<Record<string, z.ZodType>>;
  /** Arguments to add to a call so it applies exactly this binding. */
  challenge(binding: ConfirmationBinding): Readonly<Record<string, unknown>>;
  /** Whether the call carries a proof at all. */
  presented(args: Readonly<Record<string, unknown>>): boolean;
  /** `undefined` when the call's proof confirms this binding (it is then spent); else why not. */
  verify(
    args: Readonly<Record<string, unknown>>,
    binding: ConfirmationBinding,
  ): ConfirmationRefusal | undefined;
}
