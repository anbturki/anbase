"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthMethod } from "./auth-config";
import type { AuthFlowError } from "./auth-port";
import {
  isPasskeyCancelled,
  type PasskeyPort,
  type PasskeySummary,
} from "./passkey";
import { usePasskeyErrorText } from "./passkey-errors";

/** What the last finished change was, for a status line. */
export const PASSKEY_NOTICES = ["added", "deleted"] as const;
export type PasskeyNotice = (typeof PASSKEY_NOTICES)[number];

export const PASSKEY_NOTICE = {
  added: "added",
  deleted: "deleted",
} as const satisfies Record<PasskeyNotice, PasskeyNotice>;

export interface PasskeysState {
  /** The port has passkeys and the config allows them. */
  readonly available: boolean;
  readonly passkeys: readonly PasskeySummary[];
  readonly loading: boolean;
  /** A register or remove is in flight. */
  readonly pending: boolean;
  /** The last failure, already as display text; a dismissed prompt leaves none. */
  readonly error: string | null;
  readonly notice: PasskeyNotice | null;
  refresh(): Promise<void>;
  /** Resolves true once the passkey is added and the list reloaded. */
  register(input?: { name?: string }): Promise<boolean>;
  remove(id: string): Promise<boolean>;
}

const NO_PASSKEYS: readonly PasskeySummary[] = [];

type Change = () => Promise<{ error: AuthFlowError | null }>;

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

function useList(
  passkey: PasskeyPort | null,
  report: (error: AuthFlowError) => void,
) {
  const [passkeys, setPasskeys] = useState(NO_PASSKEYS);
  const [loading, setLoading] = useState(passkey !== null);
  const live = useLive();
  const refresh = useCallback(async () => {
    if (!passkey) return;
    setLoading(true);
    const result = await passkey.list();
    if (!live.current) return;
    setLoading(false);
    if (result.error) {
      report(result.error);
      return;
    }
    setPasskeys(result.passkeys);
  }, [passkey, report, live]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return useMemo(
    () => ({ passkeys, loading, refresh, live }),
    [passkeys, loading, refresh, live],
  );
}

/**
 * The signed-in user's passkeys for an account settings screen: the list,
 * adding one (the browser asks the user to create it) and deleting one.
 */
export function usePasskeys(): PasskeysState {
  const passkey = useAuthMethod("passkey");
  const errorText = usePasskeyErrorText();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<PasskeyNotice | null>(null);
  const [pending, setPending] = useState(false);
  const report = useCallback(
    (failure: AuthFlowError) => setError(errorText(failure)),
    [errorText],
  );
  const list = useList(passkey, report);

  const change = useCallback(
    async (run: Change, done: PasskeyNotice): Promise<boolean> => {
      setPending(true);
      setError(null);
      setNotice(null);
      const result = await run();
      if (!list.live.current) return false;
      setPending(false);
      if (result.error) {
        if (!isPasskeyCancelled(result.error)) report(result.error);
        return false;
      }
      setNotice(done);
      await list.refresh();
      return true;
    },
    [list, report],
  );

  const register = useCallback(
    async (input: { name?: string } = {}) => {
      if (!passkey) return false;
      return change(() => passkey.register(input), PASSKEY_NOTICE.added);
    },
    [passkey, change],
  );
  const remove = useCallback(
    async (id: string) => {
      if (!passkey) return false;
      return change(() => passkey.remove({ id }), PASSKEY_NOTICE.deleted);
    },
    [passkey, change],
  );

  return {
    available: passkey !== null,
    passkeys: list.passkeys,
    loading: list.loading,
    pending,
    error,
    notice,
    refresh: list.refresh,
    register,
    remove,
  };
}
