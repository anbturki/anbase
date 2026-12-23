"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthMethod } from "./auth-config";
import type { AuthFlowError } from "./auth-port";
import {
  isPasskeyAborted,
  isPasskeyCancelled,
  PASSKEY_AUTOCOMPLETE_TOKEN,
  type PasskeyPort,
  type PasskeySupport,
  passkeySupport,
} from "./passkey";
import { usePasskeyErrorText } from "./passkey-errors";

export interface PasskeySignInOptions {
  /** Runs once a passkey signed the user in, from the button or from autofill. */
  onSignedIn: () => void;
  /**
   * Offers passkeys in the suggestions of the page's identifier input (its
   * autoComplete from `usePasskeyAutocomplete`) where the browser supports
   * it. Default true.
   */
  autoFill?: boolean;
  /**
   * Autofill requests that may fail in a row before it stops starting new
   * ones. Default `AUTOFILL_REARM_LIMIT`.
   */
  autoFillRetryLimit?: number;
}

export interface PasskeySignInState {
  /** The port has passkeys, the config allows them and the browser has WebAuthn. */
  readonly available: boolean;
  readonly pending: boolean;
  /** The last failure, already as display text; a dismissed prompt leaves none. */
  readonly error: string | null;
  signIn(): Promise<void>;
}

/**
 * Autofill requests that may fail in a row before it stops starting new ones,
 * so an api that is down is not asked again and again.
 */
export const AUTOFILL_REARM_LIMIT = 3;

function useSupport(): PasskeySupport | null {
  const [support, setSupport] = useState<PasskeySupport | null>(null);
  useEffect(() => {
    let live = true;
    passkeySupport().then((found) => {
      if (live) setSupport(found);
    });
    return () => {
      live = false;
    };
  }, []);
  return support;
}

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

interface AutofillOptions {
  readonly enabled: boolean;
  readonly retryLimit: number;
  readonly onSignedIn: () => void;
  readonly onError: (error: AuthFlowError) => void;
}

// Each autofill request carries the generation it started in; the button's
// request, or unmounting, moves the generation on, so a request the browser
// aborted for it can never sign in or report.
function useAutofill(passkey: PasskeyPort | null, options: AutofillOptions) {
  const { enabled, retryLimit } = options;
  const generation = useRef(0);
  const inFlight = useRef(false);
  const failures = useRef(0);
  const latest = useLatest(options);
  const arm = useCallback(async (): Promise<void> => {
    const exhausted = failures.current >= retryLimit;
    if (!passkey || !enabled || exhausted) return;
    const started = ++generation.current;
    inFlight.current = true;
    const { error } = await passkey.signIn({ autoFill: true });
    if (started !== generation.current) return;
    inFlight.current = false;
    if (!error) {
      failures.current = 0;
      latest.current.onSignedIn();
      return;
    }
    if (isPasskeyCancelled(error)) return;
    failures.current++;
    latest.current.onError(error);
    void arm();
  }, [passkey, enabled, retryLimit, latest]);
  useEffect(() => {
    void arm();
    return () => {
      generation.current++;
    };
  }, [arm]);
  // Returns whether an autofill request had started and not yet answered: if
  // it had not reached the browser yet, it aborts the button's ceremony when
  // it does.
  const pause = useCallback((): boolean => {
    generation.current++;
    const wasInFlight = inFlight.current;
    inFlight.current = false;
    failures.current = 0;
    return wasInFlight;
  }, []);
  return useMemo(() => ({ arm, pause }), [arm, pause]);
}

function useLive() {
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  return live;
}

/**
 * Passkey sign-in for a sign-in screen: a `signIn` for a button, and the
 * browser's autofill (conditional UI) where it is supported. Navigation is
 * the caller's, through `onSignedIn`.
 */
export function usePasskeySignIn({
  onSignedIn,
  autoFill = true,
  autoFillRetryLimit = AUTOFILL_REARM_LIMIT,
}: PasskeySignInOptions): PasskeySignInState {
  const passkey = useAuthMethod("passkey");
  const errorText = usePasskeyErrorText();
  const support = useSupport();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLive();
  const signedIn = useLatest(onSignedIn);
  const autofill = useAutofill(passkey, {
    enabled: autoFill && support?.conditional === true,
    retryLimit: autoFillRetryLimit,
    onSignedIn,
    onError: (failure) => setError(errorText(failure)),
  });

  const signIn = useCallback(async () => {
    if (!passkey) return;
    const raced = autofill.pause();
    setPending(true);
    setError(null);
    let result = await passkey.signIn({});
    // An autofill request still fetching its options reaches the browser
    // after the button's ceremony started, and aborts it: ask once more.
    if (raced && isPasskeyAborted(result.error)) {
      result = await passkey.signIn({});
    }
    if (!live.current) return;
    setPending(false);
    if (!result.error) {
      signedIn.current();
      return;
    }
    if (!isPasskeyCancelled(result.error)) setError(errorText(result.error));
    void autofill.arm();
  }, [passkey, autofill, errorText, signedIn, live]);

  const available = passkey !== null && support?.webAuthn === true;
  return { available, pending, error, signIn };
}

/**
 * The autocomplete value for a sign-in screen's identifier input: `fallback`
 * with the `webauthn` token added while passkeys are on, so the browser
 * offers them next to its own suggestions (`email webauthn`).
 */
export function usePasskeyAutocomplete(fallback: string): string {
  const passkey = useAuthMethod("passkey");
  return passkey ? `${fallback} ${PASSKEY_AUTOCOMPLETE_TOKEN}` : fallback;
}
