import { unlink } from "node:fs/promises";
import type {
  ByteRange,
  StoredObject,
  WritableObjectStore,
} from "../object-store-port";
import { pathIn } from "../path-in";

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

export function localDirectoryStore(rootDir: string): WritableObjectStore {
  async function fetch(
    key: string,
    range?: ByteRange,
  ): Promise<StoredObject | null> {
    const file = Bun.file(pathIn(rootDir, key));
    if (!(await file.exists())) {
      return null;
    }

    const contentType = file.type || DEFAULT_CONTENT_TYPE;
    // `Blob.slice` resets `type` to "" unless it is passed through explicitly.
    const target = range
      ? file.slice(range.start, range.end, contentType)
      : file;
    return { stream: target.stream(), contentType };
  }

  async function remove(key: string): Promise<void> {
    try {
      await unlink(pathIn(rootDir, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }

  // A directory on disk has no concept of a signed URL, so this is the one
  // adapter that makes the port's `string | null` return type load-bearing:
  // callers on this adapter always fall back to streaming bytes via `fetch`.
  async function presignGet(): Promise<string | null> {
    return null;
  }

  // A plain file carries no side-channel metadata slot to persist a content
  // type into (Bun.write's path-destination overload takes none either), so
  // `contentType` here is accepted for port conformance only; `fetch` gets a
  // usable type back from Bun's own extension-based sniffing on read.
  async function put(
    key: string,
    bytes: Uint8Array,
    _contentType: string,
  ): Promise<void> {
    await Bun.write(pathIn(rootDir, key), bytes);
  }

  return { kind: "local-directory", fetch, remove, presignGet, put };
}
