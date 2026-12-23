import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import {
  STORAGE_HOOK_POINTS,
  STORAGE_OPERATION,
  STORAGE_OVERRIDE_POINTS,
  type StorageExtensions,
  type StorageFetchInput,
  type StorageHookContext,
  type StorageHookSignatures,
  type StorageOperation,
  type StorageOverrideSignatures,
  type StoragePresignGetInput,
  type StoragePutInput,
  type StorageRemoveInput,
} from "./extension-points";
import type { StoredObject, WritableObjectStore } from "./object-store-port";

const NO_CONTEXT: StorageHookContext = {};

/**
 * `store` with hooks, overrides and plugins around `fetch`, `put`, `remove`
 * and `presignGet`. The adapter still checks the key a before hook returns
 * (the local directory refuses one that leaves its root). With nothing to
 * add, returns `store` itself.
 */
export function extendObjectStore(
  store: WritableObjectStore,
  extensions: StorageExtensions,
): WritableObjectStore {
  const composed = composeExtensions<
    StorageHookSignatures,
    StorageOverrideSignatures
  >(extensions, {
    hooks: STORAGE_HOOK_POINTS,
    overrides: STORAGE_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");
  const fetch: ExtendedOperation<
    StorageOperation,
    StorageFetchInput,
    StoredObject | null,
    StorageHookContext
  > = {
    op: STORAGE_OPERATION.fetch,
    before: composed.hooks("beforeFetch"),
    after: composed.hooks("afterFetch"),
    onError,
    overrides: composed.overrides("fetch"),
  };
  const put: ExtendedOperation<
    StorageOperation,
    StoragePutInput,
    void,
    StorageHookContext
  > = {
    op: STORAGE_OPERATION.put,
    before: composed.hooks("beforePut"),
    after: composed.hooks("afterPut"),
    onError,
    overrides: composed.overrides("put"),
  };
  const remove: ExtendedOperation<
    StorageOperation,
    StorageRemoveInput,
    void,
    StorageHookContext
  > = {
    op: STORAGE_OPERATION.remove,
    before: composed.hooks("beforeRemove"),
    after: composed.hooks("afterRemove"),
    onError,
    overrides: composed.overrides("remove"),
  };
  const presignGet: ExtendedOperation<
    StorageOperation,
    StoragePresignGetInput,
    string | null,
    StorageHookContext
  > = {
    op: STORAGE_OPERATION.presignGet,
    before: composed.hooks("beforePresignGet"),
    after: composed.hooks("afterPresignGet"),
    onError,
    overrides: composed.overrides("presignGet"),
  };
  const nothingAdded =
    isUnextended(fetch) &&
    isUnextended(put) &&
    isUnextended(remove) &&
    isUnextended(presignGet);
  if (nothingAdded) return store;
  return {
    kind: store.kind,
    fetch: (key, range) =>
      runExtended(fetch, { key, range }, NO_CONTEXT, (call) =>
        store.fetch(call.key, call.range),
      ),
    put: (key, bytes, contentType) =>
      runExtended(put, { key, bytes, contentType }, NO_CONTEXT, (call) =>
        store.put(call.key, call.bytes, call.contentType),
      ),
    remove: (key) =>
      runExtended(remove, { key }, NO_CONTEXT, (call) =>
        store.remove(call.key),
      ),
    presignGet: (key, expiresInSeconds) =>
      runExtended(presignGet, { key, expiresInSeconds }, NO_CONTEXT, (call) =>
        store.presignGet(call.key, call.expiresInSeconds),
      ),
  };
}
