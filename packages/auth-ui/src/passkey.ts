import type { AuthFlowError, AuthResult } from "./auth-port";

/** One passkey of the signed-in user, as a management screen lists it. */
export interface PasskeySummary {
  readonly id: string;
  /** The name the user gave it, or null. */
  readonly name: string | null;
  readonly createdAt: Date | null;
  /** True for a passkey the provider syncs across the user's devices. */
  readonly backedUp: boolean;
}

export interface PasskeyList {
  readonly passkeys: readonly PasskeySummary[];
  readonly error: AuthFlowError | null;
}

/**
 * Passkeys behind the auth library. Every method returns `{ error }` and never
 * throws; a ceremony the user dismissed answers with
 * `PASSKEY_ERROR_CODES.cancelled`, so a screen can stay quiet about it.
 */
export interface PasskeyPort {
  /**
   * Signs in with a passkey. `autoFill` starts a conditional request: it
   * resolves only once the user picks a passkey from the browser's
   * suggestions on an input whose autocomplete ends in `webauthn`.
   */
  signIn(input: { autoFill?: boolean }): AuthResult;
  /** Adds a passkey to the signed-in user. */
  register(input: { name?: string }): AuthResult;
  list(): Promise<PasskeyList>;
  remove(input: { id: string }): AuthResult;
}

/**
 * Codes a passkey adapter answers with, whatever the auth library calls them:
 * the user dismissed the prompt, another ceremony aborted this one, or the
 * server refused an unverified email or a passkey the device did not verify.
 */
export const PASSKEY_ERROR_CODES = {
  cancelled: "PASSKEY_CANCELLED",
  aborted: "PASSKEY_ABORTED",
  emailNotVerified: "PASSKEY_EMAIL_NOT_VERIFIED",
  userNotVerified: "PASSKEY_USER_NOT_VERIFIED",
} as const;

/**
 * The autofill token that offers passkeys in a field's suggestions; HTML
 * autofill takes it last, after the field name (`email webauthn`).
 */
export const PASSKEY_AUTOCOMPLETE_TOKEN = "webauthn";

/** An identifier field's autocomplete with passkeys, when it has no field name of its own. */
export const PASSKEY_AUTOCOMPLETE = `username ${PASSKEY_AUTOCOMPLETE_TOKEN}`;

export interface PasskeySupport {
  /** The browser has WebAuthn at all. */
  readonly webAuthn: boolean;
  /** The browser can offer passkeys in autofill (conditional mediation). */
  readonly conditional: boolean;
}

const UNSUPPORTED: PasskeySupport = { webAuthn: false, conditional: false };

type CapabilityCheck = () => Promise<unknown>;

function staticMethod(
  holder: object,
  name: string,
): CapabilityCheck | undefined {
  const method: unknown = Reflect.get(holder, name);
  if (typeof method !== "function") return undefined;
  return () => Promise.resolve(method.call(holder));
}

async function conditionalGetCapability(holder: object): Promise<boolean> {
  const capabilities = staticMethod(holder, "getClientCapabilities");
  if (capabilities) {
    const result = await capabilities();
    if (typeof result === "object" && result !== null) {
      return Reflect.get(result, "conditionalGet") === true;
    }
  }
  const conditional = staticMethod(holder, "isConditionalMediationAvailable");
  return conditional ? (await conditional()) === true : false;
}

/**
 * What the browser supports, per WebAuthn Level 3: `getClientCapabilities()`
 * and its `conditionalGet` (section 5.1.7) where the browser has it, else
 * `isConditionalMediationAvailable()`. Never throws.
 */
export async function passkeySupport(): Promise<PasskeySupport> {
  const holder: unknown = Reflect.get(globalThis, "PublicKeyCredential");
  if (typeof holder !== "function") return UNSUPPORTED;
  try {
    return {
      webAuthn: true,
      conditional: await conditionalGetCapability(holder),
    };
  } catch {
    return { webAuthn: true, conditional: false };
  }
}

/** A prompt the user dismissed, or a ceremony another one aborted: nothing to show. */
export function isPasskeyCancelled(error: AuthFlowError | null): boolean {
  const code = error?.code;
  return (
    code === PASSKEY_ERROR_CODES.cancelled ||
    code === PASSKEY_ERROR_CODES.aborted
  );
}

export function isPasskeyAborted(error: AuthFlowError | null): boolean {
  return error?.code === PASSKEY_ERROR_CODES.aborted;
}
