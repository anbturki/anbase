import type { AuthAnswers } from "./module-answers";

export const AUTH_METHODS = [
  "password",
  "emailCode",
  "emailLink",
  "google",
] as const;

export type AuthMethod = (typeof AUTH_METHODS)[number];

export const AUTH_METHOD = {
  password: "password",
  emailCode: "emailCode",
  emailLink: "emailLink",
  google: "google",
} as const satisfies Record<AuthMethod, AuthMethod>;

export type EnabledMethods = ReadonlySet<AuthMethod>;

/** Methods whose sign-in ends in a provider's cross-site redirect back. */
export const SOCIAL_AUTH_METHODS = [
  AUTH_METHOD.google,
] as const satisfies readonly AuthMethod[];

// Answers come back untyped from the manifest on a forced re-apply, so the
// closed set is checked at runtime, not only by the type.
export function enabledMethods(answers: AuthAnswers): EnabledMethods {
  const methods = answers.methods ?? AUTH_METHODS;
  const unknown = methods.filter((method) => !AUTH_METHODS.includes(method));
  if (unknown.length) {
    throw new Error(
      `auth: unknown sign-in method(s) ${unknown.join(", ")}; expected any of ${AUTH_METHODS.join(", ")}.`,
    );
  }
  if (!methods.length) {
    throw new Error("auth: methods must name at least one sign-in method.");
  }
  return new Set(methods);
}
